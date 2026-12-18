import React, { useState } from 'react';
import { cn } from '../../utils/cn';
import { computeSliderPercentage } from './sliderUtils';

export interface RangeSliderProps {
  id?: string;
  ariaLabel?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  className?: string;
}

export const RangeSlider: React.FC<RangeSliderProps> = ({
  id,
  ariaLabel,
  min,
  max,
  step = 1,
  value,
  onChange,
  disabled = false,
  className
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const safeValue = Number.isFinite(value) ? value : min;
  const pct = computeSliderPercentage(safeValue, min, max);

  return (
    <div
      className={cn(
        'relative flex items-center h-6 w-full select-none group',
        disabled && 'opacity-50 pointer-events-none',
        className
      )}
    >
      <div className="relative w-full h-1.5 rounded-full bg-[#DCE3EC] overflow-hidden">
        <div
          style={{ width: `${pct}%` }}
          className={cn(
            'absolute inset-y-0 left-0 rounded-full bg-[#0145F2]',
            isDragging ? 'transition-none' : 'transition-[width] duration-150 ease-out'
          )}
        />
      </div>

      <div
        aria-hidden="true"
        style={{ left: `calc(${pct}% - 9px)` }}
        className={cn(
          'pointer-events-none absolute top-1/2 -translate-y-1/2 h-[18px] w-[18px] rounded-full bg-[#FFFFFF] border-2 border-[#0145F2] shadow-[0_2px_8px_rgba(1,69,242,0.28)]',
          isDragging ? 'transition-transform duration-75' : 'transition-all duration-150 ease-out',
          isDragging
            ? 'scale-125 ring-4 ring-[#0145F2]/20'
            : isFocused
              ? 'scale-110 ring-4 ring-[#0145F2]/20'
              : 'group-hover:scale-110 group-hover:ring-4 group-hover:ring-[#0145F2]/12'
        )}
      />

      <input
        id={id}
        type="range"
        aria-label={ariaLabel}
        min={min}
        max={max}
        step={step}
        value={safeValue}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={() => setIsDragging(true)}
        onPointerUp={() => setIsDragging(false)}
        onPointerCancel={() => setIsDragging(false)}
        onBlur={() => {
          setIsDragging(false);
          setIsFocused(false);
        }}
        onFocus={() => setIsFocused(true)}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer m-0"
      />
    </div>
  );
};
