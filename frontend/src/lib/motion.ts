import type { Transition } from 'motion/react';

/** Calibrated micro-icon and tactile folder spring (`DESIGN.md`). */
export const ICON_SPRING: Transition = {
  type: 'spring',
  stiffness: 340,
  damping: 24,
  mass: 0.7
};

/** Calibrated popover, select menu, and modal entrance spring (`DESIGN.md`). */
export const POPOVER_SPRING: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 28,
  mass: 0.7
};

/** Calibrated drawer and slide-over sidebar spring (`DESIGN.md`). */
export const DRAWER_SPRING: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 34
};

export const ICON_FAST_EASE: Transition = {
  duration: 0.2,
  ease: [0.22, 1, 0.36, 1]
};

export const ICON_SMOOTH: Transition = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1]
};
