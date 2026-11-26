import React, { useEffect } from 'react';
import {
  CheckSquare,
  Copy,
  Edit3,
  Eye,
  Lock,
  Settings,
  Share2,
  Trash2,
  X
} from 'lucide-react';
import type { Flipbook, PlanTier } from '../../types';

export interface CardActionMenuProps {
  flipbook: Flipbook | null;
  canEdit: boolean;
  canDelete: boolean;
  canShare: boolean;
  isEnterpriseViewer: boolean;
  plan: PlanTier;
  dailyShareUsageText?: string | null;
  isSelected: boolean;
  onClose: () => void;
  onPublishSettings: (fb: Flipbook) => void;
  onOpenEditor: (fb: Flipbook) => void;
  onPreview: (fb: Flipbook) => void;
  onShare: (fb: Flipbook) => void;
  onCopyLink: (fb: Flipbook) => void;
  onDelete: (fb: Flipbook) => void;
  onToggleSelect: (fb: Flipbook) => void;
}

export const CardActionMenu: React.FC<CardActionMenuProps> = ({
  flipbook,
  canEdit,
  canDelete,
  canShare,
  isEnterpriseViewer,
  plan,
  dailyShareUsageText,
  isSelected,
  onClose,
  onPublishSettings,
  onOpenEditor,
  onPreview,
  onShare,
  onCopyLink,
  onDelete,
  onToggleSelect
}) => {
  useEffect(() => {
    if (!flipbook) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flipbook, onClose]);

  if (!flipbook) return null;

  const isFreePlan = plan === 'free' && !flipbook.orgId;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Actions for ${flipbook.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1128]/30 backdrop-blur-xs p-4"
    >
      <div className="fixed inset-0" onClick={onClose} />
      <div className="relative z-10 w-full max-w-sm bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg shadow-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DCE3EC] flex items-center justify-between bg-[#EDF1F5]/70">
          <div className="min-w-0 pr-3">
            <h3 className="text-sm font-extrabold text-[#0A1128] truncate" title={flipbook.title}>
              {flipbook.title}
            </h3>
            <p className="text-[11px] text-[#5A657D] mt-0.5">
              {(flipbook.viewsCount ?? flipbook.views ?? 0).toLocaleString()} views · {flipbook.pages.length} pages
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick actions"
            className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#FFFFFF] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 space-y-1.5">
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onPublishSettings(flipbook);
              }}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-lg text-left text-xs font-bold text-[#0A1128] hover:bg-[#E0E8FF] hover:text-[#0145F2] transition flex items-center gap-3"
            >
              <Settings className="w-4 h-4 text-[#0145F2] shrink-0" />
              <span>Publish settings</span>
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenEditor(flipbook);
              }}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-lg text-left text-xs font-bold text-[#0A1128] hover:bg-[#E0E8FF] hover:text-[#0145F2] transition flex items-center gap-3"
            >
              <Edit3 className="w-4 h-4 text-[#0145F2] shrink-0" />
              <span>Editor</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onPreview(flipbook);
            }}
            className="w-full min-h-[42px] px-3.5 py-2 rounded-lg text-left text-xs font-bold text-[#0A1128] hover:bg-[#E0E8FF] hover:text-[#0145F2] transition flex items-center gap-3"
          >
            <Eye className="w-4 h-4 text-[#0145F2] shrink-0" />
            <span>Preview</span>
          </button>

          {!isEnterpriseViewer && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onShare(flipbook);
              }}
              className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg text-left text-xs font-bold transition flex items-center justify-between gap-2 ${
                canShare
                  ? 'text-[#0A1128] hover:bg-[#E0E8FF] hover:text-[#0145F2]'
                  : 'text-[#5A657D] bg-[#EDF1F5]/70 hover:bg-[#EDF1F5]'
              }`}
            >
              <span className="flex items-center gap-3">
                {canShare ? (
                  <Share2 className="w-4 h-4 text-[#0145F2] shrink-0" />
                ) : (
                  <Lock className="w-4 h-4 text-[#5A657D] shrink-0" />
                )}
                <span>Share</span>
              </span>
              {isFreePlan ? (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-[#E0E8FF] text-[#0145F2]">
                  Upgrade
                </span>
              ) : dailyShareUsageText ? (
                <span className="text-[10px] font-bold text-[#0145F2] bg-[#E0E8FF] px-2 py-0.5 rounded-lg">
                  {dailyShareUsageText}
                </span>
              ) : null}
            </button>
          )}

          {!isEnterpriseViewer && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onCopyLink(flipbook);
              }}
              className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg text-left text-xs font-bold transition flex items-center justify-between gap-2 ${
                canShare
                  ? 'text-[#0A1128] hover:bg-[#E0E8FF] hover:text-[#0145F2]'
                  : 'text-[#5A657D] bg-[#EDF1F5]/70 hover:bg-[#EDF1F5]'
              }`}
            >
              <span className="flex items-center gap-3">
                {canShare ? (
                  <Copy className="w-4 h-4 text-[#0145F2] shrink-0" />
                ) : (
                  <Lock className="w-4 h-4 text-[#5A657D] shrink-0" />
                )}
                <span>Copy link</span>
              </span>
              {isFreePlan && (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-[#E0E8FF] text-[#0145F2]">
                  Upgrade
                </span>
              )}
            </button>
          )}

          {canDelete && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onDelete(flipbook);
              }}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-lg text-left text-xs font-bold text-[#DC2626] hover:bg-[#FEF2F2] transition flex items-center gap-3"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>Delete</span>
            </button>
          )}

          <div className="pt-1 mt-1 border-t border-[#DCE3EC]">
            <button
              type="button"
              onClick={() => {
                onToggleSelect(flipbook);
                onClose();
              }}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-lg text-left text-xs font-bold text-[#0A1128] hover:bg-[#EDF1F5] transition flex items-center gap-3"
            >
              <CheckSquare className={`w-4 h-4 shrink-0 ${isSelected ? 'text-[#0145F2]' : 'text-[#5A657D]'}`} />
              <span>{isSelected ? 'Deselect flipbook' : 'Select'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
