import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';

export interface StaggerRevealProps {
  children: React.ReactNode;
  staggerMs?: number;
  maxDelayMs?: number;
  durationMs?: number;
  direction?: 'up' | 'down' | 'left' | 'right' | 'none';
  className?: string;
  itemClassName?: string;
  getItemClassName?: (index: number) => string | undefined;
}

const HIDDEN_OFFSET: Record<NonNullable<StaggerRevealProps['direction']>, string> = {
  up: 'translate-y-3 scale-[0.99]',
  down: '-translate-y-3 scale-[0.99]',
  left: 'translate-x-3 scale-[0.99]',
  right: '-translate-x-3 scale-[0.99]',
  none: 'scale-[0.99]'
};

export const StaggerReveal: React.FC<StaggerRevealProps> = ({
  children,
  staggerMs = 55,
  maxDelayMs = 280,
  durationMs = 520,
  direction = 'up',
  className,
  itemClassName,
  getItemClassName
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [visible, setVisible] = useState<boolean>(reducedMotion);
  const [settled, setSettled] = useState<boolean>(reducedMotion);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotionChange = (evt: MediaQueryListEvent) => {
      setReducedMotion(evt.matches);
      if (evt.matches) {
        setVisible(true);
        setSettled(true);
      }
    };
    mq.addEventListener('change', onMotionChange);
    if (mq.matches) {
      setReducedMotion(true);
      setVisible(true);
      setSettled(true);
      return () => mq.removeEventListener('change', onMotionChange);
    }

    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      setSettled(true);
      return () => mq.removeEventListener('change', onMotionChange);
    }

    const rect = el.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.94) {
      setVisible(true);
      return () => mq.removeEventListener('change', onMotionChange);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight * 0.94) {
            setVisible(true);
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.05, rootMargin: '0px 0px -36px 0px' }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      mq.removeEventListener('change', onMotionChange);
    };
  }, []);

  const items = React.Children.toArray(children);

  if (reducedMotion) {
    return (
      <div className={className}>
        {items.map((child, idx) => (
          <div
            key={React.isValidElement(child) && child.key !== null ? child.key : idx}
            className={cn(itemClassName, getItemClassName?.(idx))}
          >
            {child}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div ref={containerRef} className={className}>
      {items.map((child, idx) => {
        const delay = Math.min(idx * staggerMs, maxDelayMs);
        const isLast = idx === items.length - 1;

        return (
          <div
            key={React.isValidElement(child) && child.key !== null ? child.key : idx}
            onTransitionEnd={() => {
              if (visible && isLast) setSettled(true);
            }}
            style={{
              transitionDelay: visible ? `${delay}ms` : '0ms',
              transitionDuration: `${durationMs}ms`
            }}
            className={cn(
              'transition-[opacity,transform] ease-[cubic-bezier(0.16,1,0.3,1)]',
              !settled && 'will-change-[opacity,transform]',
              visible
                ? 'opacity-100 translate-x-0 translate-y-0 scale-100'
                : `opacity-0 ${HIDDEN_OFFSET[direction]}`,
              itemClassName,
              getItemClassName?.(idx)
            )}
          >
            {child}
          </div>
        );
      })}
    </div>
  );
};
