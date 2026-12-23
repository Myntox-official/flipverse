export const Plans = {
  Free: 'free',
  Standard: 'standard',
  Enterprise: 'enterprise'
} as const;

export type Plan = (typeof Plans)[keyof typeof Plans];

export const FREE_DAILY_SHARE_LIMIT = 10;
export const STANDARD_DAILY_SHARE_LIMIT = 200;

export function isValidPlan(value: string): value is Plan {
  return value === Plans.Free || value === Plans.Standard || value === Plans.Enterprise;
}

export const Roles = {
  Viewer: 'viewer',
  Editor: 'editor',
  Admin: 'admin'
} as const;

export type Role = (typeof Roles)[keyof typeof Roles];

export function isValidRole(value: string): value is Role {
  return value === Roles.Viewer || value === Roles.Editor || value === Roles.Admin;
}

export interface AuthIdentity {
  clerkUserId: string;
  sessionId: string;
  orgId: string;
  orgRole: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  plan: Plan;
  isSuspended: boolean;
  ebooksGeneratedCount: number;
  billingStatus: string;
  createdAt: string;
  updatedAt: string;
}
