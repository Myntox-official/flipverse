import React, { useCallback, useEffect, useState } from 'react';
import { Building2, PauseCircle, PlayCircle, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import type { AccountStatus, AppRole, ManagedOrgRole, OrgMemberSummary, Organization } from '../../types';
import { api } from '../../services/api';
import { useAccessControl } from '../../hooks/useAccessControl';
import { getErrorMessage } from '../../utils/errors';

export interface TeamMembersPanelProps {
  org: Organization | null;
  currentUserId?: string;
  onSelectOrg?: (org: Organization) => void;
  onOpenPricing?: () => void;
  onNotify?: (text: string, kind?: 'success' | 'error') => void;
}

const ORG_ROLE_DETAILS: Array<{ role: AppRole; label: string; summary: string }> = [
  {
    role: 'admin',
    label: 'Admin (Single per Org)',
    summary: 'Exclusive to 1 Enterprise admin per organization. Full member, role, suspension & ebook management.'
  },
  {
    role: 'editor',
    label: 'Editor',
    summary: 'Generate, edit, delete, and share organization ebooks without member administration access.'
  },
  {
    role: 'viewer',
    label: 'Viewer',
    summary: 'Read-only access to shared and restricted organization ebooks.'
  }
];

export const TeamMembersPanel: React.FC<TeamMembersPanelProps> = ({
  org,
  currentUserId,
  onSelectOrg,
  onOpenPricing,
  onNotify
}) => {
  const { plan, canCreateOrg, refreshAccess } = useAccessControl();
  const [identifier, setIdentifier] = useState('');
  const [role, setRole] = useState<ManagedOrgRole>('editor');
  const [newOrgName, setNewOrgName] = useState('');
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [members, setMembers] = useState<OrgMemberSummary[]>([]);

  const canManageMembers = Boolean(org && org.role === 'admin' && org.status === 'active');

  const loadRoster = useCallback(async () => {
    if (!org) {
      setMembers([]);
      return;
    }
    setLoading(true);
    try {
      const res = await api.listOrgMembers(org.id);
      setMembers(Array.isArray(res.members) ? res.members : []);
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Failed to load organization roster.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [org, onNotify]);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setCreatingOrg(true);
    try {
      const res = await api.createOrganization(newOrgName.trim());
      if (res?.organization) {
        await refreshAccess();
        onSelectOrg?.({ ...res.organization, role: 'admin', status: 'active' });
        setNewOrgName('');
        onNotify?.(`Created organization "${res.organization.name}".`);
      }
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Unable to create organization.'), 'error');
    } finally {
      setCreatingOrg(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!org || !identifier.trim()) return;
    setSubmitting(true);
    try {
      const res = await api.addOrgMember(org.id, identifier.trim(), role);
      onNotify?.(`Added ${res.member.email || res.member.userId} as ${res.member.role}.`);
      setIdentifier('');
      await loadRoster();
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Failed to add organization member.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (memberUserId: string, nextRole: ManagedOrgRole) => {
    if (!org) return;
    try {
      await api.updateOrgMemberRole(org.id, memberUserId, nextRole);
      onNotify?.(`Updated role to ${nextRole}.`);
      await loadRoster();
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Unable to update member role.'), 'error');
    }
  };

  const handleToggleStatus = async (memberUserId: string, currentStatus: AccountStatus) => {
    if (!org) return;
    const nextStatus: AccountStatus = currentStatus === 'active' ? 'suspended' : 'active';
    try {
      await api.updateOrgMemberStatus(org.id, memberUserId, nextStatus);
      onNotify?.(`Member status updated to ${nextStatus}.`);
      await loadRoster();
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Unable to update member status.'), 'error');
    }
  };

  const handleRemoveMember = async (memberUserId: string) => {
    if (!org) return;
    try {
      await api.removeOrgMember(org.id, memberUserId);
      onNotify?.('Member removed from organization.');
      await loadRoster();
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Unable to remove member.'), 'error');
    }
  };

  if (!org) {
    return (
      <div className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] p-6 sm:p-8 shadow-card space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-[#0A1128]">Enterprise Organization Governance</h3>
            <p className="text-xs text-[#5A657D]">
              {canCreateOrg
                ? 'Create your single-admin Enterprise organization below to invite Viewers and Editors.'
                : 'Organizations are exclusively available on the Enterprise plan with Admin privileges.'}
            </p>
          </div>
        </div>

        {canCreateOrg ? (
          <form onSubmit={handleCreateOrg} className="flex flex-col sm:flex-row gap-2.5 max-w-lg">
            <input
              type="text"
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              placeholder="Organization name..."
              className="flex-1 rounded-lg border border-[#DCE3EC] px-3 py-2 text-xs text-[#0A1128] focus:border-[#0145F2] focus:outline-none"
            />
            <button
              type="submit"
              disabled={creatingOrg || !newOrgName.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] px-4 py-2 text-xs font-bold text-[#FFFFFF] disabled:opacity-50"
            >
              <Building2 className="h-3.5 w-3.5" />
              {creatingOrg ? 'Creating...' : 'Create Organization'}
            </button>
          </form>
        ) : (
          onOpenPricing && (
            <button
              type="button"
              onClick={onOpenPricing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] px-4 py-2 text-xs font-bold text-[#FFFFFF]"
            >
              {plan === 'enterprise' ? 'Requires Admin Role' : 'Upgrade to Enterprise'}
            </button>
          )
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#0A1128]">
                {org.name} — Organization Members
              </h2>
              <p className="text-xs text-[#5A657D]">
                Seats used: <strong className="text-[#0A1128]">{members.length}</strong> / {org.seatLimit ?? 100} · Single-Admin Enforced
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#E0E8FF] text-[#0145F2] text-[11px] font-bold uppercase tracking-wider">
            Your Role: {org.role}
          </span>
        </div>

        {canManageMembers && (
          <form onSubmit={handleAddMember} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 pt-2 border-t border-[#DCE3EC]">
            <div className="md:col-span-6">
              <label className="block text-[11px] font-bold text-[#5A657D] mb-1">
                Registered User Email or Clerk ID
              </label>
              <input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="colleague@company.com or user_2abc..."
                className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#DCE3EC] text-xs text-[#0A1128] focus:border-[#0145F2] focus:outline-none"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] font-bold text-[#5A657D] mb-1">
                Assigned Role
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as ManagedOrgRole)}
                className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs font-bold text-[#0A1128] focus:border-[#0145F2] focus:outline-none"
              >
                <option value="editor">Editor</option>
                <option value="viewer">Viewer</option>
              </select>
            </div>
            <div className="md:col-span-3 flex items-end">
              <button
                type="submit"
                disabled={submitting || !identifier.trim()}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-[#FFFFFF] text-xs font-bold transition"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{submitting ? 'Adding...' : 'Add Member'}</span>
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2 pt-2 border-t border-[#DCE3EC]">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#5A657D]">
            Organization Roster ({members.length})
          </div>
          {loading ? (
            <p className="text-xs text-[#5A657D] py-4">Loading roster...</p>
          ) : members.length === 0 ? (
            <p className="text-xs text-[#5A657D] py-4">No members found.</p>
          ) : (
            <div className="divide-y divide-[#DCE3EC]">
              {members.map((m) => {
                const isSelf = currentUserId && m.userId === currentUserId;
                const isSingleAdmin = m.role === 'admin';
                const suspended = m.status === 'suspended';
                return (
                  <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-[#0A1128] flex flex-wrap items-center gap-1.5">
                        <span>{m.name || m.email || m.userId}</span>
                        {isSelf && (
                          <span className="px-1.5 py-0.5 rounded bg-[#E0E8FF] text-[#0145F2] text-[10px] font-bold">
                            YOU
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                            suspended
                              ? 'bg-[#FEF2F2] text-[#DC2626]'
                              : 'bg-[#EDF1F5] text-[#0A1128]'
                          }`}
                        >
                          {m.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#5A657D] font-mono truncate">
                        {m.email ? `${m.email} · ${m.userId}` : m.userId}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {canManageMembers && !isSingleAdmin ? (
                        <>
                          <select
                            aria-label={`Role for ${m.email || m.userId}`}
                            value={m.role === 'editor' ? 'editor' : 'viewer'}
                            onChange={(e) => void handleRoleChange(m.userId, e.target.value as ManagedOrgRole)}
                            className="px-2.5 py-1.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs font-bold text-[#0A1128]"
                          >
                            <option value="editor">editor</option>
                            <option value="viewer">viewer</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(m.userId, m.status)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition ${
                              suspended
                                ? 'bg-[#E0E8FF] text-[#0145F2] border-[#0145F2]/20'
                                : 'bg-[#EDF1F5] text-[#5A657D] border-[#DCE3EC] hover:text-[#DC2626]'
                            }`}
                          >
                            {suspended ? <PlayCircle className="w-3.5 h-3.5" /> : <PauseCircle className="w-3.5 h-3.5" />}
                            <span>{suspended ? 'Reactivate' : 'Suspend'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemoveMember(m.userId)}
                            title="Remove member"
                            className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg bg-[#E0E8FF] text-[#0145F2] text-[11px] font-bold uppercase">
                          {m.role}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-6 space-y-3">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#0145F2]" />
          <h3 className="text-sm font-extrabold text-[#0A1128]">Single-Admin Organization Role Matrix</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {ORG_ROLE_DETAILS.map((item) => (
            <div key={item.role} className="rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] p-3.5 space-y-1">
              <div className="text-xs font-extrabold text-[#0A1128] uppercase tracking-wider">{item.label}</div>
              <p className="text-[11px] text-[#5A657D] leading-relaxed">{item.summary}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
