import React, { useCallback, useRef } from 'react';
import { useReducedMotion } from 'motion/react';

export interface AnimatedIconHandle {
  startAnimation: () => void;
  stopAnimation: () => void;
}

export interface AnimatedIconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
  /** Optional controlled state (e.g., active audio playing or copy-success state) */
  active?: boolean;
}

export const ICON_SPRING = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 24
};

export const ICON_FAST_EASE = {
  duration: 0.2,
  ease: [0.22, 1, 0.36, 1] as const
};

/**
 * Reusable hook so hovering/focusing a parent button, menu row, or sidebar item
 * triggers the child animated icon's startAnimation()/stopAnimation() cleanly.
 */
export function useAnimatedIconRef() {
  const iconRef = useRef<AnimatedIconHandle>(null);
  const reducedMotion = useReducedMotion();

  const handleMouseEnter = useCallback(() => {
    if (!reducedMotion) iconRef.current?.startAnimation();
  }, [reducedMotion]);

  const handleMouseLeave = useCallback(() => {
    iconRef.current?.stopAnimation();
  }, []);

  const handleFocus = useCallback(() => {
    if (!reducedMotion) iconRef.current?.startAnimation();
  }, [reducedMotion]);

  const handleBlur = useCallback(() => {
    iconRef.current?.stopAnimation();
  }, []);

  return {
    iconRef,
    parentHandlers: {
      onMouseEnter: handleMouseEnter,
      onMouseLeave: handleMouseLeave,
      onFocus: handleFocus,
      onBlur: handleBlur
    }
  };
}

export interface AnimatedIconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  children: (iconRef: React.RefObject<AnimatedIconHandle>) => React.ReactNode;
}

export const AnimatedIconButton: React.FC<AnimatedIconButtonProps> = ({
  children,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  ...rest
}) => {
  const { iconRef, parentHandlers } = useAnimatedIconRef();

  return React.createElement(
    'button',
    {
      ...rest,
      onMouseEnter: (e: React.MouseEvent<HTMLButtonElement>) => {
        parentHandlers.onMouseEnter();
        onMouseEnter?.(e);
      },
      onMouseLeave: (e: React.MouseEvent<HTMLButtonElement>) => {
        parentHandlers.onMouseLeave();
        onMouseLeave?.(e);
      },
      onFocus: (e: React.FocusEvent<HTMLButtonElement>) => {
        parentHandlers.onFocus();
        onFocus?.(e);
      },
      onBlur: (e: React.FocusEvent<HTMLButtonElement>) => {
        parentHandlers.onBlur();
        onBlur?.(e);
      }
    },
    children(iconRef)
  );
};
