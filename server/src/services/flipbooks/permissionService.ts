import { SHARE_COOKIE_NAME, evaluateAccess } from '../../config/rbac.js';
import { parseCookies, verifyShareCookie } from '../../lib/authTokens.js';
import { getEffectiveFlipbookVisibility } from '../../mappers/flipbookMapper.js';
import { flipbookRepository } from '../../repositories/flipbookRepository.js';
import { orgRepository } from '../../repositories/orgRepository.js';
import { shareRepository } from '../../repositories/shareRepository.js';
import type { AuthContext, Flipbook, OrgMembershipContext, Permission } from '../../types/index.js';

async function resolveOrgMembershipContext(orgId: string, userId: string): Promise<OrgMembershipContext | null> {
  const [org, membership] = await Promise.all([
    orgRepository.findOrganization(orgId),
    orgRepository.getMember(orgId, userId)
  ]);
  if (!org || !membership) return null;
  return {
    orgId: org.id,
    orgName: org.name,
    orgSlug: org.slug,
    role: membership.role,
    status: membership.status,
    adminUserId: org.adminUserId
  };
}

export async function hasOrgReadAccess(auth: AuthContext, fb: Flipbook): Promise<boolean> {
  if (!auth.authenticated || auth.isSuspended || !auth.userId || !fb.orgId) return false;
  const member = await orgRepository.getMember(fb.orgId, auth.userId);
  return Boolean(member && member.status === 'active');
}

export async function canPerformBookAction(
  auth: AuthContext,
  fb: Flipbook,
  permission: Permission
): Promise<boolean> {
  if (!auth.authenticated || auth.isSuspended || !auth.user) return false;
  if (fb.orgId) {
    const orgCtx = await resolveOrgMembershipContext(fb.orgId, auth.user.id);
    if (!orgCtx || orgCtx.status !== 'active') return false;
    return evaluateAccess(auth.user, permission, orgCtx).allowed;
  }
  if (!fb.userId || fb.userId !== auth.user.id) return false;
  return evaluateAccess(auth.user, permission, null).allowed;
}

export async function canManageFlipbook(auth: AuthContext, fb: Flipbook): Promise<boolean> {
  return canPerformBookAction(auth, fb, 'ebook:edit');
}

export async function canDeleteFlipbook(auth: AuthContext, fb: Flipbook): Promise<boolean> {
  return canPerformBookAction(auth, fb, 'ebook:delete');
}

export async function canShareFlipbook(auth: AuthContext, fb: Flipbook): Promise<boolean> {
  return canPerformBookAction(auth, fb, 'ebook:share');
}

export async function canViewFlipbook(auth: AuthContext, fb: Flipbook): Promise<boolean> {
  return canPerformBookAction(auth, fb, 'ebook:view');
}

export async function hasUnlockedBookReadAccess(
  cookieHeader: string | undefined,
  fb: Flipbook,
  auth: AuthContext
): Promise<boolean> {
  if (auth.isSuspended) return false;
  if (await canViewFlipbook(auth, fb)) return true;

  const vis = getEffectiveFlipbookVisibility(fb);
  const accessMode = fb.accessMode;
  const needsPasscode = Boolean(fb.passcodeHash || fb.password || fb.status === 'password');

  if (accessMode === 'grant_only') {
    if (!auth.authenticated || !shareRepository.userHasGrant(fb.id, auth.userId, auth.email)) {
      return false;
    }
  } else if (accessMode === 'org_sso') {
    if (!auth.authenticated || !(await hasOrgReadAccess(auth, fb))) {
      return false;
    }
  } else {
    if (vis === 'private') return false;
    if (vis === 'restricted') {
      if (!auth.authenticated) return false;
      const orgAllowed = await hasOrgReadAccess(auth, fb);
      if (!orgAllowed && !shareRepository.userHasGrant(fb.id, auth.userId, auth.email)) {
        return false;
      }
    }
  }

  if (needsPasscode) {
    const cookies = parseCookies(cookieHeader);
    const cookieVal = cookies[SHARE_COOKIE_NAME];
    if (!cookieVal) return false;
    const links = shareRepository.listShareLinksForFlipbook(fb.id);
    if (!links.some((l) => !l.revokedAt && verifyShareCookie(cookieVal, fb.id, l.token))) {
      return false;
    }
  }

  return (
    vis === 'public' ||
    vis === 'unlisted' ||
    accessMode === 'grant_only' ||
    accessMode === 'org_sso' ||
    vis === 'restricted' ||
    (await hasOrgReadAccess(auth, fb))
  );
}

export async function authorizeLocalUploadAsset(
  fullReqPath: string,
  cookieHeader: string | undefined,
  auth: AuthContext
): Promise<boolean> {
  if (auth.isSuspended) return false;
  const allBooks = flipbookRepository.listFlipbooks();
  const matchingBook = allBooks.find((fb) => {
    const matchesPath = (candidate?: string) => Boolean(candidate && candidate.split('?')[0] === fullReqPath);
    if (
      matchesPath(fb.pdfUrl) ||
      matchesPath(fb.thumbnailUrl) ||
      matchesPath(fb.styleConfig?.background?.imageUrl) ||
      matchesPath(fb.styleConfig?.logo?.imageUrl) ||
      matchesPath(fb.styleConfig?.backgroundAudio?.audioUrl)
    ) {
      return true;
    }
    if (fb.pages.some((p) => matchesPath(p.imageUrl))) return true;
    if (fb.pageManifest?.some((m) => matchesPath(m.imageUrl))) return true;
    if (
      fb.interactions?.some(
        (hs) =>
          matchesPath(typeof hs.payload.imageUrl === 'string' ? hs.payload.imageUrl : undefined) ||
          matchesPath(typeof hs.payload.videoUrl === 'string' ? hs.payload.videoUrl : undefined) ||
          matchesPath(typeof hs.payload.audioUrl === 'string' ? hs.payload.audioUrl : undefined)
      )
    ) {
      return true;
    }
    return false;
  });

  if (!matchingBook) return Boolean(auth.authenticated);
  if (await canViewFlipbook(auth, matchingBook)) return true;

  const vis = getEffectiveFlipbookVisibility(matchingBook);
  const hasPasscode = Boolean(matchingBook.passcodeHash || matchingBook.password || matchingBook.status === 'password');
  if (vis === 'public' && !hasPasscode) return true;

  const cookies = parseCookies(cookieHeader);
  const shareCookieVal = cookies[SHARE_COOKIE_NAME];
  if (shareCookieVal) {
    const candidateLinks = shareRepository.listShareLinksForFlipbook(matchingBook.id);
    if (candidateLinks.some((l) => !l.revokedAt && verifyShareCookie(shareCookieVal, matchingBook.id, l.token))) {
      return true;
    }
  }

  if ((vis === 'restricted' || matchingBook.accessMode === 'org_sso') && auth.authenticated && !hasPasscode) {
    if (
      (await hasOrgReadAccess(auth, matchingBook)) ||
      shareRepository.userHasGrant(matchingBook.id, auth.userId, auth.email)
    ) {
      return true;
    }
  }

  return false;
}

export async function authorizePrivateR2GatewayAsset(
  fid: string | undefined,
  auth: AuthContext
): Promise<{ allowed: boolean; isPrivate: boolean }> {
  if (auth.isSuspended) return { allowed: false, isPrivate: true };
  const fb = fid ? flipbookRepository.findById(fid) : undefined;
  const canView = fb ? await canViewFlipbook(auth, fb) : false;
  if (canView) return { allowed: true, isPrivate: false };
  const isPrivate = Boolean(fb && getEffectiveFlipbookVisibility(fb) === 'private');
  return { allowed: !isPrivate, isPrivate };
}
