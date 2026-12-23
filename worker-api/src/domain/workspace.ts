import type { Plan } from './user';

export const WorkspaceTypes = {
  Personal: 'personal',
  Enterprise: 'enterprise'
} as const;

export type WorkspaceType = (typeof WorkspaceTypes)[keyof typeof WorkspaceTypes];

export const SubscriptionStatuses = {
  Free: 'free',
  Active: 'active',
  Trialing: 'trialing',
  PastDue: 'past_due',
  Canceled: 'canceled',
  Unpaid: 'unpaid'
} as const;

export type SubscriptionStatus = (typeof SubscriptionStatuses)[keyof typeof SubscriptionStatuses];

export const Permissions = {
  ResourceRead: 'resource:read',
  ResourceWrite: 'resource:write',
  ResourceShare: 'resource:share',
  BillingManage: 'billing:manage',
  MembersInvite: 'members:invite',
  MembersManage: 'members:manage',
  AdminTransfer: 'admin:transfer',
  AuditRead: 'audit:read'
} as const;

export type Permission = (typeof Permissions)[keyof typeof Permissions];

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  type: WorkspaceType;
  plan: Plan;
  ownerUserId: string;
  seatLimit: number;
  subscriptionStatus: SubscriptionStatus;
  billingCustomerId?: string;
  billingSubscriptionId?: string;
  currentPeriodEnd?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export function isWorkspaceFrozen(ws: Workspace): boolean {
  return (
    ws.type === WorkspaceTypes.Enterprise &&
    (ws.subscriptionStatus === SubscriptionStatuses.Canceled ||
      ws.subscriptionStatus === SubscriptionStatuses.Unpaid)
  );
}
