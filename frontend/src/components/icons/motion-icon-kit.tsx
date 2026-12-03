import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef
} from 'react';
import {
  motion,
  useAnimation,
  useReducedMotion,
  type Transition
} from 'motion/react';

export interface AnimatedIconHandle {
  startAnimation: () => void;
  stopAnimation: () => void;
}

export interface AnimatedIconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
  active?: boolean;
}

/** Calibrated Apple/Linear spring curves — crisp, damped, zero overshoot jitter */
export const ICON_SPRING: Transition = {
  type: 'spring',
  stiffness: 340,
  damping: 24,
  mass: 0.7
};

export const ICON_SMOOTH: Transition = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1]
};

/**
 * Attach to ANY parent button, dropdown row, or sidebar item so hovering/focusing
 * the full clickable target smoothly triggers the child icon animation with zero re-renders.
 */
export function useAnimatedIcon() {
  const iconRef = useRef<AnimatedIconHandle>(null);

  const bindParent = {
    onMouseEnter: () => iconRef.current?.startAnimation(),
    onMouseLeave: () => iconRef.current?.stopAnimation(),
    onFocus: () => iconRef.current?.startAnimation(),
    onBlur: () => iconRef.current?.stopAnimation()
  };

  return { iconRef, bindParent };
}

/** Shared hook inside each icon to wire imperative controls + reduced-motion safety */
export function useIconControls(ref: React.ForwardedRef<AnimatedIconHandle>) {
  const controls = useAnimation();
  const prefersReduced = useReducedMotion();

  const startAnimation = useCallback(() => {
    if (!prefersReduced) void controls.start('animate');
  }, [controls, prefersReduced]);

  const stopAnimation = useCallback(() => {
    void controls.start('normal');
  }, [controls]);

  useImperativeHandle(ref, () => ({ startAnimation, stopAnimation }), [
    startAnimation,
    stopAnimation
  ]);

  return { controls, startAnimation, stopAnimation };
}

/**
 * Animated Flipverse Brand Logo (Electric Blue #0145F2)
 * Gently flips a turning page across the spine on hover.
 */
export const FlipverseAnimatedLogo = forwardRef<
  AnimatedIconHandle,
  { size?: number; className?: string }
>(({ size = 34, className = '' }, ref) => {
  const { controls, startAnimation, stopAnimation } = useIconControls(ref);

  return (
    <motion.div
      onMouseEnter={startAnimation}
      onMouseLeave={stopAnimation}
      animate={controls}
      initial="normal"
      variants={{
        normal: { scale: 1 },
        animate: { scale: 1.03, transition: ICON_SPRING }
      }}
      style={{ width: size, height: size }}
      className={`inline-flex items-center justify-center rounded-lg bg-[#0145F2] shadow-[0_6px_16px_-4px_rgba(1,69,242,0.45)] shrink-0 ${className}`}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.62)}
        height={Math.round(size * 0.62)}
        viewBox="0 0 24 24"
        fill="none"
      >
        <path
          d="M3 6.5C3 5.4 3.9 4.5 5 4.5H9.5C10.9 4.5 12 5.6 12 7V19.5C12 18.4 11.1 17.5 10 17.5H5C3.9 17.5 3 16.6 3 15.5V6.5Z"
          fill="#FFFFFF"
          fillOpacity="0.96"
        />
        <path
          d="M21 6.5C21 5.4 20.1 4.5 19 4.5H14.5C13.1 4.5 12 5.6 12 7V19.5C12 18.4 12.9 17.5 14 17.5H19C20.1 17.5 21 16.6 21 15.5V6.5Z"
          fill="#FFFFFF"
          fillOpacity="0.82"
        />
        <motion.path
          d="M12 7C12 5.6 13.1 4.5 14.5 4.5H18.5V17.5H14C12.9 17.5 12 18.4 12 19.5V7Z"
          fill="#FFFFFF"
          style={{ originX: '12px', originY: '12px' }}
          variants={{
            normal: { scaleX: 1, skewY: 0, opacity: 0.95 },
            animate: {
              scaleX: [1, 0.25, -0.85, 1],
              skewY: [0, -6, 4, 0],
              opacity: [0.95, 1, 0.9, 0.95],
              transition: { duration: 0.52, ease: [0.22, 1, 0.36, 1] }
            }
          }}
        />
        <path
          d="M5.5 8.5H9.2M5.5 11.5H8.5M5.5 14.5H9"
          stroke="#0145F2"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    </motion.div>
  );
});
FlipverseAnimatedLogo.displayName = 'FlipverseAnimatedLogo';
