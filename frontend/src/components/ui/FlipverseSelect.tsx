import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown, Search } from 'lucide-react';
import { POPOVER_SPRING } from '../../lib/motion';

export interface FlipverseSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  badge?: string;
  disabled?: boolean;
  disabledReason?: string;
  group?: string;
}

export interface FlipverseSelectProps<T extends string = string> {
  id?: string;
  value: T;
  onChange: (value: T) => void;
  options: FlipverseSelectOption<T>[];
  prefix?: string;
  placeholder?: string;
  leadingIcon?: React.ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  align?: 'left' | 'right';
  fullWidth?: boolean;
  minMenuWidth?: number;
  ariaLabel?: string;
  className?: string;
}

export function FlipverseSelect<T extends string = string>({
  id,
  value,
  onChange,
  options,
  prefix,
  placeholder = 'Select option',
  leadingIcon,
  searchable = false,
  searchPlaceholder = 'Filter options...',
  disabled = false,
  size = 'md',
  align = 'left',
  fullWidth = true,
  minMenuWidth = 200,
  ariaLabel,
  className = ''
}: FlipverseSelectProps<T>) {
  const instanceId = useId();
  const listboxId = `${id || instanceId}-listbox`;
  const hoverPillId = `${instanceId}-hover-pill`;

  const prefersReduced = Boolean(useReducedMotion());
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    placement: 'bottom' | 'top';
  }>({ top: 0, left: 0, width: 220, placement: 'bottom' });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const typeAheadRef = useRef<{ buffer: string; timer: number | null }>({ buffer: '', timer: null });

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.description?.toLowerCase().includes(q) ||
        o.group?.toLowerCase().includes(q)
    );
  }, [options, query]);

  const computePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const estimatedHeight = Math.min(300, filteredOptions.length * 44 + (searchable ? 52 : 14));
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipTop = spaceBelow < Math.min(240, estimatedHeight + 16) && rect.top > estimatedHeight;
    const width = Math.min(Math.max(rect.width, minMenuWidth), window.innerWidth - 24);
    const desiredLeft = align === 'right' ? rect.right - width : rect.left;
    const left = Math.max(12, Math.min(desiredLeft, window.innerWidth - width - 12));
    const top = flipTop
      ? Math.max(12, rect.top - estimatedHeight - gap)
      : rect.bottom + gap;

    setCoords({ top, left, width, placement: flipTop ? 'top' : 'bottom' });
  }, [align, filteredOptions.length, minMenuWidth, searchable]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    setQuery('');
    setActiveIndex(-1);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const openMenu = useCallback(() => {
    if (disabled) return;
    computePosition();
    const selectedIdx = options.findIndex((o) => o.value === value && !o.disabled);
    const firstEnabled = options.findIndex((o) => !o.disabled);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : firstEnabled);
    setOpen(true);
  }, [disabled, computePosition, options, value]);

  const handleSelect = useCallback(
    (opt: FlipverseSelectOption<T>) => {
      if (opt.disabled) return;
      onChange(opt.value);
      closeMenu(true);
    },
    [onChange, closeMenu]
  );

  useEffect(() => {
    if (open && searchable) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open, searchable]);

  useEffect(() => {
    if (!open) return;

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        closeMenu(false);
      }
    };
    const onResize = () => computePosition();
    const onScroll = (e: Event) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      closeMenu(false);
    };

    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);

    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, computePosition, closeMenu]);

  const moveHighlight = useCallback(
    (delta: 1 | -1) => {
      if (filteredOptions.length === 0) return;
      let next = activeIndex;
      for (let i = 0; i < filteredOptions.length; i++) {
        next = (next + delta + filteredOptions.length) % filteredOptions.length;
        if (!filteredOptions[next].disabled) {
          setActiveIndex(next);
          return;
        }
      }
    },
    [activeIndex, filteredOptions]
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveHighlight(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        moveHighlight(-1);
        break;
      case 'Home': {
        e.preventDefault();
        const first = filteredOptions.findIndex((o) => !o.disabled);
        if (first >= 0) setActiveIndex(first);
        break;
      }
      case 'End': {
        e.preventDefault();
        for (let i = filteredOptions.length - 1; i >= 0; i--) {
          if (!filteredOptions[i].disabled) {
            setActiveIndex(i);
            break;
          }
        }
        break;
      }
      case 'Enter':
      case ' ':
        if (searchable && e.key === ' ' && document.activeElement === searchInputRef.current) return;
        e.preventDefault();
        if (activeIndex >= 0 && filteredOptions[activeIndex]) {
          handleSelect(filteredOptions[activeIndex]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        closeMenu(true);
        break;
      case 'Tab':
        closeMenu(false);
        break;
      default:
        if (
          !searchable &&
          e.key.length === 1 &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey
        ) {
          if (typeAheadRef.current.timer) window.clearTimeout(typeAheadRef.current.timer);
          typeAheadRef.current.buffer += e.key.toLowerCase();
          const buf = typeAheadRef.current.buffer;
          const matchIdx = filteredOptions.findIndex(
            (o) => !o.disabled && o.label.toLowerCase().startsWith(buf)
          );
          if (matchIdx >= 0) setActiveIndex(matchIdx);
          typeAheadRef.current.timer = window.setTimeout(() => {
            typeAheadRef.current.buffer = '';
          }, 500);
        }
        break;
    }
  };

  const activeOptionId =
    open && activeIndex >= 0 && filteredOptions[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  const heightClass = size === 'sm' ? 'h-9 px-3 text-xs' : 'h-10 px-3.5 text-sm';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel ?? prefix ?? placeholder}
        disabled={disabled}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={`inline-flex ${fullWidth ? 'w-full' : 'w-auto'} items-center justify-between gap-2 rounded-lg border bg-[#FFFFFF] text-left transition-all duration-150 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 ${heightClass} ${
          open
            ? 'border-[#0145F2] ring-2 ring-[#0145F2]/15 shadow-sm'
            : 'border-[#E2E8F0] hover:border-slate-300 focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/15'
        } ${className}`}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {(selectedOption?.icon ?? leadingIcon) && (
            <span className="shrink-0 text-slate-500">
              {selectedOption?.icon ?? leadingIcon}
            </span>
          )}
          {prefix && (
            <span className="shrink-0 font-normal text-slate-500">{prefix}</span>
          )}
          <span
            className={`truncate font-medium ${
              selectedOption ? 'text-[#0F172A]' : 'text-[#5A657D]'
            }`}
          >
            {selectedOption?.label ?? placeholder}
          </span>
        </span>

        <motion.span
          aria-hidden="true"
          animate={{ rotate: open ? 180 : 0 }}
          transition={
            prefersReduced
              ? { duration: 0 }
              : { type: 'spring', stiffness: 380, damping: 26 }
          }
          className="shrink-0 text-slate-400"
        >
          <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
        </motion.span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                id={listboxId}
                role="listbox"
                onKeyDown={handleKeyDown}
                style={{
                  top: coords.top,
                  left: coords.left,
                  width: coords.width
                }}
                initial={
                  prefersReduced
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        scale: 0.96,
                        y: coords.placement === 'bottom' ? -6 : 6
                      }
                }
                animate={
                  prefersReduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }
                }
                exit={
                  prefersReduced
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        scale: 0.97,
                        y: coords.placement === 'bottom' ? -4 : 4
                      }
                }
                transition={
                  prefersReduced
                    ? { duration: 0.1 }
                    : POPOVER_SPRING
                }
                className={`fixed z-[120] rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] shadow-popover overflow-hidden ${
                  coords.placement === 'top' ? 'origin-bottom' : 'origin-top'
                }`}
              >
                {searchable && (
                  <div className="border-b border-slate-100 p-2 bg-[#F8FAFC]">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={query}
                        onChange={(e) => {
                          setQuery(e.target.value);
                          setActiveIndex(0);
                        }}
                        placeholder={searchPlaceholder}
                        className="h-8 w-full rounded-md border border-[#E2E8F0] bg-[#FFFFFF] pl-8 pr-2.5 text-xs text-[#0F172A] placeholder:text-[#5A657D] focus:border-[#0145F2] focus:outline-none focus:ring-2 focus:ring-[#0145F2]/15"
                      />
                    </div>
                  </div>
                )}

                <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
                  {filteredOptions.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-slate-500">
                      No matching options
                    </div>
                  ) : (
                    filteredOptions.map((opt, idx) => {
                      const isSelected = opt.value === value;
                      const isHighlighted = idx === activeIndex;
                      const prevGroup = idx > 0 ? filteredOptions[idx - 1].group : undefined;
                      const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup);

                      return (
                        <React.Fragment key={opt.value}>
                          {showGroupHeader && (
                            <div
                              className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#5A657D] ${
                                idx > 0 ? 'mt-1 border-t border-slate-100 pt-2' : ''
                              }`}
                            >
                              {opt.group}
                            </div>
                          )}
                          <button
                            id={`${listboxId}-opt-${idx}`}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            aria-disabled={opt.disabled}
                            disabled={opt.disabled}
                            title={opt.disabled ? opt.disabledReason : undefined}
                            onMouseEnter={() => {
                              if (!opt.disabled) setActiveIndex(idx);
                            }}
                            onClick={() => handleSelect(opt)}
                            className={`relative flex w-full items-center justify-between gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors focus:outline-none ${
                              opt.disabled
                                ? 'cursor-not-allowed text-slate-400 opacity-60'
                                : isSelected
                                  ? 'text-[#0145F2]'
                                  : 'text-[#475569]'
                            }`}
                          >
                            {isHighlighted && !opt.disabled && (
                              <motion.span
                                layoutId={hoverPillId}
                                transition={
                                  prefersReduced
                                    ? { duration: 0 }
                                    : POPOVER_SPRING
                                }
                                className="absolute inset-0 rounded-md bg-[#0145F2]/[0.07]"
                                aria-hidden="true"
                              />
                            )}

                            <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                              {opt.icon && (
                                <span
                                  className={`shrink-0 ${
                                    isSelected ? 'text-[#0145F2]' : 'text-slate-400'
                                  }`}
                                >
                                  {opt.icon}
                                </span>
                              )}
                              <span className="min-w-0">
                                <span className="block truncate text-xs sm:text-sm font-medium leading-tight">
                                  {opt.label}
                                </span>
                                {(opt.description || (opt.disabled && opt.disabledReason)) && (
                                  <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                                    {opt.disabled && opt.disabledReason
                                      ? opt.disabledReason
                                      : opt.description}
                                  </span>
                                )}
                              </span>
                            </span>

                            <span className="relative z-10 flex items-center gap-1.5 shrink-0">
                              {opt.badge && (
                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                  {opt.badge}
                                </span>
                              )}
                              {isSelected && (
                                <svg
                                  width="15"
                                  height="15"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="#0145F2"
                                  strokeWidth="2.4"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <motion.path
                                    d="M5 13l4 4L19 7"
                                    initial={prefersReduced ? false : { pathLength: 0 }}
                                    animate={{ pathLength: 1 }}
                                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                                  />
                                </svg>
                              )}
                            </span>
                          </button>
                        </React.Fragment>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
