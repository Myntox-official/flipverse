import React, { useState, useEffect } from 'react';
import {
  BarChart3, Users, Clock, CheckCircle, Smartphone,
  Monitor, Tablet, ArrowLeft, RefreshCw, TrendingUp,
  Mail, FileSpreadsheet
} from 'lucide-react';
import { api, LeadSubmission } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';

interface AnalyticsViewProps {
  flipbookId: string;
  onBack: () => void;
}

interface AnalyticsOverviewData {
  title?: string;
  totalViews: number;
  uniqueVisitors: number;
  avgDurationSeconds: number;
  completionRate: number;
  dailyViews: Array<{ date: string; count: number }>;
  devices: Array<{ name: string; count: number; percentage: number }>;
  pageDropoff: Array<{ pageNumber: number; views: number }>;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ flipbookId, onBack }) => {
  const [data, setData] = useState<AnalyticsOverviewData | null>(null);
  const [leads, setLeads] = useState<LeadSubmission[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [analyticsData, leadsData] = await Promise.all([
        api.getAnalytics(flipbookId),
        api.getLeads(flipbookId)
      ]);
      setData(analyticsData as AnalyticsOverviewData);
      setLeads(leadsData);
    } catch (e: unknown) {
      console.error(e);
      setError(getErrorMessage(e, 'Failed to fetch analytics from server'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [flipbookId]);

  const exportLeadsCsv = () => {
    if (leads.length === 0) return;
    const headers = ['Email', 'Name', 'Page Number', 'Submitted At'];
    const rows = leads.map(l => [
      `"${l.email}"`,
      `"${l.name || ''}"`,
      l.pageNumber,
      `"${new Date(l.submittedAt).toLocaleString()}"`
    ]);
    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${data?.title || 'flipbook'}-leads.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (isLoading) {
    return (
      <div className="w-full min-h-[60vh] flex flex-col items-center justify-center space-y-4">
        <div className="w-10 h-10 border-4 border-[#0145F2] border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-semibold text-[#5A657D]">Querying real-time reader telemetry...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-xl mx-auto my-20 p-8 bg-[#FFFFFF] border border-red-200 rounded-lg text-center space-y-4 shadow-card">
        <div className="w-12 h-12 bg-red-50 text-red-700 rounded-lg flex items-center justify-center mx-auto font-bold">
          !
        </div>
        <h3 className="text-base font-bold text-[#0A1128]">Analytics Unavailable</h3>
        <p className="text-xs text-[#5A657D]">{error || 'Could not load data for this publication.'}</p>
        <div className="flex justify-center gap-3">
          <button onClick={onBack} className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold bg-[#EDF1F5] text-[#0A1128] rounded-lg hover:bg-[#E0E8FF] border border-[#DCE3EC]">
            Back to Dashboard
          </button>
          <button onClick={loadData} className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold bg-[#0145F2] text-[#FFFFFF] rounded-lg hover:bg-[#0035C0]">
            Retry
          </button>
        </div>
      </div>
    );
  }

  const maxDailyViews = Math.max(...data.dailyViews.map((d) => d.count), 1);
  const maxPageViews = Math.max(...data.pageDropoff.map((p) => p.views), 1);

  return (
    <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 py-8 space-y-8 font-sans">

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            className="min-w-[44px] min-h-[44px] p-2.5 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#E0E8FF] transition inline-flex items-center justify-center"
            title="Back to Dashboard"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl font-extrabold text-[#0A1128] flex flex-wrap items-center gap-2.5">
              <span>{data.title}</span>
              <span className="text-xs font-medium bg-[#E0E8FF] text-[#0145F2] px-3 py-1 rounded-lg uppercase tracking-wider">
                Live Telemetry
              </span>
            </h1>
            <p className="text-xs text-[#5A657D] mt-0.5">Real reader engagement, drop-off heatmap, and captured leads</p>
          </div>
        </div>

        <button
          onClick={loadData}
          className="min-h-[44px] sm:min-h-0 flex items-center justify-center gap-2 text-xs font-semibold text-[#0A1128] bg-[#FFFFFF] hover:bg-[#E0E8FF] border border-[#DCE3EC] px-4 py-2.5 rounded-lg shadow-card transition"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#0145F2]" />
          <span>Refresh Metrics</span>
        </button>
      </div>

      {data.totalViews === 0 && (
        <div className="bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg p-8 text-center shadow-card space-y-2">
          <BarChart3 className="w-8 h-8 text-[#0145F2] mx-auto" />
          <h3 className="text-base font-bold text-[#0A1128]">No analytics events recorded yet</h3>
          <p className="text-xs text-[#5A657D] max-w-md mx-auto">
            Share your flipbook link or QR code with readers. Views, device breakdown, duration, and per-page retention populate automatically from live events.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { icon: BarChart3, label: 'Total Views', value: data.totalViews.toLocaleString() },
          { icon: Users, label: 'Unique Visitors', value: data.uniqueVisitors.toLocaleString() },
          { icon: Clock, label: 'Avg Duration', value: `${Math.floor(data.avgDurationSeconds / 60)}m ${data.avgDurationSeconds % 60}s` },
          { icon: CheckCircle, label: 'Completion Rate', value: `${data.completionRate}%` }
        ].map(({ icon: Icon, label, value }) => (
          <div key={label} className="bg-[#FFFFFF] p-6 rounded-lg border border-[#DCE3EC] shadow-card flex items-center gap-4">
            <div className="w-12 h-12 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center">
              <Icon className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[11px] text-[#5A657D] font-bold uppercase tracking-wider block">{label}</span>
              <div className="text-2xl font-extrabold text-[#0A1128] mt-0.5">{value}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        <div className="lg:col-span-2 bg-[#FFFFFF] p-7 rounded-lg border border-[#DCE3EC] shadow-card space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#0A1128] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#0145F2]" />
                Reader Activity (Last 14 Days)
              </h3>
              <p className="text-xs text-[#5A657D] mt-0.5">Daily view frequency recorded in database</p>
            </div>
            <span className="text-xs font-medium bg-[#E0E8FF] text-[#0145F2] px-3 py-1 rounded-lg">
              14-Day Interval
            </span>
          </div>

          <div className="h-64 flex items-end gap-2 pt-6">
            {data.dailyViews.map((d, idx) => {
              const heightPct = Math.max(8, Math.round((d.count / maxDailyViews) * 100));
              return (
                <div key={idx} className="flex-1 flex flex-col items-center gap-2 group relative">
                  <div
                    className="w-full bg-[#EDF1F5] group-hover:bg-[#E0E8FF] rounded-lg transition-all duration-200 flex items-end overflow-hidden"
                    style={{ height: `${heightPct}%` }}
                  >
                    <div className="w-full bg-[#0145F2] group-hover:bg-[#0035C0] rounded-lg h-full transition-colors" />
                  </div>
                  <div className="absolute -top-10 bg-[#FFFFFF] text-[#0A1128] border border-[#DCE3EC] text-[10px] font-bold px-2.5 py-1 rounded-lg opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap shadow-card z-20">
                    {d.count} views ({d.date})
                  </div>
                  <span className="text-[10px] text-[#5A657D] font-mono -rotate-45 sm:rotate-0 mt-1">
                    {d.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-[#FFFFFF] p-7 rounded-lg border border-[#DCE3EC] shadow-card space-y-6 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#0A1128] flex items-center gap-2 mb-1">
              <Monitor className="w-4 h-4 text-[#0145F2]" />
              Device Distribution
            </h3>
            <p className="text-xs text-[#5A657D]">Audience platform breakdown</p>

            <div className="space-y-4 pt-6">
              {data.devices.map((device) => (
                <div key={device.name} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-[#0A1128]">
                    <span className="flex items-center gap-2">
                      {device.name === 'Desktop' ? (
                        <Monitor className="w-4 h-4 text-[#5A657D]" />
                      ) : device.name === 'Mobile' ? (
                        <Smartphone className="w-4 h-4 text-[#5A657D]" />
                      ) : (
                        <Tablet className="w-4 h-4 text-[#5A657D]" />
                      )}
                      {device.name}
                    </span>
                    <span>{device.percentage}% ({device.count})</span>
                  </div>
                  <div className="w-full h-2.5 bg-[#EDF1F5] rounded-lg overflow-hidden">
                    <div
                      className={`h-full rounded-lg transition-all duration-500 ${
                        device.name === 'Desktop' ? 'bg-[#0145F2]' : device.name === 'Mobile' ? 'bg-[#0035C0]' : 'bg-[#5A657D]'
                      }`}
                      style={{ width: `${device.percentage}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 bg-[#E0E8FF] border border-[#0145F2]/15 rounded-lg text-xs text-[#0A1128] leading-relaxed">
            <strong>Telemetry Note:</strong> Device percentages reflect recorded live reader sessions for this publication.
          </div>
        </div>
      </div>

      <div className="bg-[#FFFFFF] p-7 rounded-lg border border-[#DCE3EC] shadow-card space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#0A1128]">
              Page-by-Page Attention & Read Depth Heatmap
            </h3>
            <p className="text-xs text-[#5A657D] mt-0.5">Detailed retention per document page</p>
          </div>
          <span className="text-xs text-[#5A657D] font-medium">Higher bar = stronger engagement</span>
        </div>

        <div className="space-y-3 pt-2">
          {data.pageDropoff.map((page) => {
            const pct = Math.round((page.views / maxPageViews) * 100);
            return (
              <div key={page.pageNumber} className="flex items-center gap-4 text-xs font-semibold">
                <span className="w-20 text-[#5A657D] font-bold">Page {page.pageNumber}:</span>
                <div className="flex-1 h-6 bg-[#EDF1F5] rounded-lg overflow-hidden flex items-center p-0.5">
                  <div
                    className="h-full bg-[#0145F2] rounded-lg transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-24 text-right text-[#0A1128] font-extrabold">{page.views.toLocaleString()} views</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="bg-[#FFFFFF] p-7 rounded-lg border border-[#DCE3EC] shadow-card space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-[#0A1128] flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#0145F2]" />
              <span>Captured Reader Leads ({leads.length})</span>
            </h3>
            <p className="text-xs text-[#5A657D] mt-0.5">Submissions collected from the lead generation gate</p>
          </div>

          {leads.length > 0 && (
            <button
              onClick={exportLeadsCsv}
              className="flex items-center gap-2 text-xs font-bold text-[#0145F2] bg-[#E0E8FF] hover:bg-[#0145F2] hover:text-[#FFFFFF] border border-[#0145F2]/20 px-4 py-2 rounded-lg transition"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Export CSV</span>
            </button>
          )}
        </div>

        {leads.length === 0 ? (
          <div className="p-8 border-2 border-dashed border-[#DCE3EC] rounded-lg text-center space-y-2">
            <Mail className="w-8 h-8 text-[#5A657D] mx-auto" />
            <p className="text-xs font-bold text-[#0A1128]">No leads captured yet</p>
            <p className="text-xs text-[#5A657D] max-w-sm mx-auto">
              Enable the "Lead Capture Form" in the Customization Studio Privacy tab to prompt readers for their email before accessing specific pages.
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
                  <th className="px-4 py-3">Submission Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE3EC]">
                {leads.map(l => (
                  <tr key={l.id} className="hover:bg-[#EDF1F5]/60 transition">
                    <td className="px-4 py-3 font-bold text-[#0A1128]">{l.email}</td>
                    <td className="px-4 py-3 text-[#5A657D]">{l.name || '—'}</td>
                    <td className="px-4 py-3">
                      <span className="bg-[#E0E8FF] text-[#0145F2] font-bold px-2 py-0.5 rounded-lg text-[11px]">
                        Page {l.pageNumber}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#5A657D]">{new Date(l.submittedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
