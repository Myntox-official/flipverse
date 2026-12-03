import React, { forwardRef } from 'react';
import { motion } from 'motion/react';
import {
  ICON_SMOOTH,
  ICON_SPRING,
  useIconControls,
  type AnimatedIconHandle,
  type AnimatedIconProps
} from './motion-icon-kit';

/* 1. Personal Workspace — Crisp User Silhouette (replaces building icon) */
export const AnimatedPersonalIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className = '' }, ref) => {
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
        <motion.circle
          cx="12"
          cy="8"
          r="4"
          animate={controls}
          initial="normal"
          variants={{
            normal: { y: 0 },
            animate: { y: -1.2, transition: ICON_SPRING }
          }}
        />
        <motion.path
          d="M4.5 20c0-3.4 3.4-5.8 7.5-5.8s7.5 2.4 7.5 5.8"
          animate={controls}
          initial="normal"
          variants={{
            normal: { y: 0 },
            animate: { y: -0.4, transition: ICON_SPRING }
          }}
        />
      </svg>
    );
  }
);
AnimatedPersonalIcon.displayName = 'AnimatedPersonalIcon';

/* 2. Organization Workspace — Building2 (strictly for Org workspaces) */
export const AnimatedOrgIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className = '' }, ref) => {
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
          d="M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"
          animate={controls}
          initial="normal"
          variants={{
            normal: { scaleY: 1 },
            animate: { scaleY: 1.04, transition: ICON_SPRING }
          }}
          style={{ originY: '21px' }}
        />
        <path d="M2 21h20" />
        <path d="M10 7h.01M14 7h.01M10 11h.01M14 11h.01M10 15h.01M14 15h.01" />
      </svg>
    );
  }
);
AnimatedOrgIcon.displayName = 'AnimatedOrgIcon';

/* 3. Sidebar Collapse Toggle — Panel Rail with Directional Arrow Nudge */
export const AnimatedPanelCollapseIcon = forwardRef<
  AnimatedIconHandle,
  AnimatedIconProps & { collapsed?: boolean }
>(({ size = 18, strokeWidth = 1.75, collapsed = false, className = '' }, ref) => {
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
      <rect width="18" height="18" x="3" y="3" rx="2.5" />
      <path d="M9 3v18" />
      <motion.path
        d={collapsed ? 'm13 9 3 3-3 3' : 'm16 9-3 3 3 3'}
        animate={controls}
        initial="normal"
        variants={{
          normal: { x: 0 },
          animate: { x: collapsed ? 1.6 : -1.6, transition: ICON_SPRING }
        }}
      />
    </svg>
  );
});
AnimatedPanelCollapseIcon.displayName = 'AnimatedPanelCollapseIcon';

/* 4. My Flipbooks — Open Book with Turning Right Page */
export const AnimatedFlipbookIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className = '' }, ref) => {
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
        <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H9a3 3 0 0 1 3 3v14a2.5 2.5 0 0 0-2.5-2.5H4.5A2.5 2.5 0 0 1 2 15V5.5Z" />
        <motion.path
          d="M22 5.5A2.5 2.5 0 0 0 19.5 3H15a3 3 0 0 0-3 3v14a2.5 2.5 0 0 1 2.5-2.5h5A2.5 2.5 0 0 0 22 15V5.5Z"
          animate={controls}
          initial="normal"
          style={{ originX: '12px', originY: '12px' }}
          variants={{
            normal: { scaleX: 1, skewY: 0 },
            animate: {
              scaleX: [1, 0.72, 1],
              skewY: [0, -5, 0],
              transition: { duration: 0.36, ease: [0.22, 1, 0.36, 1] }
            }
          }}
        />
      </svg>
    );
  }
);
AnimatedFlipbookIcon.displayName = 'AnimatedFlipbookIcon';

/* 5. Shared with Me — Incoming Shared Folder (distinct from Team/Users) */
export const AnimatedSharedWithMeIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className = '' }, ref) => {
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
        <path d="M2 9.5V6a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-.5" />
        <motion.g
          animate={controls}
          initial="normal"
          variants={{
            normal: { x: 0 },
            animate: { x: 2.2, transition: ICON_SPRING }
          }}
        >
          <path d="M2 14h9.5" />
          <path d="m8.5 11 3 3-3 3" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedSharedWithMeIcon.displayName = 'AnimatedSharedWithMeIcon';

/* 6. Analytics — Sequentially Rising Chart Bars */
export const AnimatedAnalyticsIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className = '' }, ref) => {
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
        <path d="M3 3v16a2 2 0 0 0 2 2h16" />
        <motion.path
          d="M8 17v-4"
          animate={controls}
          initial="normal"
          style={{ originY: '17px' }}
          variants={{
            normal: { scaleY: 1 },
            animate: { scaleY: [0.5, 1.2, 1], transition: { duration: 0.34, delay: 0 } }
          }}
        />
        <motion.path
          d="M13 17V9"
          animate={controls}
          initial="normal"
          style={{ originY: '17px' }}
          variants={{
            normal: { scaleY: 1 },
            animate: { scaleY: [0.4, 1.15, 1], transition: { duration: 0.34, delay: 0.06 } }
          }}
        />
        <motion.path
          d="M18 17V6"
          animate={controls}
          initial="normal"
          style={{ originY: '17px' }}
          variants={{
            normal: { scaleY: 1 },
            animate: { scaleY: [0.35, 1.1, 1], transition: { duration: 0.34, delay: 0.12 } }
          }}
        />
      </svg>
    );
  }
);
AnimatedAnalyticsIcon.displayName = 'AnimatedAnalyticsIcon';

/* 7. Organization & Members — Team Silhouettes */
export const AnimatedMembersIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className = '' }, ref) => {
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
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <motion.g
          animate={controls}
          initial="normal"
          variants={{
            normal: { x: 0 },
            animate: { x: 1.4, transition: ICON_SPRING }
          }}
        >
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedMembersIcon.displayName = 'AnimatedMembersIcon';

/* 8. API & Webhooks — Animated Developer Code Brackets (replaces generic Key) */
export const AnimatedApiWebhooksIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className = '' }, ref) => {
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
          d="m7 8-4 4 4 4"
          animate={controls}
          initial="normal"
          variants={{
            normal: { x: 0 },
            animate: { x: -1.6, transition: ICON_SPRING }
          }}
        />
        <motion.path
          d="m17 8 4 4-4 4"
          animate={controls}
          initial="normal"
          variants={{
            normal: { x: 0 },
            animate: { x: 1.6, transition: ICON_SPRING }
          }}
        />
        <motion.path
          d="m14 5-4 14"
          animate={controls}
          initial="normal"
          style={{ originX: '12px', originY: '12px' }}
          variants={{
            normal: { rotate: 0 },
            animate: { rotate: -6, transition: ICON_SMOOTH }
          }}
        />
      </svg>
    );
  }
);
AnimatedApiWebhooksIcon.displayName = 'AnimatedApiWebhooksIcon';

/* 9. 3D Physics Studio — Isometric 3D Cube (replaces inaccurate AI Sparkles) */
export const AnimatedCube3DIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className = '' }, ref) => {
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
            normal: { y: 0, rotate: 0 },
            animate: {
              y: [0, -1.8, 0],
              rotate: [0, -8, 0],
              transition: { duration: 0.42, ease: [0.22, 1, 0.36, 1] }
            }
          }}
        >
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedCube3DIcon.displayName = 'AnimatedCube3DIcon';

/* 10. Billing & Invoices — Subtle Credit Card Tilt */
export const AnimatedBillingIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className = '' }, ref) => {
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
            normal: { rotate: 0, y: 0 },
            animate: { rotate: -6, y: -1, transition: ICON_SPRING }
          }}
        >
          <rect width="20" height="14" x="2" y="5" rx="2.5" />
          <line x1="2" x2="22" y1="10" y2="10" />
          <line x1="6" x2="10" y1="15" y2="15" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedBillingIcon.displayName = 'AnimatedBillingIcon';

/* 11. Sign Out — Arrow Slides Smoothly Out of Frame */
export const AnimatedSignOutIcon = forwardRef<AnimatedIconHandle, AnimatedIconProps>(
  ({ size = 18, strokeWidth = 1.75, className = '' }, ref) => {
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
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <motion.g
          animate={controls}
          initial="normal"
          variants={{
            normal: { x: 0 },
            animate: { x: 2.4, transition: ICON_SPRING }
          }}
        >
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" x2="9" y1="12" y2="12" />
        </motion.g>
      </svg>
    );
  }
);
AnimatedSignOutIcon.displayName = 'AnimatedSignOutIcon';
