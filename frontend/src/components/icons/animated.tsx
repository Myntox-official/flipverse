import React, { forwardRef, useCallback, useImperativeHandle, useState } from 'react';
import { motion, useAnimation, useReducedMotion } from 'motion/react';
import { ICON_FAST_EASE, ICON_SPRING, type AnimatedIconHandle, type AnimatedIconProps } from './types';

function useIconMotion(controlledActive?: boolean) {
  const controls = useAnimation();
  const reducedMotion = useReducedMotion();
  const [hovered, setHovered] = useState(false);

  const startAnimation = useCallback(() => {
    setHovered(true);
    if (!reducedMotion) {
      void controls.start('animate');
    }
  }, [controls, reducedMotion]);

  const stopAnimation = useCallback(() => {
    setHovered(false);
    void controls.start('normal');
  }, [controls]);

  const isAnimated = Boolean((hovered || controlledActive) && !reducedMotion);

  return { controls, reducedMotion, hovered, isAnimated, startAnimation, stopAnimation };
}

function createBaseSvgProps(size = 16, strokeWidth = 1.75, className?: string) {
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
    className
  };
}

export const AnimatedSlidersIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <line x1="21" x2="14" y1="4" y2="4" />
        <line x1="10" x2="3" y1="4" y2="4" />
        <line x1="21" x2="12" y1="12" y2="12" />
        <line x1="8" x2="3" y1="12" y2="12" />
        <line x1="21" x2="16" y1="20" y2="20" />
        <line x1="12" x2="3" y1="20" y2="20" />
        <motion.line x1="14" x2="14" y1="2" y2="6" animate={isAnimated ? { x: -2 } : { x: 0 }} transition={ICON_SPRING} />
        <motion.line x1="8" x2="8" y1="10" y2="14" animate={isAnimated ? { x: 2 } : { x: 0 }} transition={ICON_SPRING} />
        <motion.line x1="16" x2="16" y1="18" y2="22" animate={isAnimated ? { x: -2 } : { x: 0 }} transition={ICON_SPRING} />
      </svg>
    );
  }
);
AnimatedSlidersIcon.displayName = 'AnimatedSlidersIcon';

export const AnimatedPenLineIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <path d="M12 20h9" />
        <motion.path
          d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"
          animate={isAnimated ? { rotate: -6, x: 1, y: -1 } : { rotate: 0, x: 0, y: 0 }}
          transition={ICON_SPRING}
          style={{ transformOrigin: '12px 12px' }}
        />
      </svg>
    );
  }
);
AnimatedPenLineIcon.displayName = 'AnimatedPenLineIcon';

export const AnimatedEyeIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <motion.path
          d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"
          animate={isAnimated ? { scaleY: [1, 0.72, 1] } : { scaleY: 1 }}
          transition={ICON_FAST_EASE}
          style={{ transformOrigin: '12px 12px' }}
        />
        <motion.circle
          cx="12"
          cy="12"
          r="3"
          animate={isAnimated ? { scale: 1.15 } : { scale: 1 }}
          transition={ICON_SPRING}
          style={{ transformOrigin: '12px 12px' }}
        />
      </svg>
    );
  }
);
AnimatedEyeIcon.displayName = 'AnimatedEyeIcon';

export const AnimatedFolderInputIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1" />
        <motion.g animate={isAnimated ? { x: 2.5 } : { x: 0 }} transition={ICON_SPRING}>
          <path d="M2 13h10" />
          <path d="m9 16 3-3-3-3" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedFolderInputIcon.displayName = 'AnimatedFolderInputIcon';

export const AnimatedShareIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <circle cx="18" cy="5" r="3" />
        <circle cx="6" cy="12" r="3" />
        <circle cx="18" cy="19" r="3" />
        <motion.line x1="8.59" x2="15.42" y1="13.51" y2="17.49" animate={isAnimated ? { opacity: 0.7 } : { opacity: 1 }} />
        <motion.line x1="15.41" x2="8.59" y1="6.51" y2="10.49" animate={isAnimated ? { opacity: 0.7 } : { opacity: 1 }} />
        <motion.g animate={isAnimated ? { scale: 1.08, y: -0.8 } : { scale: 1, y: 0 }} transition={ICON_SPRING} style={{ transformOrigin: '18px 5px' }}>
          <circle cx="18" cy="5" r="3" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedShareIcon.displayName = 'AnimatedShareIcon';

export const AnimatedLinkIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <motion.path
          d="M9 17H7A5 5 0 0 1 7 7h2"
          animate={isAnimated ? { x: -1 } : { x: 0 }}
          transition={ICON_SPRING}
        />
        <motion.path
          d="M15 7h2a5 5 0 1 1 0 10h-2"
          animate={isAnimated ? { x: 1 } : { x: 0 }}
          transition={ICON_SPRING}
        />
        <line x1="8" x2="16" y1="12" y2="12" />
      </svg>
    );
  }
);
AnimatedLinkIcon.displayName = 'AnimatedLinkIcon';

export const AnimatedCheckIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <motion.path
          d="M20 6 9 17l-5-5"
          initial={false}
          animate={isAnimated ? { pathLength: [0.3, 1], scale: 1.05 } : { pathLength: 1, scale: 1 }}
          transition={ICON_SPRING}
          style={{ transformOrigin: '12px 12px' }}
        />
      </svg>
    );
  }
);
AnimatedCheckIcon.displayName = 'AnimatedCheckIcon';

export const AnimatedSquareCheckIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <rect width="18" height="18" x="3" y="3" rx="2" />
        <motion.path
          d="m9 12 2 2 4-4"
          animate={isAnimated ? { pathLength: [0.2, 1] } : { pathLength: 1 }}
          transition={ICON_SPRING}
        />
      </svg>
    );
  }
);
AnimatedSquareCheckIcon.displayName = 'AnimatedSquareCheckIcon';

export const AnimatedTrashIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <motion.g animate={isAnimated ? { y: -1.5, rotate: -6 } : { y: 0, rotate: 0 }} transition={ICON_SPRING} style={{ transformOrigin: '12px 6px' }}>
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

export const AnimatedLayersIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <motion.path
          d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"
          animate={isAnimated ? { y: -1.5 } : { y: 0 }}
          transition={ICON_SPRING}
        />
        <path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" />
        <motion.path
          d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"
          animate={isAnimated ? { y: 1.5 } : { y: 0 }}
          transition={ICON_SPRING}
        />
      </svg>
    );
  }
);
AnimatedLayersIcon.displayName = 'AnimatedLayersIcon';

export const AnimatedInboxIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <motion.polyline
          points="22 12 16 12 14 15 10 15 8 12 2 12"
          animate={isAnimated ? { y: 1 } : { y: 0 }}
          transition={ICON_SPRING}
        />
        <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
      </svg>
    );
  }
);
AnimatedInboxIcon.displayName = 'AnimatedInboxIcon';

export const AnimatedFolderPlusIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <path d="M12 10v6" />
        <motion.path d="M9 13h6" animate={isAnimated ? { scale: 1.15 } : { scale: 1 }} transition={ICON_SPRING} style={{ transformOrigin: '12px 13px' }} />
        <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
      </svg>
    );
  }
);
AnimatedFolderPlusIcon.displayName = 'AnimatedFolderPlusIcon';

export const AnimatedPlusIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <motion.svg
        {...createBaseSvgProps(size, strokeWidth, className)}
        onMouseEnter={startAnimation}
        onMouseLeave={stopAnimation}
        animate={isAnimated ? { rotate: 90 } : { rotate: 0 }}
        transition={ICON_SPRING}
      >
        <path d="M5 12h14" />
        <path d="M12 5v14" />
      </motion.svg>
    );
  }
);
AnimatedPlusIcon.displayName = 'AnimatedPlusIcon';

export const AnimatedSparklesIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <motion.path
          d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"
          animate={isAnimated ? { scale: 1.08, rotate: 8 } : { scale: 1, rotate: 0 }}
          transition={ICON_SPRING}
          style={{ transformOrigin: '12px 12px' }}
        />
        <motion.path d="M20 3v4" animate={isAnimated ? { scale: 1.2 } : { scale: 1 }} transition={ICON_SPRING} style={{ transformOrigin: '20px 5px' }} />
        <motion.path d="M22 5h-4" animate={isAnimated ? { scale: 1.2 } : { scale: 1 }} transition={ICON_SPRING} style={{ transformOrigin: '20px 5px' }} />
      </svg>
    );
  }
);
AnimatedSparklesIcon.displayName = 'AnimatedSparklesIcon';

export const AnimatedBookOpenIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <path d="M12 7v14" />
        <motion.path
          d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"
          animate={isAnimated ? { scaleX: 1.05 } : { scaleX: 1 }}
          transition={ICON_SPRING}
          style={{ transformOrigin: '12px 12px' }}
        />
      </svg>
    );
  }
);
AnimatedBookOpenIcon.displayName = 'AnimatedBookOpenIcon';

export const AnimatedVolumeIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z" />
        <motion.path d="M16 9a5 5 0 0 1 0 6" animate={isAnimated ? { scale: 1.12, opacity: 1 } : { scale: 1, opacity: 0.85 }} transition={ICON_SPRING} style={{ transformOrigin: '16px 12px' }} />
        <motion.path d="M19.364 18.364a9 9 0 0 0 0-12.728" animate={isAnimated ? { scale: 1.08, opacity: 1 } : { scale: 1, opacity: 0.7 }} transition={ICON_SPRING} style={{ transformOrigin: '19px 12px' }} />
      </svg>
    );
  }
);
AnimatedVolumeIcon.displayName = 'AnimatedVolumeIcon';

export const AnimatedUndoIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <motion.svg
        {...createBaseSvgProps(size, strokeWidth, className)}
        onMouseEnter={startAnimation}
        onMouseLeave={stopAnimation}
        animate={isAnimated ? { rotate: -18 } : { rotate: 0 }}
        transition={ICON_SPRING}
      >
        <path d="M9 14 4 9l5-5" />
        <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
      </motion.svg>
    );
  }
);
AnimatedUndoIcon.displayName = 'AnimatedUndoIcon';

export const AnimatedRedoIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <motion.svg
        {...createBaseSvgProps(size, strokeWidth, className)}
        onMouseEnter={startAnimation}
        onMouseLeave={stopAnimation}
        animate={isAnimated ? { rotate: 18 } : { rotate: 0 }}
        transition={ICON_SPRING}
      >
        <path d="m15 14 5-5-5-5" />
        <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" />
      </motion.svg>
    );
  }
);
AnimatedRedoIcon.displayName = 'AnimatedRedoIcon';

export const AnimatedDownloadIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <svg {...createBaseSvgProps(size, strokeWidth, className)} onMouseEnter={startAnimation} onMouseLeave={stopAnimation}>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <motion.g animate={isAnimated ? { y: 2 } : { y: 0 }} transition={ICON_SPRING}>
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" x2="12" y1="15" y2="3" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedDownloadIcon.displayName = 'AnimatedDownloadIcon';

export const AnimatedChevronLeftIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <motion.svg
        {...createBaseSvgProps(size, strokeWidth, className)}
        onMouseEnter={startAnimation}
        onMouseLeave={stopAnimation}
        animate={isAnimated ? { x: -2 } : { x: 0 }}
        transition={ICON_SPRING}
      >
        <path d="m15 18-6-6 6-6" />
      </motion.svg>
    );
  }
);
AnimatedChevronLeftIcon.displayName = 'AnimatedChevronLeftIcon';

export const AnimatedChevronRightIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 16, strokeWidth = 1.75, className, active }, ref) => {
    const { isAnimated, startAnimation, stopAnimation } = useIconMotion(active);
    useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [startAnimation, stopAnimation]);
    return (
      <motion.svg
        {...createBaseSvgProps(size, strokeWidth, className)}
        onMouseEnter={startAnimation}
        onMouseLeave={stopAnimation}
        animate={isAnimated ? { x: 2 } : { x: 0 }}
        transition={ICON_SPRING}
      >
        <path d="m9 18 6-6-6-6" />
      </motion.svg>
    );
  }
);
AnimatedChevronRightIcon.displayName = 'AnimatedChevronRightIcon';
