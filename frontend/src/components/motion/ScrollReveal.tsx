import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';

export interface ScrollRevealProps {
  children: React.ReactNode;
  direction?: 'up' | 'down' | 'left' | 'right' | 'none';
  delayMs?: number;
  durationMs?: number;
  once?: boolean;
  threshold?: number;
  className?: string;
}

const HIDDEN_OFFSET: Record<NonNullable<ScrollRevealProps['direction']>, string> = {
  up: 'translate-y-3 scale-[0.99]',
  down: '-translate-y-3 scale-[0.99]',
  left: 'translate-x-3 scale-[0.99]',
  right: '-translate-x-3 scale-[0.99]',
  none: 'scale-[0.99]'
};

export const ScrollReveal: React.FC<ScrollRevealProps> = ({
  children,
  direction = 'up',
  delayMs = 0,
  durationMs = 520,
  once = true,
  threshold = 0.08,
  className
}) => {
  const ref = useRef<HTMLDivElement>(null);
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

    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      setSettled(true);
      return () => mq.removeEventListener('change', onMotionChange);
    }

    const rect = el.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.94) {
      setVisible(true);
      if (once) return () => mq.removeEventListener('change', onMotionChange);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight * 0.94) {
            setVisible(true);
            if (once) observer.unobserve(entry.target);
          } else if (!once) {
            setVisible(false);
            setSettled(false);
          }
        }
      },
      { threshold, rootMargin: '0px 0px -36px 0px' }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      mq.removeEventListener('change', onMotionChange);
    };
  }, [once, threshold]);

  if (reducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div
      ref={ref}
      onTransitionEnd={() => {
        if (visible) setSettled(true);
      }}
      style={{
        transitionDelay: visible ? `${delayMs}ms` : '0ms',
        transitionDuration: `${durationMs}ms`
      }}
      className={cn(
        'transition-[opacity,transform] ease-[cubic-bezier(0.16,1,0.3,1)]',
        !settled && 'will-change-[opacity,transform]',
        visible ? 'opacity-100 translate-x-0 translate-y-0 scale-100' : `opacity-0 ${HIDDEN_OFFSET[direction]}`,
        className
      )}
    >
      {children}
    </div>
  );
};
