import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useClerk } from '@clerk/react';
import { BrandLogo } from '../ui/BrandLogo';
import { OrgSwitcher } from '../Org/OrgSwitcher';
import { useAnimatedIcon, type AnimatedIconHandle, type AnimatedIconProps } from '../icons/motion-icon-kit';
import {
  AnimatedAnalyticsIcon,
  AnimatedApiWebhooksIcon,
  AnimatedBillingIcon,
  AnimatedCube3DIcon,
  AnimatedFlipbookIcon,
  AnimatedMembersIcon,
  AnimatedPanelCollapseIcon,
  AnimatedSharedWithMeIcon,
  AnimatedSignOutIcon
} from '../icons/sidebar-icons';
import { SidebarNavItem } from '../navigation/SidebarNavItem';
import type { AppRole, Organization, PlanLimits, PlanTier, User } from '../../types';
import { useAccessControl } from '../../hooks/useAccessControl';
import { cn } from '../../utils/cn';

export type WorkspaceSection = 'mine' | 'shared' | 'analytics' | 'team' | 'developers';

export interface WorkspaceSidebarProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  activeOrg?: Organization | null;
  activeOrgId?: string;
  activeOrgRole?: AppRole;
  canCreateOrg?: boolean;
  orgRefreshNonce?: number;
  onSelectOrg?: (org: Organization | null) => void;
  onOpenPricing: () => void;
  onOpenBilling?: () => void;
  onOpenPlayground?: () => void;
  onGoHome?: () => void;
  roleLabel: string;
  user: User;
  ownedCount: number;
  sharedCount: number;
  plans?: Record<PlanTier, PlanLimits> | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  activeSection,
  onSelectSection,
  activeOrg = null,
  activeOrgId,
  activeOrgRole,
  canCreateOrg = false,
  orgRefreshNonce = 0,
  onSelectOrg,
  onOpenPricing,
  onOpenBilling,
  onOpenPlayground,
  onGoHome,
  roleLabel,
  user,
  ownedCount,
  sharedCount,
  plans,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile
}) => {
  const { signOut } = useClerk();
  const { canEdit, quotas, plan } = useAccessControl();
  const { iconRef: collapseIconRef, bindParent: bindCollapse } = useAnimatedIcon();
  const { iconRef: signOutExpandedRef, bindParent: bindSignOutExpanded } = useAnimatedIcon();
  const { iconRef: signOutCollapsedRef, bindParent: bindSignOutCollapsed } = useAnimatedIcon();
  const currentPlan = plans ? plans[user.plan] : undefined;
  const maxLifetime =
    quotas?.maxLifetimeEbooks !== undefined
      ? quotas.maxLifetimeEbooks
      : currentPlan && currentPlan.flipbookLimit > 0
        ? currentPlan.flipbookLimit
        : null;
  const ebooksUsed = quotas?.ebooksUsed ?? user.ebooksGeneratedCount;
  const storageLimitMB = currentPlan?.storageLimitMB ?? null;
  const storageUsedBytes = quotas?.storageUsedBytes ?? user.storageUsedBytes;
  const storageUsedMB = (storageUsedBytes / (1024 * 1024)).toFixed(1);
  const usagePct =
    maxLifetime !== null && maxLifetime > 0
      ? Math.min(100, Math.round((ebooksUsed / maxLifetime) * 100))
      : storageLimitMB && storageLimitMB > 0
        ? Math.min(100, Math.round((Number(storageUsedMB) / storageLimitMB) * 100))
        : 0;

  const canManageDeveloperApi = activeOrgId ? activeOrgRole === 'admin' : canEdit;
  const canViewAnalytics = Boolean(activeOrgId ? activeOrgRole !== 'viewer' : plan !== 'free');

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  type AnimatedIconComponent = React.ForwardRefExoticComponent<
    AnimatedIconProps & React.RefAttributes<AnimatedIconHandle>
  >;

  const primaryNavItems: Array<{
    id: WorkspaceSection;
    label: string;
    Icon: AnimatedIconComponent;
    count?: number;
  }> = [
    {
      id: 'mine',
      label: activeOrgId ? 'Org Flipbooks' : 'My Flipbooks',
      Icon: AnimatedFlipbookIcon,
      count: ownedCount
    },
    {
      id: 'shared',
      label: 'Shared with Me',
      Icon: AnimatedSharedWithMeIcon,
      count: sharedCount
    }
  ];

  const toolNavItems: Array<{
    id: WorkspaceSection;
    label: string;
    Icon: AnimatedIconComponent;
  }> = [
    ...(canViewAnalytics
      ? [{ id: 'analytics' as const, label: 'Analytics', Icon: AnimatedAnalyticsIcon }]
      : []),
    ...(plan === 'enterprise' || Boolean(activeOrgId)
      ? [{ id: 'team' as const, label: 'Organization & Members', Icon: AnimatedMembersIcon }]
      : []),
    ...(canManageDeveloperApi
      ? [{ id: 'developers' as const, label: 'API & Webhooks', Icon: AnimatedApiWebhooksIcon }]
      : [])
  ];

  const utilityItems: Array<{
    id: string;
    label: string;
    Icon: AnimatedIconComponent;
    onAction: () => void;
  }> = [
    ...(onOpenPlayground
      ? [
          {
            id: 'playground',
            label: '3D Physics Studio',
            Icon: AnimatedCube3DIcon,
            onAction: () => {
              onCloseMobile();
              onOpenPlayground();
            }
          }
        ]
      : []),
    ...(onOpenBilling
      ? [
          {
            id: 'billing',
            label: 'Billing & Invoices',
            Icon: AnimatedBillingIcon,
            onAction: () => {
              onCloseMobile();
              onOpenBilling();
            }
          }
        ]
      : [])
  ];

  const handleSelect = (id: WorkspaceSection) => {
    onSelectSection(id);
    onCloseMobile();
  };

  const formatBookCount = (n: number) => `${n} ${n === 1 ? 'book' : 'books'}`;

  const renderContent = (isDrawer: boolean) => {
    const showFull = isDrawer || !collapsed;
    return (
      <div className="h-full flex flex-col justify-between bg-[#FFFFFF]">
        <div className="overflow-y-auto overflow-x-hidden">
          {isDrawer ? (
            <div className="h-16 px-4 border-b border-slate-200/80 flex items-center justify-between">
              <BrandLogo size="sm" onClick={onGoHome} />
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close workspace navigation"
                className="min-w-[44px] min-h-[44px] p-2 inline-flex items-center justify-center rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div
              className={cn(
                'border-b border-slate-200/80 flex items-center gap-2',
                showFull ? 'px-3.5 py-3.5 justify-between' : 'px-2 py-3 justify-center'
              )}
            >
              {showFull && onSelectOrg ? (
                <div className="flex-1 min-w-0">
                  <OrgSwitcher
                    activeOrgId={activeOrgId}
                    onSelectOrg={onSelectOrg}
                    refreshNonce={orgRefreshNonce}
                    canCreateOrg={canCreateOrg}
                  />
                </div>
              ) : null}
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                {...bindCollapse}
                className={cn(
                  'group inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-[#0145F2] hover:bg-[#EEF3FF] border border-slate-200/80 bg-[#EDF1F5]/75 transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
                  showFull ? 'w-9 h-9' : 'w-11 h-11'
                )}
              >
                <AnimatedPanelCollapseIcon ref={collapseIconRef} size={17} collapsed={collapsed} />
              </button>
            </div>
          )}

          {isDrawer && onSelectOrg && (
            <div className="px-3.5 pt-3.5">
              <OrgSwitcher
                activeOrgId={activeOrgId}
                onSelectOrg={onSelectOrg}
                refreshNonce={orgRefreshNonce}
                canCreateOrg={canCreateOrg}
              />
            </div>
          )}

          <nav aria-label="Workspace Navigation" className={cn(showFull ? 'p-3 space-y-5' : 'px-2 py-3 space-y-3')}>
            <div className="space-y-1.5">
              {showFull && (
                <div className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                  Library
                </div>
              )}
              {primaryNavItems.map((item) => (
                <SidebarNavItem
                  key={item.id}
                  label={item.label}
                  Icon={item.Icon}
                  active={activeSection === item.id}
                  collapsed={!showFull}
                  badge={item.count}
                  layoutScope={isDrawer ? 'mobile' : 'desktop'}
                  onClick={() => handleSelect(item.id)}
                />
              ))}
            </div>

            {toolNavItems.length > 0 && (
              <>
                {!showFull && <div className="h-px bg-slate-200/80 mx-2" />}
                <div className="space-y-1.5">
                  {showFull && (
                    <div className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                      Insights &amp; Access
                    </div>
                  )}
                  {toolNavItems.map((item) => (
                    <SidebarNavItem
                      key={item.id}
                      label={item.label}
                      Icon={item.Icon}
                      active={activeSection === item.id}
                      collapsed={!showFull}
                      layoutScope={isDrawer ? 'mobile' : 'desktop'}
                      onClick={() => handleSelect(item.id)}
                    />
                  ))}
                </div>
              </>
            )}

            {utilityItems.length > 0 && (
              <>
                {!showFull && <div className="h-px bg-slate-200/80 mx-2" />}
                <div className="space-y-1.5">
                  {showFull && (
                    <div className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                      Tools &amp; Plan
                    </div>
                  )}
                  {utilityItems.map((item) => (
                    <SidebarNavItem
                      key={item.id}
                      label={item.label}
                      Icon={item.Icon}
                      collapsed={!showFull}
                      layoutScope={isDrawer ? 'mobile' : 'desktop'}
                      onClick={item.onAction}
                    />
                  ))}
                </div>
              </>
            )}
          </nav>
        </div>

        <div className={cn('border-t border-slate-200/80 bg-[#FFFFFF]', showFull ? 'p-3 space-y-3' : 'p-2.5 flex flex-col items-center gap-2')}>
          {showFull ? (
            <>
              <div className="p-3.5 rounded-lg bg-[#EDF1F5] border border-slate-200/80 space-y-2.5">
                {activeOrg ? (
                  <>
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                      <span className="text-[#0F172A] truncate">{activeOrg.name}</span>
                      <span className="px-2 py-0.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-[10px] uppercase shrink-0">
                        {activeOrg.planTier}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#475569] tabular-nums">
                      <span>{ownedCount} org {ownedCount === 1 ? 'book' : 'books'}</span>
                      <span>{activeOrg.seatLimit ?? 100} seats</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-[#0F172A]">Workspace Quota</span>
                      <span className="px-2 py-0.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-[10px] uppercase">
                        {user.plan}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-lg bg-slate-200 overflow-hidden">
                      <div
                        className="h-full bg-[#0145F2] rounded-lg transition-all duration-300"
                        style={{ width: `${Math.max(usagePct > 0 ? 4 : 0, usagePct)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#475569] tabular-nums">
                      <span>
                        {maxLifetime !== null
                          ? `${ebooksUsed} / ${maxLifetime} ${maxLifetime === 1 ? 'book' : 'books'}`
                          : formatBookCount(ownedCount)}
                      </span>
                      <span>
                        {quotas?.dailyShareLimit === 0
                          ? 'Sharing locked'
                          : quotas?.dailyShareLimit !== null && quotas?.dailyShareLimit !== undefined
                            ? `${quotas.sharesUsedToday}/${quotas.dailyShareLimit} shared`
                            : `${storageUsedMB} MB`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="w-full min-h-[38px] py-1.5 rounded-lg bg-[#FFFFFF] hover:bg-[#EEF3FF] border border-slate-200/80 hover:border-[#0145F2]/35 text-[11px] font-bold text-[#0145F2] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                    >
                      {plan === 'free' ? 'Upgrade Plan' : 'Manage Plan & Role'}
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2.5 p-2 rounded-lg bg-[#EDF1F5]/80 border border-slate-200/80">
                <div className="w-9 h-9 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-xs font-extrabold flex items-center justify-center shrink-0 uppercase">
                  {(user.name || 'U').slice(0, 1)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#0F172A] truncate">{user.name}</div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#0145F2]">
                    {roleLabel}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  title="Sign Out"
                  aria-label="Sign Out"
                  {...bindSignOutExpanded}
                  className="w-9 h-9 p-2 inline-flex items-center justify-center rounded-lg text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                >
                  <AnimatedSignOutIcon ref={signOutExpandedRef} size={16} />
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onOpenPricing}
                title={
                  maxLifetime !== null
                    ? `Workspace Quota: ${ebooksUsed}/${maxLifetime} (${plan.toUpperCase()})`
                    : `Plan: ${plan.toUpperCase()}`
                }
                aria-label="Manage Plan and Quota"
                className="w-11 h-9 rounded-lg bg-[#EEF3FF] hover:bg-[#D6E2FF]/75 border border-[#D6E2FF] text-[10px] font-extrabold text-[#0145F2] tabular-nums flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
              >
                {maxLifetime !== null ? `${ebooksUsed}/${maxLifetime}` : plan.slice(0, 3).toUpperCase()}
              </button>

              <div
                title={`${user.name} · ${roleLabel.toUpperCase()}`}
                className="w-11 h-10 rounded-lg bg-[#0145F2] text-[#FFFFFF] text-xs font-extrabold flex items-center justify-center uppercase shadow-[0_4px_12px_rgba(1,69,242,0.24)] select-none"
              >
                {(user.name || 'U').slice(0, 1)}
              </div>

              <button
                type="button"
                onClick={() => void signOut()}
                title="Sign Out"
                aria-label="Sign Out"
                {...bindSignOutCollapsed}
                className="w-11 h-10 inline-flex items-center justify-center rounded-lg bg-[#EDF1F5] hover:bg-[#FEF2F2] border border-slate-200/80 hover:border-red-200 text-[#475569] hover:text-[#DC2626] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
              >
                <AnimatedSignOutIcon ref={signOutCollapsedRef} size={16} />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        className={cn(
          'hidden lg:block shrink-0 transition-all duration-200 sticky top-20 h-[calc(100vh-6.25rem)] rounded-lg bg-[#FFFFFF] border border-slate-200/80 shadow-[0_12px_32px_rgb(15,23,42,0.06)] overflow-hidden',
          collapsed ? 'w-[72px]' : 'w-68 xl:w-72'
        )}
      >
        {renderContent(false)}
      </aside>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            onClick={onCloseMobile}
            aria-hidden="true"
            className="fixed inset-0 bg-[#0F172A]/35 backdrop-blur-xs"
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full rounded-r-lg shadow-2xl overflow-hidden border-r border-slate-200/80">
            {renderContent(true)}
          </aside>
        </div>
      )}
    </>
  );
};
