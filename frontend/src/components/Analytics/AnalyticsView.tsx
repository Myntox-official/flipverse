import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { POPOVER_SPRING } from '../../lib/motion';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  CheckCircle,
  Clock,
  Download,
  FileSpreadsheet,
  Mail,
  MessageSquare,
  MousePointerClick,
  RefreshCw,
  Search,
  TrendingUp,
  Users
} from 'lucide-react';
import type { FlipbookReaderInput } from '../../types';
import { api, type LeadSubmission } from '../../services/api';
import { AnalyticsSkeleton } from '../ui/Skeletons';
import { getErrorMessage } from '../../utils/errors';
import { formatDurationClock, formatRelativeTime } from '../../utils/telemetry';
import {
  DeviceDonutChart,
  EngagementTrendChart,
  PageRetentionChart,
  type DailyActivityPoint
} from './AnalyticsCharts';

interface AnalyticsViewProps {
  flipbookId: string;
  onBack: () => void;
}

interface AnalyticsOverviewData {
  title?: string;
  days?: number;
  totalViews: number;
  uniqueVisitors: number;
  avgDurationSeconds: number;
  completionRate: number;
  dailyViews: Array<{ date: string; count: number }>;
  dailyActivity?: DailyActivityPoint[];
  hourlyActivity?: DailyActivityPoint[];
  summary?: {
    totalTurns: number;
    hotspotClicks: number;
    downloads: number;
    totalDwellSeconds: number;
    lastEventAt: string | null;
  };
  devices: Array<{ name: string; count: number; percentage: number }>;
  pageDropoff: Array<{ pageNumber: number; views: number }>;
}

const RANGE_OPTIONS = [
  { key: '24h', label: '24H', days: 7 },
  { key: '7d', label: '7D', days: 7 },
  { key: '14d', label: '14D', days: 14 },
  { key: '30d', label: '30D', days: 30 }
] as const;

type RangeKey = (typeof RANGE_OPTIONS)[number]['key'];

const RelativeTimeText: React.FC<{ timestamp: number | string; prefix?: string }> = React.memo(
  ({ timestamp, prefix = '' }) => {
    const [nowTick, setNowTick] = useState<number>(() => Date.now());
    useEffect(() => {
      const clockTimer = setInterval(() => setNowTick(Date.now()), 5000);
      return () => clearInterval(clockTimer);
    }, []);
    return <>{prefix}{formatRelativeTime(timestamp, nowTick)}</>;
  }
);

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ flipbookId, onBack }) => {
  const [data, setData] = useState<AnalyticsOverviewData | null>(null);
  const [leads, setLeads] = useState<LeadSubmission[]>([]);
  const [readerInputs, setReaderInputs] = useState<FlipbookReaderInput[]>([]);
  const [rangeKey, setRangeKey] = useState<RangeKey>('14d');
  const [chartType, setChartType] = useState<'area' | 'bars'>('bars');
  const [inboxTab, setInboxTab] = useState<'leads' | 'feedback'>('leads');
  const [inboxQuery, setInboxQuery] = useState('');

  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [liveSyncEnabled, setLiveSyncEnabled] = useState<boolean>(true);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number>(Date.now());
  const [error, setError] = useState<string | null>(null);

  const selectedDays = RANGE_OPTIONS.find((r) => r.key === rangeKey)?.days ?? 14;

  const loadData = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setIsInitialLoading(true);
      setError(null);
      try {
        const [analyticsData, leadsData, inputsData] = await Promise.all([
          api.getAnalytics(flipbookId, selectedDays),
          api.getLeads(flipbookId),
          api.getReaderInputs(flipbookId).catch(() => [])
        ]);
        setData(analyticsData as AnalyticsOverviewData);
        setLeads(leadsData);
        setReaderInputs(inputsData);
        setLastUpdatedAt(Date.now());
      } catch (e: unknown) {
        if (!silent) {
          setError(getErrorMessage(e, 'Failed to fetch analytics from server'));
        }
      } finally {
        setIsInitialLoading(false);
        setIsRefreshing(false);
      }
    },
    [flipbookId, selectedDays]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  useEffect(() => {
    if (!liveSyncEnabled) return;
    const poll = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void loadData(true);
      }
    }, 3000);
    return () => clearInterval(poll);
  }, [liveSyncEnabled, loadData]);

  const activitySeries = useMemo<DailyActivityPoint[]>(() => {
    if (!data) return [];
    if (rangeKey === '24h' && data.hourlyActivity && data.hourlyActivity.length > 0) {
      return data.hourlyActivity;
    }
    if (data.dailyActivity && data.dailyActivity.length > 0) return data.dailyActivity;
    return data.dailyViews.map((d) => ({
      date: d.date,
      views: d.count,
      turns: 0,
      engagements: 0
    }));
  }, [data, rangeKey]);

  const todayViews = data?.dailyViews[data.dailyViews.length - 1]?.count ?? 0;

  const filteredLeads = useMemo(() => {
    const q = inboxQuery.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter(
      (l) =>
        (l.email || '').toLowerCase().includes(q) ||
        (l.name || '').toLowerCase().includes(q)
    );
  }, [leads, inboxQuery]);

  const filteredInputs = useMemo(() => {
    const q = inboxQuery.trim().toLowerCase();
    if (!q) return readerInputs;
    return readerInputs.filter(
      (item) =>
        (item.readerIdentifier || '').toLowerCase().includes(q) ||
        JSON.stringify(item.content || {}).toLowerCase().includes(q)
    );
  }, [readerInputs, inboxQuery]);

  const exportLeadsCsv = () => {
    if (leads.length === 0) return;
    const headers = ['Email', 'Name', 'Page Number', 'Submitted At'];
    const rows = leads.map((l) => [
      `"${(l.email || '').replace(/"/g, '""')}"`,
      `"${(l.name || '').replace(/"/g, '""')}"`,
      l.pageNumber,
      `"${new Date(l.submittedAt).toLocaleString()}"`
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${data?.title || 'flipbook'}-leads.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (isInitialLoading && !data) {
    return <AnalyticsSkeleton />;
  }

  if (error || !data) {
    return (
      <div className="max-w-xl mx-auto my-20 p-8 bg-[#FFFFFF] border border-[#FECDD3] rounded-lg text-center space-y-4 shadow-card">
        <div className="w-12 h-12 bg-[#FFF1F2] text-[#BE123C] rounded-lg flex items-center justify-center mx-auto font-bold">
          !
        </div>
        <h3 className="text-base font-bold text-[#0A1128]">Analytics Unavailable</h3>
        <p className="text-xs text-[#5A657D]">{error || 'Could not load data for this publication.'}</p>
        <div className="flex justify-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 text-xs font-semibold bg-[#EDF1F5] text-[#0A1128] rounded-lg hover:bg-[#E0E8FF] border border-[#DCE3EC]"
          >
            Back to Dashboard
          </button>
          <button
            type="button"
            onClick={() => void loadData(false)}
            className="px-4 py-2 text-xs font-semibold bg-[#0145F2] text-[#FFFFFF] rounded-lg hover:bg-[#0035C0]"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const totalTurns = data.summary?.totalTurns ?? 0;
  const hotspotClicks = data.summary?.hotspotClicks ?? 0;
  const downloads = data.summary?.downloads ?? 0;

  return (
    <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 py-8 space-y-6 font-sans">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Dashboard"
            className="min-w-[40px] min-h-[40px] p-2 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#E0E8FF] transition inline-flex items-center justify-center shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#0A1128] truncate">
                {data.title}
              </h1>
              <button
                type="button"
                onClick={() => setLiveSyncEnabled((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                  liveSyncEnabled
                    ? 'bg-[#ECFDF5] border-[#10B981]/30 text-[#047857]'
                    : 'bg-[#EDF1F5] border-[#DCE3EC] text-[#5A657D]'
                }`}
                title="Toggle 3-second real-time auto-sync"
              >
                <span className="relative flex h-2 w-2">
                  {liveSyncEnabled && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      liveSyncEnabled ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                </span>
                <span>{liveSyncEnabled ? 'Live Telemetry · 3s' : 'Live Sync Paused'}</span>
              </button>
            </div>
            <p className="text-xs text-[#5A657D] mt-0.5">
              Real-time reader engagement, drop-off depth, and captured leads · <RelativeTimeText timestamp={lastUpdatedAt} prefix="Updated " />
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#FFFFFF] border border-[#DCE3EC] shadow-sm">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setRangeKey(opt.key)}
                className={`relative px-3 py-1 rounded-md text-xs font-bold transition-colors ${
                  rangeKey === opt.key ? 'text-[#0145F2]' : 'text-[#5A657D] hover:text-[#0A1128]'
                }`}
              >
                {rangeKey === opt.key && (
                  <motion.span
                    layoutId="analytics-range-pill"
                    transition={POPOVER_SPRING}
                    className="absolute inset-0 rounded-md bg-[#E0E8FF]"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={isRefreshing}
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#0A1128] bg-[#FFFFFF] hover:bg-[#E0E8FF] border border-[#DCE3EC] px-4 py-2 rounded-lg shadow-sm transition disabled:opacity-70"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#0145F2] ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Syncing…' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {data.totalViews === 0 && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg p-7 text-center shadow-card space-y-2"
        >
          <BarChart3 className="w-8 h-8 text-[#0145F2] mx-auto" />
          <h3 className="text-base font-bold text-[#0A1128]">Waiting for first reader session</h3>
          <p className="text-xs text-[#5A657D] max-w-md mx-auto">
            Share your flipbook link or QR code. Live views, active read time, device platforms, and per-page attention appear here automatically within seconds.
          </p>
        </motion.div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            icon: BarChart3,
            label: 'Total Views',
            value: data.totalViews.toLocaleString(),
            sub: `${todayViews} today · ${totalTurns.toLocaleString()} page turns`
          },
          {
            icon: Users,
            label: 'Unique Visitors',
            value: data.uniqueVisitors.toLocaleString(),
            sub: data.uniqueVisitors > 0 ? `${(data.totalViews / data.uniqueVisitors).toFixed(1)} views / visitor` : '0 active readers'
          },
          {
            icon: Clock,
            label: 'Avg Read Duration',
            value: formatDurationClock(data.avgDurationSeconds),
            sub: `${hotspotClicks} hotspot clicks · ${downloads} downloads`
          },
          {
            icon: CheckCircle,
            label: 'Completion Rate',
            value: `${data.completionRate}%`,
            sub: `${data.pageDropoff.length} total tracked pages`
          }
        ].map(({ icon: Icon, label, value, sub }, idx) => (
          <motion.div
            key={label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: idx * 0.04, ease: [0.22, 1, 0.36, 1] }}
            className="bg-[#FFFFFF] p-5 rounded-lg border border-[#DCE3EC] shadow-card hover:border-[#0145F2]/35 transition-colors flex items-center gap-4"
          >
            <div className="w-12 h-12 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center shrink-0">
              <Icon className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <span className="text-[11px] text-[#5A657D] font-bold uppercase tracking-wider block">
                {label}
              </span>
              <div className="text-2xl font-extrabold text-[#0A1128] mt-0.5 tabular-nums truncate">
                {value}
              </div>
              <span className="text-[11px] text-[#5A657D] truncate block mt-0.5">{sub}</span>
            </div>
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-[#FFFFFF] p-6 rounded-lg border border-[#DCE3EC] shadow-card space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0A1128] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#0145F2]" />
                <span>
                  {rangeKey === '24h'
                    ? 'Reader Activity (Last 24 Hours)'
                    : `Reader Activity (Last ${selectedDays} Days)`}
                </span>
              </h3>
              <p className="text-xs text-[#5A657D] mt-0.5">
                {rangeKey === '24h' ? 'Hourly' : 'Daily'} views, page turns, and interactive engagements
              </p>
            </div>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] self-start sm:self-auto">
              {([
                { id: 'bars', label: 'Bars' },
                { id: 'area', label: 'Trend' }
              ] as const).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setChartType(mode.id)}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
                    chartType === mode.id
                      ? 'bg-white text-[#0145F2] shadow-sm'
                      : 'text-[#5A657D] hover:text-[#0A1128]'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          <EngagementTrendChart series={activitySeries} chartType={chartType} isHourly={rangeKey === '24h'} />

          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#DCE3EC] text-xs">
            <div className="flex items-center gap-2 text-[#5A657D]">
              <Activity className="w-3.5 h-3.5 text-[#0145F2]" />
              <span>
                Page Turns: <strong className="text-[#0A1128] tabular-nums">{totalTurns.toLocaleString()}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 text-[#5A657D]">
              <MousePointerClick className="w-3.5 h-3.5 text-[#0145F2]" />
              <span>
                Hotspot Clicks: <strong className="text-[#0A1128] tabular-nums">{hotspotClicks.toLocaleString()}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 text-[#5A657D]">
              <Download className="w-3.5 h-3.5 text-[#0145F2]" />
              <span>
                Downloads: <strong className="text-[#0A1128] tabular-nums">{downloads.toLocaleString()}</strong>
              </span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 bg-[#FFFFFF] p-6 rounded-lg border border-[#DCE3EC] shadow-card flex flex-col justify-between space-y-5">
          <div>
            <h3 className="text-sm font-bold text-[#0A1128] mb-0.5">Device Distribution</h3>
            <p className="text-xs text-[#5A657D] mb-4">Reader platforms &amp; viewport share</p>
            <DeviceDonutChart devices={data.devices} />
          </div>

          <div className="p-3.5 bg-[#E0E8FF]/65 border border-[#0145F2]/15 rounded-lg text-[11px] text-[#0A1128] leading-relaxed">
            <strong>Live Session Telemetry:</strong> Detected across Desktop browsers, mobile QR scans, and tablet readers.
          </div>
        </div>
      </div>

      <div className="bg-[#FFFFFF] p-6 rounded-lg border border-[#DCE3EC] shadow-card space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#0A1128]">
              Page-by-Page Attention &amp; Drop-Off Heatmap
            </h3>
            <p className="text-xs text-[#5A657D] mt-0.5">
              Retention ratio relative to peak page views
            </p>
          </div>
          <span className="text-xs text-[#5A657D] font-medium">
            {data.summary?.lastEventAt ? (
              <RelativeTimeText timestamp={data.summary.lastEventAt} prefix="Latest event " />
            ) : (
              'Waiting for events'
            )}
          </span>
        </div>

        <PageRetentionChart pageDropoff={data.pageDropoff} />
      </div>

      <div className="bg-[#FFFFFF] p-6 rounded-lg border border-[#DCE3EC] shadow-card space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] self-start">
            <button
              type="button"
              onClick={() => setInboxTab('leads')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition ${
                inboxTab === 'leads' ? 'bg-white text-[#0145F2] shadow-sm' : 'text-[#5A657D] hover:text-[#0A1128]'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Captured Leads ({leads.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setInboxTab('feedback')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition ${
                inboxTab === 'feedback' ? 'bg-white text-[#0145F2] shadow-sm' : 'text-[#5A657D] hover:text-[#0A1128]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Reader Notes &amp; Feedback ({readerInputs.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#5A657D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={inboxQuery}
                onChange={(e) => setInboxQuery(e.target.value)}
                placeholder={inboxTab === 'leads' ? 'Filter leads...' : 'Filter notes...'}
                className="pl-8 pr-3 py-1.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
              />
            </div>

            {inboxTab === 'leads' && leads.length > 0 && (
              <button
                type="button"
                onClick={exportLeadsCsv}
                className="flex items-center gap-1.5 text-xs font-bold text-[#0145F2] bg-[#E0E8FF] hover:bg-[#0145F2] hover:text-[#FFFFFF] border border-[#0145F2]/20 px-3.5 py-1.5 rounded-lg transition"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            )}
          </div>
        </div>

        <AnimatePresence mode="wait">
          {inboxTab === 'leads' ? (
            <motion.div
              key="leads-tab"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
            >
              {filteredLeads.length === 0 ? (
                <div className="p-8 border-2 border-dashed border-[#DCE3EC] rounded-lg text-center space-y-2">
                  <Mail className="w-8 h-8 text-[#5A657D] mx-auto" />
                  <p className="text-xs font-bold text-[#0A1128]">
                    {leads.length === 0 ? 'No leads captured yet' : 'No matching leads found'}
                  </p>
                  <p className="text-xs text-[#5A657D] max-w-sm mx-auto">
                    Enable Lead-Capture Gate under Share &amp; Access Controls or Studio Settings to collect verified reader leads.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-[#0A1128]">
                    <thead className="bg-[#EDF1F5] border-b border-[#DCE3EC] text-[#5A657D] font-bold uppercase tracking-wider">
                      <tr>
                        <th className="px-4 py-3">Email Address</th>
                        <th className="px-4 py-3">Full Name</th>
                        <th className="px-4 py-3">Gated Page</th>
                        <th className="px-4 py-3">Submitted</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE3EC]">
                      {filteredLeads.map((l) => (
                        <tr key={l.id} className="hover:bg-[#EDF1F5]/60 transition">
                          <td className="px-4 py-3 font-bold text-[#0A1128]">{l.email || '—'}</td>
                          <td className="px-4 py-3 text-[#5A657D]">{l.name || '—'}</td>
                          <td className="px-4 py-3">
                            <span className="bg-[#E0E8FF] text-[#0145F2] font-bold px-2 py-0.5 rounded-lg text-[11px]">
                              Page {l.pageNumber}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-[#5A657D] tabular-nums">
                            {new Date(l.submittedAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="feedback-tab"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
            >
              {filteredInputs.length === 0 ? (
                <div className="p-8 border-2 border-dashed border-[#DCE3EC] rounded-lg text-center space-y-2">
                  <MessageSquare className="w-8 h-8 text-[#5A657D] mx-auto" />
                  <p className="text-xs font-bold text-[#0A1128]">
                    {readerInputs.length === 0 ? 'No reader notes or feedback yet' : 'No matching reader notes'}
                  </p>
                  <p className="text-xs text-[#5A657D] max-w-sm mx-auto">
                    Enable Reader Input in Editor Studio to collect page-level notes and feedback from readers.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredInputs.map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-lg border border-[#DCE3EC] bg-[#EDF1F5]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-[#E0E8FF] text-[#0145F2] font-bold text-[10px] uppercase">
                            {item.inputType}
                          </span>
                          <span className="font-bold text-[#0A1128]">
                            {item.readerIdentifier || 'Anonymous Reader'}
                          </span>
                          <span className="text-[#5A657D]">on {item.pageId}</span>
                        </div>
                        <p className="text-[#0A1128]">
                          {String(item.content?.text ?? JSON.stringify(item.content))}
                        </p>
                      </div>
                      <span className="text-[11px] text-[#5A657D] shrink-0 tabular-nums">
                        {new Date(item.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
