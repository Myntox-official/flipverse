import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { POPOVER_SPRING } from '../../lib/motion';
import { BookOpen, Code2, Folder, Layers, Link2, QrCode, Share2, Shield, X } from 'lucide-react';
import { notify } from '../feedback/notify';
import { useConfirm } from '../feedback/ConfirmDialogProvider';
import { useAccessControl } from '../../hooks/useAccessControl';
import { api } from '../../services/api';
import type { ShareTabId } from '../../types/share';
import { useResourceSharing } from './useResourceSharing';
import { LinksAccessTab } from './tabs/LinksAccessTab';
import { QrStudioTab } from './tabs/QrStudioTab';
import { AccessMembersTab } from './tabs/AccessMembersTab';
import { EmbedTab } from './tabs/EmbedTab';
import { DistributionTab } from './tabs/DistributionTab';
import { ShareContextRail } from './components/ShareContextRail';
import type { CreateShareInput, ShareLinkDTO, ShareTarget } from './types';

const BASE_TABS: Array<{ id: ShareTabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'links', label: 'Share Links', icon: Link2 },
  { id: 'qr', label: 'QR Code', icon: QrCode },
  { id: 'access', label: 'Access & Members', icon: Shield },
  { id: 'embed', label: 'Embed', icon: Code2 },
  { id: 'social', label: 'Social', icon: Share2 }
];

export interface UnifiedShareModalProps {
  isOpen: boolean;
  target: ShareTarget;
  onClose: () => void;
  onOpenReader?: () => void;
  onPublished?: () => void;
  onOpenPricing?: () => void;
}

export const UnifiedShareModal: React.FC<UnifiedShareModalProps> = ({
  isOpen,
  target,
  onClose,
  onOpenReader,
  onPublished,
  onOpenPricing
}) => {
  const prefersReduced = Boolean(useReducedMotion());
  const confirm = useConfirm();
  const { plan, role, shareQuota, quotas, canShare } = useAccessControl();

  const isFreePlan = plan === 'free';
  const isEnterprise = plan === 'enterprise' || role === 'admin';

  const {
    links,
    shareQuota: liveShareQuota,
    loading,
    createLink,
    updateLink,
    rotateLink,
    revokeLink
  } = useResourceSharing(target.type, target.id, isOpen && canShare && !isFreePlan);

  const effectiveQuota = liveShareQuota ?? shareQuota;
  const usedToday = effectiveQuota?.usedToday ?? quotas?.sharesUsedToday ?? 0;
  const dailyLimit = effectiveQuota?.dailyLimit ?? quotas?.dailyShareLimit ?? null;
  const atQuotaLimit = plan === 'standard' && dailyLimit !== null && usedToday >= dailyLimit;

  const [activeTab, setActiveTab] = useState<ShareTabId>('links');
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [quickCreating, setQuickCreating] = useState(false);
  const [publishingDraft, setPublishingDraft] = useState(false);
  const [localStatus, setLocalStatus] = useState<ShareTarget['status']>(target.status);

  useEffect(() => {
    setLocalStatus(target.status);
  }, [target.status, target.id]);

  useEffect(() => {
    if (!isOpen) {
      setActiveTab('links');
      setSelectedLinkId(null);
    }
  }, [isOpen, target.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const effectiveTarget: ShareTarget = {
    ...target,
    status: localStatus ?? target.status
  };

  const tabs =
    effectiveTarget.type === 'ebook'
      ? BASE_TABS
      : BASE_TABS.filter((t) => t.id !== 'access');

  const selectedLink: ShareLinkDTO | null =
    links.find((l) => l.id === selectedLinkId) ?? links[0] ?? null;

  if (typeof document === 'undefined') return null;

  const TargetIcon =
    effectiveTarget.type === 'collection'
      ? Folder
      : effectiveTarget.type === 'chapter'
        ? Layers
        : BookOpen;

  const resourceTypeLabel =
    effectiveTarget.type === 'collection'
      ? 'Folder'
      : effectiveTarget.type === 'chapter'
        ? 'Chapter'
        : 'Ebook';

  const handleCreate = async (input: CreateShareInput) => {
    try {
      const created = await createLink(input);
      setSelectedLinkId(created.id);
      notify.success('Share link created.');
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to create share link.');
      throw err;
    }
  };

  const handleQuickCreate = async () => {
    if (isFreePlan) {
      onOpenPricing?.();
      return;
    }
    setQuickCreating(true);
    try {
      await handleCreate({
        label: `${effectiveTarget.title} Share Link`,
        accessMode: 'public',
        allowDownload: true,
        allowPrint: true,
        allowEmbed: activeTab === 'embed',
        includeSubfolders: effectiveTarget.type === 'collection',
        chapterStartPage: effectiveTarget.chapterStartPage,
        chapterEndPage: effectiveTarget.chapterEndPage
      });
    } finally {
      setQuickCreating(false);
    }
  };

  const handleRotate = async (link: ShareLinkDTO) => {
    const ok = await confirm({
      title: 'Replace share link?',
      description: `Replacing "${link.label}" immediately deactivates the previous URL and QR code without using your daily quota.`,
      confirmLabel: 'Replace Link',
      variant: 'warning'
    });
    if (!ok) return;
    try {
      await rotateLink(link.id);
      notify.success('Share link replaced.');
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to replace share link.');
    }
  };

  const handleRevoke = async (link: ShareLinkDTO) => {
    const ok = await confirm({
      title: 'Revoke share link?',
      description: `Readers using "${link.label}" will immediately lose access.`,
      confirmLabel: 'Revoke Link',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      await revokeLink(link.id);
      notify.success('Share link revoked.');
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to revoke link.');
    }
  };

  const handleCopyUrl = async (url: string, label?: string) => {
    await navigator.clipboard.writeText(url);
    notify.success(label ? `Copied "${label}" link.` : 'Share link copied.');
  };

  const handlePublish = async (createDefaultLink: boolean) => {
    if (effectiveTarget.type !== 'ebook') return;
    setPublishingDraft(true);
    try {
      await api.patchPublishSettings(effectiveTarget.id, {
        publishStatus: 'published',
        visibility: 'unlisted'
      });
      setLocalStatus('unlisted');
      onPublished?.();

      if (createDefaultLink && canShare && !isFreePlan && !atQuotaLimit) {
        const created = await createLink({
          label: `${effectiveTarget.title} Share Link`,
          accessMode: 'public',
          allowDownload: true,
          allowPrint: true,
          allowEmbed: false
        });
        setSelectedLinkId(created.id);
        notify.success('Published and created share link.');
      } else {
        notify.success(`Published "${effectiveTarget.title}".`);
      }
    } catch (err: unknown) {
      notify.error(err instanceof Error ? err.message : 'Unable to publish publication.');
    } finally {
      setPublishingDraft(false);
    }
  };

  const statusMeta =
    effectiveTarget.status === 'published'
      ? { label: 'Published', dot: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700' }
      : effectiveTarget.status === 'unlisted'
        ? { label: 'Unlisted', dot: 'bg-[#0145F2]', badge: 'bg-[#EEF3FF] text-[#0145F2]' }
        : { label: 'Draft', dot: 'bg-amber-500', badge: 'bg-amber-50 text-amber-700' };

  const quotaResetTitle = effectiveQuota?.resetsAtUtc
    ? `Resets at ${new Date(effectiveQuota.resetsAtUtc).toUTCString()}`
    : 'Resets daily at 00:00 UTC';

  const modal = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Share ${effectiveTarget.title}`}
            onClick={(e) => e.stopPropagation()}
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            animate={prefersReduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={
              prefersReduced
                ? { duration: 0.1 }
                : POPOVER_SPRING
            }
            className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] shadow-modal overflow-hidden"
          >
            {/* Refined 2-Line Header */}
            <div className="shrink-0 px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-11 rounded-md bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] flex items-center justify-center shrink-0 overflow-hidden">
                  {effectiveTarget.coverUrl ? (
                    <img
                      src={effectiveTarget.coverUrl}
                      alt={effectiveTarget.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <TargetIcon className="w-4 h-4" strokeWidth={1.75} />
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <h2 className="text-base font-semibold text-[#0F172A] line-clamp-1">
                    {effectiveTarget.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#475569]">
                    <span className="font-semibold text-[#5A657D]">{resourceTypeLabel}</span>
                    {effectiveTarget.type === 'chapter' &&
                      effectiveTarget.chapterStartPage &&
                      effectiveTarget.chapterEndPage && (
                        <span className="tabular-nums text-[#5A657D]">
                          · Pages {effectiveTarget.chapterStartPage}–{effectiveTarget.chapterEndPage}
                        </span>
                      )}
                    {effectiveTarget.status && (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-bold ${statusMeta.badge}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
                        {statusMeta.label}
                      </span>
                    )}
                    <span className="tabular-nums text-[#5A657D]">
                      · {links.length} {links.length === 1 ? 'active link' : 'active links'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isEnterprise ? (
                  <span className="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                    Unlimited
                  </span>
                ) : isFreePlan ? (
                  <button
                    type="button"
                    onClick={onOpenPricing}
                    className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-[#EEF3FF] text-slate-600 hover:text-[#0145F2] text-[11px] font-bold transition"
                  >
                    Upgrade
                  </button>
                ) : (
                  <span
                    title={quotaResetTitle}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold tabular-nums ${
                      atQuotaLimit
                        ? 'bg-[#FFF1F2] text-[#BE123C]'
                        : 'bg-[#EEF3FF] text-[#0145F2]'
                    }`}
                  >
                    {usedToday} / {dailyLimit ?? 200} today
                  </span>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close share dialog"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#5A657D] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Animated Segmented Pill Navigation Bar */}
            <div className="shrink-0 px-6 py-2.5 bg-[#F8FAFC]/70 border-b border-slate-100">
              <div className="inline-flex rounded-lg bg-[#EDF1F5] p-1 gap-1 overflow-x-auto max-w-full">
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 rounded-md transition-colors whitespace-nowrap ${
                        active ? 'text-[#0145F2]' : 'text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId={prefersReduced ? undefined : 'share-studio-active-tab'}
                          transition={POPOVER_SPRING}
                          className="absolute inset-0 rounded-md bg-[#FFFFFF] shadow-sm"
                          aria-hidden="true"
                        />
                      )}
                      <Icon className="relative z-10 w-3.5 h-3.5" />
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Split 2-Column Body */}
            <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_300px]">
              {/* Left Primary Stage */}
              <div className="p-5 sm:p-6 min-w-0">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={activeTab}
                    initial={prefersReduced ? { opacity: 0 } : { opacity: 0, x: 8 }}
                    animate={prefersReduced ? { opacity: 1 } : { opacity: 1, x: 0 }}
                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: -8 }}
                    transition={{ duration: 0.14 }}
                  >
                    {activeTab === 'links' && (
                      <LinksAccessTab
                        target={effectiveTarget}
                        links={links}
                        selectedLink={selectedLink}
                        loading={loading}
                        isEnterprise={isEnterprise}
                        isFreePlan={isFreePlan}
                        atQuotaLimit={atQuotaLimit}
                        resetsAtUtc={effectiveQuota?.resetsAtUtc}
                        publishingDraft={publishingDraft}
                        onPublishAndCreate={
                          effectiveTarget.type === 'ebook'
                            ? () => handlePublish(true)
                            : undefined
                        }
                        onPublishOnly={
                          effectiveTarget.type === 'ebook'
                            ? () => handlePublish(false)
                            : undefined
                        }
                        onSelectLink={(l) => setSelectedLinkId(l.id)}
                        onOpenQr={(l) => {
                          setSelectedLinkId(l.id);
                          setActiveTab('qr');
                        }}
                        onCreateLink={handleCreate}
                        onUpdateLink={updateLink}
                        onRotateLink={handleRotate}
                        onRevokeLink={handleRevoke}
                        onCopyUrl={(u, l) => void handleCopyUrl(u, l)}
                        onOpenPricing={onOpenPricing}
                      />
                    )}

                    {activeTab === 'qr' && (
                      <QrStudioTab
                        target={effectiveTarget}
                        links={links}
                        selectedLink={selectedLink}
                        onSelectLinkId={setSelectedLinkId}
                        onQuickCreate={handleQuickCreate}
                        creating={quickCreating}
                      />
                    )}

                    {activeTab === 'access' && effectiveTarget.type === 'ebook' && (
                      <AccessMembersTab
                        target={effectiveTarget}
                        isEnterprise={isEnterprise}
                        onVisibilityChanged={(nextStatus) => {
                          setLocalStatus(nextStatus);
                          onPublished?.();
                        }}
                        onOpenPricing={onOpenPricing}
                      />
                    )}

                    {activeTab === 'embed' && (
                      <EmbedTab
                        target={effectiveTarget}
                        selectedLink={selectedLink}
                        isEnterprise={isEnterprise}
                        onUpdateLink={updateLink}
                        onQuickCreate={handleQuickCreate}
                        onOpenPricing={onOpenPricing}
                        creating={quickCreating}
                      />
                    )}

                    {activeTab === 'social' && (
                      <DistributionTab
                        target={effectiveTarget}
                        selectedLink={selectedLink}
                        onQuickCreate={handleQuickCreate}
                        creating={quickCreating}
                      />
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Right Live Context Rail */}
              <ShareContextRail
                target={effectiveTarget}
                selectedLink={selectedLink}
                activeLinkCount={links.length}
                onOpenQrTab={() => setActiveTab('qr')}
                onOpenReader={onOpenReader}
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return createPortal(modal, document.body);
};
