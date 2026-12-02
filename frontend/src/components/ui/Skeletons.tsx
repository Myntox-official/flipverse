import React from 'react';
import type { GridDensity } from '../Dashboard/FlipbookGrid';

export const FlipbookCardSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 shadow-[0_8px_24px_rgb(15,23,42,0.04)] overflow-hidden flex flex-col justify-between"
  >
    <div className="relative m-3 mb-0 rounded-lg bg-[#EDF1F5] aspect-[16/11] p-4 border border-slate-200/80 flex items-center justify-center">
      <div className="w-24 h-32 rounded-lg fv-shimmer" />
      <div className="absolute top-2.5 left-2.5 h-5 w-16 rounded-lg fv-shimmer" />
      <div className="absolute top-2.5 right-2.5 h-8 w-8 rounded-lg fv-shimmer" />
    </div>
    <div className="p-4 flex items-end justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-2">
        <div className="h-4 w-4/5 rounded-md fv-shimmer" />
        <div className="h-3 w-1/2 rounded-md fv-shimmer" />
      </div>
      <div className="h-8 w-16 rounded-lg fv-shimmer shrink-0" />
    </div>
  </div>
);

export const DashboardGridSkeleton: React.FC<{ density?: GridDensity; count?: number }> = ({
  density = 'compact',
  count = 8
}) => {
  const gridClasses =
    density === 'large'
      ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6'
      : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-5';

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={gridClasses}
    >
      <span className="sr-only">Loading workspace flipbooks...</span>
      {Array.from({ length: count }).map((_, idx) => (
        <FlipbookCardSkeleton key={idx} />
      ))}
    </div>
  );
};

export const ViewerSkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-live="polite"
    className="min-h-screen bg-[#EDF1F5] flex flex-col"
  >
    <span className="sr-only">Loading flipbook viewer...</span>
    <div className="h-14 bg-[#FFFFFF] border-b border-[#DCE3EC] px-4 flex items-center justify-between">
      <div className="h-6 w-36 rounded-md fv-shimmer" />
      <div className="flex items-center gap-2">
        <div className="h-8 w-20 rounded-lg fv-shimmer" />
        <div className="h-8 w-8 rounded-lg fv-shimmer" />
      </div>
    </div>
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="w-full max-w-4xl aspect-[16/10] bg-[#FFFFFF] rounded-lg border border-slate-200/80 shadow-card p-6 flex items-center justify-center">
        <div className="w-full h-full rounded-lg fv-shimmer" />
      </div>
    </div>
  </div>
);

export const EditorSkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-live="polite"
    className="min-h-screen bg-[#EDF1F5] flex flex-col"
  >
    <span className="sr-only">Loading Flipverse Studio...</span>
    <div className="h-14 bg-[#FFFFFF] border-b border-[#DCE3EC] px-4 flex items-center justify-between">
      <div className="h-6 w-44 rounded-md fv-shimmer" />
      <div className="flex items-center gap-2">
        <div className="h-8 w-24 rounded-lg fv-shimmer" />
        <div className="h-8 w-24 rounded-lg fv-shimmer" />
      </div>
    </div>
    <div className="flex-1 flex overflow-hidden">
      <div className="hidden md:block w-72 bg-[#FFFFFF] border-r border-[#DCE3EC] p-4 space-y-3">
        <div className="h-9 w-full rounded-lg fv-shimmer" />
        <div className="h-24 w-full rounded-lg fv-shimmer" />
        <div className="h-24 w-full rounded-lg fv-shimmer" />
      </div>
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-3xl aspect-[16/10] bg-[#FFFFFF] rounded-lg border border-slate-200/80 shadow-card p-6">
          <div className="w-full h-full rounded-lg fv-shimmer" />
        </div>
      </div>
    </div>
  </div>
);
