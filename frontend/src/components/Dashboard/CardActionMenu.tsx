import React, { useMemo } from 'react';
import {
  CheckSquare,
  Copy,
  Edit3,
  Eye,
  Lock,
  Settings,
  Share2,
  Trash2
} from 'lucide-react';
import type { Flipbook, PlanTier } from '../../types';
import { DropdownMenu, type DropdownMenuItem } from '../ui/Dropdown';

export interface CardActionMenuProps {
  flipbook: Flipbook | null;
  anchorEl?: HTMLElement | null;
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
  anchorEl = null,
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
  const items = useMemo<DropdownMenuItem[]>(() => {
    if (!flipbook) return [];
    const isFreePlan = plan === 'free' && !flipbook.orgId;
    const list: DropdownMenuItem[] = [];

    if (canEdit) {
      list.push(
        {
          id: 'publish-settings',
          label: 'Publish settings',
          icon: <Settings className="w-4 h-4 text-[#0145F2]" />,
          onSelect: () => onPublishSettings(flipbook)
        },
        {
          id: 'editor',
          label: 'Editor',
          icon: <Edit3 className="w-4 h-4 text-[#0145F2]" />,
          onSelect: () => onOpenEditor(flipbook)
        }
      );
    }

    list.push({
      id: 'preview',
      label: 'Preview',
      icon: <Eye className="w-4 h-4 text-[#0145F2]" />,
      onSelect: () => onPreview(flipbook)
    });

    if (!isEnterpriseViewer) {
      list.push(
        {
          id: 'share',
          label: 'Share',
          muted: !canShare,
          icon: canShare ? (
            <Share2 className="w-4 h-4 text-[#0145F2]" />
          ) : (
            <Lock className="w-4 h-4 text-[#64748B]" />
          ),
          badge: isFreePlan ? (
            <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-[#EEF3FF] text-[#0145F2] border border-[#D6E2FF]">
              Upgrade
            </span>
          ) : dailyShareUsageText ? (
            <span className="text-[10px] font-bold text-[#0145F2] bg-[#EEF3FF] px-2 py-0.5 rounded-lg tabular-nums">
              {dailyShareUsageText}
            </span>
          ) : undefined,
          onSelect: () => onShare(flipbook)
        },
        {
          id: 'copy-link',
          label: 'Copy link',
          muted: !canShare,
          icon: canShare ? (
            <Copy className="w-4 h-4 text-[#0145F2]" />
          ) : (
            <Lock className="w-4 h-4 text-[#64748B]" />
          ),
          badge: isFreePlan ? (
            <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-[#EEF3FF] text-[#0145F2] border border-[#D6E2FF]">
              Upgrade
            </span>
          ) : undefined,
          onSelect: () => onCopyLink(flipbook)
        }
      );
    }

    if (canDelete) {
      list.push({
        id: 'delete',
        label: 'Delete',
        danger: true,
        icon: <Trash2 className="w-4 h-4" />,
        onSelect: () => onDelete(flipbook)
      });
    }

    list.push({
      id: 'select',
      label: isSelected ? 'Deselect flipbook' : 'Select',
      divided: true,
      active: isSelected,
      icon: <CheckSquare className={`w-4 h-4 ${isSelected ? 'text-[#0145F2]' : 'text-[#64748B]'}`} />,
      onSelect: () => onToggleSelect(flipbook)
    });

    return list;
  }, [
    canDelete,
    canEdit,
    canShare,
    dailyShareUsageText,
    flipbook,
    isEnterpriseViewer,
    isSelected,
    onCopyLink,
    onDelete,
    onOpenEditor,
    onPreview,
    onPublishSettings,
    onShare,
    onToggleSelect,
    plan
  ]);

  const header = flipbook ? (
    <div>
      <p className="text-xs font-extrabold text-[#0F172A] truncate" title={flipbook.title}>
        {flipbook.title}
      </p>
      <p className="text-[11px] text-[#64748B] tabular-nums mt-0.5">
        {(flipbook.viewsCount ?? flipbook.views ?? 0).toLocaleString()} views · {flipbook.pages.length} pages
      </p>
    </div>
  ) : null;

  return (
    <DropdownMenu
      isOpen={Boolean(flipbook)}
      anchorEl={anchorEl}
      onClose={onClose}
      ariaLabel={flipbook ? `Actions for ${flipbook.title}` : 'Flipbook actions'}
      align="right"
      minMenuWidth={256}
      maxAllowedHeight={420}
      header={header}
      items={items}
    />
  );
};
