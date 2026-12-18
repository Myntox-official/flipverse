import React, { forwardRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Grid3X3, LayoutGrid, List, Lock, type LucideIcon } from 'lucide-react';
import {
  ICON_SMOOTH,
  ICON_SPRING,
  useAnimatedIcon,
  useIconControls,
  type AnimatedIconHandle,
  type AnimatedIconProps
} from './motion-icon-kit';

/* 1. Publish Settings — Smooth Damped Gear Rotation */
export const AnimatedSettingsIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <motion.g
          animate={controls}
          initial="normal"
          style={{ originX: '12px', originY: '12px' }}
          variants={{
            normal: { rotate: 0 },
            animate: { rotate: 60, transition: ICON_SPRING }
          }}
        >
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
          <circle cx="12" cy="12" r="3" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedSettingsIcon.displayName = 'AnimatedSettingsIcon';

/* 2. Editor — Pen Nib Writing Glide */
export const AnimatedEditIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path d="M12 20h9" />
        <motion.path
          d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"
          animate={controls}
          initial="normal"
          style={{ originX: '6px', originY: '18px' }}
          variants={{
            normal: { rotate: 0, x: 0, y: 0 },
            animate: {
              rotate: [-4, 4, -2, 0],
              x: [0, 1.2, 0],
              y: [0, -1, 0],
              transition: { duration: 0.38, ease: [0.22, 1, 0.36, 1] }
            }
          }}
        />
      </svg>
    );
  }
);
AnimatedEditIcon.displayName = 'AnimatedEditIcon';

/* 3. Preview — Subtle Eye Focus & Blink */
export const AnimatedEyeIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <motion.path
          d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"
          animate={controls}
          initial="normal"
          style={{ originX: '12px', originY: '12px' }}
          variants={{
            normal: { scaleY: 1 },
            animate: {
              scaleY: [1, 0.2, 1],
              transition: { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
            }
          }}
        />
        <motion.circle
          cx="12"
          cy="12"
          r="3"
          animate={controls}
          initial="normal"
          style={{ originX: '12px', originY: '12px' }}
          variants={{
            normal: { scale: 1 },
            animate: {
              scale: [1, 0.75, 1.1, 1],
              transition: { duration: 0.34, ease: [0.22, 1, 0.36, 1] }
            }
          }}
        />
      </svg>
    );
  }
);
AnimatedEyeIcon.displayName = 'AnimatedEyeIcon';

/* 4. Share — Connected Nodes Spring Expansion (Always stays Share2, never padlock) */
export const AnimatedShareIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <motion.line
          x1="8.59"
          x2="15.42"
          y1="13.51"
          y2="17.49"
          animate={controls}
          initial="normal"
          variants={{ normal: { opacity: 1 }, animate: { opacity: [0.5, 1], transition: ICON_SMOOTH } }}
        />
        <motion.line
          x1="15.41"
          x2="8.59"
          y1="6.51"
          y2="10.49"
          animate={controls}
          initial="normal"
          variants={{ normal: { opacity: 1 }, animate: { opacity: [0.5, 1], transition: ICON_SMOOTH } }}
        />
        <motion.circle
          cx="18"
          cy="5"
          r="3"
          animate={controls}
          initial="normal"
          variants={{ normal: { x: 0, y: 0 }, animate: { x: 0.8, y: -0.8, transition: ICON_SPRING } }}
        />
        <circle cx="6" cy="12" r="3" />
        <motion.circle
          cx="18"
          cy="19"
          r="3"
          animate={controls}
          initial="normal"
          variants={{ normal: { x: 0, y: 0 }, animate: { x: 0.8, y: 0.8, transition: ICON_SPRING } }}
        />
      </svg>
    );
  }
);
AnimatedShareIcon.displayName = 'AnimatedShareIcon';

/* 5. Copy Link — Morphs from Link2 into Animated Checkmark when copied=true */
export const AnimatedCopyLinkIcon = forwardRef<
  AnimatedIconHandle,
  AnimatedIconProps & { copied?: boolean }
>(({ size = 16, strokeWidth = 1.75, copied = false, className = '' }, ref) => {
  const { controls } = useIconControls(ref);
  return (
    <span className={`relative inline-flex items-center justify-center shrink-0 ${className}`} style={{ width: size, height: size }}>
      <AnimatePresence mode="wait" initial={false}>
        {copied ? (
          <motion.svg
            key="check"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.7, opacity: 0 }}
            transition={ICON_SPRING}
          >
            <motion.path
              d="M5 13l4 4L19 7"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            />
          </motion.svg>
        ) : (
          <motion.svg
            key="link"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.8, opacity: 0 }}
            transition={ICON_SMOOTH}
          >
            <motion.path
              d="M9 17H7A5 5 0 0 1 7 7h2"
              animate={controls}
              initial="normal"
              variants={{ normal: { x: 0 }, animate: { x: -1, transition: ICON_SPRING } }}
            />
            <motion.path
              d="M15 7h2a5 5 0 1 1 0 10h-2"
              animate={controls}
              initial="normal"
              variants={{ normal: { x: 0 }, animate: { x: 1, transition: ICON_SPRING } }}
            />
            <line x1="8" x2="16" y1="12" y2="12" />
          </motion.svg>
        )}
      </AnimatePresence>
    </span>
  );
});
AnimatedCopyLinkIcon.displayName = 'AnimatedCopyLinkIcon';

/* 6. Move to Folder — Directional Slide into Folder */
export const AnimatedFolderInputIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1" />
        <motion.g
          animate={controls}
          initial="normal"
          variants={{
            normal: { x: 0 },
            animate: { x: 2.2, transition: ICON_SPRING }
          }}
        >
          <path d="M2 13h10" />
          <path d="m9 16 3-3-3-3" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedFolderInputIcon.displayName = 'AnimatedFolderInputIcon';

/* 7. New Folder — Plus Pop Inside Folder */
export const AnimatedFolderPlusIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
        <motion.g
          animate={controls}
          initial="normal"
          style={{ originX: '12px', originY: '13px' }}
          variants={{
            normal: { scale: 1, rotate: 0 },
            animate: { scale: 1.12, rotate: 90, transition: ICON_SPRING }
          }}
        >
          <path d="M12 10v6" />
          <path d="M9 13h6" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedFolderPlusIcon.displayName = 'AnimatedFolderPlusIcon';

/* 8. Delete — Subtle Trash Lid Lift */
export const AnimatedTrashIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <motion.g
          animate={controls}
          initial="normal"
          style={{ originX: '19px', originY: '6px' }}
          variants={{
            normal: { rotate: 0, y: 0 },
            animate: { rotate: 12, y: -1, transition: ICON_SPRING }
          }}
        >
          <path d="M3 6h18" />
          <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
        </motion.g>
        <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
        <line x1="10" x2="10" y1="11" y2="17" />
        <line x1="14" x2="14" y1="11" y2="17" />
      </svg>
    );
  }
);
AnimatedTrashIcon.displayName = 'AnimatedTrashIcon';

/* 9. Select — Smooth Checkmark Draw-In */
export const AnimatedSelectCheckIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <rect width="18" height="18" x="3" y="3" rx="3" />
        <motion.path
          d="m8.5 12.2 2.4 2.4 4.8-5.2"
          animate={controls}
          initial="normal"
          variants={{
            normal: { pathLength: 1, opacity: 1 },
            animate: {
              pathLength: [0, 1],
              opacity: [0.4, 1],
              transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] }
            }
          }}
        />
      </svg>
    );
  }
);
AnimatedSelectCheckIcon.displayName = 'AnimatedSelectCheckIcon';

/* 10. Upload Cloud — Arrow Lift into Cloud (Upload Modal) */
export const AnimatedUploadCloudIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 28, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
        <motion.g
          animate={controls}
          initial="normal"
          variants={{
            normal: { y: 0 },
            animate: { y: -2.5, transition: ICON_SPRING }
          }}
        >
          <path d="M12 12v9" />
          <path d="m16 16-4-4-4 4" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedUploadCloudIcon.displayName = 'AnimatedUploadCloudIcon';

/* 11. All Ebooks — Layered Stack Fan */
export const AnimatedLayersIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <motion.path
          d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"
          animate={controls}
          initial="normal"
          variants={{ normal: { y: 0 }, animate: { y: -1.2, transition: ICON_SPRING } }}
        />
        <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
        <motion.path
          d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"
          animate={controls}
          initial="normal"
          variants={{ normal: { y: 0 }, animate: { y: 1.2, transition: ICON_SPRING } }}
        />
      </svg>
    );
  }
);
AnimatedLayersIcon.displayName = 'AnimatedLayersIcon';

/* 12. Background Audio (Editor) — Reactive Sound Waves */
export const AnimatedAudioIcon = forwardRef<
  AnimatedIconHandle,
  AnimatedIconProps & { isPlaying?: boolean }
>(({ size = 16, strokeWidth = 1.75, isPlaying = false, className = '' }, ref) => {
  const { controls } = useIconControls(ref);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z" />
      <motion.path
        d="M16 9a5 5 0 0 1 0 6"
        animate={isPlaying ? { opacity: [0.4, 1, 0.4] } : controls}
        transition={isPlaying ? { duration: 1.1, repeat: Infinity, ease: 'easeInOut' } : undefined}
        variants={{ normal: { x: 0, opacity: 1 }, animate: { x: 0.7, opacity: 1, transition: ICON_SPRING } }}
      />
      <motion.path
        d="M19.364 18.364a9 9 0 0 0 0-12.728"
        animate={isPlaying ? { opacity: [0.25, 1, 0.25] } : controls}
        transition={isPlaying ? { duration: 1.1, delay: 0.25, repeat: Infinity, ease: 'easeInOut' } : undefined}
        variants={{ normal: { x: 0, opacity: 1 }, animate: { x: 1.4, opacity: 1, transition: ICON_SPRING } }}
      />
    </svg>
  );
});
AnimatedAudioIcon.displayName = 'AnimatedAudioIcon';

/* 13. Editor Undo / Redo + Saved Checkmark */
export const AnimatedUndoIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <motion.svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
        animate={controls}
        initial="normal"
        variants={{ normal: { rotate: 0 }, animate: { rotate: -18, transition: ICON_SPRING } }}
      >
        <path d="M9 14 4 9l5-5" />
        <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
      </motion.svg>
    );
  }
);
AnimatedUndoIcon.displayName = 'AnimatedUndoIcon';

export const AnimatedRedoIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <motion.svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
        animate={controls}
        initial="normal"
        variants={{ normal: { rotate: 0 }, animate: { rotate: 18, transition: ICON_SPRING } }}
      >
        <path d="m15 14 5-5-5-5" />
        <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" />
      </motion.svg>
    );
  }
);
AnimatedRedoIcon.displayName = 'AnimatedRedoIcon';

export const AnimatedSavedCheckIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 14, strokeWidth = 2, className = '' }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <motion.path
          d="M20 6 9 17l-5-5"
          animate={controls}
          initial={{ pathLength: 0.2 }}
          variants={{
            normal: { pathLength: 1 },
            animate: { pathLength: [0, 1], transition: ICON_SPRING }
          }}
        />
      </svg>
    );
  }
);
AnimatedSavedCheckIcon.displayName = 'AnimatedSavedCheckIcon';

/* 14. Animated layoutId View Switcher (Grid / Compact / List) */
export type LibraryViewModeOption = 'large' | 'compact' | 'list';

export const AnimatedViewSwitcher: React.FC<{
  value: LibraryViewModeOption;
  onChange: (mode: LibraryViewModeOption) => void;
}> = ({ value, onChange }) => {
  const options: Array<{ mode: LibraryViewModeOption; label: string; title: string; Icon: LucideIcon }> = [
    { mode: 'large', label: 'Grid view', title: 'Standard Grid', Icon: LayoutGrid },
    { mode: 'compact', label: 'Compact grid view', title: 'Compact Grid', Icon: Grid3X3 },
    { mode: 'list', label: 'List view', title: 'List View', Icon: List }
  ];
  return (
    <div className="inline-flex items-center p-1 rounded-lg bg-[#EDF1F5] border border-slate-200/80">
      {options.map(({ mode, label, title, Icon }) => {
        const active = value === mode;
        return (
          <button
            key={mode}
            type="button"
            onClick={() => onChange(mode)}
            aria-label={label}
            title={title}
            className={`relative p-2 rounded-lg transition ${
              active ? 'text-[#0145F2]' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {active && (
              <motion.span
                layoutId="flipverse-view-mode-pill"
                transition={ICON_SPRING}
                className="absolute inset-0 rounded-lg bg-[#FFFFFF] shadow-sm"
              />
            )}
            <Icon className="w-4 h-4 relative z-10" strokeWidth={1.75} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
};

/* 15. Parent-Triggered Row Pattern */
export interface AnimatedMenuRowProps {
  label: string;
  Icon: React.ForwardRefExoticComponent<
    AnimatedIconProps & React.RefAttributes<AnimatedIconHandle>
  >;
  disabled?: boolean;
  danger?: boolean;
  badge?: React.ReactNode;
  onClick: () => void;
}

export function AnimatedMenuRow({
  label,
  Icon,
  disabled = false,
  danger = false,
  badge,
  onClick
}: AnimatedMenuRowProps) {
  const { iconRef, bindParent } = useAnimatedIcon();

  return (
    <button
      type="button"
      role="menuitem"
      aria-disabled={disabled}
      onClick={onClick}
      {...(!disabled ? bindParent : {})}
      className={`group flex w-full items-center justify-between rounded-md px-2.5 h-9 text-sm font-medium transition-colors ${
        disabled
          ? 'text-slate-400 cursor-not-allowed'
          : danger
            ? 'text-slate-700 hover:bg-rose-50 hover:text-rose-600'
            : 'text-slate-700 hover:bg-[#0145F2]/[0.07] hover:text-[#0145F2]'
      }`}
    >
      <span className="flex items-center gap-2.5">
        <Icon
          ref={iconRef}
          size={16}
          className={
            disabled
              ? 'text-slate-400'
              : danger
                ? 'text-slate-500 group-hover:text-rose-600 transition-colors'
                : 'text-slate-500 group-hover:text-[#0145F2] transition-colors'
          }
        />
        <span>{label}</span>
      </span>

      <span className="flex items-center gap-1.5">
        {badge}
        {disabled && <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
      </span>
    </button>
  );
}
