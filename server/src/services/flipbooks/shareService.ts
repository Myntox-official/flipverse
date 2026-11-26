import { RATE_LIMITS, SHARE_COOKIE_NAME } from '../../config/rbac.js';
import {
  AuthError,
  ForbiddenError,
  GoneError,
  NotFoundError,
  RateLimitError,
  ValidationError
} from '../../errors/AppError.js';
import { parseCookies, signShareCookie, verifyShareCookie } from '../../lib/authTokens.js';
import { checkServerRateLimit } from '../../lib/rateLimiter.js';
import { getEffectiveFlipbookVisibility, sanitizeFlipbookStrict, signFlipbookAssets } from '../../mappers/flipbookMapper.js';
import { sanitizeShareLink } from '../../mappers/shareMapper.js';
import { flipbookRepository } from '../../repositories/flipbookRepository.js';
import { shareRepository } from '../../repositories/shareRepository.js';
import { userRepository } from '../../repositories/userRepository.js';
import type { AuthContext, Flipbook } from '../../types/index.js';
import { generateShareToken, verifyPasscodeHash } from '../../utils/crypto.js';
import { canManageFlipbook, canShareFlipbook, canViewFlipbook, hasOrgReadAccess } from './permissionService.js';

async function assertShareOwnerEligible(fb: Flipbook): Promise<void> {
  if (!fb.userId) return;
  let owner = userRepository.findById(fb.userId);
  if (!owner) {
    const remote = await userRepository.findProfileInRemoteDbById(fb.userId);
    if (remote) {
      owner = await userRepository.hydrateUser({ id: fb.userId });
    }
  }
  if (!owner) return;
  if (owner.isSuspended) {
    throw new ForbiddenError('Publication owner account is suspended.', 'ACCOUNT_SUSPENDED');
  }
  if (!fb.orgId && owner.plan === 'free') {
    throw new ForbiddenError('Shared links are disabled on Free plan accounts.', 'SHARING_DISABLED_ON_FREE_PLAN');
  }
}

export const shareService = {
  async resolveShareLink(params: {
    token: string;
    ipHash: string;
    cookieHeader?: string;
    auth: AuthContext;
    incrementView: boolean;
  }) {
    const rate = checkServerRateLimit(`read:${params.ipHash}`, RATE_LIMITS.readPerIp.max, RATE_LIMITS.readPerIp.windowSeconds, false);
    if (!rate.allowed) {
      throw new RateLimitError('Too many requests. Please wait shortly.', rate.retryAfterSeconds);
    }

    const link = shareRepository.findShareLinkByToken(params.token);
    if (!link) throw new NotFoundError('Share link not found');
    if (link.revokedAt) throw new NotFoundError('This share link has been revoked', 'REVOKED');
    if (link.expiresAt && new Date(link.expiresAt).getTime() <= Date.now()) {
      throw new GoneError('This share link has expired', 'EXPIRED');
    }
    if (link.maxViews && link.viewCount >= link.maxViews) {
      throw new RateLimitError('Maximum view limit reached for this share link', 0, 'VIEW_LIMIT_REACHED');
    }

    const fb = flipbookRepository.findById(link.flipbookId);
    if (!fb) throw new NotFoundError('Flipbook no longer exists');

    if (params.auth.isSuspended) throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
    await assertShareOwnerEligible(fb);
    const isManager = await canManageFlipbook(params.auth, fb);
    const isOwnerViewer = await canViewFlipbook(params.auth, fb);
    const visibility = getEffectiveFlipbookVisibility(fb);

    if (
      link.requireLogin ||
      visibility === 'restricted' ||
      visibility === 'private' ||
      fb.accessMode === 'org_sso' ||
      fb.accessMode === 'grant_only'
    ) {
      if (!params.auth.authenticated) {
        throw new AuthError('Sign in required to read this publication', 'LOGIN_REQUIRED', {
          requireLogin: true,
          title: fb.title,
          description: fb.description
        });
      }
      if (!isManager && !isOwnerViewer) {
        if (fb.accessMode === 'grant_only') {
          if (!shareRepository.userHasGrant(fb.id, params.auth.userId, params.auth.email)) {
            throw new ForbiddenError('Explicit access grant required to view this publication', 'ACCESS_DENIED', { title: fb.title });
          }
        } else if (fb.accessMode === 'org_sso') {
          if (!(await hasOrgReadAccess(params.auth, fb))) {
            throw new ForbiddenError('Organization membership required to view this publication', 'ACCESS_DENIED', { title: fb.title });
          }
        } else if (visibility === 'private') {
          throw new ForbiddenError('This publication is private', 'FORBIDDEN', { title: fb.title });
        } else if (visibility === 'restricted') {
          const orgMemberAllowed = await hasOrgReadAccess(params.auth, fb);
          const granted = orgMemberAllowed || shareRepository.userHasGrant(fb.id, params.auth.userId, params.auth.email);
          if (!granted) {
            throw new ForbiddenError('You do not have permission to view this restricted publication', 'ACCESS_DENIED', { title: fb.title });
          }
        }
      }
    }

    const needsPasscode = Boolean(link.passcodeHash || fb.passcodeHash || fb.password || fb.status === 'password' || fb.passwordProtected);
    if (needsPasscode && !isManager && !isOwnerViewer) {
      const cookies = parseCookies(params.cookieHeader);
      if (!verifyShareCookie(cookies[SHARE_COOKIE_NAME], fb.id, link.token)) {
        throw new AuthError('Passcode required to unlock this flipbook', 'PASSCODE_REQUIRED', {
          locked: true,
          requirePasscode: true,
          title: fb.title,
          description: fb.description,
          logo: fb.styleConfig?.logo?.enabled ? fb.styleConfig.logo : null,
          background: fb.styleConfig?.background || null
        });
      }
    }

    if (params.incrementView) {
      shareRepository.incrementShareLinkViews(link.id);
      flipbookRepository.incrementViews(fb.id);
    }

    const allowDownload = Boolean((fb.allowDownload ?? fb.settings?.navigation?.allowDownload ?? true) && link.allowDownload);
    const allowPrint = Boolean((fb.allowPrint ?? fb.settings?.navigation?.allowPrint ?? true) && link.allowPrint);
    const allowAiAssistant = Boolean((fb.allowAiAssistant ?? true) && link.allowAiAssistant);

    const signedBook = signFlipbookAssets({
      ...fb,
      allowDownload,
      allowPrint,
      allowAiAssistant,
      settings: {
        ...fb.settings,
        navigation: { ...fb.settings.navigation, allowDownload, allowPrint }
      }
    });

    return {
      ok: true,
      flipbook: sanitizeFlipbookStrict(signedBook, { omitOwnerMetadata: !isManager && !isOwnerViewer }),
      permissions: { allowDownload, allowPrint, allowAiAssistant },
      shareLink: sanitizeShareLink(link)
    };
  },

  async verifySharePasscode(params: { token: string; ipHash: string; candidate: string; auth: AuthContext }) {
    const link = shareRepository.findShareLinkByToken(params.token);
    if (!link) throw new NotFoundError('Share link not found');
    if (link.revokedAt) throw new NotFoundError('This share link has been revoked', 'REVOKED');
    if (link.expiresAt && new Date(link.expiresAt).getTime() <= Date.now()) {
      throw new GoneError('This share link has expired', 'EXPIRED');
    }

    const fb = flipbookRepository.findById(link.flipbookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (params.auth.isSuspended) throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
    await assertShareOwnerEligible(fb);

    const rate = checkServerRateLimit(
      `passcode-ip:${params.ipHash}:${fb.id}`,
      RATE_LIMITS.passcodePerIpBook.max,
      RATE_LIMITS.passcodePerIpBook.windowSeconds,
      true
    );
    const globalBookRate = checkServerRateLimit(
      `passcode-book:${fb.id}`,
      RATE_LIMITS.passcodeGlobalBook.max,
      RATE_LIMITS.passcodeGlobalBook.windowSeconds,
      true
    );
    if (!rate.allowed || !globalBookRate.allowed) {
      const retryAfter = Math.max(rate.retryAfterSeconds, globalBookRate.retryAfterSeconds);
      throw new RateLimitError(`Too many failed passcode attempts. Try again in ${retryAfter}s.`, retryAfter);
    }

    const vis = getEffectiveFlipbookVisibility(fb);
    if ((link.requireLogin || vis === 'restricted') && !params.auth.authenticated) {
      throw new AuthError('Sign in required', 'LOGIN_REQUIRED', { requireLogin: true });
    }
    if (
      vis === 'restricted' &&
      !(await canViewFlipbook(params.auth, fb)) &&
      !(await hasOrgReadAccess(params.auth, fb)) &&
      !shareRepository.userHasGrant(fb.id, params.auth.userId, params.auth.email)
    ) {
      throw new ForbiddenError('Access denied', 'ACCESS_DENIED');
    }

    const storedHash = link.passcodeHash || fb.passcodeHash || fb.password;
    if (!storedHash || !verifyPasscodeHash(params.candidate, storedHash)) {
      throw new AuthError('Incorrect passcode', 'INVALID_PASSCODE');
    }

    const unlockCookieValue = signShareCookie(fb.id, link.token, 14400);
    userRepository.appendAuditLog({
      actorId: params.auth.userId,
      actorRole: params.auth.role,
      action: 'share_link.passcode_unlocked',
      targetType: 'share_link',
      targetId: link.id,
      metadata: { flipbookId: fb.id }
    });

    const allowDownload = Boolean((fb.allowDownload ?? fb.settings?.navigation?.allowDownload ?? true) && link.allowDownload);
    const allowPrint = Boolean((fb.allowPrint ?? fb.settings?.navigation?.allowPrint ?? true) && link.allowPrint);
    const allowAiAssistant = Boolean((fb.allowAiAssistant ?? true) && link.allowAiAssistant);

    const signedBook = signFlipbookAssets({
      ...fb,
      allowDownload,
      allowPrint,
      allowAiAssistant,
      settings: {
        ...fb.settings,
        navigation: { ...fb.settings.navigation, allowDownload, allowPrint }
      }
    });

    return {
      unlockCookieValue,
      body: {
        ok: true,
        flipbook: sanitizeFlipbookStrict(signedBook, { omitOwnerMetadata: !(await canViewFlipbook(params.auth, fb)) }),
        permissions: { allowDownload, allowPrint, allowAiAssistant },
        shareLink: sanitizeShareLink(link)
      }
    };
  },

  verifyDirectPasscode(id: string, ipHash: string, passcode: string) {
    const rl = checkServerRateLimit(
      `passcode-ip:${ipHash}:${id}`,
      RATE_LIMITS.passcodePerIpBook.max,
      RATE_LIMITS.passcodePerIpBook.windowSeconds,
      true
    );
    const globalBookRate = checkServerRateLimit(
      `passcode-book:${id}`,
      RATE_LIMITS.passcodeGlobalBook.max,
      RATE_LIMITS.passcodeGlobalBook.windowSeconds,
      true
    );
    if (!rl.allowed || !globalBookRate.allowed) {
      const retryAfter = Math.max(rl.retryAfterSeconds, globalBookRate.retryAfterSeconds);
      throw new RateLimitError(`Too many failed attempts. Locked for ${retryAfter}s.`, retryAfter);
    }

    const flipbook = flipbookRepository.findBySlugOrId(id);
    if (!flipbook) throw new NotFoundError('Flipbook not found.');

    const stored = flipbook.passcodeHash || flipbook.password;
    if (!stored && flipbook.status !== 'password') {
      return { unlocked: true };
    }
    if (!passcode || !stored || !verifyPasscodeHash(passcode, stored)) {
      throw new AuthError('Incorrect password. Please try again.', 'INVALID_PASSCODE', {
        unlocked: false,
        remainingAttempts: rl.remaining
      });
    }

    const signed = signFlipbookAssets(flipbook);
    return { unlocked: true, signedUrl: signed.pdfUrl || null, expiresInSeconds: 300 };
  },

  async listShareLinks(auth: AuthContext, flipbookId: string) {
    const fb = flipbookRepository.findById(flipbookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canViewFlipbook(auth, fb))) throw new ForbiddenError('Forbidden');
    return shareRepository.listShareLinksForFlipbook(fb.id).map(sanitizeShareLink);
  },

  async createShareLink(
    auth: AuthContext,
    flipbookId: string,
    input: {
      label?: string;
      requireLogin: boolean;
      passcode?: string;
      expiresAt: string | null;
      maxViews: number | null;
      allowDownload?: boolean;
      allowPrint?: boolean;
      allowAiAssistant?: boolean;
    }
  ) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    if (auth.isSuspended) throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');

    const fb = flipbookRepository.findById(flipbookId);
    if (!fb) throw new NotFoundError('Flipbook not found');

    if (!(await canShareFlipbook(auth, fb))) {
      const code = auth.user.plan === 'free' && !fb.orgId ? 'SHARING_DISABLED_ON_FREE_PLAN' : 'FORBIDDEN';
      const reason =
        auth.user.plan === 'free' && !fb.orgId
          ? 'Link and QR sharing are unavailable on the Free plan.'
          : 'You do not have permission to share this ebook.';
      throw new ForbiddenError(reason, code);
    }

    const shareToken = generateShareToken();
    const quota = await userRepository.enforceAndRecordShare(auth.userId, fb.id, shareToken, fb.orgId);
    if (!quota.allowed) {
      if (quota.code === 'DAILY_SHARE_LIMIT_REACHED') {
        throw new RateLimitError(quota.reason || 'Daily share limit of 200 reached.', 3600, 'DAILY_SHARE_LIMIT_REACHED');
      }
      throw new ForbiddenError(quota.reason || 'Sharing unavailable.', quota.code || 'FORBIDDEN');
    }

    const platformPolicy = userRepository.getPlatformSettings();
    const hasPasscodeInput = typeof input.passcode === 'string' && input.passcode.trim().length > 0;
    if (!platformPolicy.allowZeroLoginShareLinks && !input.requireLogin) {
      throw new ForbiddenError('Zero-login share links are disabled by platform security policy. Enable Login Required.');
    }
    if (platformPolicy.requirePasscodeForPublicLinks && !input.requireLogin && !hasPasscodeInput) {
      throw new ValidationError('Platform policy requires a passcode on public/zero-login share links.');
    }

    const created = shareRepository.createShareLink({
      flipbookId: fb.id,
      createdBy: auth.userId,
      token: shareToken,
      label: input.label,
      requireLogin: input.requireLogin,
      passcode: input.passcode,
      expiresAt: input.expiresAt,
      maxViews: input.maxViews,
      allowDownload: input.allowDownload ?? fb.allowDownload ?? true,
      allowPrint: input.allowPrint ?? fb.allowPrint ?? true,
      allowAiAssistant: input.allowAiAssistant ?? fb.allowAiAssistant ?? true
    });

    userRepository.appendAuditLog({
      orgId: fb.orgId,
      actorId: auth.userId,
      actorRole: auth.user.role,
      action: 'share_link.created',
      targetType: 'share_link',
      targetId: created.id,
      metadata: {
        flipbookId: fb.id,
        orgId: fb.orgId,
        requireLogin: created.requireLogin,
        hasPasscode: Boolean(created.passcodeHash)
      }
    });

    return {
      ...sanitizeShareLink(created),
      quota
    };
  },

  async revokeShareLink(auth: AuthContext, linkId: string) {
    if (!auth.authenticated || !auth.userId || !auth.user) throw new AuthError('Authentication required');
    const link = shareRepository.findShareLinkById(linkId);
    if (!link) throw new NotFoundError('Share link not found');
    const fb = flipbookRepository.findById(link.flipbookId);
    const allowed = fb ? await canShareFlipbook(auth, fb) : link.createdBy === auth.userId;
    if (!allowed) throw new ForbiddenError('Forbidden');

    const revoked = shareRepository.revokeShareLink(link.id, auth.userId, auth.user.role);
    if (revoked && fb?.orgId) {
      userRepository.appendAuditLog({
        orgId: fb.orgId,
        actorId: auth.userId,
        actorRole: auth.user.role,
        action: 'share_link.revoked',
        targetType: 'share_link',
        targetId: link.id,
        metadata: { flipbookId: fb.id, orgId: fb.orgId }
      });
    }
    return revoked ? sanitizeShareLink(revoked) : null;
  },

  async listGrants(auth: AuthContext, flipbookId: string) {
    const fb = flipbookRepository.findById(flipbookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) throw new ForbiddenError('Forbidden');
    return shareRepository.listGrantsForFlipbook(fb.id);
  },

  async addGrant(
    auth: AuthContext,
    flipbookId: string,
    input: { granteeEmail: string | null; granteeUserId: string | null; granteeGroupId: string | null; expiresAt: string | null }
  ) {
    if (!auth.authenticated || !auth.userId) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(flipbookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) throw new ForbiddenError('Forbidden');

    return shareRepository.addGrant({
      flipbookId: fb.id,
      grantedBy: auth.userId,
      ...input
    });
  },

  async removeGrant(auth: AuthContext, flipbookId: string, grantId: string) {
    if (!auth.authenticated || !auth.userId) throw new AuthError('Authentication required');
    const fb = flipbookRepository.findById(flipbookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    if (!(await canManageFlipbook(auth, fb))) throw new ForbiddenError('Forbidden');
    const deleted = shareRepository.removeGrant(grantId, fb.id, auth.userId);
    if (!deleted) throw new NotFoundError('Grant not found');
  },

  async submitPublicLead(
    token: string,
    ipHash: string,
    input: { email: string; fullName: string; pageNumber: number; customFields: Record<string, string | number | boolean> }
  ) {
    const rl = checkServerRateLimit(`shared-lead:${token}:${ipHash}`, RATE_LIMITS.leadPerIpBook.max, RATE_LIMITS.leadPerIpBook.windowSeconds);
    if (!rl.allowed) {
      throw new RateLimitError('Too many submissions. Please try again shortly.', rl.retryAfterSeconds);
    }
    const link = shareRepository.findShareLinkByToken(token);
    if (!link || link.revokedAt) throw new NotFoundError('Share link not found or revoked');
    if (link.expiresAt && new Date(link.expiresAt).getTime() <= Date.now()) {
      throw new GoneError('Share link has expired');
    }
    const fb = flipbookRepository.findById(link.flipbookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    await assertShareOwnerEligible(fb);

    const lead = flipbookRepository.recordLead({
      flipbookId: fb.id,
      shareToken: link.token,
      email: input.email,
      name: input.fullName,
      customFields: input.customFields,
      pageNumber: input.pageNumber
    });
    return { success: true, lead };
  },

  async submitPublicReaderInput(
    token: string,
    ipHash: string,
    input: { pageId: string; readerIdentifier?: string; inputType: 'note' | 'feedback' | 'form_response'; content: Record<string, unknown> }
  ) {
    const rl = checkServerRateLimit(`shared-input:${token}:${ipHash}`, RATE_LIMITS.leadPerIpBook.max, RATE_LIMITS.leadPerIpBook.windowSeconds);
    if (!rl.allowed) {
      throw new RateLimitError('Too many submissions. Please try again shortly.', rl.retryAfterSeconds);
    }
    const link = shareRepository.findShareLinkByToken(token);
    if (!link || link.revokedAt) throw new NotFoundError('Share link not found or revoked');
    if (link.expiresAt && new Date(link.expiresAt).getTime() <= Date.now()) {
      throw new GoneError('Share link has expired');
    }
    const fb = flipbookRepository.findById(link.flipbookId);
    if (!fb) throw new NotFoundError('Flipbook not found');
    await assertShareOwnerEligible(fb);
    if (!fb.readerInputConfig?.enabled) {
      throw new ForbiddenError('Reader input is disabled on this publication');
    }

    const record = flipbookRepository.recordReaderInput({
      ebookId: fb.id,
      pageId: input.pageId,
      readerIdentifier: input.readerIdentifier || null,
      inputType: input.inputType,
      content: input.content
    });
    return { success: true, input: record };
  }
};
