export type PlanSlug = 'free' | 'standard' | 'enterprise';
export type MemberRole = 'admin' | 'editor' | 'viewer';

export type WorkspacePermission =
  | 'flipbooks:read'
  | 'flipbooks:write'
  | 'collections:read'
  | 'collections:write'
  | 'categories:read'
  | 'categories:write'
  | 'media:read'
  | 'media:write'
  | 'shares:read'
  | 'shares:write'
  | 'shares:invite_only'
  | 'shares:org_only'
  | 'embeds:manage'
  | 'passcode:manage'
  | 'leads:read'
  | 'leads:export'
  | 'analytics:read'
  | 'ai:use'
  | 'members:read'
  | 'members:manage'
  | 'invitations:manage'
  | 'workspace:transfer_admin'
  | 'audit:read'
  | 'developer_keys:manage'
  | 'webhooks:manage'
  | 'custom_domains:manage'
  | 'branding:remove';

export type ApiKeyScope =
  | 'flipbooks:read'
  | 'flipbooks:write'
  | 'collections:read'
  | 'collections:write'
  | 'categories:read'
  | 'categories:write'
  | 'shares:read'
  | 'shares:write'
  | 'media:read'
  | 'media:write'
  | 'analytics:read'
  | 'webhooks:manage';

export const ALLOWED_API_KEY_SCOPES: ReadonlySet<ApiKeyScope> = new Set([
  'flipbooks:read',
  'flipbooks:write',
  'collections:read',
  'collections:write',
  'categories:read',
  'categories:write',
  'shares:read',
  'shares:write',
  'media:read',
  'media:write',
  'analytics:read',
  'webhooks:manage'
]);

export interface PlanEntitlements {
  slug: PlanSlug;
  maxEbooksTotal: number | null;
  activeBooksOnly: boolean;
  storageBytes: number;
  maxCollections: number | null;
  maxCollectionDepth: number;
  maxCategories: number | null;
  maxMediaAssets: number | null;
  maxLeadsPerBook: number | null;
  canShareLinks: boolean;
  dailyShareLimit: number | null;
  canEmbed: boolean;
  maxEmbedOrigins: number | null;
  canPasscodeProtect: boolean;
  canInviteOnlyShares: boolean;
  canOrgOnlyShares: boolean;
  canCollectLeads: boolean;
  canReaderInputs: boolean;
  canExportCsv: boolean;
  analyticsRetentionDays: number;
  canUseAiSummary: boolean;
  dailyAiRequests: number;
  canMultiMember: boolean;
  canCustomDomains: boolean;
  maxCustomDomains: number;
  canUseApiKeys: boolean;
  maxApiKeys: number;
  canUseWebhooks: boolean;
  maxWebhooks: number;
  canRemoveBranding: boolean;
}

const GB = 1024 * 1024 * 1024;

export const PLAN_ENTITLEMENTS: Record<PlanSlug, PlanEntitlements> = {
  free: {
    slug: 'free',
    maxEbooksTotal: 3,
    activeBooksOnly: true,
    storageBytes: 1 * GB,
    maxCollections: 5,
    maxCollectionDepth: 2,
    maxCategories: 10,
    maxMediaAssets: 50,
    maxLeadsPerBook: 50,
    canShareLinks: true,
    dailyShareLimit: 10,
    canEmbed: true,
    maxEmbedOrigins: 3,
    canPasscodeProtect: true,
    canInviteOnlyShares: false,
    canOrgOnlyShares: false,
    canCollectLeads: true,
    canReaderInputs: true,
    canExportCsv: false,
    analyticsRetentionDays: 7,
    canUseAiSummary: true,
    dailyAiRequests: 5,
    canMultiMember: false,
    canCustomDomains: false,
    maxCustomDomains: 0,
    canUseApiKeys: false,
    maxApiKeys: 0,
    canUseWebhooks: false,
    maxWebhooks: 0,
    canRemoveBranding: false
  },
  standard: {
    slug: 'standard',
    maxEbooksTotal: null,
    activeBooksOnly: false,
    storageBytes: 25 * GB,
    maxCollections: null,
    maxCollectionDepth: 3,
    maxCategories: null,
    maxMediaAssets: 500,
    maxLeadsPerBook: null,
    canShareLinks: true,
    dailyShareLimit: 200,
    canEmbed: true,
    maxEmbedOrigins: null,
    canPasscodeProtect: true,
    canInviteOnlyShares: true,
    canOrgOnlyShares: false,
    canCollectLeads: true,
    canReaderInputs: true,
    canExportCsv: true,
    analyticsRetentionDays: 90,
    canUseAiSummary: true,
    dailyAiRequests: 50,
    canMultiMember: false,
    canCustomDomains: false,
    maxCustomDomains: 0,
    canUseApiKeys: false,
    maxApiKeys: 0,
    canUseWebhooks: false,
    maxWebhooks: 0,
    canRemoveBranding: true
  },
  enterprise: {
    slug: 'enterprise',
    maxEbooksTotal: null,
    activeBooksOnly: false,
    storageBytes: 250 * GB,
    maxCollections: null,
    maxCollectionDepth: 3,
    maxCategories: null,
    maxMediaAssets: null,
    maxLeadsPerBook: null,
    canShareLinks: true,
    dailyShareLimit: null,
    canEmbed: true,
    maxEmbedOrigins: null,
    canPasscodeProtect: true,
    canInviteOnlyShares: true,
    canOrgOnlyShares: true,
    canCollectLeads: true,
    canReaderInputs: true,
    canExportCsv: true,
    analyticsRetentionDays: 365,
    canUseAiSummary: true,
    dailyAiRequests: 200,
    canMultiMember: true,
    canCustomDomains: true,
    maxCustomDomains: 20,
    canUseApiKeys: true,
    maxApiKeys: 25,
    canUseWebhooks: true,
    maxWebhooks: 20,
    canRemoveBranding: true
  }
};

const ROLE_PERMISSIONS: Record<MemberRole, ReadonlySet<WorkspacePermission>> = {
  viewer: new Set([
    'flipbooks:read',
    'collections:read',
    'categories:read',
    'media:read',
    'shares:read',
    'leads:read',
    'analytics:read',
    'ai:use',
    'members:read'
  ]),
  editor: new Set([
    'flipbooks:read',
    'flipbooks:write',
    'collections:read',
    'collections:write',
    'categories:read',
    'categories:write',
    'media:read',
    'media:write',
    'shares:read',
    'shares:write',
    'shares:invite_only',
    'shares:org_only',
    'embeds:manage',
    'passcode:manage',
    'leads:read',
    'leads:export',
    'analytics:read',
    'ai:use',
    'members:read',
    'branding:remove'
  ]),
  admin: new Set([
    'flipbooks:read',
    'flipbooks:write',
    'collections:read',
    'collections:write',
    'categories:read',
    'categories:write',
    'media:read',
    'media:write',
    'shares:read',
    'shares:write',
    'shares:invite_only',
    'shares:org_only',
    'embeds:manage',
    'passcode:manage',
    'leads:read',
    'leads:export',
    'analytics:read',
    'ai:use',
    'members:read',
    'members:manage',
    'invitations:manage',
    'workspace:transfer_admin',
    'audit:read',
    'developer_keys:manage',
    'webhooks:manage',
    'custom_domains:manage',
    'branding:remove'
  ])
};

const WRITE_PERMISSIONS: ReadonlySet<WorkspacePermission> = new Set([
  'flipbooks:write',
  'collections:write',
  'categories:write',
  'media:write',
  'shares:write',
  'embeds:manage',
  'passcode:manage',
  'invitations:manage',
  'members:manage',
  'developer_keys:manage',
  'webhooks:manage',
  'custom_domains:manage'
]);

export function resolveEffectivePermissions(input: {
  plan: PlanSlug;
  role: MemberRole;
  memberStatus: 'active' | 'suspended';
  subscriptionStatus: string;
}): WorkspacePermission[] {
  if (input.memberStatus === 'suspended') {
    return [];
  }
  const ent = PLAN_ENTITLEMENTS[input.plan];
  const isFrozen = input.subscriptionStatus === 'canceled' || input.subscriptionStatus === 'unpaid';
  const base = ROLE_PERMISSIONS[input.role];
  const out: WorkspacePermission[] = [];

  for (const perm of base) {
    if (isFrozen && WRITE_PERMISSIONS.has(perm)) continue;
    if (perm === 'shares:write' && !ent.canShareLinks) continue;
    if (perm === 'shares:invite_only' && !ent.canInviteOnlyShares) continue;
    if (perm === 'shares:org_only' && !ent.canOrgOnlyShares) continue;
    if (perm === 'embeds:manage' && !ent.canEmbed) continue;
    if (perm === 'passcode:manage' && !ent.canPasscodeProtect) continue;
    if (perm === 'leads:export' && !ent.canExportCsv) continue;
    if (perm === 'ai:use' && !ent.canUseAiSummary) continue;
    if (
      (perm === 'members:manage' || perm === 'invitations:manage' || perm === 'workspace:transfer_admin') &&
      !ent.canMultiMember
    ) {
      continue;
    }
    if (perm === 'developer_keys:manage' && !ent.canUseApiKeys) continue;
    if (perm === 'webhooks:manage' && !ent.canUseWebhooks) continue;
    if (perm === 'custom_domains:manage' && !ent.canCustomDomains) continue;
    if (perm === 'branding:remove' && !ent.canRemoveBranding) continue;
    out.push(perm);
  }
  return out;
}

export function canPerform(
  permissions: readonly WorkspacePermission[],
  needed: WorkspacePermission
): boolean {
  return permissions.includes(needed);
}
