import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Lock } from 'lucide-react';
import {
  AnimatedCheckIcon,
  AnimatedEyeIcon,
  AnimatedFolderInputIcon,
  AnimatedLinkIcon,
  AnimatedPenLineIcon,
  AnimatedShareIcon,
  AnimatedSlidersIcon,
  AnimatedSquareCheckIcon,
  AnimatedTrashIcon
} from '../icons/animated';
import { useAnimatedIconRef, type AnimatedIconHandle } from '../icons/types';
import type { Flipbook, PlanTier } from '../../types';
import { cn } from '../../utils/cn';
import { computeDropdownPosition, type DropdownPositionResult } from '../ui/dropdownUtils';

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
  onMoveToFolder?: (fb: Flipbook) => void;
  onOrganize?: (fb: Flipbook) => void;
  onDelete: (fb: Flipbook) => void;
  onToggleSelect: (fb: Flipbook) => void;
}

interface ActionMenuItem {
  id: string;
  label: string;
  renderIcon: (ref: React.RefObject<AnimatedIconHandle>) => React.ReactNode;
  badge?: React.ReactNode;
  lockCue?: boolean;
  tooltip?: string;
  disabledVisual?: boolean;
  ariaDisabled?: boolean;
  danger?: boolean;
  active?: boolean;
  dividedBefore?: boolean;
  keepOpenMs?: number;
  onSelect: () => void;
}

const MenuActionRow: React.FC<{
  item: ActionMenuItem;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onActivate: (item: ActionMenuItem) => void;
}> = ({ item, buttonRef, onActivate }) => {
  const { iconRef, parentHandlers } = useAnimatedIconRef();

  return (
    <button
      ref={buttonRef}
      type="button"
      role="menuitem"
      aria-disabled={item.ariaDisabled ? 'true' : undefined}
      title={item.tooltip}
      onMouseEnter={parentHandlers.onMouseEnter}
      onMouseLeave={parentHandlers.onMouseLeave}
      onFocus={parentHandlers.onFocus}
      onBlur={parentHandlers.onBlur}
      onClick={() => onActivate(item)}
      className={cn(
        'group/item w-full h-9 px-2.5 rounded-md flex items-center justify-between gap-2 text-left text-sm font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-inset',
        item.danger
          ? 'text-[#E11D48] hover:bg-rose-50 focus-visible:bg-rose-50'
          : item.active
            ? 'bg-[#0145F2]/[0.07] text-[#0145F2]'
            : item.disabledVisual
              ? 'text-[#94A3B8] hover:bg-slate-50'
              : 'text-[#475569] hover:bg-[#0145F2]/[0.07] hover:text-[#0F172A] focus-visible:bg-[#0145F2]/[0.07]'
      )}
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <span
          className={cn(
            'shrink-0 transition-colors',
            item.danger
              ? 'text-[#E11D48]'
              : item.active
                ? 'text-[#0145F2]'
                : item.disabledVisual
                  ? 'text-[#94A3B8]'
                  : 'text-[#475569] group-hover/item:text-[#0145F2] group-focus-visible/item:text-[#0145F2]'
          )}
        >
          {item.renderIcon(iconRef)}
        </span>
        <span className="truncate">{item.label}</span>
      </span>
      <span className="flex items-center gap-1.5 shrink-0">
        {item.badge}
        {item.lockCue && <Lock className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} aria-hidden="true" />}
      </span>
    </button>
  );
};

function getStatusBadge(fb: Flipbook): { label: string; dotClass: string } {
  const vis = fb.visibility || (fb.status === 'draft' ? 'private' : 'public');
  if (vis === 'public') return { label: 'Published', dotClass: 'bg-emerald-500' };
  if (vis === 'unlisted') return { label: 'Unlisted', dotClass: 'bg-[#0145F2]' };
  if (vis === 'restricted') return { label: 'Restricted', dotClass: 'bg-amber-500' };
  return { label: 'Draft', dotClass: 'bg-amber-400' };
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
  onMoveToFolder,
  onOrganize,
  onDelete,
  onToggleSelect
}) => {
  const open = Boolean(flipbook);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [coords, setCoords] = useState<DropdownPositionResult | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    setCopiedLink(false);
  }, [flipbook?.id, open]);

  const items = useMemo<ActionMenuItem[]>(() => {
    if (!flipbook) return [];
    const isFreePlan = plan === 'free' && !flipbook.orgId;
    const isLocked = !canShare;
    const lockTooltip = isFreePlan ? 'Upgrade plan to share' : 'Publish flipbook to share';
    const list: ActionMenuItem[] = [];

    // Group 1: Authoring (Editor, Preview, Publish settings)
    if (canEdit) {
      list.push({
        id: 'editor',
        label: 'Editor',
        renderIcon: (ref) => <AnimatedPenLineIcon ref={ref} size={16} strokeWidth={1.75} />,
        onSelect: () => onOpenEditor(flipbook)
      });
    }

    list.push({
      id: 'preview',
      label: 'Preview',
      renderIcon: (ref) => <AnimatedEyeIcon ref={ref} size={16} strokeWidth={1.75} />,
      onSelect: () => onPreview(flipbook)
    });

    if (canEdit) {
      list.push({
        id: 'publish-settings',
        label: 'Publish settings',
        renderIcon: (ref) => <AnimatedSlidersIcon ref={ref} size={16} strokeWidth={1.75} />,
        onSelect: () => onPublishSettings(flipbook)
      });
      if (onMoveToFolder) {
        list.push({
          id: 'move-to-folder',
          label: 'Move to folder',
          renderIcon: (ref) => <AnimatedFolderInputIcon ref={ref} size={16} strokeWidth={1.75} />,
          onSelect: () => onMoveToFolder(flipbook)
        });
      }
      if (onOrganize) {
        list.push({
          id: 'organize',
          label: 'Categories & details',
          renderIcon: (ref) => <AnimatedSlidersIcon ref={ref} size={16} strokeWidth={1.75} />,
          onSelect: () => onOrganize(flipbook)
        });
      }
    }

    // Group 2: Distribution (Share + Copy link)
    if (!isEnterpriseViewer) {
      const shareBadge = isFreePlan ? (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500">
          Upgrade
        </span>
      ) : dailyShareUsageText ? (
        <span
          className={cn(
            'px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums',
            isLocked ? 'bg-slate-100 text-slate-400' : 'bg-[#0145F2]/10 text-[#0145F2]'
          )}
        >
          {dailyShareUsageText}
        </span>
      ) : undefined;

      list.push(
        {
          id: 'share',
          label: 'Share',
          dividedBefore: true,
          disabledVisual: isLocked,
          ariaDisabled: isLocked && !isFreePlan,
          lockCue: isLocked,
          tooltip: isLocked ? lockTooltip : undefined,
          renderIcon: (ref) => <AnimatedShareIcon ref={ref} size={16} strokeWidth={1.75} />,
          badge: shareBadge,
          onSelect: () => onShare(flipbook)
        },
        {
          id: 'copy-link',
          label: copiedLink ? 'Copied link' : 'Copy link',
          disabledVisual: isLocked,
          ariaDisabled: isLocked && !isFreePlan,
          lockCue: isLocked,
          active: copiedLink,
          keepOpenMs: isLocked ? 0 : 650,
          tooltip: isLocked ? lockTooltip : undefined,
          renderIcon: (ref) =>
            copiedLink ? (
              <AnimatedCheckIcon ref={ref} size={16} strokeWidth={1.75} active />
            ) : (
              <AnimatedLinkIcon ref={ref} size={16} strokeWidth={1.75} />
            ),
          onSelect: () => {
            if (!isLocked) setCopiedLink(true);
            onCopyLink(flipbook);
          }
        }
      );
    }

    // Group 3: Selection (+ Delete if permitted)
    list.push({
      id: 'select',
      label: isSelected ? 'Deselect' : 'Select',
      dividedBefore: true,
      active: isSelected,
      renderIcon: (ref) => <AnimatedSquareCheckIcon ref={ref} size={16} strokeWidth={1.75} active={isSelected} />,
      onSelect: () => onToggleSelect(flipbook)
    });

    if (canDelete) {
      list.push({
        id: 'delete',
        label: 'Delete',
        danger: true,
        renderIcon: (ref) => <AnimatedTrashIcon ref={ref} size={16} strokeWidth={1.75} />,
        onSelect: () => onDelete(flipbook)
      });
    }

    return list;
  }, [
    canDelete,
    canEdit,
    canShare,
    copiedLink,
    dailyShareUsageText,
    flipbook,
    isEnterpriseViewer,
    isSelected,
    onCopyLink,
    onDelete,
    onMoveToFolder,
    onOpenEditor,
    onPreview,
    onPublishSettings,
    onShare,
    onToggleSelect,
    plan
  ]);

  const updatePosition = useCallback(() => {
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const estimatedHeight = items.length * 36 + 74;
    setCoords(
      computeDropdownPosition(
        {
          top: rect.top,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height
        },
        { width: window.innerWidth, height: window.innerHeight },
        {
          estimatedHeight,
          minWidth: 240,
          align: 'right',
          gap: 6,
          maxAllowedHeight: 420
        }
      )
    );
  }, [anchorEl, items.length]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      setFocusedIndex(-1);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (anchorEl?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      onClose();
    };
    const handleViewportChange = () => updatePosition();
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [anchorEl, onClose, open, updatePosition]);

  useEffect(() => {
    if (open && focusedIndex >= 0) {
      itemRefs.current[focusedIndex]?.focus();
    }
  }, [focusedIndex, open]);

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (items.length === 0) return;
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        onClose();
        anchorEl?.focus();
        break;
      case 'ArrowDown':
        event.preventDefault();
        setFocusedIndex((prev) => (prev + 1) % items.length);
        break;
      case 'ArrowUp':
        event.preventDefault();
        setFocusedIndex((prev) => (prev <= 0 ? items.length - 1 : prev - 1));
        break;
      case 'Home':
        event.preventDefault();
        setFocusedIndex(0);
        break;
      case 'End':
        event.preventDefault();
        setFocusedIndex(items.length - 1);
        break;
      default:
        break;
    }
  };

  if (typeof document === 'undefined') return null;

  const statusMeta = flipbook ? getStatusBadge(flipbook) : null;

  const panel = (
    <AnimatePresence>
      {open && flipbook && coords && (
        <motion.div
          ref={menuRef}
          role="menu"
          aria-label={`Actions for ${flipbook.title}`}
          onKeyDown={handleMenuKeyDown}
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={{ duration: 0.12, ease: [0.16, 1, 0.3, 1] }}
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: 240,
            maxHeight: coords.maxHeight,
            zIndex: 90
          }}
          className={cn(
            'w-60 overflow-y-auto rounded-lg border border-[#E2E8F0] bg-[#FFFFFF]',
            'shadow-[0_10px_25px_-5px_rgba(15,23,42,0.08),0_4px_10px_-4px_rgba(15,23,42,0.04)]',
            coords.placement === 'top' ? 'origin-bottom-right' : 'origin-top-right'
          )}
        >
          <div className="px-2.5 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0]">
            <p className="text-xs font-semibold text-slate-900 truncate" title={flipbook.title}>
              {flipbook.title}
            </p>
            <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="tabular-nums truncate">
                {(flipbook.viewsCount ?? flipbook.views ?? 0).toLocaleString()} views · {flipbook.pages.length} pages
              </span>
              {statusMeta && (
                <span className="inline-flex items-center gap-1 shrink-0 font-medium text-slate-600">
                  <span className={cn('w-1.5 h-1.5 rounded-full', statusMeta.dotClass)} />
                  <span>{statusMeta.label}</span>
                </span>
              )}
            </div>
          </div>

          <div className="p-1.5">
            {items.map((item, idx) => (
              <React.Fragment key={item.id}>
                {item.dividedBefore && <div className="my-1 border-t border-slate-100" role="separator" />}
                <MenuActionRow
                  item={item}
                  buttonRef={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  onActivate={(activated) => {
                    activated.onSelect();
                    if (activated.keepOpenMs) {
                      window.setTimeout(() => onClose(), activated.keepOpenMs);
                    } else {
                      onClose();
                    }
                  }}
                />
              </React.Fragment>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return createPortal(panel, document.body);
};

export const FlipbookActionMenu = CardActionMenu;
