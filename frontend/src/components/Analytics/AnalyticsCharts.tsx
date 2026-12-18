import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Monitor, Smartphone, Tablet } from 'lucide-react';
import { buildSmoothSvgPath, computeDropoffInsights } from '../../utils/telemetry';

export interface DailyActivityPoint {
  date: string;
  label?: string;
  views: number;
  turns: number;
  engagements: number;
}

export interface EngagementTrendChartProps {
  series: DailyActivityPoint[];
  chartType: 'area' | 'bars';
  isHourly?: boolean;
}

export const EngagementTrendChart: React.FC<EngagementTrendChartProps> = ({
  series,
  chartType,
  isHourly = false
}) => {
  const gradId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(760);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showViews, setShowViews] = useState(true);
  const [showTurns, setShowTurns] = useState(true);
  const [showActions, setShowActions] = useState(true);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 120) setChartWidth(Math.round(w));
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const height = 264;
  const padLeft = 34;
  const padRight = 14;
  const padTop = 26;
  const padBottom = 32;
  const innerW = Math.max(180, chartWidth - padLeft - padRight);
  const innerH = height - padTop - padBottom;
  const baselineY = padTop + innerH;

  const maxVal = useMemo(() => {
    return Math.max(
      1,
      ...series.map((d) =>
        Math.max(
          showViews ? d.views : 0,
          showTurns ? d.turns : 0,
          showActions ? d.engagements : 0
        )
      )
    );
  }, [series, showViews, showTurns, showActions]);

  const yTicks = useMemo(() => {
    const step = maxVal <= 4 ? 1 : Math.ceil(maxVal / 4);
    const top = step * 4;
    return [0, step, step * 2, step * 3, top];
  }, [maxVal]);

  const scaleMax = Math.max(1, yTicks[yTicks.length - 1]);
  const slotW = innerW / Math.max(1, series.length);

  const getSlotX = (idx: number) =>
    chartType === 'bars'
      ? padLeft + slotW * idx + slotW / 2
      : series.length === 1
        ? padLeft + innerW / 2
        : padLeft + (idx / (series.length - 1)) * innerW;

  const { viewPoints, turnPoints, actionPoints } = useMemo(() => {
    const slotX = (idx: number) =>
      chartType === 'bars'
        ? padLeft + slotW * idx + slotW / 2
        : series.length === 1
          ? padLeft + innerW / 2
          : padLeft + (idx / (series.length - 1)) * innerW;

    const views: { x: number; y: number }[] = [];
    const turns: { x: number; y: number }[] = [];
    const actions: { x: number; y: number }[] = [];
    for (let idx = 0; idx < series.length; idx += 1) {
      const d = series[idx];
      const x = slotX(idx);
      views.push({ x, y: baselineY - (d.views / scaleMax) * innerH });
      turns.push({ x, y: baselineY - (d.turns / scaleMax) * innerH });
      actions.push({ x, y: baselineY - (d.engagements / scaleMax) * innerH });
    }
    return { viewPoints: views, turnPoints: turns, actionPoints: actions };
  }, [series, chartType, padLeft, slotW, innerW, baselineY, scaleMax, innerH]);

  const viewPaths = useMemo(() => buildSmoothSvgPath(viewPoints, baselineY), [viewPoints, baselineY]);
  const turnPaths = useMemo(() => buildSmoothSvgPath(turnPoints, baselineY), [turnPoints, baselineY]);
  const actionPaths = useMemo(() => buildSmoothSvgPath(actionPoints), [actionPoints]);

  const activePoint = hoveredIdx !== null && series[hoveredIdx] ? series[hoveredIdx] : null;
  const activeX = hoveredIdx !== null ? getSlotX(hoveredIdx) : null;
  const tooltipLeft =
    activeX !== null ? Math.max(8, Math.min(chartWidth - 196, activeX - 92)) : 0;

  return (
    <div ref={containerRef} className="relative w-full select-none">
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setShowViews((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition ${
              showViews
                ? 'bg-[#EEF3FF] border-[#0145F2]/30 text-[#0A1128]'
                : 'bg-[#EDF1F5] border-transparent text-[#5A657D] opacity-60'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#0145F2]" />
            <span>Reader Views</span>
          </button>
          <button
            type="button"
            onClick={() => setShowTurns((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition ${
              showTurns
                ? 'bg-[#F0F9FF] border-[#0EA5E9]/30 text-[#0A1128]'
                : 'bg-[#EDF1F5] border-transparent text-[#5A657D] opacity-60'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#0EA5E9]" />
            <span>Page Turns</span>
          </button>
          <button
            type="button"
            onClick={() => setShowActions((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition ${
              showActions
                ? 'bg-[#ECFDF5] border-[#10B981]/30 text-[#0A1128]'
                : 'bg-[#EDF1F5] border-transparent text-[#5A657D] opacity-60'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]" />
            <span>Hotspots &amp; Downloads</span>
          </button>
        </div>

        <span className="text-[11px] text-[#5A657D]">
          {isHourly ? 'Last 24 hours (UTC bucket)' : 'Click legend items to filter series'}
        </span>
      </div>

      <div className="relative w-full">
        <AnimatePresence>
          {activePoint && (
            <motion.div
              key={activePoint.date}
              initial={{ opacity: 0, y: 4, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.14 }}
              style={{ left: tooltipLeft, top: 2 }}
              className="pointer-events-none absolute z-30 w-48 rounded-lg bg-[#0A1128]/95 backdrop-blur-md text-white p-2.5 shadow-xl border border-white/10 text-[11px] space-y-1"
            >
              <div className="font-bold text-white border-b border-white/10 pb-1 flex items-center justify-between">
                <span>{activePoint.label || activePoint.date}</span>
                {isHourly && <span className="text-[10px] text-slate-300 font-mono">{activePoint.date.slice(0, 10)}</span>}
              </div>
              {showViews && (
                <div className="flex items-center justify-between tabular-nums">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#3B82F6]" /> Views
                  </span>
                  <span className="font-extrabold text-white">{activePoint.views}</span>
                </div>
              )}
              {showTurns && (
                <div className="flex items-center justify-between tabular-nums">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#38BDF8]" /> Page Turns
                  </span>
                  <span className="font-extrabold text-white">{activePoint.turns}</span>
                </div>
              )}
              {showActions && (
                <div className="flex items-center justify-between tabular-nums">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#34D399]" /> Actions
                  </span>
                  <span className="font-extrabold text-white">{activePoint.engagements}</span>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <svg
          viewBox={`0 0 ${chartWidth} ${height}`}
          width="100%"
          height={height}
          className="block overflow-visible"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id={`views-fill-${gradId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0145F2" stopOpacity="0.32" />
              <stop offset="85%" stopColor="#0145F2" stopOpacity="0.04" />
              <stop offset="100%" stopColor="#0145F2" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`turns-fill-${gradId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0EA5E9" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`bar-views-${gradId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0145F2" />
              <stop offset="100%" stopColor="#3B82F6" />
            </linearGradient>
            <linearGradient id={`bar-turns-${gradId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0EA5E9" />
              <stop offset="100%" stopColor="#38BDF8" />
            </linearGradient>
          </defs>

          {yTicks.map((tick) => {
            const y = baselineY - (tick / scaleMax) * innerH;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  x2={chartWidth - padRight}
                  y1={y}
                  y2={y}
                  stroke={tick === 0 ? '#CBD5E1' : '#E2E8F0'}
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-[#5A657D] text-[10px] font-mono tabular-nums"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {activeX !== null && (
            <g>
              <rect
                x={Math.max(padLeft, activeX - Math.max(10, slotW * 0.45))}
                y={padTop}
                width={Math.max(20, slotW * 0.9)}
                height={innerH}
                rx={6}
                fill="#0145F2"
                fillOpacity={0.045}
              />
              <line
                x1={activeX}
                x2={activeX}
                y1={padTop}
                y2={baselineY}
                stroke="#0145F2"
                strokeOpacity={0.35}
                strokeDasharray="3 3"
                strokeWidth={1.5}
              />
            </g>
          )}

          {chartType === 'area' ? (
            <g>
              {showTurns && turnPaths.areaPath && (
                <motion.path
                  key={`turns-area-${series.length}-${scaleMax}`}
                  d={turnPaths.areaPath}
                  fill={`url(#turns-fill-${gradId})`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.4 }}
                />
              )}
              {showViews && viewPaths.areaPath && (
                <motion.path
                  key={`views-area-${series.length}-${scaleMax}`}
                  d={viewPaths.areaPath}
                  fill={`url(#views-fill-${gradId})`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.45 }}
                />
              )}
              {showTurns && turnPaths.linePath && (
                <motion.path
                  key={`turns-line-${series.length}-${scaleMax}`}
                  d={turnPaths.linePath}
                  fill="none"
                  stroke="#0EA5E9"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                  initial={{ pathLength: 0, opacity: 0.4 }}
                  animate={{ pathLength: 1, opacity: 0.95 }}
                  transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                />
              )}
              {showActions && actionPaths.linePath && (
                <motion.path
                  key={`actions-line-${series.length}-${scaleMax}`}
                  d={actionPaths.linePath}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                />
              )}
              {showViews && viewPaths.linePath && (
                <motion.path
                  key={`views-line-${series.length}-${scaleMax}`}
                  d={viewPaths.linePath}
                  fill="none"
                  stroke="#0145F2"
                  strokeWidth={2.75}
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
                />
              )}

              {series.map((d, idx) => {
                const isHovered = hoveredIdx === idx;
                const vp = viewPoints[idx];
                const tp = turnPoints[idx];
                return (
                  <g key={`dots-${d.date}`}>
                    {showViews && (d.views > 0 || isHovered) && (
                      <circle
                        cx={vp.x}
                        cy={vp.y}
                        r={isHovered ? 6 : 4}
                        fill={isHovered ? '#0145F2' : '#FFFFFF'}
                        stroke="#0145F2"
                        strokeWidth={isHovered ? 3 : 2.2}
                      />
                    )}
                    {showTurns && (d.turns > 0 || isHovered) && (
                      <circle
                        cx={tp.x}
                        cy={tp.y}
                        r={isHovered ? 5 : 3.2}
                        fill={isHovered ? '#0EA5E9' : '#FFFFFF'}
                        stroke="#0EA5E9"
                        strokeWidth={2}
                      />
                    )}
                  </g>
                );
              })}
            </g>
          ) : (
            <g>
              {series.map((d, idx) => {
                const cx = getSlotX(idx);
                const maxGroupW = Math.min(34, Math.max(8, slotW * 0.68));
                const activeSeriesCount =
                  (showViews ? 1 : 0) + (showTurns ? 1 : 0) + (showActions ? 1 : 0);
                const barW = Math.max(4, Math.min(14, maxGroupW / Math.max(1, activeSeriesCount) - 1.5));
                const groupTotalW = activeSeriesCount * barW + Math.max(0, activeSeriesCount - 1) * 2;
                let cursorX = cx - groupTotalW / 2;

                const bars: Array<{ key: string; h: number; x: number; fill: string; value: number }> = [];
                if (showViews) {
                  bars.push({
                    key: 'views',
                    value: d.views,
                    h: d.views > 0 ? Math.max(6, (d.views / scaleMax) * innerH) : 3,
                    x: cursorX,
                    fill: d.views > 0 ? `url(#bar-views-${gradId})` : '#E2E8F0'
                  });
                  cursorX += barW + 2;
                }
                if (showTurns) {
                  bars.push({
                    key: 'turns',
                    value: d.turns,
                    h: d.turns > 0 ? Math.max(6, (d.turns / scaleMax) * innerH) : 3,
                    x: cursorX,
                    fill: d.turns > 0 ? `url(#bar-turns-${gradId})` : '#E2E8F0'
                  });
                  cursorX += barW + 2;
                }
                if (showActions) {
                  bars.push({
                    key: 'actions',
                    value: d.engagements,
                    h: d.engagements > 0 ? Math.max(6, (d.engagements / scaleMax) * innerH) : 3,
                    x: cursorX,
                    fill: d.engagements > 0 ? '#10B981' : '#E2E8F0'
                  });
                }

                return (
                  <g key={`bars-${d.date}`}>
                    <rect
                      x={cx - maxGroupW / 2 - 2}
                      y={padTop}
                      width={maxGroupW + 4}
                      height={innerH}
                      rx={6}
                      fill="#F8FAFC"
                    />
                    {bars.map((b, bIdx) => (
                      <g key={b.key}>
                        <motion.rect
                          x={b.x}
                          width={barW}
                          rx={Math.min(4, barW / 2)}
                          initial={{ height: 0, y: baselineY }}
                          animate={{ height: b.h, y: baselineY - b.h }}
                          transition={{
                            duration: 0.45,
                            delay: Math.min(0.25, idx * 0.012 + bIdx * 0.03),
                            ease: [0.22, 1, 0.36, 1]
                          }}
                          fill={b.fill}
                        />
                        {b.value > 0 && (
                          <text
                            x={b.x + barW / 2}
                            y={baselineY - b.h - 5}
                            textAnchor="middle"
                            className="fill-[#0A1128] text-[9px] font-bold tabular-nums"
                          >
                            {b.value}
                          </text>
                        )}
                      </g>
                    ))}
                  </g>
                );
              })}
            </g>
          )}

          {series.map((d, idx) => {
            const x = getSlotX(idx);
            const hitW = Math.max(12, slotW);
            const step = series.length > 20 ? 4 : series.length > 14 ? 2 : 1;
            const showLabel = idx === 0 || idx === series.length - 1 || idx % step === 0;
            const axisText = d.label || d.date.slice(5);
            return (
              <g key={`axis-${d.date}`}>
                {showLabel && (
                  <text
                    x={x}
                    y={height - 8}
                    textAnchor="middle"
                    className={`text-[10px] font-mono ${
                      hoveredIdx === idx ? 'fill-[#0145F2] font-bold' : 'fill-[#5A657D]'
                    }`}
                  >
                    {axisText}
                  </text>
                )}
                <rect
                  x={x - hitW / 2}
                  y={padTop}
                  width={hitW}
                  height={innerH + padBottom}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(idx)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

export interface DeviceDistributionCardProps {
  devices: Array<{ name: string; count: number; percentage: number }>;
}

const DEVICE_STYLES: Record<string, { color: string; bg: string; icon: React.FC<{ className?: string }> }> = {
  Desktop: { color: '#0145F2', bg: 'bg-[#0145F2]', icon: Monitor },
  Mobile: { color: '#0EA5E9', bg: 'bg-[#0EA5E9]', icon: Smartphone },
  Tablet: { color: '#059669', bg: 'bg-[#059669]', icon: Tablet }
};

export const DeviceDonutChart: React.FC<DeviceDistributionCardProps> = ({ devices }) => {
  const [hoveredName, setHoveredName] = useState<string | null>(null);
  const total = devices.reduce((sum, d) => sum + d.count, 0);
  const radius = 44;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;
  const segments = devices.map((d) => {
    const fraction = total > 0 ? d.count / total : 0;
    const strokeLength = fraction * circumference;
    const offset = -cumulativeOffset;
    cumulativeOffset += strokeLength;
    return {
      ...d,
      strokeLength,
      offset,
      style: DEVICE_STYLES[d.name] || { color: '#5A657D', bg: 'bg-[#5A657D]', icon: Monitor }
    };
  });

  const activeSeg = segments.find((s) => s.name === hoveredName) || null;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-center py-1">
        <div className="relative w-36 h-36 flex items-center justify-center">
          <svg viewBox="0 0 112 112" className="w-full h-full -rotate-90">
            <circle
              cx="56"
              cy="56"
              r={radius}
              fill="none"
              stroke="#EDF1F5"
              strokeWidth="12"
            />
            {total > 0 &&
              segments.map((seg) =>
                seg.strokeLength > 0 ? (
                  <motion.circle
                    key={seg.name}
                    cx="56"
                    cy="56"
                    r={radius}
                    fill="none"
                    stroke={seg.style.color}
                    strokeWidth={hoveredName === seg.name ? 15 : 12}
                    strokeLinecap="round"
                    strokeDasharray={`${seg.strokeLength} ${circumference}`}
                    strokeDashoffset={seg.offset}
                    initial={{ opacity: 0, strokeDasharray: `0 ${circumference}` }}
                    animate={{
                      opacity: !hoveredName || hoveredName === seg.name ? 1 : 0.4,
                      strokeDasharray: `${seg.strokeLength} ${circumference}`
                    }}
                    transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                    className="cursor-pointer transition-[stroke-width]"
                    onMouseEnter={() => setHoveredName(seg.name)}
                    onMouseLeave={() => setHoveredName(null)}
                  />
                ) : null
              )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
            <span className="text-xl font-extrabold text-[#0A1128] tabular-nums">
              {activeSeg ? `${activeSeg.percentage}%` : total.toLocaleString()}
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#5A657D]">
              {activeSeg ? activeSeg.name : 'Sessions'}
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {segments.map((seg) => {
          const Icon = seg.style.icon;
          const isHovered = hoveredName === seg.name;
          return (
            <div
              key={seg.name}
              onMouseEnter={() => setHoveredName(seg.name)}
              onMouseLeave={() => setHoveredName(null)}
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                isHovered ? 'bg-[#EEF3FF]' : 'hover:bg-[#EDF1F5]/70'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold text-[#0A1128] mb-1.5">
                <span className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: seg.style.color }} />
                  <Icon className="w-3.5 h-3.5 text-[#5A657D]" />
                  <span>{seg.name}</span>
                </span>
                <span className="tabular-nums">
                  {seg.percentage}% <span className="text-[#5A657D] font-semibold">({seg.count})</span>
                </span>
              </div>
              <div className="w-full h-2 bg-[#EDF1F5] rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${seg.percentage}%` }}
                  transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                  className="h-full rounded-full"
                  style={{ backgroundColor: seg.style.color }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export interface PageRetentionChartProps {
  pageDropoff: Array<{ pageNumber: number; views: number }>;
}

export const PageRetentionChart: React.FC<PageRetentionChartProps> = ({ pageDropoff }) => {
  const insights = useMemo(() => computeDropoffInsights(pageDropoff), [pageDropoff]);
  const [hoveredPage, setHoveredPage] = useState<number | null>(null);

  if (pageDropoff.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-[#5A657D]">
        No pages available in this flipbook yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
        {insights.peakPage && (
          <span className="px-2.5 py-1 rounded-lg bg-[#ECFDF5] border border-[#10B981]/25 text-[#047857] font-bold">
            Peak Attention: Page {insights.peakPage.pageNumber} ({insights.peakPage.views} views)
          </span>
        )}
        {insights.biggestDropFromPage !== null && insights.biggestDropPct > 0 && (
          <span className="px-2.5 py-1 rounded-lg bg-[#FFFBEB] border border-[#F59E0B]/30 text-[#B45309] font-bold">
            Steepest Drop: Page {insights.biggestDropFromPage} → {insights.biggestDropFromPage + 1} (-{insights.biggestDropPct}%)
          </span>
        )}
      </div>

      <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
        {insights.retentionByPage.map((row, idx) => {
          const isPeak = insights.peakPage?.pageNumber === row.pageNumber;
          const isHovered = hoveredPage === row.pageNumber;
          return (
            <div
              key={row.pageNumber}
              onMouseEnter={() => setHoveredPage(row.pageNumber)}
              onMouseLeave={() => setHoveredPage(null)}
              className={`grid grid-cols-[68px_1fr_92px] items-center gap-3 px-2 py-1 rounded-lg transition-colors text-xs ${
                isHovered ? 'bg-[#EEF3FF]/70' : ''
              }`}
            >
              <span className="font-bold text-[#0A1128] tabular-nums flex items-center gap-1.5">
                Page {row.pageNumber}
                {isPeak && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Most viewed page" />
                )}
              </span>

              <div className="h-5 bg-[#EDF1F5] rounded-full overflow-hidden p-0.5">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${row.views > 0 ? Math.max(4, row.shareOfPeakPct) : 0}%` }}
                  transition={{ duration: 0.45, delay: Math.min(0.4, idx * 0.025), ease: [0.22, 1, 0.36, 1] }}
                  className={`h-full rounded-full transition-colors ${
                    isPeak
                      ? 'bg-gradient-to-r from-[#0145F2] to-[#10B981]'
                      : 'bg-gradient-to-r from-[#0145F2] to-[#3B82F6]'
                  }`}
                />
              </div>

              <span className="text-right font-extrabold text-[#0A1128] tabular-nums">
                {row.views.toLocaleString()} <span className="font-semibold text-[#5A657D]">({row.shareOfPeakPct}%)</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
