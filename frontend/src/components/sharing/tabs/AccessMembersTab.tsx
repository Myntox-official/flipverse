import React, { useEffect, useState } from 'react';
import { Trash2, Users } from 'lucide-react';
import { api } from '../../../services/api';
import { rbacApi, type AccessGrantDTO } from '../../../services/rbacApi';
import { notify } from '../../feedback/notify';
import type { VisibilityMode } from '../../../types/share';
import type { ShareTarget } from '../types';

interface AccessMembersTabProps {
  target: ShareTarget;
  isEnterprise: boolean;
  onVisibilityChanged: (nextStatus: 'draft' | 'unlisted' | 'published') => void;
  onOpenPricing?: () => void;
}

const VISIBILITY_OPTIONS: Array<{
  value: VisibilityMode;
  label: string;
  description: string;
  enterpriseOnly?: boolean;
}> = [
  { value: 'private', label: 'Private', description: 'Only you can view and edit this ebook.' },
  {
    value: 'unlisted',
    label: 'Unlisted',
    description: 'Hidden from catalog. Accessible only via issued /s/ share links.'
  },
  {
    value: 'public',
    label: 'Public',
    description: 'Discoverable and readable directly without signup.'
  },
  {
    value: 'org_only',
    label: 'Organization SSO',
    description: 'Restricted to authenticated members in your workspace.',
    enterpriseOnly: true
  }
];

function statusToVisibility(status?: ShareTarget['status']): VisibilityMode {
  if (status === 'published') return 'public';
  if (status === 'unlisted') return 'unlisted';
  return 'private';
}

export const AccessMembersTab: React.FC<AccessMembersTabProps> = ({
  target,
  isEnterprise,
  onVisibilityChanged,
  onOpenPricing
}) => {
  const [updatingVisibility, setUpdatingVisibility] = useState(false);
  const [grants, setGrants] = useState<AccessGrantDTO[]>([]);
  const [loadingGrants, setLoadingGrants] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [isInviting, setIsInviting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const currentVisibility = statusToVisibility(target.status);

  useEffect(() => {
    if (target.type !== 'ebook' || !target.id) return;
    let active = true;
    setLoadingGrants(true);
    rbacApi
      .listAccessGrants(target.id)
      .then((rows) => {
        if (active) setGrants(rows);
      })
      .catch(() => {
        if (active) setGrants([]);
      })
      .finally(() => {
        if (active) setLoadingGrants(false);
      });
    return () => {
      active = false;
    };
  }, [target.id, target.type]);

  const handleVisibilityChange = async (next: VisibilityMode) => {
    if (next === currentVisibility || updatingVisibility) return;
    if (next === 'org_only' && !isEnterprise) {
      onOpenPricing?.();
      return;
    }
    setErrorBanner(null);
    setUpdatingVisibility(true);
    try {
      const patch =
        next === 'private'
          ? { publishStatus: 'draft' as const, visibility: 'private' as const }
          : next === 'public'
            ? { publishStatus: 'published' as const, visibility: 'public' as const }
            : next === 'org_only'
              ? { publishStatus: 'published' as const, visibility: 'restricted' as const }
              : { publishStatus: 'published' as const, visibility: 'unlisted' as const };

      await api.patchPublishSettings(target.id, patch);
      const nextStatus =
        next === 'private' ? 'draft' : next === 'public' ? 'published' : 'unlisted';
      onVisibilityChanged(nextStatus);
      notify.success('Publication visibility updated.');
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update visibility.');
    } finally {
      setUpdatingVisibility(false);
    }
  };

  const handleAddGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = inviteEmail.trim().toLowerCase();
    if (!email || !email.includes('@') || isInviting) return;
    setErrorBanner(null);
    setIsInviting(true);
    try {
      const created = await rbacApi.addAccessGrant(target.id, { granteeEmail: email });
      setGrants((prev) => [created, ...prev]);
      setInviteEmail('');
      notify.success(`Granted access to ${email}.`);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to grant member access.');
    } finally {
      setIsInviting(false);
    }
  };

  const handleRemoveGrant = async (grantId: string) => {
    setErrorBanner(null);
    setRemovingId(grantId);
    try {
      await rbacApi.removeAccessGrant(target.id, grantId);
      setGrants((prev) => prev.filter((g) => g.id !== grantId));
      notify.success('Member access removed.');
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to remove member access.');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {errorBanner && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {errorBanner}
        </div>
      )}

      <div>
        <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Publication Visibility
        </h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {VISIBILITY_OPTIONS.map((option) => {
            const isCurrent = currentVisibility === option.value;
            const isLocked = Boolean(option.enterpriseOnly && !isEnterprise);
            return (
              <button
                key={option.value}
                type="button"
                disabled={updatingVisibility}
                onClick={() => void handleVisibilityChange(option.value)}
                className={`rounded-lg border p-3.5 text-left transition ${
                  isCurrent
                    ? 'border-[#0145F2] bg-[#EEF3FF]/60 ring-1 ring-[#0145F2]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] hover:border-slate-300'
                } ${isLocked ? 'opacity-70' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#0F172A]">{option.label}</span>
                  {isLocked && (
                    <span className="rounded-lg bg-[#EDF1F5] px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                      Enterprise
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[#475569]">{option.description}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-[#0145F2]" />
          <h3 className="text-sm font-semibold text-[#0F172A]">Member Access Grants</h3>
        </div>
        <p className="mt-1 text-xs text-[#475569]">
          Grant direct account-based access regardless of public link settings.
        </p>

        <form onSubmit={handleAddGrant} className="mt-3.5 flex flex-col gap-2 sm:flex-row">
          <input
            type="email"
            required
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="colleague@company.com"
            className="flex-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#0F172A] focus:border-[#0145F2] focus:outline-none"
          />
          <button
            type="submit"
            disabled={isInviting}
            className="rounded-lg bg-[#0145F2] px-4 py-2 text-sm font-semibold text-[#FFFFFF] transition hover:bg-[#0035C0] disabled:opacity-50"
          >
            {isInviting ? 'Granting…' : 'Grant Access'}
          </button>
        </form>

        <div className="mt-4 space-y-2">
          {loadingGrants ? (
            <div role="status" aria-busy="true" className="space-y-2">
              <div className="h-11 rounded-lg fv-shimmer" />
              <div className="h-11 rounded-lg fv-shimmer" />
            </div>
          ) : grants.length === 0 ? (
            <p className="py-2 text-xs text-[#5A657D]">No individual member grants added yet.</p>
          ) : (
            grants.map((grant) => (
              <div
                key={grant.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#0F172A]">
                    {grant.granteeEmail || grant.granteeUserId || 'Member'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={removingId === grant.id}
                  onClick={() => void handleRemoveGrant(grant.id)}
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                  title="Remove access"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
