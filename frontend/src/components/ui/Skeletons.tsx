import React from 'react';
import type { GridDensity } from '../Dashboard/FlipbookGrid';

export const FlipbookCardSkeleton: React.FC = () => (
  <div
    aria-hidden="true"
    className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 shadow-card overflow-hidden flex flex-col justify-between"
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
    <div role="status" aria-busy="true" aria-live="polite" className={gridClasses}>
      <span className="sr-only">Loading workspace flipbooks...</span>
      {Array.from({ length: count }).map((_, idx) => (
        <FlipbookCardSkeleton key={idx} />
      ))}
    </div>
  );
};

export const DashboardTableSkeleton: React.FC<{ rows?: number }> = ({ rows = 6 }) => (
  <div
    role="status"
    aria-busy="true"
    aria-live="polite"
    className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 shadow-card overflow-hidden"
  >
    <span className="sr-only">Loading flipbook list...</span>
    <div className="px-5 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] grid grid-cols-12 gap-4">
      <div className="col-span-5 h-3.5 w-28 rounded fv-shimmer" />
      <div className="col-span-2 h-3.5 w-16 rounded fv-shimmer" />
      <div className="col-span-2 h-3.5 w-16 rounded fv-shimmer" />
      <div className="col-span-3 h-3.5 w-20 ml-auto rounded fv-shimmer" />
    </div>
    <div className="divide-y divide-[#E2E8F0]">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="px-5 py-3.5 grid grid-cols-12 gap-4 items-center">
          <div className="col-span-5 flex items-center gap-3 min-w-0">
            <div className="w-10 h-[52px] rounded-lg fv-shimmer shrink-0" />
            <div className="flex-1 space-y-2 min-w-0">
              <div className="h-3.5 w-3/4 rounded fv-shimmer" />
              <div className="h-3 w-1/2 rounded fv-shimmer" />
            </div>
          </div>
          <div className="col-span-2">
            <div className="h-6 w-20 rounded-md fv-shimmer" />
          </div>
          <div className="col-span-2 space-y-1.5">
            <div className="h-3 w-16 rounded fv-shimmer" />
            <div className="h-2.5 w-12 rounded fv-shimmer" />
          </div>
          <div className="col-span-3 flex items-center justify-end gap-2">
            <div className="h-8 w-16 rounded-lg fv-shimmer" />
            <div className="h-8 w-8 rounded-lg fv-shimmer" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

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

export const AnalyticsSkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-live="polite"
    className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6"
  >
    <span className="sr-only">Loading reader telemetry and analytics...</span>
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg fv-shimmer" />
        <div className="space-y-2">
          <div className="h-5 w-48 rounded fv-shimmer" />
          <div className="h-3.5 w-32 rounded fv-shimmer" />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <div className="h-9 w-40 rounded-lg fv-shimmer" />
        <div className="h-9 w-24 rounded-lg fv-shimmer" />
      </div>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[1, 2, 3, 4].map((n) => (
        <div
          key={n}
          className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] p-5 flex items-center gap-4"
        >
          <div className="w-12 h-12 rounded-lg fv-shimmer shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-20 rounded fv-shimmer" />
            <div className="h-6 w-16 rounded fv-shimmer" />
          </div>
        </div>
      ))}
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="h-4 w-40 rounded fv-shimmer" />
          <div className="h-7 w-32 rounded-lg fv-shimmer" />
        </div>
        <div className="h-64 w-full rounded-lg fv-shimmer" />
      </div>
      <div className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] p-5 space-y-4">
        <div className="h-4 w-32 rounded fv-shimmer" />
        <div className="w-36 h-36 mx-auto rounded-full fv-shimmer" />
        <div className="space-y-2">
          <div className="h-4 w-full rounded fv-shimmer" />
          <div className="h-4 w-5/6 rounded fv-shimmer" />
        </div>
      </div>
    </div>
  </div>
);

export const PricingSkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-live="polite"
    className="grid grid-cols-1 lg:grid-cols-3 gap-6"
  >
    <span className="sr-only">Loading subscription plans...</span>
    {[1, 2, 3].map((n) => (
      <div
        key={n}
        className="h-[480px] rounded-lg bg-[#FFFFFF] border border-[#DCE3EC] p-6 flex flex-col justify-between"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="h-5 w-24 rounded fv-shimmer" />
            <div className="h-5 w-16 rounded-md fv-shimmer" />
          </div>
          <div className="h-9 w-28 rounded fv-shimmer" />
          <div className="h-3.5 w-full rounded fv-shimmer" />
          <div className="grid grid-cols-3 gap-2 pt-2">
            <div className="h-12 rounded-lg fv-shimmer" />
            <div className="h-12 rounded-lg fv-shimmer" />
            <div className="h-12 rounded-lg fv-shimmer" />
          </div>
          <div className="space-y-2.5 pt-3 border-t border-[#E2E8F0]">
            {[1, 2, 3, 4, 5].map((r) => (
              <div key={r} className="flex items-center gap-2.5">
                <div className="w-4 h-4 rounded-full fv-shimmer shrink-0" />
                <div className="h-3.5 flex-1 rounded fv-shimmer" />
              </div>
            ))}
          </div>
        </div>
        <div className="h-10 w-full rounded-lg fv-shimmer" />
      </div>
    ))}
  </div>
);

export const BillingSkeleton: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-live="polite"
    className="grid grid-cols-1 lg:grid-cols-3 gap-6"
  >
    <span className="sr-only">Loading billing overview...</span>
    <div className="lg:col-span-2 bg-[#FFFFFF] rounded-lg border border-slate-200/80 p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="h-3 w-28 rounded fv-shimmer" />
          <div className="h-7 w-40 rounded fv-shimmer" />
        </div>
        <div className="h-9 w-28 rounded-lg fv-shimmer" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
        <div className="h-20 rounded-lg fv-shimmer" />
        <div className="h-20 rounded-lg fv-shimmer" />
        <div className="h-20 rounded-lg fv-shimmer" />
      </div>
      <div className="h-24 rounded-lg fv-shimmer" />
    </div>
    <div className="bg-[#FFFFFF] rounded-lg border border-slate-200/80 p-6 space-y-4">
      <div className="h-4 w-32 rounded fv-shimmer" />
      <div className="h-14 rounded-lg fv-shimmer" />
      <div className="h-14 rounded-lg fv-shimmer" />
      <div className="h-10 w-full rounded-lg fv-shimmer" />
    </div>
  </div>
);

export const InviteSkeleton: React.FC = () => (
  <div role="status" aria-busy="true" aria-live="polite" className="space-y-5">
    <span className="sr-only">Validating invitation...</span>
    <div className="flex items-center gap-3">
      <div className="w-11 h-11 rounded-lg fv-shimmer shrink-0" />
      <div className="flex-1 space-y-2">
        <div className="h-4 w-44 rounded fv-shimmer" />
        <div className="h-3 w-36 rounded fv-shimmer" />
      </div>
    </div>
    <div className="space-y-2.5 pt-2">
      <div className="h-3 w-52 rounded fv-shimmer" />
      <div className="h-10 w-full rounded-lg fv-shimmer" />
      <div className="h-10 w-full rounded-lg fv-shimmer" />
    </div>
  </div>
);

export const TeamRosterSkeleton: React.FC<{ rows?: number }> = ({ rows = 3 }) => (
  <div role="status" aria-busy="true" aria-live="polite" className="divide-y divide-[#DCE3EC]">
    <span className="sr-only">Loading organization roster...</span>
    {Array.from({ length: rows }).map((_, idx) => (
      <div key={idx} className="py-3 flex items-center justify-between gap-3">
        <div className="space-y-1.5 flex-1">
          <div className="h-3.5 w-44 rounded fv-shimmer" />
          <div className="h-3 w-28 rounded fv-shimmer" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-24 rounded-lg fv-shimmer" />
          <div className="h-8 w-8 rounded-lg fv-shimmer" />
        </div>
      </div>
    ))}
  </div>
);