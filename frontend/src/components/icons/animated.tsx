import React, { forwardRef } from 'react';
import { motion } from 'motion/react';
import { ICON_SPRING, useIconControls, type AnimatedIconHandle, type AnimatedIconProps } from './motion-icon-kit';

export {
  AnimatedSettingsIcon as AnimatedSlidersIcon,
  AnimatedEditIcon as AnimatedPenLineIcon,
  AnimatedEyeIcon,
  AnimatedFolderInputIcon,
  AnimatedShareIcon,
  AnimatedCopyLinkIcon as AnimatedLinkIcon,
  AnimatedSavedCheckIcon as AnimatedCheckIcon,
  AnimatedSelectCheckIcon as AnimatedSquareCheckIcon,
  AnimatedTrashIcon,
  AnimatedLayersIcon,
  AnimatedFolderPlusIcon,
  AnimatedAudioIcon as AnimatedVolumeIcon,
  AnimatedUndoIcon,
  AnimatedRedoIcon
} from './flipverse-icons';

function svgProps(size = 16, strokeWidth = 1.75, className = '') {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
    className: `shrink-0 ${className}`
  };
}

export const AnimatedInboxIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg {...svgProps(size, strokeWidth, className)}>
        <motion.polyline
          points="22 12 16 12 14 15 10 15 8 12 2 12"
          animate={controls}
          initial="normal"
          variants={{ normal: { y: 0 }, animate: { y: 1, transition: ICON_SPRING } }}
        />
        <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
      </svg>
    );
  }
);
AnimatedInboxIcon.displayName = 'AnimatedInboxIcon';

export const AnimatedPlusIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <motion.svg
        {...svgProps(size, strokeWidth, className)}
        animate={controls}
        initial="normal"
        variants={{ normal: { rotate: 0 }, animate: { rotate: 90, transition: ICON_SPRING } }}
      >
        <path d="M5 12h14" />
        <path d="M12 5v14" />
      </motion.svg>
    );
  }
);
AnimatedPlusIcon.displayName = 'AnimatedPlusIcon';

export const AnimatedSparklesIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg {...svgProps(size, strokeWidth, className)}>
        <motion.path
          d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"
          animate={controls}
          initial="normal"
          style={{ originX: '12px', originY: '12px' }}
          variants={{ normal: { scale: 1, rotate: 0 }, animate: { scale: 1.08, rotate: 8, transition: ICON_SPRING } }}
        />
        <path d="M20 3v4" />
        <path d="M22 5h-4" />
      </svg>
    );
  }
);
AnimatedSparklesIcon.displayName = 'AnimatedSparklesIcon';

export const AnimatedBookOpenIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg {...svgProps(size, strokeWidth, className)}>
        <path d="M12 7v14" />
        <motion.path
          d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"
          animate={controls}
          initial="normal"
          style={{ originX: '12px', originY: '12px' }}
          variants={{ normal: { scaleX: 1 }, animate: { scaleX: 1.05, transition: ICON_SPRING } }}
        />
      </svg>
    );
  }
);
AnimatedBookOpenIcon.displayName = 'AnimatedBookOpenIcon';

export const AnimatedDownloadIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <svg {...svgProps(size, strokeWidth, className)}>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <motion.g
          animate={controls}
          initial="normal"
          variants={{ normal: { y: 0 }, animate: { y: 2, transition: ICON_SPRING } }}
        >
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" x2="12" y1="15" y2="3" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedDownloadIcon.displayName = 'AnimatedDownloadIcon';

export const AnimatedChevronLeftIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <motion.svg
        {...svgProps(size, strokeWidth, className)}
        animate={controls}
        initial="normal"
        variants={{ normal: { x: 0 }, animate: { x: -2, transition: ICON_SPRING } }}
      >
        <path d="m15 18-6-6 6-6" />
      </motion.svg>
    );
  }
);
AnimatedChevronLeftIcon.displayName = 'AnimatedChevronLeftIcon';

export const AnimatedChevronRightIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <motion.svg
        {...svgProps(size, strokeWidth, className)}
        animate={controls}
        initial="normal"
        variants={{ normal: { x: 0 }, animate: { x: 2, transition: ICON_SPRING } }}
      >
        <path d="m9 18 6-6-6-6" />
      </motion.svg>
    );
  }
);
AnimatedChevronRightIcon.displayName = 'AnimatedChevronRightIcon';

export const AnimatedTagIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className }, ref) => {
    const { controls } = useIconControls(ref);
    return (
      <motion.svg
        {...svgProps(size, strokeWidth, className)}
        animate={controls}
        initial="normal"
        variants={{
          normal: { rotate: 0, scale: 1 },
          animate: { rotate: -10, scale: 1.04, transition: ICON_SPRING }
        }}
        style={{ originX: '18px', originY: '6px' }}
      >
        <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" />
        <circle cx="7.5" cy="7.5" r=".5" fill="currentColor" />
      </motion.svg>
    );
  }
);
AnimatedTagIcon.displayName = 'AnimatedTagIcon';
