import { useRbacContext } from '../features/auth/hooks/useRbacContext';
import type { Permission } from '../types/auth.types';

export function useAccessControl() {
  const ctx = useRbacContext();

  const can = (permission: Permission): boolean => ctx.hasPermission(permission);

  return {
    isLoaded: ctx.isLoaded,
    isSignedIn: ctx.isSignedIn,
    scopeKey: ctx.scopeKey,
    isSuspended: ctx.isSuspended,
    plan: ctx.plan,
    role: ctx.userRole,
    activeOrg: ctx.activeOrg,
    activeOrgId: ctx.activeOrgId,
    organizations: ctx.organizations,
    permissions: ctx.permissions,
    quotas: ctx.quotas,
    shareQuota: ctx.accessSnapshot?.shareQuota || null,
    setActiveOrgId: ctx.setActiveOrgId,
    refreshAccess: ctx.refreshRole,
    can,
    canGenerate: can('ebook:generate'),
    canView: can('ebook:view'),
    canEdit: can('ebook:edit'),
    canDelete: can('ebook:delete'),
    canShare: can('ebook:share'),
    canCreateOrg: can('org:create'),
    canManageOrgMembers: can('org:manage_members')
  };
}
