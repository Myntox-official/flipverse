import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';
import {
  computeDropdownPosition,
  getNextEnabledOptionIndex,
  type DropdownPositionResult
} from './dropdownUtils';

export interface DropdownOption<T extends string | number = string> {
  value: T;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SelectDropdownProps<T extends string | number = string> {
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<DropdownOption<T>>;
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  align?: 'left' | 'right';
  fullWidth?: boolean;
  disabled?: boolean;
  minMenuWidth?: number;
  className?: string;
  menuClassName?: string;
}

export function SelectDropdown<T extends string | number = string>({
  value,
  onChange,
  options,
  id,
  ariaLabel,
  placeholder = 'Select option',
  size = 'md',
  align = 'left',
  fullWidth = false,
  disabled = false,
  minMenuWidth,
  className,
  menuClassName
}: SelectDropdownProps<T>) {
  const generatedId = useId();
  const listboxId = `${id || generatedId}-listbox`;
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [coords, setCoords] = useState<DropdownPositionResult | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(280, options.length * 40 + 16);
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
          minWidth: minMenuWidth ?? Math.max(rect.width, 152),
          align
        }
      )
    );
  }, [align, minMenuWidth, options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleViewportChange = () => updatePosition();
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [open, updatePosition]);

  const selectByIndex = (idx: number) => {
    const chosen = options[idx];
    if (!chosen || chosen.disabled) return;
    onChange(chosen.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const openMenu = () => {
    if (disabled) return;
    const initial =
      selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : getNextEnabledOptionIndex(options, -1, 'first');
    setActiveIndex(initial);
    setOpen(true);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => getNextEnabledOptionIndex(options, prev, 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => getNextEnabledOptionIndex(options, prev, -1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(getNextEnabledOptionIndex(options, -1, 'first'));
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(getNextEnabledOptionIndex(options, -1, 'last'));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (activeIndex >= 0) selectByIndex(activeIndex);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  const sizeClasses =
    size === 'sm'
      ? 'min-h-[32px] px-2.5 py-1 text-[11px] gap-1.5'
      : 'min-h-[42px] px-3 py-2 text-xs gap-2';

  const menuContent = (
    <AnimatePresence>
      {open && coords && (
        <motion.div
          ref={menuRef}
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          initial={{ opacity: 0, y: coords.placement === 'top' ? 6 : -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: coords.placement === 'top' ? 6 : -6, scale: 0.98 }}
          transition={{ duration: 0.14, ease: 'easeOut' }}
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: coords.width,
            maxHeight: coords.maxHeight,
            zIndex: 90
          }}
          className={cn(
            'overflow-y-auto rounded-lg border border-slate-200/90 bg-[#FFFFFF] p-1.5 shadow-[0_16px_40px_rgba(15,23,42,0.14)]',
            menuClassName
          )}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === activeIndex;
            return (
              <button
                key={String(opt.value)}
                id={`${listboxId}-opt-${idx}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onMouseEnter={() => {
                  if (!opt.disabled) setActiveIndex(idx);
                }}
                onClick={() => selectByIndex(idx)}
                className={cn(
                  'w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition',
                  opt.disabled && 'opacity-45 cursor-not-allowed',
                  isSelected
                    ? 'bg-[#EEF3FF] text-[#0145F2] font-bold'
                    : isHighlighted
                      ? 'bg-[#EDF1F5] text-[#0F172A] font-semibold'
                      : 'text-[#0F172A] hover:bg-[#EDF1F5] font-semibold'
                )}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                  <span className="min-w-0">
                    <span className="block truncate">{opt.label}</span>
                    {opt.description && (
                      <span className="block text-[10px] font-normal text-[#64748B] truncate mt-0.5">
                        {opt.description}
                      </span>
                    )}
                  </span>
                </span>
                {isSelected && <Check className="w-3.5 h-3.5 text-[#0145F2] shrink-0" />}
              </button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={cn(
          'inline-flex items-center justify-between rounded-lg border bg-[#FFFFFF] font-semibold text-[#0F172A] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
          fullWidth ? 'w-full' : 'w-auto',
          open
            ? 'border-[#0145F2] ring-2 ring-[#0145F2]/15 text-[#0145F2]'
            : 'border-slate-200/90 hover:border-slate-300',
          disabled && 'opacity-50 cursor-not-allowed bg-[#EDF1F5]',
          sizeClasses,
          className
        )}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {selectedOption?.icon && <span className="shrink-0">{selectedOption.icon}</span>}
          <span className={cn('truncate', !selectedOption && 'text-[#64748B]')}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={cn(
            'w-3.5 h-3.5 text-[#64748B] shrink-0 transition-transform duration-150',
            open && 'rotate-180 text-[#0145F2]'
          )}
        />
      </button>
      {typeof document !== 'undefined' ? createPortal(menuContent, document.body) : null}
    </>
  );
}

export interface DropdownMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  danger?: boolean;
  muted?: boolean;
  active?: boolean;
  divided?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface DropdownMenuProps {
  trigger?: (props: { open: boolean; toggle: () => void }) => React.ReactNode;
  isOpen?: boolean;
  anchorEl?: HTMLElement | null;
  onClose?: () => void;
  header?: React.ReactNode;
  items: ReadonlyArray<DropdownMenuItem>;
  ariaLabel?: string;
  align?: 'left' | 'right';
  minMenuWidth?: number;
  maxAllowedHeight?: number;
  menuClassName?: string;
}

export const DropdownMenu: React.FC<DropdownMenuProps> = ({
  trigger,
  isOpen: controlledOpen,
  anchorEl = null,
  onClose,
  header,
  items,
  ariaLabel = 'Menu options',
  align = 'right',
  minMenuWidth = 188,
  maxAllowedHeight = 380,
  menuClassName
}) => {
  const isControlled = controlledOpen !== undefined;
  const [internalOpen, setInternalOpen] = useState(false);
  const open = isControlled ? controlledOpen : internalOpen;

  const closeMenu = useCallback(() => {
    if (isControlled) {
      onClose?.();
    } else {
      setInternalOpen(false);
    }
  }, [isControlled, onClose]);

  const [coords, setCoords] = useState<DropdownPositionResult | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = useCallback(() => {
    const el = anchorEl || wrapperRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(maxAllowedHeight, items.length * 42 + (header ? 64 : 16));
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
          minWidth: minMenuWidth,
          align,
          maxAllowedHeight
        }
      )
    );
  }, [align, anchorEl, header, items.length, maxAllowedHeight, minMenuWidth]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        wrapperRef.current?.contains(target) ||
        anchorEl?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu();
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu();
    };
    const handleViewportChange = () => updatePosition();
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [anchorEl, closeMenu, open, updatePosition]);

  const panel = (
    <AnimatePresence>
      {open && coords && (
        <motion.div
          ref={menuRef}
          role="menu"
          aria-label={ariaLabel}
          initial={{ opacity: 0, y: coords.placement === 'top' ? 6 : -6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: coords.placement === 'top' ? 6 : -6, scale: 0.97 }}
          transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: coords.width,
            maxHeight: coords.maxHeight,
            zIndex: 90
          }}
          className={cn(
            'overflow-y-auto rounded-lg border border-slate-200/90 bg-[#FFFFFF] shadow-[0_16px_40px_rgba(15,23,42,0.14)]',
            menuClassName
          )}
        >
          {header && (
            <div className="px-3.5 py-2.5 border-b border-slate-200/80 bg-[#EDF1F5]/65">
              {header}
            </div>
          )}
          <div className="p-1.5 space-y-0.5">
            {items.map((item) => (
              <React.Fragment key={item.id}>
                {item.divided && <div className="my-1 border-t border-slate-200/80" />}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    if (item.disabled) return;
                    closeMenu();
                    item.onSelect();
                  }}
                  className={cn(
                    'w-full min-h-[38px] flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-all active:scale-[0.98]',
                    item.disabled && 'opacity-45 cursor-not-allowed',
                    item.danger
                      ? 'text-[#DC2626] hover:bg-red-50'
                      : item.active
                        ? 'bg-[#EEF3FF] text-[#0145F2] font-bold'
                        : item.muted
                          ? 'text-[#64748B] hover:bg-[#EDF1F5] hover:text-[#0F172A]'
                          : 'text-[#0F172A] hover:bg-[#EEF3FF] hover:text-[#0145F2]'
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {item.icon && <span className="shrink-0">{item.icon}</span>}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge && <span className="shrink-0">{item.badge}</span>}
                </button>
              </React.Fragment>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      {trigger && (
        <div ref={wrapperRef} className="inline-block">
          {trigger({
            open,
            toggle: () => (isControlled ? (open ? onClose?.() : undefined) : setInternalOpen((v) => !v))
          })}
        </div>
      )}
      {typeof document !== 'undefined' ? createPortal(panel, document.body) : null}
    </>
  );
};
