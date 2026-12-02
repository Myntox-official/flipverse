export interface DropdownRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface DropdownViewport {
  width: number;
  height: number;
}

export interface DropdownPositionResult {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export function computeDropdownPosition(
  trigger: DropdownRect,
  viewport: DropdownViewport,
  options: {
    estimatedHeight: number;
    minWidth?: number;
    align?: 'left' | 'right';
    gap?: number;
    margin?: number;
    maxAllowedHeight?: number;
  }
): DropdownPositionResult {
  const gap = options.gap ?? 6;
  const margin = options.margin ?? 8;
  const maxAllowed = options.maxAllowedHeight ?? 280;
  const width = Math.min(
    Math.max(trigger.width, options.minWidth ?? trigger.width),
    Math.max(120, viewport.width - margin * 2)
  );

  const rawLeft = options.align === 'right' ? trigger.right - width : trigger.left;
  const left = Math.max(margin, Math.min(rawLeft, viewport.width - width - margin));

  const spaceBelow = viewport.height - trigger.bottom - gap - margin;
  const spaceAbove = trigger.top - gap - margin;
  const openUpward = spaceBelow < Math.min(options.estimatedHeight, maxAllowed) && spaceAbove > spaceBelow;

  if (openUpward) {
    const maxHeight = Math.max(110, Math.min(maxAllowed, spaceAbove));
    const renderedHeight = Math.min(options.estimatedHeight, maxHeight);
    return {
      top: Math.max(margin, trigger.top - gap - renderedHeight),
      left,
      width,
      maxHeight,
      placement: 'top'
    };
  }

  return {
    top: trigger.bottom + gap,
    left,
    width,
    maxHeight: Math.max(110, Math.min(maxAllowed, spaceBelow)),
    placement: 'bottom'
  };
}

export function getNextEnabledOptionIndex<T extends { disabled?: boolean }>(
  items: ReadonlyArray<T>,
  currentIndex: number,
  direction: 1 | -1 | 'first' | 'last'
): number {
  if (items.length === 0) return -1;
  if (direction === 'first') {
    return items.findIndex((item) => !item.disabled);
  }
  if (direction === 'last') {
    for (let i = items.length - 1; i >= 0; i--) {
      if (!items[i].disabled) return i;
    }
    return -1;
  }

  const start = currentIndex < 0 || currentIndex >= items.length ? (direction === 1 ? -1 : 0) : currentIndex;
  for (let step = 1; step <= items.length; step++) {
    const next = (start + direction * step + items.length) % items.length;
    if (!items[next].disabled) return next;
  }
  return -1;
}
