import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  useAnimatedIcon,
  type AnimatedIconHandle,
  type AnimatedIconProps
} from '../icons/motion-icon-kit';

export interface SidebarNavItemProps {
  label: string;
  Icon: React.ForwardRefExoticComponent<
    AnimatedIconProps & React.RefAttributes<AnimatedIconHandle>
  >;
  active?: boolean;
  collapsed?: boolean;
  badge?: number;
  layoutScope?: string;
  onClick: () => void;
}

export const SidebarNavItem = React.memo(function SidebarNavItem({
  label,
  Icon,
  active = false,
  collapsed = false,
  badge,
  layoutScope = 'workspace',
  onClick
}: SidebarNavItemProps) {
  const { iconRef, bindParent } = useAnimatedIcon();
  const prefersReduced = Boolean(useReducedMotion());

  return (
    <button
      type="button"
      onClick={onClick}
      title={collapsed ? label : undefined}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      {...bindParent}
      className={`group relative flex items-center rounded-lg text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]/30 ${
        collapsed
          ? 'w-11 h-11 mx-auto justify-center'
          : 'w-full min-h-[40px] px-3 py-2 justify-between'
      } ${
        active
          ? 'text-[#0145F2]'
          : 'text-[#475569] hover:bg-slate-100/80 hover:text-[#0F172A]'
      }`}
    >
      {active && (
        <motion.span
          layoutId={`${layoutScope}-sidebar-active-pill`}
          transition={
            prefersReduced
              ? { duration: 0 }
              : { type: 'spring', stiffness: 420, damping: 32 }
          }
          className="absolute inset-0 rounded-lg bg-[#0145F2]/[0.09] ring-1 ring-[#0145F2]/20"
          aria-hidden="true"
        />
      )}

      {active && (
        <motion.span
          layoutId={`${layoutScope}-sidebar-active-bar`}
          transition={
            prefersReduced
              ? { duration: 0 }
              : { type: 'spring', stiffness: 420, damping: 32 }
          }
          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#0145F2]"
          aria-hidden="true"
        />
      )}

      <span className="relative z-10 flex items-center gap-2.5 min-w-0">
        <Icon
          ref={iconRef}
          size={18}
          className={
            active
              ? 'text-[#0145F2]'
              : 'text-slate-500 group-hover:text-[#0145F2] transition-colors'
          }
        />
        {!collapsed && <span className="truncate">{label}</span>}
      </span>

      {!collapsed && typeof badge === 'number' && (
        <span
          className={`relative z-10 rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${
            active
              ? 'bg-[#0145F2] text-[#FFFFFF]'
              : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200/70'
          }`}
        >
          {badge}
        </span>
      )}

      {collapsed && typeof badge === 'number' && badge > 0 && (
        <span
          className={`absolute -top-1 -right-1 z-20 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-extrabold tabular-nums flex items-center justify-center border border-[#FFFFFF] ${
            active ? 'bg-[#0F172A] text-[#FFFFFF]' : 'bg-[#0145F2] text-[#FFFFFF]'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
});
