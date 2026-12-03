import type { PlanTier } from './index';

export type AuthModalMode = 'signin' | 'signup';
export type AppRole = 'viewer' | 'editor' | 'admin';
export type ManagedOrgRole = 'viewer' | 'editor';
export type AccountStatus = 'active' | 'suspended';
export type OrgBillingStatus = 'active' | 'frozen';
export type BillingInterval = 'month' | 'year';
export type BillingStatus =
  | 'free'
  | 'created'
  | 'authenticated'
  | 'active'
  | 'pending'
  | 'halted'
  | 'cancelled'
  | 'completed'
  | 'expired'
  | 'paused';

export type Permission =
  | 'ebook:generate'
  | 'ebook:view'
  | 'ebook:edit'
  | 'ebook:delete'
  | 'ebook:share'
  | 'org:create'
  | 'org:manage_members';

export interface AccessQuotaSummary {
  maxLifetimeEbooks: number | null;
  ebooksUsed: number;
  ebooksRemaining: number | null;
  dailyShareLimit: number | null;
  sharesUsedToday: number;
  sharesRemainingToday: number | null;
  allowOrgs: boolean;
  resetsAtUtc?: string;
  storageUsedBytes?: number;
  storageLimitBytes?: number;
}

export interface ShareQuotaSummary {
  usedToday: number;
  dailyLimit: number | null;
  resetsAtUtc: string;
}

export interface ActiveOrgContext {
  orgId: string;
  orgName: string;
  orgSlug: string;
  role: AppRole;
  status: AccountStatus;
  billingStatus?: OrgBillingStatus;
  adminUserId: string;
}

export interface AccessSnapshot {
  user: {
    id: string;
    name: string;
    email: string;
    plan: PlanTier;
    role: AppRole;
    status?: AccountStatus;
    isSuspended: boolean;
    ebooksGeneratedCount: number;
    storageUsedBytes?: number;
    billingStatus?: BillingStatus;
  };
  organization: ActiveOrgContext | null;
  organizations: Array<{
    id: string;
    name: string;
    slug: string;
    role: AppRole;
    status: AccountStatus;
    billingStatus?: OrgBillingStatus;
    adminUserId: string;
  }>;
  shareQuota?: ShareQuotaSummary;
  permissions: Permission[];
  quotas: AccessQuotaSummary;
}

export interface DynamicPlanFeature {
  key: string;
  label: string;
  detail?: string;
  category?: string;
  included: boolean;
}

export interface DynamicPlanRecord {
  slug: PlanTier;
  name: string;
  tagline: string;
  badgeText: string | null;
  isPopular: boolean;
  isActive: boolean;
  sortOrder: number;
  currency: string;
  monthlyPricePaise: number;
  annualPricePaise: number;
  annualDiscountPct: number;
  razorpayMonthlyPlanId: string | null;
  razorpayAnnualPlanId: string | null;
  defaultPaidRole: AppRole;
  allowedRoles: AppRole[];
  maxEbooksLifetime: number | null;
  canShareLinks: boolean;
  dailyShareLimit: number | null;
  storageLimitMb: number;
  canCreateOrgs: boolean;
  removeWatermark: boolean;
  customBranding: boolean;
  passwordProtect: boolean;
  readerTelemetry: boolean;
  features: DynamicPlanFeature[];
}

export interface BillingPlanCatalogItem {
  plan: PlanTier;
  name: string;
  priceMonthly: number;
  priceAnnual: number;
  priceInrMonthly: number;
  priceInrAnnual: number;
  maxEbooksTotal: number | null;
  canShareLinks: boolean;
  dailyShareLimit: number | null;
  storageGb: number;
  allowedRoles: AppRole[];
  popular?: boolean;
}

export interface BillingSubscriptionRecord {
  id: string;
  razorpaySubscriptionId: string;
  razorpayCustomerId?: string | null;
  userId: string;
  razorpayPlanId: string;
  plan: PlanTier;
  billingInterval: BillingInterval;
  status: Exclude<BillingStatus, 'free'>;
  shortUrl?: string | null;
  cancelAtCycleEnd: boolean;
  currentStart?: string | null;
  currentEnd?: string | null;
  endedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BillingPaymentRecord {
  id: string;
  razorpayPaymentId: string;
  razorpayInvoiceId?: string | null;
  razorpaySubscriptionId?: string | null;
  userId: string;
  amountPaise: number;
  currency: string;
  method?: string | null;
  status: string;
  invoiceUrl?: string | null;
  paidAt?: string | null;
  createdAt: string;
}

export interface BillingOverviewResponse {
  plan: PlanTier;
  role: AppRole;
  billingStatus: BillingStatus;
  billingCycle: 'monthly' | 'annual';
  activeSubscription: BillingSubscriptionRecord | null;
  shortUrl: string | null;
  cancelAtCycleEnd: boolean;
  currentEnd: string | null;
  quotas: {
    ebooksGeneratedCount: number;
    maxLifetimeEbooks: number | null;
    dailySharesUsed: number;
    dailyShareLimit: number | null;
    storageUsedBytes: number;
    storageLimitBytes: number;
  };
  payments: BillingPaymentRecord[];
}

export interface PasswordValidationResult {
  valid: boolean;
  score: number;
  errors: string[];
  checks: {
    minLength: boolean;
    hasUppercase: boolean;
    hasLowercase: boolean;
    hasNumber: boolean;
    hasSymbol: boolean;
  };
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string;
  role: AppRole;
  planTier: PlanTier;
  isSuspended: boolean;
  ebooksGeneratedCount: number;
  storageUsedBytes: number;
  billingCycle: 'monthly' | 'annual';
  createdAt?: string;
}
