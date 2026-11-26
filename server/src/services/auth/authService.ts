import {
  PLAN_QUOTAS,
  VALID_PLANS,
  VALID_ROLES,
  getEffectivePermissions,
  isRoleValidForPlan
} from '../../config/rbac.js';
import { AuthError, ForbiddenError, NotFoundError, ValidationError } from '../../errors/AppError.js';
import { authAuditRepository } from '../../repositories/authAuditRepository.js';
import { orgRepository } from '../../repositories/orgRepository.js';
import { userRepository } from '../../repositories/userRepository.js';
import type { AppRole, AuthContext, OrgMembershipContext, PlanTier } from '../../types/index.js';
import { billingService } from '../billing.service.js';
import { plansService } from '../plans.service.js';

export const authService = {
  async hydrateAuthProfile(auth: AuthContext) {
    if (!auth.authenticated || !auth.userId || !auth.user) {
      throw new AuthError('Authentication required');
    }
    if (auth.isSuspended) {
      throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
    }
    return {
      authenticated: true,
      role: auth.user.role,
      plan: auth.user.plan,
      isSuspended: auth.user.isSuspended,
      user: auth.user
    };
  },

  async getAccessSnapshot(auth: AuthContext, orgCtx?: OrgMembershipContext | null) {
    if (!auth.authenticated || !auth.user) {
      throw new AuthError('Authentication required');
    }
    if (auth.isSuspended) {
      throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
    }

    const user = auth.user;
    const [planCfg, dbSummary] = await Promise.all([
      plansService.getPlanBySlug(user.plan),
      userRepository.getUserAccessSummary(user.id)
    ]);
    const orgs = dbSummary ? dbSummary.organizations : await orgRepository.getUserOrganizations(user.id);
    const activeOrg = orgCtx || null;
    const sharesUsedToday = dbSummary ? dbSummary.dailySharesUsedUtc : userRepository.getDailyShareUsageUtc(user.id);
    const permissions = getEffectivePermissions(user, activeOrg);

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        plan: user.plan,
        role: user.role,
        isSuspended: user.isSuspended,
        ebooksGeneratedCount: user.ebooksGeneratedCount,
        billingStatus: user.billingStatus || 'free'
      },
      planConfig: planCfg,
      organization: activeOrg,
      organizations: orgs.map((o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        role: o.role,
        status: o.status,
        billingStatus: o.billingStatus,
        adminUserId: o.adminUserId
      })),
      permissions,
      quotas: {
        maxLifetimeEbooks: activeOrg ? null : planCfg.maxEbooksLifetime,
        ebooksUsed: user.ebooksGeneratedCount,
        ebooksRemaining:
          !activeOrg && planCfg.maxEbooksLifetime !== null
            ? Math.max(0, planCfg.maxEbooksLifetime - user.ebooksGeneratedCount)
            : null,
        dailyShareLimit: activeOrg ? null : planCfg.dailyShareLimit,
        sharesUsedToday,
        sharesRemainingToday:
          !activeOrg && planCfg.dailyShareLimit !== null
            ? Math.max(0, planCfg.dailyShareLimit - sharesUsedToday)
            : null,
        storageLimitMb: planCfg.storageLimitMb,
        allowOrgs: planCfg.canCreateOrgs
      }
    };
  },

  upgradeSubscription(auth: AuthContext, tier: string, billingCycle?: unknown, requestedRole?: unknown) {
    if (!auth.authenticated || !auth.userId || !auth.user) {
      throw new AuthError('Authentication required');
    }
    if (auth.isSuspended) {
      throw new ForbiddenError('Account is suspended.', 'ACCOUNT_SUSPENDED');
    }
    if (!VALID_PLANS.has(tier as PlanTier)) {
      throw new ValidationError('Invalid plan tier specified. Must be free, standard, or enterprise.');
    }

    const nextPlan = tier as PlanTier;
    const defaultRoleByPlan: Record<PlanTier, AppRole> = {
      free: 'viewer',
      standard: 'editor',
      enterprise: 'admin'
    };

    const candidateRole =
      typeof requestedRole === 'string' && VALID_ROLES.has(requestedRole as AppRole)
        ? (requestedRole as AppRole)
        : defaultRoleByPlan[nextPlan];

    if (!isRoleValidForPlan(nextPlan, candidateRole)) {
      throw new ValidationError(`Role '${candidateRole}' is not permitted on plan '${nextPlan}'.`);
    }

    const cycle = billingCycle === 'monthly' ? 'monthly' : 'annual';
    const updatedUser = userRepository.setUserPlanAndRole(auth.userId, nextPlan, candidateRole, cycle);
    if (!updatedUser) {
      throw new NotFoundError('User profile not found');
    }
    return {
      success: true,
      message: `Plan updated to ${nextPlan} (${candidateRole}, ${cycle}).`,
      user: updatedUser
    };
  },

  handleClerkWebhook(eventType: string, data: Record<string, unknown>) {
    const userId = typeof data.id === 'string' ? data.id : '';
    if (!userId) {
      throw new ValidationError('Missing Clerk user id');
    }

    if (eventType === 'user.deleted') {
      void billingService.cancelActiveSubscriptionsForDeletedUser(userId).catch(() => {});
      void authAuditRepository.record({ userId, action: 'USER_DELETED', metadata: { eventType } });
      userRepository.deleteClerkUser(userId);
      return { processed: true, eventType, userId };
    }

    const emails = Array.isArray(data.email_addresses)
      ? (data.email_addresses as Array<{ email_address?: string; id?: string }>)
      : [];
    const primaryEmailId = typeof data.primary_email_address_id === 'string' ? data.primary_email_address_id : undefined;
    const primaryEmail =
      emails.find((e) => e.id === primaryEmailId)?.email_address || emails[0]?.email_address || '';
    const firstName = typeof data.first_name === 'string' ? data.first_name : '';
    const lastName = typeof data.last_name === 'string' ? data.last_name : '';
    const fullName = `${firstName} ${lastName}`.trim() || 'Flipverse Member';

    const user = userRepository.upsertClerkUser({
      id: userId,
      email: primaryEmail,
      name: fullName
    });

    if (eventType === 'user.created') {
      void authAuditRepository.record({
        userId,
        action: 'USER_CREATED',
        metadata: { email: primaryEmail, plan: user.plan, role: user.role }
      });
    }

    return {
      processed: true,
      eventType,
      user
    };
  }
};
