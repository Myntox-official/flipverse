import type {
  AccessDecision,
  AccessMode,
  AppRole,
  AuthenticatedUser,
  ManagedOrgRole,
  OrgMembershipContext,
  Permission,
  PlanQuotaConfig,
  PlanTier,
  PlatformSettings,
  VisibilityMode
} from '../types/index.js';

export const SHARE_COOKIE_NAME = 'fv_share_unlock';

export const DEFAULT_SIGNUP_ROLE: AppRole = 'viewer';
export const DEFAULT_SIGNUP_PLAN: PlanTier = 'free';

export const VALID_ROLES = new Set<AppRole>(['viewer', 'editor', 'admin']);
export const VALID_MANAGED_ORG_ROLES = new Set<ManagedOrgRole>(['viewer', 'editor']);
export const VALID_PLANS = new Set<PlanTier>(['free', 'standard', 'enterprise']);
export const VALID_VISIBILITIES = new Set<VisibilityMode>(['private', 'unlisted', 'public', 'restricted']);
export const VALID_ACCESS_MODES = new Set<AccessMode>([
  'public_link',
  'passcode',
  'lead_gate',
  'org_sso',
  'grant_only'
]);

export const PLAN_QUOTAS: Record<PlanTier, PlanQuotaConfig> = {
  free: {
    plan: 'free',
    name: 'Free',
    priceMonthly: 0,
    priceAnnual: 0,
    maxLifetimeEbooks: 3,
    dailyShareLimit: 0,
    storageLimitMB: 1024,
    allowedRoles: ['viewer'],
    allowOrgs: false
  },
  standard: {
    plan: 'standard',
    name: 'Standard',
    priceMonthly: 12,
    priceAnnual: 99,
    maxLifetimeEbooks: null,
    dailyShareLimit: 200,
    storageLimitMB: 10240,
    allowedRoles: ['viewer', 'editor'],
    allowOrgs: false
  },
  enterprise: {
    plan: 'enterprise',
    name: 'Enterprise',
    priceMonthly: 49,
    priceAnnual: 399,
    maxLifetimeEbooks: null,
    dailyShareLimit: null,
    storageLimitMB: 102400,
    allowedRoles: ['viewer', 'editor', 'admin'],
    allowOrgs: true
  }
};

export const PERSONAL_PERMISSIONS: Record<string, Permission[]> = {
  'free:viewer': ['ebook:generate', 'ebook:view'],
  'standard:viewer': ['ebook:generate', 'ebook:view', 'ebook:share'],
  'standard:editor': ['ebook:generate', 'ebook:view', 'ebook:edit', 'ebook:delete', 'ebook:share'],
  'enterprise:viewer': ['ebook:view'],
  'enterprise:editor': ['ebook:generate', 'ebook:view', 'ebook:edit', 'ebook:delete', 'ebook:share'],
  'enterprise:admin': [
    'ebook:generate',
    'ebook:view',
    'ebook:edit',
    'ebook:delete',
    'ebook:share',
    'org:create',
    'org:manage_members'
  ]
};

export const ORG_ROLE_PERMISSIONS: Record<AppRole, Permission[]> = {
  viewer: ['ebook:view'],
  editor: ['ebook:generate', 'ebook:view', 'ebook:edit', 'ebook:delete', 'ebook:share'],
  admin: [
    'ebook:generate',
    'ebook:view',
    'ebook:edit',
    'ebook:delete',
    'ebook:share',
    'org:create',
    'org:manage_members'
  ]
};

export function isRoleValidForPlan(plan: PlanTier, role: AppRole): boolean {
  const cfg = PLAN_QUOTAS[plan];
  return Boolean(cfg && cfg.allowedRoles.includes(role));
}

export function getEffectivePermissions(
  user: Pick<AuthenticatedUser, 'plan' | 'role' | 'isSuspended'> | null,
  org?: OrgMembershipContext | null
): Permission[] {
  if (!user || user.isSuspended) {
    return [];
  }
  if (org) {
    if (org.status !== 'active') {
      return [];
    }
    return [...(ORG_ROLE_PERMISSIONS[org.role] || [])];
  }
  if (!isRoleValidForPlan(user.plan, user.role)) {
    return [...(PERSONAL_PERMISSIONS[`${user.plan}:viewer`] || [])];
  }
  return [...(PERSONAL_PERMISSIONS[`${user.plan}:${user.role}`] || [])];
}

export function evaluateAccess(
  user: Pick<AuthenticatedUser, 'plan' | 'role' | 'isSuspended'> | null,
  permission: Permission,
  org?: OrgMembershipContext | null
): AccessDecision {
  if (!user) {
    return { allowed: false, code: 'UNAUTHENTICATED', reason: 'Authentication required.' };
  }
  if (user.isSuspended) {
    return { allowed: false, code: 'ACCOUNT_SUSPENDED', reason: 'Account is suspended.' };
  }
  if (org) {
    if (org.status !== 'active') {
      return { allowed: false, code: 'ORG_MEMBER_SUSPENDED', reason: 'Organization membership is suspended.' };
    }
    if (org.billingStatus === 'frozen' && permission !== 'ebook:view') {
      return {
        allowed: false,
        code: 'ORG_BILLING_FROZEN',
        reason: 'Organization subscription is frozen. Upgrade to Enterprise to restore write access.'
      };
    }
    const orgPerms = ORG_ROLE_PERMISSIONS[org.role] || [];
    if (!orgPerms.includes(permission)) {
      return {
        allowed: false,
        code: 'ORG_PERMISSION_DENIED',
        reason: `Organization role '${org.role}' lacks permission '${permission}'.`
      };
    }
    return { allowed: true };
  }
  if (permission === 'ebook:share' && user.plan === 'free') {
    return {
      allowed: false,
      code: 'SHARING_DISABLED_ON_FREE_PLAN',
      reason: 'Link and QR sharing are unavailable on the Free plan.'
    };
  }
  if ((permission === 'org:create' || permission === 'org:manage_members') && (user.plan !== 'enterprise' || user.role !== 'admin')) {
    return {
      allowed: false,
      code: 'ENTERPRISE_ADMIN_REQUIRED',
      reason: 'Only Enterprise admin users can manage organizations.'
    };
  }
  const perms = getEffectivePermissions(user, null);
  if (!perms.includes(permission)) {
    return {
      allowed: false,
      code: 'FORBIDDEN',
      reason: `Plan '${user.plan}' with role '${user.role}' cannot perform '${permission}'.`
    };
  }
  return { allowed: true };
}

export const RATE_LIMITS = {
  readPerIp: { max: 60, windowSeconds: 60 },
  passcodePerIpBook: { max: 5, windowSeconds: 900 },
  passcodeGlobalBook: { max: 50, windowSeconds: 900 },
  analyticsPerIp: { max: 60, windowSeconds: 60 },
  ingestPerIp: { max: 120, windowSeconds: 60 },
  leadPerIpBook: { max: 15, windowSeconds: 60 },
  uploadPerIp: { max: 10, windowSeconds: 3600 },
  aiPublicIpBook: { max: 5, windowSeconds: 300 },
  aiPublicGlobalBook: { max: 20, windowSeconds: 900 },
  aiAuthIp: { max: 20, windowSeconds: 60 }
} as const;

export function createDefaultPlatformSettings(): PlatformSettings {
  return {
    platformName: 'Flipverse',
    supportEmail: 'security@flipverse.app',
    defaultVisibility: 'private',
    defaultAllowDownload: true,
    defaultAllowPrint: true,
    defaultAllowAiAssistant: true,
    allowZeroLoginShareLinks: true,
    requirePasscodeForPublicLinks: false,
    maxPdfSizeMB: 100,
    defaultLinkExpiryDays: 0,
    maintenanceBanner: '',
    updatedAt: new Date().toISOString(),
    updatedBy: null
  };
}
