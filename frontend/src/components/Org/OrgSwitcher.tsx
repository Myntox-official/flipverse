import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import type { Organization } from '../../types';
import { api } from '../../services/api';
import { useAccessControl } from '../../hooks/useAccessControl';
import { useAnimatedIcon } from '../icons/motion-icon-kit';
import { AnimatedOrgIcon, AnimatedPersonalIcon } from '../icons/sidebar-icons';

interface OrgSwitcherProps {
  activeOrgId?: string;
  onSelectOrg: (org: Organization | null) => void;
  refreshNonce?: number;
  canCreateOrg?: boolean;
}

export const OrgSwitcher: React.FC<OrgSwitcherProps> = ({
  activeOrgId,
  onSelectOrg,
  canCreateOrg = false
}) => {
  const { organizations, refreshAccess } = useAccessControl();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { iconRef: triggerIconRef, bindParent: bindTriggerIcon } = useAnimatedIcon();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  const activeOrg = organizations.find((o) => o.id === activeOrgId) || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await api.createOrganization(newName.trim());
      if (res?.organization) {
        const created: Organization = { ...res.organization, role: 'admin', status: 'active' };
        await refreshAccess();
        onSelectOrg(created);
        setNewName('');
        setOpen(false);
      }
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create organization.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        {...bindTriggerIcon}
        className="group w-full min-h-9 flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-[#EDF1F5]/80 hover:bg-[#EEF3FF] px-3 py-2 text-xs font-bold text-[#0F172A] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
      >
        <span className="flex items-center gap-2 min-w-0">
          {activeOrg ? (
            <AnimatedOrgIcon
              ref={triggerIconRef}
              size={16}
              className="text-slate-500 group-hover:text-[#0145F2] transition-colors"
            />
          ) : (
            <AnimatedPersonalIcon
              ref={triggerIconRef}
              size={16}
              className="text-slate-500 group-hover:text-[#0145F2] transition-colors"
            />
          )}
          <span className="truncate">{activeOrg ? activeOrg.name : 'Personal Workspace'}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#64748B] transition-transform ${open ? 'rotate-180 text-[#0145F2]' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 rounded-lg border border-slate-200/90 bg-[#FFFFFF] p-2 shadow-[0_14px_34px_rgba(15,23,42,0.12)]"
        >
          <button
            type="button"
            onClick={() => {
              onSelectOrg(null);
              setOpen(false);
            }}
            className={`w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition ${
              !activeOrgId ? 'bg-[#EEF3FF] text-[#0145F2] font-bold' : 'text-[#0F172A] hover:bg-[#EDF1F5]'
            }`}
          >
            <span>Personal Workspace</span>
            {!activeOrgId && <Check className="w-3.5 h-3.5 text-[#0145F2] shrink-0" />}
          </button>

          {organizations.map((org) => (
            <button
              key={org.id}
              type="button"
              onClick={() => {
                onSelectOrg({
                  id: org.id,
                  name: org.name,
                  slug: org.slug,
                  adminUserId: org.adminUserId,
                  planTier: 'enterprise',
                  role: org.role,
                  status: org.status
                });
                setOpen(false);
              }}
              className={`mt-1 flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${
                org.id === activeOrgId ? 'bg-[#EEF3FF] text-[#0145F2] font-bold' : 'text-[#0F172A] hover:bg-[#EDF1F5]'
              }`}
            >
              <span className="truncate font-semibold">{org.name}</span>
              <span className="rounded-lg bg-[#EDF1F5] border border-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#475569]">
                {org.role}
              </span>
            </button>
          ))}

          {canCreateOrg && (
            <form onSubmit={handleCreate} className="mt-2 border-t border-slate-200/80 pt-2 space-y-1.5">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="New org name..."
                  className="flex-1 min-w-0 rounded-lg border border-slate-200/80 px-2.5 py-1.5 text-xs text-[#0F172A] focus:border-[#0145F2] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={creating || !newName.trim()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] px-2.5 py-1.5 text-xs font-bold text-[#FFFFFF] disabled:opacity-50 transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create
                </button>
              </div>
              {createError && (
                <p className="text-[11px] font-medium text-[#DC2626]">{createError}</p>
              )}
            </form>
          )}
        </div>
      )}
    </div>
  );
};
