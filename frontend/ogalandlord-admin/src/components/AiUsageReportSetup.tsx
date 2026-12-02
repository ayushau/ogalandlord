import React, { useEffect, useState } from 'react';
import { resolveRuntimeApiBase } from '@shared-ui/runtimeConfig';
import {
  BarChart3,
  Calendar,
  Cpu,
  DollarSign,
  Download,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { AdminDataTable, Select2Single } from './AdminDataTable';

interface AiUsageReportSetupProps {
  adminFetch: <T = any>(path: string, options?: RequestInit) => Promise<T>;
  initialData?: any;
  onBanner: (msg: string) => void;
  onOpenAiSetup?: () => void;
}

type PeriodPreset = '1' | '7' | '30' | '90' | '365' | '0' | 'custom';
type SubTab = 'requests' | 'consumers' | 'trends';

function formatUsd(val: number | undefined | null): string {
  const n = Number(val || 0);
  if (n === 0) return '$0.00';
  if (n < 0.01) return `$${n.toFixed(6)}`;
  if (n < 1) return `$${n.toFixed(4)}`;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

function formatNgnPrecise(val: number | undefined | null): string {
  const n = Number(val || 0);
  if (n === 0) return '₦0.00';
  if (n < 1) return `₦${n.toFixed(4)}`;
  return `₦${n.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatRequestDateParts(iso: string | undefined | null): {
  dateLabel: string;
  timeLabel: string;
  isoDate: string;
} {
  if (!iso) return { dateLabel: '—', timeLabel: '', isoDate: '' };
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return { dateLabel: String(iso), timeLabel: '', isoDate: '' };
  const dateLabel = dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeLabel = dt.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const isoDate = dt.toISOString().split('T')[0];
  return { dateLabel, timeLabel, isoDate };
}

export const AiUsageReportSetup: React.FC<AiUsageReportSetupProps> = ({
  adminFetch,
  initialData,
  onBanner,
  onOpenAiSetup,
}) => {
  const [data, setData] = useState<any>(initialData || null);
  const [loading, setLoading] = useState(false);
  const [subTab, setSubTab] = useState<SubTab>('requests');

  const [preset, setPreset] = useState<PeriodPreset>('30');
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return d.toISOString().split('T')[0];
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [audienceFilter, setAudienceFilter] = useState<string>('all');

  const buildQueryParams = (overridePreset?: PeriodPreset, overrideAudience?: string) => {
    const p = overridePreset ?? preset;
    const aud = overrideAudience ?? audienceFilter;
    const qs = new URLSearchParams();
    if (p === 'custom') {
      if (fromDate) qs.set('fromUtc', fromDate);
      if (toDate) qs.set('toUtc', toDate);
    } else {
      qs.set('days', p);
    }
    if (aud && aud !== 'all') qs.set('audience', aud);
    return qs.toString();
  };

  const fetchReport = async (overridePreset?: PeriodPreset, overrideAudience?: string) => {
    setLoading(true);
    try {
      const qs = buildQueryParams(overridePreset, overrideAudience);
      const res = await adminFetch(`/admin/ai-usage?${qs}`);
      setData(res);
    } catch (err: any) {
      onBanner(err.message || 'Unable to load AI usage report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport('30', 'all');
  }, []);

  const handleExportCsv = async (mode: 'consumers' | 'requests') => {
    try {
      const token = localStorage.getItem('ogl_admin_token') || '';
      const base = resolveRuntimeApiBase(import.meta.env.VITE_API_BASE_URL, 'http://localhost:5088/api/v1');
      const qs = buildQueryParams();
      const resp = await fetch(`${base}/admin/ai-usage/export-csv?${qs}&mode=${mode}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) throw new Error('CSV export failed.');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        mode === 'consumers'
          ? `tenant-landlord-ai-usage-${new Date().toISOString().split('T')[0]}.csv`
          : `ai-requests-log-${new Date().toISOString().split('T')[0]}.csv`;
      a.click();
      onBanner('AI usage CSV report downloaded.');
    } catch (err: any) {
      onBanner(err.message);
    }
  };

  const summary = data?.summary || {};
  const landlordsTot = summary.landlords || {};
  const tenantsTot = summary.tenants || {};
  const consumers: any[] = data?.consumerReport || [];
  const dailySeries: any[] = data?.dailySeries || [];
  const modelBreakdown: any[] = data?.modelBreakdown || [];
  const requests: any[] = data?.requests || [];

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* PERIOD & AUDIENCE FILTER CONTROL BAR                                  */}
      {/* ===================================================================== */}
      <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF6EE] text-[#123D32] text-[11px] font-extrabold uppercase tracking-wider">
              <Cpu className="w-3.5 h-3.5 text-[#16845B]" /> AI Usage &amp; Telemetry
            </span>
            <h2 className="text-xl font-extrabold text-[#17211D] mt-2">
              AI Usage Log &amp; Tenant / Landlord Token Telemetry
            </h2>
            <p className="text-xs text-[#65716B] mt-0.5">
              Monitor every AI request date, requestor identity, LLM engine used, prompt &amp;
              completion token consumption, Tenant credits deducted, provider spend, and call net
              profit.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenAiSetup && (
              <ActionButton variant="outline" size="sm" onClick={onOpenAiSetup}>
                <Settings className="w-3.5 h-3.5 mr-1 inline" /> Open AI Setup
              </ActionButton>
            )}
            <ActionButton
              variant="outline"
              size="sm"
              onClick={() => handleExportCsv('requests')}
            >
              <Download className="w-3.5 h-3.5 mr-1 inline" /> Export AI Usage Log CSV
            </ActionButton>
            <ActionButton
              variant="outline"
              size="sm"
              onClick={() => handleExportCsv('consumers')}
            >
              <Download className="w-3.5 h-3.5 mr-1 inline" /> Export Tenant/Landlord CSV
            </ActionButton>
            <ActionButton
              variant="primary"
              size="sm"
              loading={loading}
              loadingText="Refreshing…"
              onClick={() => fetchReport()}
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1 inline" /> Apply Filters
            </ActionButton>
          </div>
        </div>

        {/* Quick Period Buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-bold text-[#65716B] inline-flex items-center gap-1 mr-1">
            <Calendar className="w-3.5 h-3.5 text-[#16845B]" /> Time Period:
          </span>
          {(
            [
              ['1', 'Today'],
              ['7', 'Last 7 Days'],
              ['30', 'Last 30 Days'],
              ['90', 'Last 90 Days'],
              ['365', 'Last 12 Months'],
              ['0', 'All Time'],
              ['custom', 'Custom Date Range'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => {
                setPreset(val);
                if (val !== 'custom') fetchReport(val, audienceFilter);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                preset === val
                  ? 'bg-[#123D32] text-white'
                  : 'bg-[#F6F7F3] border border-[#E2E7E4] text-[#4A5550] hover:bg-[#EAF6EE]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1 text-xs items-end">
          {preset === 'custom' && (
            <>
              <div>
                <label className="block font-semibold text-[#65716B] mb-1">From Date</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#65716B] mb-1">To Date</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs font-semibold"
                />
              </div>
            </>
          )}

          <div>
            <Select2Single
              label="Filter by Requestor Group"
              allowClear={false}
              value={audienceFilter}
              onChange={(nextVal) => {
                const v = nextVal || 'all';
                setAudienceFilter(v);
                fetchReport(preset, v);
              }}
              options={[
                { value: 'all', label: 'All Requestors (Landlords, Tenants & Admin)' },
                { value: 'Landlord', label: 'Landlords & Property Managers Only' },
                { value: 'Tenant', label: 'Tenants & House-Hunters Only' },
                { value: 'Admin', label: 'Admin & Live Connector AI Scraper' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* KPI SUMMARY CARDS (REQUESTS, TOKENS, CREDITS, PROVIDER SPEND, PROFIT) */}
      {/* ===================================================================== */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4 tabular-nums">
        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
          <div className="text-xs text-[#65716B]">Total AI Requests</div>
          <div className="text-2xl font-extrabold text-[#17211D] mt-1">
            {(summary.totalRequests ?? 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-[#65716B] mt-1">
            Landlords: <strong>{landlordsTot.requests ?? 0}</strong> · Tenants:{' '}
            <strong>{tenantsTot.requests ?? 0}</strong>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
          <div className="text-xs text-[#65716B]">Total Tokens Consumed</div>
          <div className="text-2xl font-extrabold text-[#123D32] mt-1">
            {(summary.totalTokens ?? 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-[#65716B] mt-1">
            In: {(summary.promptTokens ?? 0).toLocaleString()} · Out:{' '}
            {(summary.completionTokens ?? 0).toLocaleString()}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
          <div className="text-xs text-[#65716B]">Tenant Credits Consumed</div>
          <div className="text-2xl font-extrabold text-[#123D32] mt-1">
            {Number(summary.totalCreditsUsed ?? 0).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 4,
            })}{' '}
            <span className="text-xs font-semibold text-[#65716B]">cr</span>
          </div>
          <div className="text-[11px] text-[#65716B] mt-1">
            Credits Deducted: <strong>{formatNgnPrecise(summary.totalChargedNgn)}</strong>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
          <div className="text-xs text-[#65716B] flex items-center gap-1">
            <DollarSign className="w-3.5 h-3.5 text-[#16845B]" /> Provider Token Spend
          </div>
          <div className="text-2xl font-extrabold text-[#17211D] mt-1">
            {formatNgnPrecise(summary.totalCostNgn)}
          </div>
          <div className="text-xs font-bold text-[#123D32] mt-1">
            {formatUsd(summary.totalCostUsd)}
          </div>
        </div>

        <div className="bg-[#123D32] text-white rounded-2xl p-5 space-y-1">
          <div className="text-xs text-emerald-200 font-semibold">
            Net Profit on Tenant AI Calls
          </div>
          <div className="text-2xl font-extrabold text-[#34D399]">
            {formatNgnPrecise(summary.totalProfitNgn)}
          </div>
          <div className="text-[11px] text-emerald-100">
            {formatUsd(summary.totalProfitUsd)} USD · Rev {formatNgnPrecise(tenantsTot.chargedAmountNgn)}{' '}
            vs Spend {formatNgnPrecise(tenantsTot.costNgn)}
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* SUB-NAVIGATION TABS                                                   */}
      {/* ===================================================================== */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['requests', `AI Usage Log — Every Request (${requests.length})`],
            ['consumers', `Tenant & Landlord Consumption Report (${consumers.length})`],
            ['trends', `Daily Trend & Model Usage Breakdown (${modelBreakdown.length} Models)`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setSubTab(id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              subTab === id
                ? 'bg-[#16845B] text-white shadow-xs'
                : 'bg-white border border-[#E2E7E4] text-[#4A5550] hover:bg-[#EAF6EE]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ===================================================================== */}
      {/* SUB-TAB 1 (DEFAULT): GRANULAR AI USAGE LOG                            */}
      {/* ===================================================================== */}
      {subTab === 'requests' && (
        <AdminDataTable
          title="AI Usage Log — Request Date, Model Used, Tokens, Credits & Spend"
          subtitle="Granular audit log of every AI request showing the exact request date, model executed, token consumption, credits deducted, provider spend, and call profit."
          data={requests}
          rowKey={(r: any) => r.id}
          defaultPageSize={25}
          exportFilename="ogalandlord-ai-request-logs"
          searchPlaceholder="Search date (YYYY-MM-DD), requestor, email, domain, model, or prompt…"
          select2Filters={[
            {
              key: 'group',
              label: 'Requestor Group',
              placeholder: 'All Groups',
              getValue: (r: any) => r.requestorType,
            },
            {
              key: 'domain',
              label: 'Assistant Domain',
              placeholder: 'All Domains',
              getValue: (r: any) => r.assistantDomain,
            },
            {
              key: 'model',
              label: 'Model Used',
              placeholder: 'All Models',
              getValue: (r: any) => r.modelUsed,
            },
          ]}
          columns={[
            {
              key: 'createdAtUtc',
              header: 'AI Request Date',
              accessor: (r: any) => {
                const { dateLabel, timeLabel, isoDate } = formatRequestDateParts(r.createdAtUtc);
                return `${isoDate} ${dateLabel} ${timeLabel}`;
              },
              render: (r: any) => {
                const { dateLabel, timeLabel } = formatRequestDateParts(r.createdAtUtc);
                return (
                  <div className="whitespace-nowrap tabular-nums">
                    <div className="font-bold text-[#17211D] text-xs">{dateLabel}</div>
                    <div className="text-[10px] text-[#65716B]">{timeLabel}</div>
                  </div>
                );
              },
            },
            {
              key: 'requestor',
              header: 'Requestor',
              accessor: (r: any) =>
                `${r.requestorName} ${r.requestorEmail} ${r.requestorType} ${r.organisationName || ''}`,
              render: (r: any) => (
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-[#17211D]">{r.requestorName}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                        r.requestorType === 'Landlord'
                          ? 'bg-[#EAF6EE] text-[#123D32]'
                          : r.requestorType === 'Tenant'
                          ? 'bg-blue-50 text-blue-800'
                          : 'bg-amber-50 text-amber-900'
                      }`}
                    >
                      {r.requestorType}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#65716B]">{r.requestorEmail || '—'}</div>
                  {r.organisationName && (
                    <div className="text-[10px] font-semibold text-[#123D32]">
                      {r.organisationName}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: 'assistantDomain',
              header: 'Domain',
              cellClassName: 'font-bold text-[#123D32]',
              accessor: (r: any) => r.assistantDomain,
              render: (r: any) => r.assistantDomain,
            },
            {
              key: 'modelUsed',
              header: 'Model Used',
              accessor: (r: any) => `${r.modelUsed} ${r.provider || ''}`,
              render: (r: any) => (
                <div>
                  <div className="font-mono font-bold text-[11px] text-[#123D32]">
                    {r.modelUsed}
                  </div>
                  {r.provider && <div className="text-[10px] text-[#65716B]">{r.provider}</div>}
                </div>
              ),
            },
            {
              key: 'tokens',
              header: 'Tokens (In / Out / Total)',
              headerClassName: 'text-right',
              cellClassName: 'text-right tabular-nums whitespace-nowrap',
              accessor: (r: any) => r.totalTokens ?? 0,
              render: (r: any) => (
                <div>
                  <div className="font-bold text-[#17211D]">
                    {(r.totalTokens ?? 0).toLocaleString()} tok
                  </div>
                  <div className="text-[10px] text-[#65716B]">
                    In: {(r.promptTokens ?? 0).toLocaleString()} · Out:{' '}
                    {(r.completionTokens ?? 0).toLocaleString()}
                  </div>
                </div>
              ),
            },
            {
              key: 'creditsUsed',
              header: 'Credits & Balance',
              headerClassName: 'text-right',
              cellClassName: 'text-right tabular-nums whitespace-nowrap',
              accessor: (r: any) => r.creditsUsed ?? 0,
              render: (r: any) =>
                r.requestorType === 'Tenant' ? (
                  <div>
                    <div className="font-extrabold text-[#123D32]">
                      -{Number(r.creditsUsed || 0).toFixed(4)} cr
                    </div>
                    <div className="text-[10px] text-[#65716B]">
                      {r.creditsBalanceAfter !== null && r.creditsBalanceAfter !== undefined
                        ? `Bal: ${Number(r.creditsBalanceAfter).toFixed(2)} cr`
                        : `${(r.weightedTokens ?? 0).toLocaleString()} w-tok`}
                    </div>
                  </div>
                ) : (
                  <span className="text-[11px] text-[#65716B]">SaaS Quota</span>
                ),
            },
            {
              key: 'costNgn',
              header: 'Provider Spend',
              headerClassName: 'text-right',
              cellClassName: 'text-right tabular-nums whitespace-nowrap',
              accessor: (r: any) => r.estimatedCostNgn ?? 0,
              render: (r: any) => (
                <div>
                  <div className="font-bold text-[#17211D]">
                    {formatNgnPrecise(r.estimatedCostNgn)}
                  </div>
                  <div className="text-[10px] font-mono text-[#65716B]">
                    {formatUsd(r.estimatedCostUsd)}
                  </div>
                </div>
              ),
            },
            {
              key: 'profitNgn',
              header: 'Margin % & Call Profit',
              headerClassName: 'text-right',
              cellClassName: 'text-right tabular-nums whitespace-nowrap',
              accessor: (r: any) => r.profitNgn ?? 0,
              render: (r: any) =>
                r.requestorType === 'Tenant' ? (
                  <div>
                    <div
                      className={`font-extrabold ${
                        Number(r.profitNgn || 0) >= 0 ? 'text-[#16845B]' : 'text-[#C94B4B]'
                      }`}
                    >
                      {Number(r.profitNgn || 0) >= 0 ? '+' : ''}
                      {formatNgnPrecise(r.profitNgn)}
                    </div>
                    <div className="text-[10px] text-[#65716B]">
                      {r.profitMarginPercent ? `${Number(r.profitMarginPercent)}% → ` : ''}
                      Charged: {formatNgnPrecise(r.chargedAmountNgn)}
                    </div>
                  </div>
                ) : (
                  <span className="text-[11px] text-[#65716B]">—</span>
                ),
            },
            {
              key: 'summary',
              header: 'Prompt Summary',
              accessor: (r: any) => r.redactedInputSummary,
              render: (r: any) => (
                <div className="max-w-xs truncate text-[#4A5550]" title={r.redactedInputSummary}>
                  {r.redactedInputSummary}
                </div>
              ),
            },
          ]}
        />
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 2: TENANT & LANDLORD AI CONSUMPTION REPORT                    */}
      {/* ===================================================================== */}
      {subTab === 'consumers' && (
        <AdminDataTable
          title="Tenant & Landlord AI Consumption Report"
          subtitle="Aggregated AI token usage, credit consumption, and provider spend per Tenant and Landlord over the selected time period."
          data={consumers}
          rowKey={(c: any) => c.consumerKey}
          defaultPageSize={10}
          exportFilename="ogalandlord-tenant-landlord-ai-report"
          searchPlaceholder="Search tenant/landlord name, email, organisation, or model…"
          select2Filters={[
            {
              key: 'role',
              label: 'User Group',
              placeholder: 'All Groups',
              getValue: (c: any) => c.requestorType,
            },
          ]}
          columns={[
            {
              key: 'requestorName',
              header: 'Requestor (Tenant / Landlord)',
              accessor: (c: any) =>
                `${c.requestorName} ${c.requestorEmail} ${c.organisationName || ''}`,
              render: (c: any) => (
                <div>
                  <div className="font-bold text-[#17211D]">{c.requestorName}</div>
                  <div className="text-[11px] text-[#65716B]">{c.requestorEmail || '—'}</div>
                  {c.organisationName && (
                    <div className="text-[11px] font-semibold text-[#123D32]">
                      {c.organisationName}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: 'requestorType',
              header: 'Group',
              accessor: (c: any) => c.requestorType,
              render: (c: any) => (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    c.requestorType === 'Landlord'
                      ? 'bg-[#EAF6EE] text-[#123D32]'
                      : c.requestorType === 'Tenant'
                      ? 'bg-blue-50 text-blue-800'
                      : 'bg-amber-50 text-amber-900'
                  }`}
                >
                  {c.requestorType}
                </span>
              ),
            },
            {
              key: 'requestsCount',
              header: 'AI Requests',
              headerClassName: 'text-right',
              cellClassName: 'text-right font-bold tabular-nums',
              accessor: (c: any) => c.requestsCount ?? 0,
              render: (c: any) => (c.requestsCount ?? 0).toLocaleString(),
            },
            {
              key: 'tokens',
              header: 'Tokens (Prompt / Out / Total)',
              headerClassName: 'text-right',
              cellClassName: 'text-right tabular-nums',
              accessor: (c: any) => c.totalTokens ?? 0,
              render: (c: any) => (
                <div>
                  <div className="font-extrabold text-[#123D32]">
                    {(c.totalTokens ?? 0).toLocaleString()} tok
                  </div>
                  <div className="text-[10px] text-[#65716B]">
                    In: {(c.promptTokens ?? 0).toLocaleString()} · Out:{' '}
                    {(c.completionTokens ?? 0).toLocaleString()}
                  </div>
                </div>
              ),
            },
            {
              key: 'modelsUsed',
              header: 'Models Used',
              accessor: (c: any) => (c.modelsUsed || []).join(', '),
              render: (c: any) => (
                <div className="flex flex-wrap gap-1">
                  {(c.modelsUsed || []).map((m: string) => (
                    <span
                      key={m}
                      className="px-2 py-0.5 rounded-md bg-[#F6F7F3] border border-[#E2E7E4] font-mono text-[10px] font-bold text-[#123D32]"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              ),
            },
            {
              key: 'credits',
              header: 'Credits Used / Balance',
              headerClassName: 'text-right',
              cellClassName: 'text-right tabular-nums whitespace-nowrap',
              accessor: (c: any) => c.creditsUsed ?? 0,
              render: (c: any) =>
                c.requestorType === 'Tenant' ? (
                  <div>
                    <div className="font-extrabold text-[#123D32]">
                      {Number(c.creditsUsed || 0).toFixed(2)} cr used
                    </div>
                    <div className="text-[10px] text-[#16845B] font-bold">
                      Bal: {Number(c.currentCreditBalance ?? 0).toFixed(2)} cr
                    </div>
                  </div>
                ) : (
                  <span className="text-[11px] text-[#65716B]">Annual Plan</span>
                ),
            },
            {
              key: 'costNgn',
              header: 'Provider Spend',
              headerClassName: 'text-right',
              cellClassName: 'text-right tabular-nums whitespace-nowrap',
              accessor: (c: any) => c.totalCostNgn ?? 0,
              render: (c: any) => (
                <div>
                  <div className="font-bold text-[#17211D]">{formatNgnPrecise(c.totalCostNgn)}</div>
                  <div className="text-[10px] font-mono text-[#65716B]">
                    {formatUsd(c.totalCostUsd)}
                  </div>
                </div>
              ),
            },
            {
              key: 'profitNgn',
              header: 'Net Profit',
              headerClassName: 'text-right',
              cellClassName: 'text-right tabular-nums whitespace-nowrap',
              accessor: (c: any) => c.totalProfitNgn ?? 0,
              render: (c: any) =>
                c.requestorType === 'Tenant' ? (
                  <div>
                    <div
                      className={`font-extrabold ${
                        Number(c.totalProfitNgn || 0) >= 0 ? 'text-[#16845B]' : 'text-[#C94B4B]'
                      }`}
                    >
                      {Number(c.totalProfitNgn || 0) >= 0 ? '+' : ''}
                      {formatNgnPrecise(c.totalProfitNgn)}
                    </div>
                    <div className="text-[10px] text-[#65716B]">
                      Deducted: {formatNgnPrecise(c.totalChargedNgn)}
                    </div>
                  </div>
                ) : (
                  <span className="text-[11px] text-[#65716B]">—</span>
                ),
            },
            {
              key: 'lastRequestAtUtc',
              header: 'Last AI Request Date',
              accessor: (c: any) => c.lastRequestAtUtc,
              render: (c: any) => {
                const { dateLabel, timeLabel } = formatRequestDateParts(c.lastRequestAtUtc);
                return (
                  <div className="whitespace-nowrap tabular-nums">
                    <div className="font-bold text-[#17211D] text-xs">{dateLabel}</div>
                    <div className="text-[10px] text-[#65716B]">{timeLabel}</div>
                  </div>
                );
              },
            },
          ]}
        />
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 3: DAILY TREND & MODEL USAGE BREAKDOWN                        */}
      {/* ===================================================================== */}
      {subTab === 'trends' && (
        <div className="space-y-6">
          {/* Daily Consumption Table */}
          <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#16845B]" /> Daily Token &amp; Spend Trend
                </h3>
                <p className="text-xs text-[#65716B]">
                  Day-by-day AI token consumption across Landlords and Tenants over the selected
                  period.
                </p>
              </div>
            </div>

            {dailySeries.length === 0 ? (
              <p className="text-xs text-[#65716B] py-6 text-center">
                No AI requests recorded in this date window.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="bg-[#F6F7F3] text-[#65716B] uppercase border-b border-[#E2E7E4]">
                    <tr>
                      <th className="p-3">AI Request Date</th>
                      <th className="p-3 text-right">Requests</th>
                      <th className="p-3 text-right">Landlord Tokens</th>
                      <th className="p-3 text-right">Tenant Tokens</th>
                      <th className="p-3 text-right">Total Tokens</th>
                      <th className="p-3 text-right">Spend (USD)</th>
                      <th className="p-3 text-right">Spend (NGN)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E7E4]">
                    {dailySeries.map((d: any) => (
                      <tr key={d.date} className="hover:bg-[#F6F7F3]/50">
                        <td className="p-3 font-bold text-[#17211D]">{d.date}</td>
                        <td className="p-3 text-right font-semibold">{d.requests}</td>
                        <td className="p-3 text-right text-[#123D32]">
                          {(d.landlordTokens ?? 0).toLocaleString()}
                        </td>
                        <td className="p-3 text-right text-blue-800">
                          {(d.tenantTokens ?? 0).toLocaleString()}
                        </td>
                        <td className="p-3 text-right font-extrabold">
                          {(d.totalTokens ?? 0).toLocaleString()}
                        </td>
                        <td className="p-3 text-right font-mono">{formatUsd(d.costUsd)}</td>
                        <td className="p-3 text-right font-bold text-[#16845B]">
                          {formatNgnPrecise(d.costNgn)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Token Consumption & Spend Breakdown by AI Model */}
          <AdminDataTable
            title="Token Consumption & Spend Breakdown by AI Model"
            subtitle="Cumulative requests, token consumption, and provider spend per executed AI model."
            data={modelBreakdown}
            rowKey={(m: any) => m.modelUsed}
            defaultPageSize={10}
            exportFilename="ogalandlord-ai-model-usage"
            searchPlaceholder="Search model or provider…"
            columns={[
              {
                key: 'modelUsed',
                header: 'Model',
                cellClassName: 'font-mono font-bold text-[#123D32]',
                accessor: (m: any) => m.modelUsed,
                render: (m: any) => m.modelUsed,
              },
              {
                key: 'provider',
                header: 'Provider',
                accessor: (m: any) => m.provider,
                render: (m: any) => m.provider,
              },
              {
                key: 'requestsCount',
                header: 'Requests',
                headerClassName: 'text-right',
                cellClassName: 'text-right font-bold tabular-nums',
                accessor: (m: any) => m.requestsCount ?? 0,
                render: (m: any) => (m.requestsCount ?? 0).toLocaleString(),
              },
              {
                key: 'totalTokens',
                header: 'Total Tokens',
                headerClassName: 'text-right',
                cellClassName: 'text-right font-bold tabular-nums',
                accessor: (m: any) => m.totalTokens ?? 0,
                render: (m: any) =>
                  `${(m.totalTokens ?? 0).toLocaleString()} (${(
                    m.promptTokens ?? 0
                  ).toLocaleString()} in / ${(m.completionTokens ?? 0).toLocaleString()} out)`,
              },
              {
                key: 'totalCostUsd',
                header: 'Total Spend (USD)',
                headerClassName: 'text-right',
                cellClassName: 'text-right font-mono font-bold tabular-nums',
                accessor: (m: any) => m.totalCostUsd ?? 0,
                render: (m: any) => formatUsd(m.totalCostUsd),
              },
              {
                key: 'totalCostNgn',
                header: 'Total Spend (NGN)',
                headerClassName: 'text-right',
                cellClassName: 'text-right font-extrabold text-[#16845B] tabular-nums',
                accessor: (m: any) => m.totalCostNgn ?? 0,
                render: (m: any) => formatNgnPrecise(m.totalCostNgn),
              },
            ]}
          />
        </div>
      )}
    </div>
  );
};
