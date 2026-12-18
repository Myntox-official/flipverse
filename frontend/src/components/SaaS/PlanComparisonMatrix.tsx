import React, { useMemo, useState } from 'react';
import { Check, Filter, Minus } from 'lucide-react';
import {
  PLAN_COMPARISON_SECTIONS,
  type ComparisonCellValue
} from '../../features/home/data/pricing.data';
import type { PlanTier } from '../../types';
import { cn } from '../../utils/cn';

export interface PlanComparisonMatrixProps {
  id?: string;
  currentPlan?: PlanTier | null;
}

const CellContent: React.FC<{ value: ComparisonCellValue; highlighted?: boolean }> = ({
  value,
  highlighted = false
}) => {
  if (typeof value === 'boolean') {
    return value ? (
      <span
        className={cn(
          'inline-flex items-center justify-center w-5 h-5 rounded-full',
          highlighted ? 'bg-[#0145F2] text-[#FFFFFF]' : 'bg-[#EEF3FF] text-[#0145F2]'
        )}
        aria-label="Included"
      >
        <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
      </span>
    ) : (
      <span
        className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#F8FAFC] text-[#94A3B8]"
        aria-label="Not included"
      >
        <Minus className="w-3 h-3" strokeWidth={1.75} />
      </span>
    );
  }

  return (
    <span
      className={cn(
        'text-xs font-semibold tabular-nums',
        highlighted ? 'text-[#0145F2]' : 'text-[#0F172A]'
      )}
    >
      {value}
    </span>
  );
};

export const PlanComparisonMatrix: React.FC<PlanComparisonMatrixProps> = ({
  id = 'plan-comparison-matrix',
  currentPlan = null
}) => {
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [differencesOnly, setDifferencesOnly] = useState<boolean>(false);

  const visibleSections = useMemo(() => {
    return PLAN_COMPARISON_SECTIONS.filter((sec) => activeCategory === 'all' || sec.id === activeCategory)
      .map((sec) => ({
        ...sec,
        rows: differencesOnly
          ? sec.rows.filter((row) => !(row.free === row.standard && row.standard === row.enterprise))
          : sec.rows
      }))
      .filter((sec) => sec.rows.length > 0);
  }, [activeCategory, differencesOnly]);

  const totalFeatureCount = useMemo(
    () => PLAN_COMPARISON_SECTIONS.reduce((acc, s) => acc + s.rows.length, 0),
    []
  );

  const highlightTier: PlanTier = currentPlan || 'standard';

  return (
    <section
      id={id}
      aria-labelledby="plan-comparison-heading"
      className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#FFFFFF] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h3 id="plan-comparison-heading" className="text-base font-extrabold text-[#0A1128]">
            Complete Feature Breakdown by Plan
          </h3>
          <p className="text-xs text-[#5A657D] mt-0.5">
            Every publishing, sharing, security, branding, analytics, and team capability compared side by side.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setDifferencesOnly((prev) => !prev)}
          aria-pressed={differencesOnly}
          className={cn(
            'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition self-start lg:self-auto',
            differencesOnly
              ? 'bg-[#EEF3FF] border-[#0145F2]/30 text-[#0145F2]'
              : 'bg-[#F8FAFC] border-[#DCE3EC] text-[#475569] hover:text-[#0A1128]'
          )}
        >
          <Filter className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span>{differencesOnly ? 'Showing Plan Differences' : 'Show Differences Only'}</span>
        </button>
      </div>

      {/* Category filter bar */}
      <div className="px-5 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveCategory('all')}
          className={cn(
            'px-2.5 py-1 rounded-md text-xs font-bold transition',
            activeCategory === 'all'
              ? 'bg-[#0145F2] text-[#FFFFFF]'
              : 'bg-[#FFFFFF] border border-[#DCE3EC] text-[#475569] hover:text-[#0A1128]'
          )}
        >
          All Features ({totalFeatureCount})
        </button>
        {PLAN_COMPARISON_SECTIONS.map((sec) => (
          <button
            key={sec.id}
            type="button"
            onClick={() => setActiveCategory(sec.id)}
            className={cn(
              'px-2.5 py-1 rounded-md text-xs font-bold transition',
              activeCategory === sec.id
                ? 'bg-[#0145F2] text-[#FFFFFF]'
                : 'bg-[#FFFFFF] border border-[#DCE3EC] text-[#475569] hover:text-[#0A1128]'
            )}
          >
            {sec.title}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[640px]">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-[#FFFFFF]">
              <th scope="col" className="py-3 px-5 text-xs font-bold uppercase tracking-wider text-[#5A657D] w-[43%]">
                Capability
              </th>
              <th
                scope="col"
                className={cn(
                  'py-3 px-4 text-xs font-extrabold text-center w-[19%]',
                  highlightTier === 'free' ? 'bg-[#EEF3FF]/50 text-[#0145F2]' : 'text-[#0A1128]'
                )}
              >
                Free
              </th>
              <th
                scope="col"
                className={cn(
                  'py-3 px-4 text-xs font-extrabold text-center w-[19%]',
                  highlightTier === 'standard' ? 'bg-[#EEF3FF]/50 text-[#0145F2]' : 'text-[#0A1128]'
                )}
              >
                Standard
              </th>
              <th
                scope="col"
                className={cn(
                  'py-3 px-4 text-xs font-extrabold text-center w-[19%]',
                  highlightTier === 'enterprise' ? 'bg-[#EEF3FF]/50 text-[#0145F2]' : 'text-[#0A1128]'
                )}
              >
                Enterprise
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleSections.map((section) => (
              <React.Fragment key={section.id}>
                <tr className="bg-[#F8FAFC] border-y border-[#E2E8F0]">
                  <th
                    colSpan={4}
                    scope="colgroup"
                    className="py-2 px-5 text-[11px] font-extrabold uppercase tracking-wider text-[#475569]"
                  >
                    {section.title}
                  </th>
                </tr>
                {section.rows.map((row) => (
                  <tr
                    key={row.key}
                    className="border-b border-[#E2E8F0] last:border-b-0 hover:bg-[#F8FAFC]/70 transition-colors"
                  >
                    <th scope="row" className="py-3 px-5 font-normal align-top">
                      <p className="text-xs font-semibold text-[#0F172A]">{row.label}</p>
                      <p className="text-[11px] text-[#5A657D] leading-snug mt-0.5">{row.description}</p>
                    </th>
                    <td
                      className={cn(
                        'py-3 px-4 text-center align-middle',
                        highlightTier === 'free' && 'bg-[#EEF3FF]/30'
                      )}
                    >
                      <CellContent value={row.free} highlighted={highlightTier === 'free'} />
                    </td>
                    <td
                      className={cn(
                        'py-3 px-4 text-center align-middle',
                        highlightTier === 'standard' && 'bg-[#EEF3FF]/30'
                      )}
                    >
                      <CellContent value={row.standard} highlighted={highlightTier === 'standard'} />
                    </td>
                    <td
                      className={cn(
                        'py-3 px-4 text-center align-middle',
                        highlightTier === 'enterprise' && 'bg-[#EEF3FF]/30'
                      )}
                    >
                      <CellContent value={row.enterprise} highlighted={highlightTier === 'enterprise'} />
                    </td>
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
