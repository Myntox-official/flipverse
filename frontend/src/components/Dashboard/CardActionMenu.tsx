import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Lock } from 'lucide-react';
import {
  AnimatedBookOpenIcon,
  AnimatedCheckIcon,
  AnimatedEyeIcon,
  AnimatedFolderInputIcon,
  AnimatedLinkIcon,
  AnimatedPenLineIcon,
  AnimatedShareIcon,
  AnimatedSlidersIcon,
  AnimatedSquareCheckIcon,
  AnimatedTagIcon,
  AnimatedTrashIcon
} from '../icons/animated';
import { useAnimatedIcon } from '../icons/motion-icon-kit';
import { prefetchFlipbook } from '../../hooks/usePrefetchFlipbook';
import type { Flipbook, PlanTier } from '../../types';
import { cn } from '../../utils/cn';

const MENU_WIDTH = 272;
const VIEWPORT_MARGIN = 12;
const TRIGGER_GAP = 8;

export interface CardActionMenuProps {
  flipbook: Flipbook | null;
  anchorEl?: HTMLElement | null;
  canEdit: boolean;
  canDelete: boolean;
  canShare: boolean;
  isEnterpriseViewer: boolean;
  plan: PlanTier;
  dailyShareUsageText?: string | null;
  folderName?: string | null;
  isSelected: boolean;
  onClose: () => void;
  onPublishSettings: (fb: Flipbook) => void;
  onOpenEditor: (fb: Flipbook) => void;
  onOpenReader?: (fb: Flipbook) => void;
  onPreview: (fb: Flipbook) => void;
  onShare: (fb: Flipbook) => void;
  onCopyLink: (fb: Flipbook) => void;
  onMoveToFolder?: (fb: Flipbook) => void;
  onOrganize?: (fb: Flipbook) => void;
  onDelete: (fb: Flipbook) => void;
  onToggleSelect: (fb: Flipbook) => void;
}

interface MenuCoords {
  top: number;
  left: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

function computeCommandPopoverCoords(
  triggerRect: DOMRect,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number
): MenuCoords {
  const left = Math.max(
    VIEWPORT_MARGIN,
    Math.min(triggerRect.right - MENU_WIDTH, viewportWidth - MENU_WIDTH - VIEWPORT_MARGIN)
  );
  const spaceBelow = viewportHeight - triggerRect.bottom - TRIGGER_GAP - VIEWPORT_MARGIN;
  const spaceAbove = triggerRect.top - TRIGGER_GAP - VIEWPORT_MARGIN;
  const shouldFlipTop = spaceBelow < menuHeight && spaceAbove > spaceBelow;

  if (shouldFlipTop) {
    const maxHeight = Math.max(160, spaceAbove);
    const renderedHeight = Math.min(menuHeight, maxHeight);
    return {
      top: Math.max(VIEWPORT_MARGIN, triggerRect.top - TRIGGER_GAP - renderedHeight),
      left,
      maxHeight,
      placement: 'top'
    };
  }

  return {
    top: triggerRect.bottom + TRIGGER_GAP,
    left,
    maxHeight: Math.max(160, spaceBelow),
    placement: 'bottom'
  };
}

function getStatusPill(fb: Flipbook): { label: string; pillClass: string; dotClass: string } {
  const vis = fb.visibility || (fb.status === 'draft' ? 'private' : 'public');
  if (vis === 'public') {
    return {
      label: 'Published',
      pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
      dotClass: 'bg-emerald-500'
    };
  }
  if (vis === 'unlisted') {
    return {
      label: 'Unlisted',
      pillClass: 'bg-[#0145F2]/[0.08] text-[#0145F2] border-[#0145F2]/20',
      dotClass: 'bg-[#0145F2]'
    };
  }
  if (vis === 'restricted') {
    return {
      label: 'Restricted',
      pillClass: 'bg-amber-50 text-amber-700 border-amber-200/70',
      dotClass: 'bg-amber-500'
    };
  }
  return {
    label: 'Draft',
    pillClass: 'bg-amber-50 text-amber-700 border-amber-200/70',
    dotClass: 'bg-amber-500'
  };
}

interface DockTileProps {
  label: string;
  tooltip?: string;
  locked?: boolean;
  active?: boolean;
  ariaDisabled?: boolean;
  reducedMotion: boolean;
  buttonRef: (el: HTMLButtonElement | null) => void;
  renderIcon: (ref: React.RefObject<any>) => React.ReactNode;
  onClick: () => void;
}

const DockTile: React.FC<DockTileProps> = ({
  label,
  tooltip,
  locked = false,
  active = false,
  ariaDisabled = false,
  reducedMotion,
  buttonRef,
  renderIcon,
  onClick
}) => {
  const { iconRef, bindParent } = useAnimatedIcon();

  return (
    <motion.button
      ref={buttonRef}
      type="button"
      role="menuitem"
      aria-disabled={ariaDisabled ? 'true' : undefined}
      title={tooltip}
      whileHover={reducedMotion || locked ? undefined : { y: -1.5 }}
      whileTap={reducedMotion ? undefined : { scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 420, damping: 26 }}
      onMouseEnter={bindParent.onMouseEnter}
      onMouseLeave={bindParent.onMouseLeave}
      onFocus={bindParent.onFocus}
      onBlur={bindParent.onBlur}
      onClick={onClick}
      className={cn(
        'relative rounded-lg border py-2.5 px-1.5 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
        active
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
          : locked
            ? 'border-slate-200/70 bg-slate-50/70 text-[#94A3B8] hover:bg-slate-100/70'
            : 'border-slate-200/80 bg-[#F8FAFC]/70 text-[#475569] hover:border-[#0145F2]/30 hover:bg-[#0145F2]/[0.06] hover:text-[#0145F2]'
      )}
    >
      {locked && (
        <span
          className="absolute top-1.5 right-1.5 inline-flex items-center justify-center text-[#94A3B8]"
          aria-hidden="true"
        >
          <Lock className="w-2.5 h-2.5" strokeWidth={2} />
        </span>
      )}
      <span className="shrink-0">{renderIcon(iconRef)}</span>
      <span className="truncate max-w-full leading-none">{label}</span>
    </motion.button>
  );
};

interface SecondaryRowProps {
  id: string;
  label: string;
  badge?: React.ReactNode;
  lockCue?: boolean;
  tooltip?: string;
  disabledVisual?: boolean;
  ariaDisabled?: boolean;
  hovered: boolean;
  reducedMotion: boolean;
  onHoverChange: (id: string | null) => void;
  buttonRef: (el: HTMLButtonElement | null) => void;
  renderIcon: (ref: React.RefObject<any>) => React.ReactNode;
  onClick: () => void;
}

const SecondaryRow: React.FC<SecondaryRowProps> = ({
  id,
  label,
  badge,
  lockCue = false,
  tooltip,
  disabledVisual = false,
  ariaDisabled = false,
  hovered,
  reducedMotion,
  onHoverChange,
  buttonRef,
  renderIcon,
  onClick
}) => {
  const { iconRef, bindParent } = useAnimatedIcon();

  return (
    <button
      ref={buttonRef}
      type="button"
      role="menuitem"
      aria-disabled={ariaDisabled ? 'true' : undefined}
      title={tooltip}
      onMouseEnter={() => {
        onHoverChange(id);
        bindParent.onMouseEnter();
      }}
      onMouseLeave={() => {
        onHoverChange(null);
        bindParent.onMouseLeave();
      }}
      onFocus={() => {
        onHoverChange(id);
        bindParent.onFocus();
      }}
      onBlur={() => {
        onHoverChange(null);
        bindParent.onBlur();
      }}
      onClick={onClick}
      className={cn(
        'relative z-10 w-full h-9 px-2.5 rounded-md flex items-center justify-between gap-2 text-left text-[13px] font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-inset',
        disabledVisual
          ? 'text-[#94A3B8]'
          : hovered
            ? 'text-[#0F172A]'
            : 'text-[#475569]'
      )}
    >
      {hovered && (
        <motion.span
          layoutId={reducedMotion ? undefined : 'flipbook-menu-hover-pill'}
          transition={
            reducedMotion
              ? { duration: 0.08 }
              : { type: 'spring', stiffness: 460, damping: 32 }
          }
          className={cn(
            'absolute inset-0 -z-10 rounded-md',
            disabledVisual ? 'bg-slate-100/70' : 'bg-[#0145F2]/[0.07]'
          )}
          aria-hidden="true"
        />
      )}
      <span className="flex items-center gap-2.5 min-w-0">
        <span
          className={cn(
            'shrink-0 transition-colors',
            disabledVisual
              ? 'text-[#94A3B8]'
              : hovered
                ? 'text-[#0145F2]'
                : 'text-[#475569]'
          )}
        >
          {renderIcon(iconRef)}
        </span>
        <span className="truncate">{label}</span>
      </span>
      <span className="flex items-center gap-1.5 shrink-0">
        {badge}
        {lockCue && <Lock className="w-3.5 h-3.5 text-[#94A3B8]" strokeWidth={1.75} aria-hidden="true" />}
      </span>
    </button>
  );
};

interface FooterButtonProps {
  label: string;
  danger?: boolean;
  active?: boolean;
  buttonRef: (el: HTMLButtonElement | null) => void;
  renderIcon: (ref: React.RefObject<any>) => React.ReactNode;
  onClick: () => void;
}

const FooterButton: React.FC<FooterButtonProps> = ({
  label,
  danger = false,
  active = false,
  buttonRef,
  renderIcon,
  onClick
}) => {
  const { iconRef, bindParent } = useAnimatedIcon();

  return (
    <button
      ref={buttonRef}
      type="button"
      role="menuitem"
      onMouseEnter={bindParent.onMouseEnter}
      onMouseLeave={bindParent.onMouseLeave}
      onFocus={bindParent.onFocus}
      onBlur={bindParent.onBlur}
      onClick={onClick}
      className={cn(
        'h-8 px-2.5 rounded-md flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-inset',
        danger
          ? 'text-[#E11D48] hover:bg-rose-50 hover:text-rose-700 focus-visible:bg-rose-50'
          : active
            ? 'bg-[#0145F2]/[0.08] text-[#0145F2]'
            : 'text-[#475569] hover:bg-[#0145F2]/[0.07] hover:text-[#0145F2]'
      )}
    >
      <span className="shrink-0">{renderIcon(iconRef)}</span>
      <span>{label}</span>
    </button>
  );
};

export const CardActionMenu: React.FC<CardActionMenuProps> = ({
  flipbook,
  anchorEl = null,
  canEdit,
  canDelete,
  canShare,
  isEnterpriseViewer,
  plan,
  dailyShareUsageText,
  folderName,
  isSelected,
  onClose,
  onPublishSettings,
  onOpenEditor,
  onOpenReader,
  onPreview,
  onShare,
  onCopyLink,
  onMoveToFolder,
  onOrganize,
  onDelete,
  onToggleSelect
}) => {
  const open = Boolean(flipbook);
  const prefersReduced = Boolean(useReducedMotion());
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const copyTimerRef = useRef<number | null>(null);

  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    setCopiedLink(false);
    setHoveredRowId(null);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [flipbook?.id, open]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isFreePlan = Boolean(flipbook && plan === 'free' && !flipbook.orgId);
  const isDraft = Boolean(
    flipbook && (flipbook.visibility === 'private' || (!flipbook.visibility && flipbook.status === 'draft'))
  );
  const copyLocked = !canShare || isEnterpriseViewer;
  const copyTooltip = isEnterpriseViewer
    ? 'Viewer role cannot copy share links'
    : isFreePlan
      ? 'Upgrade to share'
      : !canShare
        ? 'Publish first to copy link'
        : 'Copy share link';

  const shareLocked = !canShare;
  const shareTooltip = isEnterpriseViewer
    ? 'Viewer role cannot share'
    : isFreePlan
      ? 'Upgrade to share'
      : !canShare
        ? 'Publish first to share'
        : undefined;

  const estimatedMenuHeight = useMemo(() => {
    const organizeCount = canEdit ? 1 + (onMoveToFolder ? 1 : 0) + (onOrganize ? 1 : 0) : 0;
    const distributeCount = isEnterpriseViewer ? 0 : 1;
    const dividerHeight = organizeCount > 0 && distributeCount > 0 ? 9 : 0;
    return 56 + 76 + 12 + (organizeCount + distributeCount) * 36 + dividerHeight + 45;
  }, [canEdit, isEnterpriseViewer, onMoveToFolder, onOrganize]);

  const updatePosition = useCallback(() => {
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const measuredHeight = menuRef.current?.offsetHeight || estimatedMenuHeight;
    setCoords(computeCommandPopoverCoords(rect, measuredHeight, window.innerWidth, window.innerHeight));
  }, [anchorEl, estimatedMenuHeight]);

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
    const handleViewportDismiss = () => onClose();
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleViewportDismiss);
    window.addEventListener('scroll', handleViewportDismiss, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleViewportDismiss);
      window.removeEventListener('scroll', handleViewportDismiss, true);
    };
  }, [anchorEl, onClose, open]);

  const orderedFocusCount = useMemo(() => {
    let count = 3; // Zone B always has 3 dock tiles
    if (canEdit) {
      count += 1; // Publish settings
      if (onMoveToFolder) count += 1;
      if (onOrganize) count += 1;
    }
    if (!isEnterpriseViewer) count += 1; // Share & permissions
    count += 1; // Select
    if (canDelete) count += 1; // Delete
    return count;
  }, [canDelete, canEdit, isEnterpriseViewer, onMoveToFolder, onOrganize]);

  useEffect(() => {
    if (open && focusedIndex >= 0) {
      itemRefs.current[focusedIndex]?.focus();
    }
  }, [focusedIndex, open]);

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (orderedFocusCount === 0) return;
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        onClose();
        anchorEl?.focus();
        break;
      case 'ArrowDown':
        event.preventDefault();
        setFocusedIndex((prev) => (prev + 1) % orderedFocusCount);
        break;
      case 'ArrowUp':
        event.preventDefault();
        setFocusedIndex((prev) => (prev <= 0 ? orderedFocusCount - 1 : prev - 1));
        break;
      case 'ArrowRight':
        event.preventDefault();
        setFocusedIndex((prev) => {
          if (prev < 0) return 0;
          if (prev < 2) return prev + 1;
          if (canDelete && prev === orderedFocusCount - 2) return orderedFocusCount - 1;
          return prev;
        });
        break;
      case 'ArrowLeft':
        event.preventDefault();
        setFocusedIndex((prev) => {
          if (prev < 0) return 0;
          if (prev > 0 && prev <= 2) return prev - 1;
          if (canDelete && prev === orderedFocusCount - 1) return orderedFocusCount - 2;
          return prev;
        });
        break;
      case 'Home':
        event.preventDefault();
        setFocusedIndex(0);
        break;
      case 'End':
        event.preventDefault();
        setFocusedIndex(orderedFocusCount - 1);
        break;
      default:
        break;
    }
  };

  const statusMeta = flipbook ? getStatusPill(flipbook) : null;

  const shareBadge = useMemo(() => {
    if (!flipbook || isEnterpriseViewer) return undefined;
    if (isFreePlan) {
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500">
          Upgrade
        </span>
      );
    }
    if (isDraft || !canShare) {
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500">
          Publish first
        </span>
      );
    }
    if (plan === 'enterprise') {
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700">
          Unlimited
        </span>
      );
    }
    if (dailyShareUsageText) {
      const atLimit = dailyShareUsageText.startsWith('200/200');
      return (
        <span
          className={cn(
            'px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums',
            atLimit ? 'bg-rose-50 text-rose-700' : 'bg-[#0145F2]/10 text-[#0145F2]'
          )}
        >
          {dailyShareUsageText}
        </span>
      );
    }
    return undefined;
  }, [canShare, dailyShareUsageText, flipbook, isDraft, isEnterpriseViewer, isFreePlan, plan]);

  useEffect(() => {
    if (open && flipbook) {
      void prefetchFlipbook(flipbook, 'all');
    }
  }, [open, flipbook]);

  if (typeof document === 'undefined') return null;

  let refCursor = 0;
  const nextRef = () => {
    const idx = refCursor++;
    return (el: HTMLButtonElement | null) => {
      itemRefs.current[idx] = el;
    };
  };

  const panel = (
    <AnimatePresence>
      {open && flipbook && coords && (
        <motion.div
          ref={menuRef}
          role="menu"
          aria-label={`Actions for ${flipbook.title}`}
          onKeyDown={handleMenuKeyDown}
          initial={
            prefersReduced
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.94, y: coords.placement === 'bottom' ? -6 : 6 }
          }
          animate={prefersReduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
          exit={
            prefersReduced
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.96, y: coords.placement === 'bottom' ? -4 : 4 }
          }
          transition={
            prefersReduced
              ? { duration: 0.1 }
              : { type: 'spring', stiffness: 420, damping: 28, mass: 0.7 }
          }
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: MENU_WIDTH,
            maxHeight: coords.maxHeight
          }}
          className={cn(
            'z-50 overflow-y-auto rounded-lg border border-[#E2E8F0] bg-[#FFFFFF]',
            'shadow-[0_12px_32px_-6px_rgba(15,23,42,0.12),0_4px_12px_-4px_rgba(15,23,42,0.06)]',
            coords.placement === 'top' ? 'origin-bottom-right' : 'origin-top-right'
          )}
        >
          {/* Zone A: Compact Identity & Status Header */}
          <div className="bg-[#F8FAFC] px-3 py-2.5 border-b border-slate-100">
            <p className="text-xs font-semibold text-slate-900 truncate" title={flipbook.title}>
              {flipbook.title}
            </p>
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
              <span className="truncate">
                {(flipbook.viewsCount ?? flipbook.views ?? 0).toLocaleString()} views · {flipbook.pages.length} pages
              </span>
              {statusMeta && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-semibold shrink-0',
                    statusMeta.pillClass
                  )}
                >
                  <span className={cn('w-1.5 h-1.5 rounded-full', statusMeta.dotClass)} />
                  <span>{statusMeta.label}</span>
                </span>
              )}
            </div>
          </div>

          {/* Zone B: Signature 3-Tile Quick Actions Dock */}
          <div className="p-2 grid grid-cols-3 gap-1.5 border-b border-slate-100">
            {canEdit ? (
              <DockTile
                label="Edit"
                tooltip="Open in Studio Editor"
                reducedMotion={prefersReduced}
                buttonRef={nextRef()}
                renderIcon={(ref) => <AnimatedPenLineIcon ref={ref} size={16} strokeWidth={1.75} />}
                onClick={() => {
                  onOpenEditor(flipbook);
                  onClose();
                }}
              />
            ) : (
              <DockTile
                label="Open Reader"
                tooltip="Open in full reader"
                reducedMotion={prefersReduced}
                buttonRef={nextRef()}
                renderIcon={(ref) => <AnimatedBookOpenIcon ref={ref} size={16} strokeWidth={1.75} />}
                onClick={() => {
                  (onOpenReader ?? onPreview)(flipbook);
                  onClose();
                }}
              />
            )}

            <DockTile
              label="Preview"
              tooltip="Quick preview lightbox"
              reducedMotion={prefersReduced}
              buttonRef={nextRef()}
              renderIcon={(ref) => <AnimatedEyeIcon ref={ref} size={16} strokeWidth={1.75} />}
              onClick={() => {
                onPreview(flipbook);
                onClose();
              }}
            />

            <DockTile
              label={copiedLink ? 'Copied!' : 'Copy Link'}
              tooltip={copyTooltip}
              locked={copyLocked}
              active={copiedLink}
              ariaDisabled={copyLocked && !isFreePlan}
              reducedMotion={prefersReduced}
              buttonRef={nextRef()}
              renderIcon={(ref) =>
                copiedLink ? (
                  <AnimatedCheckIcon ref={ref} size={16} strokeWidth={1.75} active />
                ) : (
                  <AnimatedLinkIcon ref={ref} size={16} strokeWidth={1.75} />
                )
              }
              onClick={() => {
                if (copyLocked) {
                  if (!isEnterpriseViewer) onShare(flipbook);
                  onClose();
                  return;
                }
                setCopiedLink(true);
                onCopyLink(flipbook);
                copyTimerRef.current = window.setTimeout(() => {
                  onClose();
                }, 1600);
              }}
            />
          </div>

          {/* Zone C: Compact Secondary Actions List with Sliding Hover Pill */}
          {(canEdit || !isEnterpriseViewer) && (
            <div className="p-1.5 relative">
              {canEdit && onMoveToFolder && (
                <SecondaryRow
                  id="move-to-folder"
                  label="Move to folder"
                  hovered={hoveredRowId === 'move-to-folder'}
                  reducedMotion={prefersReduced}
                  onHoverChange={setHoveredRowId}
                  buttonRef={nextRef()}
                  badge={
                    <span className="max-w-[82px] truncate px-1.5 py-0.5 rounded bg-slate-100/90 text-[11px] font-medium text-slate-400">
                      {folderName || 'Unfiled'}
                    </span>
                  }
                  renderIcon={(ref) => <AnimatedFolderInputIcon ref={ref} size={16} strokeWidth={1.75} />}
                  onClick={() => {
                    onMoveToFolder(flipbook);
                    onClose();
                  }}
                />
              )}

              {canEdit && onOrganize && (
                <SecondaryRow
                  id="organize"
                  label="Categories & details"
                  hovered={hoveredRowId === 'organize'}
                  reducedMotion={prefersReduced}
                  onHoverChange={setHoveredRowId}
                  buttonRef={nextRef()}
                  renderIcon={(ref) => <AnimatedTagIcon ref={ref} size={16} strokeWidth={1.75} />}
                  onClick={() => {
                    onOrganize(flipbook);
                    onClose();
                  }}
                />
              )}

              {canEdit && (
                <SecondaryRow
                  id="publish-settings"
                  label="Publish settings"
                  hovered={hoveredRowId === 'publish-settings'}
                  reducedMotion={prefersReduced}
                  onHoverChange={setHoveredRowId}
                  buttonRef={nextRef()}
                  renderIcon={(ref) => <AnimatedSlidersIcon ref={ref} size={16} strokeWidth={1.75} />}
                  onClick={() => {
                    onPublishSettings(flipbook);
                    onClose();
                  }}
                />
              )}

              {canEdit && !isEnterpriseViewer && (
                <div className="my-1 border-t border-slate-100" role="separator" />
              )}

              {!isEnterpriseViewer && (
                <SecondaryRow
                  id="share"
                  label="Share & permissions"
                  hovered={hoveredRowId === 'share'}
                  reducedMotion={prefersReduced}
                  onHoverChange={setHoveredRowId}
                  buttonRef={nextRef()}
                  disabledVisual={shareLocked}
                  ariaDisabled={shareLocked && !isFreePlan}
                  lockCue={shareLocked && isFreePlan}
                  tooltip={shareTooltip}
                  badge={shareBadge}
                  renderIcon={(ref) => <AnimatedShareIcon ref={ref} size={16} strokeWidth={1.75} />}
                  onClick={() => {
                    onShare(flipbook);
                    onClose();
                  }}
                />
              )}
            </div>
          )}

          {/* Zone D: Split Utility & Danger Footer */}
          <div
            className={cn(
              'bg-[#F8FAFC]/80 border-t border-slate-100 p-1.5 grid gap-1.5',
              canDelete ? 'grid-cols-2' : 'grid-cols-1'
            )}
          >
            <FooterButton
              label={isSelected ? 'Deselect' : 'Select'}
              active={isSelected}
              buttonRef={nextRef()}
              renderIcon={(ref) => (
                <AnimatedSquareCheckIcon ref={ref} size={15} strokeWidth={1.75} active={isSelected} />
              )}
              onClick={() => {
                onToggleSelect(flipbook);
                onClose();
              }}
            />

            {canDelete && (
              <FooterButton
                label="Delete"
                danger
                buttonRef={nextRef()}
                renderIcon={(ref) => <AnimatedTrashIcon ref={ref} size={15} strokeWidth={1.75} />}
                onClick={() => {
                  onDelete(flipbook);
                  onClose();
                }}
              />
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return createPortal(panel, document.body);
};

export const FlipbookActionMenu = CardActionMenu;
