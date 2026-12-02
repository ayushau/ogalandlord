import React, { useEffect, useState } from 'react';
import { resolveRuntimeApiBase } from '@shared-ui/runtimeConfig';
import {
  ArrowUpRight,
  BarChart3,
  Calendar,
  Coins,
  DollarSign,
  Download,
  Percent,
  RefreshCw,
  Save,
  Settings,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { AdminDataTable, Select2Single } from './AdminDataTable';

interface AiProfitModuleProps {
  adminFetch: <T = any>(path: string, options?: RequestInit) => Promise<T>;
  onBanner: (msg: string) => void;
  onOpenAiSetup?: () => void;
  onOpenAiUsage?: () => void;
}

type PeriodPreset = '1' | '7' | '30' | '90' | '365' | '0' | 'custom';
type ProfitSubTab = 'requests' | 'breakdown' | 'tenants';

function formatUsd(val: number | undefined | null): string {
  const n = Number(val || 0);
  if (n === 0) return '$0.00';
  if (Math.abs(n) < 0.01) return `$${n.toFixed(6)}`;
  if (Math.abs(n) < 1) return `$${n.toFixed(4)}`;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

function formatNgnPrecise(val: number | undefined | null): string {
  const n = Number(val || 0);
  if (n === 0) return '₦0.00';
  if (Math.abs(n) < 1) return `₦${n.toFixed(4)}`;
  return `₦${n.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDateTimeParts(iso: string | undefined | null): { date: string; time: string } {
  if (!iso) return { date: '—', time: '' };
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return { date: String(iso), time: '' };
  return {
    date: dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  };
}

export const AiProfitModule: React.FC<AiProfitModuleProps> = ({
  adminFetch,
  onBanner,
  onOpenAiSetup,
  onOpenAiUsage,
}) => {
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [savingMargin, setSavingMargin] = useState<boolean>(false);
  const [subTab, setSubTab] = useState<ProfitSubTab>('requests');

  const [preset, setPreset] = useState<PeriodPreset>('30');
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return d.toISOString().split('T')[0];
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [domainFilter, setDomainFilter] = useState<string>('all');

  const [marginInput, setMarginInput] = useState<number>(500);
  const [creditPriceInput, setCreditPriceInput] = useState<number>(50);
  const [minPurchaseInput, setMinPurchaseInput] = useState<number>(10);
  const [sampleSpendNgn, setSampleSpendNgn] = useState<number>(1);

  const buildQueryString = (
    overridePreset?: PeriodPreset,
    overrideProvider?: string,
    overrideDomain?: string
  ) => {
    const p = overridePreset ?? preset;
    const prov = overrideProvider ?? providerFilter;
    const dom = overrideDomain ?? domainFilter;
    const qs = new URLSearchParams();
    if (p === 'custom') {
      if (fromDate) qs.set('fromUtc', fromDate);
      if (toDate) qs.set('toUtc', toDate);
    } else {
      qs.set('days', p);
    }
    if (prov && prov !== 'all') qs.set('provider', prov);
    if (dom && dom !== 'all') qs.set('domain', dom);
    return qs.toString();
  };

  const loadProfitReport = async (
    overridePreset?: PeriodPreset,
    overrideProvider?: string,
    overrideDomain?: string
  ) => {
    setLoading(true);
    try {
      const qs = buildQueryString(overridePreset, overrideProvider, overrideDomain);
      const data = await adminFetch<any>(`/admin/ai-profit?${qs}`);
      setReport(data);
      const cfg = data?.pricingConfig;
      if (cfg) {
        if (cfg.tenantAiProfitMarginPercent > 0) {
          setMarginInput(Number(cfg.tenantAiProfitMarginPercent));
        }
        if (cfg.tenantPricePerCreditNgn > 0) {
          setCreditPriceInput(Number(cfg.tenantPricePerCreditNgn));
        }
        if (cfg.tenantMinCreditPurchase > 0) {
          setMinPurchaseInput(Number(cfg.tenantMinCreditPurchase));
        }
      }
    } catch (err: any) {
      onBanner(err.message || 'Unable to load AI profit report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfitReport('30', 'all', 'all');
  }, []);

  const handleSaveMarginConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (marginInput <= 0 || creditPriceInput <= 0) {
      onBanner('Profit margin (%) and price per credit (₦) must both be greater than zero.');
      return;
    }
    setSavingMargin(true);
    try {
      await adminFetch('/admin/ai-credits/config', {
        method: 'PUT',
        body: JSON.stringify({
          pricePerCreditNgn: Number(creditPriceInput),
          minCreditPurchase: Number(minPurchaseInput || 10),
          profitMarginPercent: Number(marginInput),
        }),
      });
      onBanner(
        `Updated Tenant AI Profit Margin to ${Number(marginInput).toLocaleString()}% and Credit Rate to ₦${Number(
          creditPriceInput
        ).toLocaleString()}/credit.`
      );
      await loadProfitReport();
    } catch (err: any) {
      onBanner(err.message || 'Unable to save Tenant AI profit margin.');
    } finally {
      setSavingMargin(false);
    }
  };

  const handleExportProfitCsv = async () => {
    try {
      const token = localStorage.getItem('ogl_admin_token') || '';
      const base = resolveRuntimeApiBase(import.meta.env.VITE_API_BASE_URL, 'http://localhost:5088/api/v1');
      const qs = buildQueryString();
      const resp = await fetch(`${base}/admin/ai-profit/export-csv?${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) throw new Error('Unable to export AI Profit CSV.');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ogalandlord-ai-profit-${new Date().toISOString().split('T')[0]}.csv`;
      a.click();
      onBanner('AI Profit CSV exported.');
    } catch (err: any) {
      onBanner(err.message || 'CSV export failed.');
    }
  };

  const kpis = report?.kpis || {};
  const cfg = report?.pricingConfig || {};
  const requests: any[] = report?.requestProfitLedger || [];
  const modelRows: any[] = report?.providerModelBreakdown || [];
  const domainRows: any[] = report?.domainBreakdown || [];
  const tenantRows: any[] = report?.tenantProfitLeaderboard || [];
  const dailySeries: any[] = report?.dailyProfitSeries || [];

  const safeSampleSpend = Math.max(0, Number(sampleSpendNgn) || 0);
  const sampleChargeNgn = safeSampleSpend * (Math.max(0, Number(marginInput) || 0) / 100);
  const sampleCreditsDeducted =
    creditPriceInput > 0 ? sampleChargeNgn / Number(creditPriceInput) : 0;
  const sampleProfitNgn = sampleChargeNgn - safeSampleSpend;

  const maxDailyVal = Math.max(
    1,
    ...dailySeries.map((d) => Math.max(Number(d.chargedNgn || 0), Number(d.providerSpendNgn || 0)))
  );

  return (
    <div className="space-y-6 tabular-nums">
      {/* ===================================================================== */}
      {/* 1. EXECUTIVE AI PROFIT HEADER & INSTANT PROFIT MARGIN ADJUSTER        */}
      {/* ===================================================================== */}
      <div className="bg-[#123D32] text-white rounded-3xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#16845B] text-[11px] font-extrabold uppercase tracking-wider">
              <TrendingUp className="w-3.5 h-3.5" /> Tenant AI Revenue, Provider Spend &amp; Profit
            </span>
            <h2 className="text-xl font-extrabold">
              AI Profit &amp; Provider Margin Governance
            </h2>
            <p className="text-xs text-emerald-100/85 leading-relaxed">
              Every Tenant AI request is billed by applying your configured{' '}
              <strong>Provider Profit Margin (%)</strong> to the total provider amount spent (₦) on
              that request and deducting the equivalent value in AI Credits.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenAiSetup && (
              <ActionButton variant="outline" size="sm" onClick={onOpenAiSetup}>
                <Settings className="w-3.5 h-3.5 mr-1 inline" /> AI Engine Setup
              </ActionButton>
            )}
            {onOpenAiUsage && (
              <ActionButton variant="mint" size="sm" onClick={onOpenAiUsage}>
                Token Telemetry <ArrowUpRight className="w-3.5 h-3.5 ml-1 inline" />
              </ActionButton>
            )}
          </div>
        </div>

        {/* Instant Margin Control & Live ₦1 Spend Simulator */}
        <form
          onSubmit={handleSaveMarginConfig}
          className="rounded-2xl bg-white/10 border border-white/15 p-4 grid lg:grid-cols-12 gap-4 items-end text-xs"
        >
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-bold text-emerald-200 mb-1">
              Provider Profit Margin (%)
            </label>
            <div className="relative">
              <input
                type="number"
                required
                min={1}
                step="1"
                value={marginInput}
                onChange={(e) => setMarginInput(Number(e.target.value) || 0)}
                className="w-full rounded-xl bg-white text-[#17211D] px-3.5 py-2 pr-9 text-sm font-extrabold outline-none"
              />
              <Percent className="w-3.5 h-3.5 text-[#16845B] absolute right-3 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-emerald-200 mb-1">
              Credit Price (₦ / cr)
            </label>
            <input
              type="number"
              required
              min={1}
              step="0.5"
              value={creditPriceInput}
              onChange={(e) => setCreditPriceInput(Number(e.target.value) || 0)}
              className="w-full rounded-xl bg-white text-[#17211D] px-3.5 py-2 text-sm font-extrabold outline-none"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-emerald-200 mb-1">
              Simulate Spend (₦)
            </label>
            <input
              type="number"
              min={0.01}
              step="0.5"
              value={sampleSpendNgn}
              onChange={(e) => setSampleSpendNgn(Number(e.target.value) || 0)}
              className="w-full rounded-xl bg-white/90 text-[#17211D] px-3 py-2 text-sm font-bold outline-none"
            />
          </div>

          <div className="lg:col-span-3 rounded-xl bg-[#0D2E25] border border-white/10 px-3.5 py-2 space-y-0.5">
            <div className="text-[10.5px] text-emerald-200">
              {formatNgnPrecise(safeSampleSpend)} spend × <strong>{marginInput}%</strong> margin:
            </div>
            <div className="text-xs font-extrabold text-white">
              Charge {formatNgnPrecise(sampleChargeNgn)} ({sampleCreditsDeducted.toFixed(4)} cr) →{' '}
              <span className="text-[#34D399]">+{formatNgnPrecise(sampleProfitNgn)} profit</span>
            </div>
          </div>

          <div className="lg:col-span-2 flex justify-end">
            <ActionButton
              type="submit"
              variant="mint"
              size="sm"
              loading={savingMargin}
              loadingText="Saving…"
              className="w-full justify-center py-2.5"
            >
              <Save className="w-3.5 h-3.5 mr-1 inline" /> Save Margin
            </ActionButton>
          </div>
        </form>
      </div>

      {/* ===================================================================== */}
      {/* 2. PERIOD, PROVIDER & FEATURE FILTERS + CSV EXPORT                    */}
      {/* ===================================================================== */}
      <div className="bg-white rounded-3xl border border-[#E2E7E4] p-5 space-y-4 shadow-2xs text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#65716B] inline-flex items-center gap-1 mr-1">
              <Calendar className="w-3.5 h-3.5 text-[#16845B]" /> Period:
            </span>
            {(
              [
                ['1', 'Today'],
                ['7', 'Last 7 Days'],
                ['30', 'Last 30 Days'],
                ['90', 'Last 90 Days'],
                ['365', 'Last 12 Months'],
                ['0', 'All Time'],
                ['custom', 'Custom'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setPreset(val);
                  if (val !== 'custom') loadProfitReport(val, providerFilter, domainFilter);
                }}
                className={`px-3 py-1.5 rounded-xl font-bold cursor-pointer transition-colors ${
                  preset === val
                    ? 'bg-[#123D32] text-white'
                    : 'bg-[#F6F7F3] border border-[#E2E7E4] text-[#4A5550] hover:bg-[#EAF6EE]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ActionButton variant="outline" size="sm" onClick={handleExportProfitCsv}>
              <Download className="w-3.5 h-3.5 mr-1 inline" /> Export AI Profit CSV
            </ActionButton>
            <ActionButton
              variant="primary"
              size="sm"
              loading={loading}
              loadingText="Refreshing…"
              onClick={() => loadProfitReport()}
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1 inline" /> Refresh
            </ActionButton>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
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
              label="Filter by Provider"
              allowClear={false}
              value={providerFilter}
              onChange={(v) => {
                const next = v || 'all';
                setProviderFilter(next);
                loadProfitReport(preset, next, domainFilter);
              }}
              options={[
                { value: 'all', label: 'All AI Providers' },
                { value: 'OpenAI', label: 'OpenAI Cloud' },
                { value: 'Ollama', label: 'Ollama (Local)' },
              ]}
            />
          </div>

          <div>
            <Select2Single
              label="Filter by Tenant AI Feature"
              allowClear={false}
              value={domainFilter}
              onChange={(v) => {
                const next = v || 'all';
                setDomainFilter(next);
                loadProfitReport(preset, providerFilter, next);
              }}
              options={[
                { value: 'all', label: 'All Tenant AI Features' },
                { value: 'HouseHunting', label: 'House Hunting' },
                { value: 'PropertyComparison', label: 'Property Comparison' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 3. FIVE EXECUTIVE AI PROFIT KPI CARDS                                 */}
      {/* ===================================================================== */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-[#123D32] text-white rounded-2xl p-5 space-y-1">
          <div className="text-xs text-emerald-200 font-semibold flex items-center justify-between">
            <span>Tenant AI Net Profit</span>
            <TrendingUp className="w-4 h-4 text-[#34D399]" />
          </div>
          <div className="text-2xl font-extrabold text-[#34D399]">
            {Number(kpis.grossTenantAiProfitNgn || 0) >= 0 ? '+' : ''}
            {formatNgnPrecise(kpis.grossTenantAiProfitNgn)}
          </div>
          <div className="text-[11px] text-emerald-100">
            {formatUsd(kpis.grossTenantAiProfitUsd)} · Active Margin:{' '}
            <strong>{Number(cfg.tenantAiProfitMarginPercent || marginInput)}%</strong>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
          <div className="text-xs text-[#65716B] flex items-center justify-between">
            <span>Total Charged to Tenants</span>
            <Coins className="w-4 h-4 text-[#16845B]" />
          </div>
          <div className="text-2xl font-extrabold text-[#17211D]">
            {formatNgnPrecise(kpis.totalChargedNgn)}
          </div>
          <div className="text-[11px] text-[#65716B]">
            <strong>{Number(kpis.totalCreditsDeducted || 0).toFixed(4)} cr</strong> deducted (
            {kpis.tenantRequestsCount ?? 0} requests)
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
          <div className="text-xs text-[#65716B] flex items-center justify-between">
            <span>Provider Spend (Tenants)</span>
            <DollarSign className="w-4 h-4 text-[#16845B]" />
          </div>
          <div className="text-2xl font-extrabold text-[#17211D]">
            {formatNgnPrecise(kpis.providerSpendNgn)}
          </div>
          <div className="text-[11px] text-[#65716B]">
            {formatUsd(kpis.providerSpendUsd)} @ ₦
            {Number(cfg.usdToNgnExchangeRate || 1600).toLocaleString()}/$1
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
          <div className="text-xs text-[#65716B] flex items-center justify-between">
            <span>Platform Net AI P&amp;L</span>
            <BarChart3 className="w-4 h-4 text-[#16845B]" />
          </div>
          <div
            className={`text-2xl font-extrabold ${
              Number(kpis.netPlatformAiProfitNgn || 0) >= 0 ? 'text-[#16845B]' : 'text-[#C94B4B]'
            }`}
          >
            {Number(kpis.netPlatformAiProfitNgn || 0) >= 0 ? '+' : ''}
            {formatNgnPrecise(kpis.netPlatformAiProfitNgn)}
          </div>
          <div className="text-[11px] text-[#65716B]">
            After Landlord/System spend ({formatNgnPrecise(kpis.landlordAndSystemSpendNgn)})
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
          <div className="text-xs text-[#65716B] flex items-center justify-between">
            <span>Credit Top-Up Cash Paid</span>
            <Wallet className="w-4 h-4 text-[#16845B]" />
          </div>
          <div className="text-2xl font-extrabold text-[#123D32]">
            {formatNgnPrecise(kpis.verifiedCreditPurchasesNgn)}
          </div>
          <div className="text-[11px] text-[#65716B]">
            Sold: <strong>{Number(kpis.verifiedCreditsSold || 0).toFixed(1)} cr</strong> · Wallet
            Float: <strong>{Number(kpis.outstandingTenantWalletCredits || 0).toFixed(1)} cr</strong>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 4. SUB-NAVIGATION TABS                                                */}
      {/* ===================================================================== */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['requests', `Per-Request AI Profit Ledger (${requests.length})`],
            ['breakdown', `By Provider, Model & Daily Trend (${modelRows.length})`],
            ['tenants', `Profit by Tenant (${tenantRows.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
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
      {/* TAB A: PER-REQUEST AI PROFIT LEDGER                                   */}
      {/* ===================================================================== */}
      {subTab === 'requests' && (
        <AdminDataTable
          title="Per-Request Tenant AI Spend, Margin %, Charge & Profit Ledger"
          subtitle="Shows every Tenant AI request: exact provider spend in Naira, applied provider profit margin %, resulting Naira charge, equivalent credits deducted, and net profit."
          data={requests}
          rowKey={(r: any) => r.id}
          defaultPageSize={25}
          exportFilename="ogalandlord-ai-profit-requests"
          searchPlaceholder="Search tenant name, email, feature, model, or date…"
          columns={[
            {
              key: 'createdAtUtc',
              header: 'Date & Time',
              accessor: (r: any) => r.createdAtUtc,
              render: (r: any) => {
                const { date, time } = formatDateTimeParts(r.createdAtUtc);
                return (
                  <div className="whitespace-nowrap">
                    <div className="font-bold text-xs text-[#17211D]">{date}</div>
                    <div className="text-[10px] text-[#65716B]">{time}</div>
                  </div>
                );
              },
            },
            {
              key: 'tenant',
              header: 'Tenant',
              accessor: (r: any) => `${r.requestorName} ${r.requestorEmail}`,
              render: (r: any) => (
                <div>
                  <div className="font-bold text-[#17211D]">{r.requestorName}</div>
                  <div className="text-[11px] text-[#65716B]">{r.requestorEmail || '—'}</div>
                </div>
              ),
            },
            {
              key: 'domain',
              header: 'Feature',
              accessor: (r: any) => r.assistantDomain,
              render: (r: any) => (
                <span className="font-bold text-[#123D32]">{r.assistantDomain}</span>
              ),
            },
            {
              key: 'model',
              header: 'Provider & Model',
              accessor: (r: any) => `${r.provider} ${r.modelUsed}`,
              render: (r: any) => (
                <div>
                  <div className="font-mono font-bold text-[11px] text-[#123D32]">
                    {r.modelUsed}
                  </div>
                  <div className="text-[10px] text-[#65716B]">{r.provider}</div>
                </div>
              ),
            },
            {
              key: 'providerSpend',
              header: 'Provider Spend',
              headerClassName: 'text-right',
              cellClassName: 'text-right whitespace-nowrap',
              accessor: (r: any) => Number(r.estimatedCostNgn || 0),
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
              key: 'marginPct',
              header: 'Profit Margin (%)',
              headerClassName: 'text-right',
              cellClassName: 'text-right whitespace-nowrap',
              accessor: (r: any) => Number(r.profitMarginPercent || 0),
              render: (r: any) => (
                <span className="px-2 py-0.5 rounded-full bg-[#EAF6EE] text-[#123D32] font-extrabold text-[11px]">
                  {Number(r.profitMarginPercent || 0).toLocaleString()}%
                </span>
              ),
            },
            {
              key: 'charged',
              header: 'Tenant Charge (₦)',
              headerClassName: 'text-right',
              cellClassName: 'text-right whitespace-nowrap',
              accessor: (r: any) => Number(r.chargedAmountNgn || 0),
              render: (r: any) => (
                <div>
                  <div className="font-extrabold text-[#123D32]">
                    {formatNgnPrecise(r.chargedAmountNgn)}
                  </div>
                  <div className="text-[10px] text-[#65716B]">
                    @ ₦{Number(r.pricePerCreditNgn || 50).toLocaleString()}/cr
                  </div>
                </div>
              ),
            },
            {
              key: 'credits',
              header: 'Credits Deducted',
              headerClassName: 'text-right',
              cellClassName: 'text-right whitespace-nowrap',
              accessor: (r: any) => Number(r.creditsUsed || 0),
              render: (r: any) => (
                <div>
                  <div className="font-extrabold text-[#C94B4B]">
                    -{Number(r.creditsUsed || 0).toFixed(4)} cr
                  </div>
                  {r.creditsBalanceAfter !== null && r.creditsBalanceAfter !== undefined && (
                    <div className="text-[10px] text-[#65716B]">
                      Bal: {Number(r.creditsBalanceAfter).toFixed(2)} cr
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: 'profit',
              header: 'Net Profit',
              headerClassName: 'text-right',
              cellClassName: 'text-right whitespace-nowrap',
              accessor: (r: any) => Number(r.profitNgn || 0),
              render: (r: any) => (
                <div>
                  <div
                    className={`font-extrabold ${
                      Number(r.profitNgn || 0) >= 0 ? 'text-[#16845B]' : 'text-[#C94B4B]'
                    }`}
                  >
                    {Number(r.profitNgn || 0) >= 0 ? '+' : ''}
                    {formatNgnPrecise(r.profitNgn)}
                  </div>
                  <div className="text-[10px] font-mono text-[#65716B]">
                    {formatUsd(r.profitUsd)}
                  </div>
                </div>
              ),
            },
          ]}
        />
      )}

      {/* ===================================================================== */}
      {/* TAB B: PROVIDER / MODEL, FEATURE & DAILY PROFIT BREAKDOWN             */}
      {/* ===================================================================== */}
      {subTab === 'breakdown' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-2 gap-6">
            <AdminDataTable
              title="Profit by Provider & Model"
              subtitle="Total provider spend, charged revenue, credits deducted, and net profit per LLM model."
              data={modelRows}
              rowKey={(m: any) => `${m.provider}:${m.modelUsed}`}
              defaultPageSize={10}
              exportFilename="ogalandlord-ai-profit-by-model"
              columns={[
                {
                  key: 'modelUsed',
                  header: 'Provider & Model',
                  accessor: (m: any) => `${m.provider} ${m.modelUsed}`,
                  render: (m: any) => (
                    <div>
                      <div className="font-mono font-bold text-xs text-[#123D32]">{m.modelUsed}</div>
                      <div className="text-[10px] text-[#65716B]">{m.provider}</div>
                    </div>
                  ),
                },
                {
                  key: 'requestsCount',
                  header: 'Requests',
                  headerClassName: 'text-right',
                  cellClassName: 'text-right font-bold',
                  accessor: (m: any) => m.requestsCount ?? 0,
                  render: (m: any) => (m.requestsCount ?? 0).toLocaleString(),
                },
                {
                  key: 'providerSpendNgn',
                  header: 'Provider Spend',
                  headerClassName: 'text-right',
                  cellClassName: 'text-right',
                  accessor: (m: any) => m.providerSpendNgn ?? 0,
                  render: (m: any) => formatNgnPrecise(m.providerSpendNgn),
                },
                {
                  key: 'chargedAmountNgn',
                  header: 'Charged (₦)',
                  headerClassName: 'text-right',
                  cellClassName: 'text-right font-bold',
                  accessor: (m: any) => m.chargedAmountNgn ?? 0,
                  render: (m: any) => (
                    <div>
                      <div>{formatNgnPrecise(m.chargedAmountNgn)}</div>
                      <div className="text-[10px] text-[#65716B]">
                        {Number(m.creditsDeducted || 0).toFixed(4)} cr
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'profitNgn',
                  header: 'Net Profit',
                  headerClassName: 'text-right',
                  cellClassName: 'text-right font-extrabold text-[#16845B]',
                  accessor: (m: any) => m.profitNgn ?? 0,
                  render: (m: any) => `+${formatNgnPrecise(m.profitNgn)}`,
                },
              ]}
            />

            <AdminDataTable
              title="Profit by Tenant AI Feature"
              subtitle="Breakdown across House Hunting, Lease Guidance, and Property Comparisons."
              data={domainRows}
              rowKey={(d: any) => d.assistantDomain}
              defaultPageSize={10}
              exportFilename="ogalandlord-ai-profit-by-feature"
              columns={[
                {
                  key: 'assistantDomain',
                  header: 'Feature',
                  accessor: (d: any) => d.assistantDomain,
                  render: (d: any) => (
                    <span className="font-bold text-[#123D32]">{d.assistantDomain}</span>
                  ),
                },
                {
                  key: 'requestsCount',
                  header: 'Requests',
                  headerClassName: 'text-right',
                  cellClassName: 'text-right font-bold',
                  accessor: (d: any) => d.requestsCount ?? 0,
                  render: (d: any) => (d.requestsCount ?? 0).toLocaleString(),
                },
                {
                  key: 'providerSpendNgn',
                  header: 'Provider Spend',
                  headerClassName: 'text-right',
                  cellClassName: 'text-right',
                  accessor: (d: any) => d.providerSpendNgn ?? 0,
                  render: (d: any) => formatNgnPrecise(d.providerSpendNgn),
                },
                {
                  key: 'chargedAmountNgn',
                  header: 'Charged (₦)',
                  headerClassName: 'text-right',
                  cellClassName: 'text-right font-bold',
                  accessor: (d: any) => d.chargedAmountNgn ?? 0,
                  render: (d: any) => formatNgnPrecise(d.chargedAmountNgn),
                },
                {
                  key: 'profitNgn',
                  header: 'Net Profit',
                  headerClassName: 'text-right',
                  cellClassName: 'text-right font-extrabold text-[#16845B]',
                  accessor: (d: any) => d.profitNgn ?? 0,
                  render: (d: any) => `+${formatNgnPrecise(d.profitNgn)}`,
                },
              ]}
            />
          </div>

          {dailySeries.length > 0 && (
            <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-4">
              <div>
                <h3 className="font-extrabold text-base text-[#17211D]">
                  Daily Tenant AI Charged Revenue vs Provider Spend
                </h3>
                <p className="text-xs text-[#65716B]">
                  Daily comparison of total Naira charged to tenants, provider spend, and net AI
                  profit.
                </p>
              </div>
              <div className="space-y-3">
                {dailySeries.map((d: any) => {
                  const pct = Math.min(
                    100,
                    Math.max(4, Math.round((Number(d.chargedNgn || 0) / maxDailyVal) * 100))
                  );
                  return (
                    <div key={d.date} className="space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#17211D]">
                          {d.date}{' '}
                          <span className="text-[#65716B] font-normal">
                            ({d.requests} req · {Number(d.creditsDeducted || 0).toFixed(4)} cr)
                          </span>
                        </span>
                        <span>
                          Spend: <strong>{formatNgnPrecise(d.providerSpendNgn)}</strong> · Charged:{' '}
                          <strong>{formatNgnPrecise(d.chargedNgn)}</strong> · Profit:{' '}
                          <strong className="text-[#16845B]">
                            +{formatNgnPrecise(d.profitNgn)}
                          </strong>
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[#F0F3F1] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#16845B]"
                          style={{ width: `${Number(d.chargedNgn || 0) > 0 ? pct : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB C: PROFIT BY TENANT LEADERBOARD                                   */}
      {/* ===================================================================== */}
      {subTab === 'tenants' && (
        <AdminDataTable
          title="Tenant AI Spend, Credits Deducted & Net Profit by Tenant"
          subtitle="Aggregated AI provider spend, total Naira charged, credits deducted, current credit balance, and net profit per tenant."
          data={tenantRows}
          rowKey={(t: any) => String(t.userId || t.requestorEmail)}
          defaultPageSize={25}
          exportFilename="ogalandlord-ai-profit-by-tenant"
          searchPlaceholder="Search tenant name or email…"
          columns={[
            {
              key: 'tenant',
              header: 'Tenant',
              accessor: (t: any) => `${t.requestorName} ${t.requestorEmail}`,
              render: (t: any) => (
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-full bg-[#EAF6EE] text-[#123D32] flex items-center justify-center font-extrabold text-xs shrink-0">
                    <Users className="w-3.5 h-3.5" />
                  </span>
                  <div>
                    <div className="font-bold text-[#17211D]">{t.requestorName}</div>
                    <div className="text-[11px] text-[#65716B]">{t.requestorEmail || '—'}</div>
                  </div>
                </div>
              ),
            },
            {
              key: 'requestsCount',
              header: 'Requests',
              headerClassName: 'text-right',
              cellClassName: 'text-right font-bold',
              accessor: (t: any) => t.requestsCount ?? 0,
              render: (t: any) => (t.requestsCount ?? 0).toLocaleString(),
            },
            {
              key: 'providerSpendNgn',
              header: 'Provider Spend',
              headerClassName: 'text-right',
              cellClassName: 'text-right',
              accessor: (t: any) => t.providerSpendNgn ?? 0,
              render: (t: any) => formatNgnPrecise(t.providerSpendNgn),
            },
            {
              key: 'chargedAmountNgn',
              header: 'Total Charged (₦)',
              headerClassName: 'text-right',
              cellClassName: 'text-right font-bold text-[#123D32]',
              accessor: (t: any) => t.chargedAmountNgn ?? 0,
              render: (t: any) => formatNgnPrecise(t.chargedAmountNgn),
            },
            {
              key: 'creditsDeducted',
              header: 'Credits Deducted',
              headerClassName: 'text-right',
              cellClassName: 'text-right font-bold text-[#C94B4B]',
              accessor: (t: any) => t.creditsDeducted ?? 0,
              render: (t: any) => `-${Number(t.creditsDeducted || 0).toFixed(4)} cr`,
            },
            {
              key: 'walletBalance',
              header: 'Wallet Balance',
              headerClassName: 'text-right',
              cellClassName: 'text-right',
              accessor: (t: any) => t.currentCreditBalance ?? 0,
              render: (t: any) => `${Number(t.currentCreditBalance || 0).toFixed(2)} cr`,
            },
            {
              key: 'profitNgn',
              header: 'Net Profit',
              headerClassName: 'text-right',
              cellClassName: 'text-right font-extrabold text-[#16845B]',
              accessor: (t: any) => t.profitNgn ?? 0,
              render: (t: any) => `+${formatNgnPrecise(t.profitNgn)}`,
            },
          ]}
        />
      )}
    </div>
  );
};
