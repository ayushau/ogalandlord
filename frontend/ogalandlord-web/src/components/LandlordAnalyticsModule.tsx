import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  FileCheck2,
  Filter,
  Layers,
  MessageSquare,
  PieChart,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { formatCompactNaira, formatNaira } from '@shared-ui/tokens';
import { apiFetch } from '../lib/api';

export type AnalyticsPeriodKey = '30d' | '90d' | '6m' | '12m' | 'ytd' | 'all' | 'custom';
type AnalyticsLens = 'all' | 'bills' | 'repairs' | 'portfolio';

interface LandlordAnalyticsModuleProps {
  organisationId: string | null;
  initialLens?: AnalyticsLens;
  onNavigateTab?: (tab: 'properties' | 'tenancies' | 'receivables' | 'maintenance' | 'ai') => void;
  onAskAi?: (prompt: string) => void;
}

const PERIOD_OPTIONS: Array<{ key: AnalyticsPeriodKey; label: string }> = [
  { key: '30d', label: 'Last 30 Days' },
  { key: '90d', label: 'Last 90 Days' },
  { key: '6m', label: 'Last 6 Months' },
  { key: '12m', label: 'Last 12 Months' },
  { key: 'ytd', label: 'Year to Date' },
  { key: 'all', label: 'All Time' },
  { key: 'custom', label: 'Custom Dates' },
];

const LENS_TABS: Array<{ key: AnalyticsLens; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'all', label: 'Executive Summary', icon: Layers },
  { key: 'bills', label: 'Tenant Bills Payments', icon: Wallet },
  { key: 'repairs', label: 'Repairs & Costs', icon: Wrench },
  { key: 'portfolio', label: 'Rent & Occupancy', icon: Building2 },
];

function buildConicGradient(segments: Array<{ value: number; color: string }>): string {
  const total = segments.reduce((sum, s) => sum + Math.max(0, Number(s.value || 0)), 0);
  if (total <= 0) return '#E6ECE8';
  let deg = 0;
  const stops = segments
    .filter((s) => Number(s.value || 0) > 0)
    .map((s) => {
      const span = (Math.max(0, Number(s.value)) / total) * 360;
      const start = deg;
      deg += span;
      return `${s.color} ${start.toFixed(1)}deg ${deg.toFixed(1)}deg`;
    });
  return stops.length > 0 ? `conic-gradient(${stops.join(', ')})` : '#E6ECE8';
}

function humanizeCategory(raw: string): string {
  if (!raw) return 'General';
  return raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .trim();
}

export const LandlordAnalyticsModule: React.FC<LandlordAnalyticsModuleProps> = ({
  organisationId,
  initialLens = 'all',
  onNavigateTab,
  onAskAi,
}) => {
  const [period, setPeriod] = useState<AnalyticsPeriodKey>('6m');
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 3);
    return d.toISOString().slice(0, 10);
  });
  const [customTo, setCustomTo] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [propertyId, setPropertyId] = useState<string>('');
  const [lens, setLens] = useState<AnalyticsLens>(initialLens);
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLens(initialLens);
  }, [initialLens]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('period', period);
      if (period === 'custom') {
        if (customFrom) qs.set('fromUtc', `${customFrom}T00:00:00Z`);
        if (customTo) qs.set('toUtc', `${customTo}T23:59:59Z`);
      }
      if (propertyId) {
        qs.set('propertyId', propertyId);
      }
      const res = await apiFetch<any>(`/landlord/analytics?${qs.toString()}`);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Unable to load portfolio analytics.');
    } finally {
      setLoading(false);
    }
  }, [period, customFrom, customTo, propertyId, organisationId]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const portfolio = data?.portfolio || {};
  const rentAndOneOff = data?.rentAndOneOff || {};
  const tenantBills = data?.tenantBills || {};
  const repairs = data?.repairsAndCosts || {};
  const monthlyTrend: any[] = Array.isArray(data?.monthlyTrend) ? data.monthlyTrend : [];
  const engagement = data?.engagement || {};
  const propertiesList: Array<{ id: string; name: string }> = Array.isArray(data?.period?.properties)
    ? data.period.properties
    : [];

  const maxTrendValue = Math.max(
    1,
    ...monthlyTrend.flatMap((m) => [
      Number(m.billsPaidAmount || 0),
      Number(m.totalMaintenanceSpend || 0),
      Number(m.billsOpenAmount || 0),
    ])
  );

  const occupancyDonut = buildConicGradient([
    { value: Number(portfolio.occupiedUnits || 0), color: '#075B3D' },
    { value: Number(portfolio.vacantEnabledUnits || 0), color: '#16845B' },
    { value: Number(portfolio.disabledUnits || 0), color: '#94A3B8' },
  ]);

  const billsDonut = buildConicGradient([
    { value: Number(tenantBills.paidAmount || 0), color: '#16845B' },
    { value: Number(tenantBills.pendingConfirmationAmount || 0), color: '#D9A441' },
    { value: Number(tenantBills.overdueAmount || 0), color: '#C94B4B' },
    {
      value: Math.max(
        0,
        Number(tenantBills.unpaidAmount || 0) - Number(tenantBills.overdueAmount || 0)
      ),
      color: '#64748B',
    },
  ]);

  const repairsDonut = buildConicGradient([
    { value: Number(repairs.completedCount || 0), color: '#16845B' },
    { value: Number(repairs.inProgressCount || 0), color: '#0EA5E9' },
    { value: Number(repairs.assignedCount || 0), color: '#D9A441' },
    {
      value: Math.max(
        0,
        Number(repairs.openCount || 0) -
          Number(repairs.inProgressCount || 0) -
          Number(repairs.assignedCount || 0)
      ),
      color: '#C94B4B',
    },
  ]);

  const showBillsSection = lens === 'all' || lens === 'bills';
  const showRepairsSection = lens === 'all' || lens === 'repairs';
  const showPortfolioSection = lens === 'all' || lens === 'portfolio';

  return (
    <div className="space-y-5 tabular-nums min-w-0">
      {/* ===================================================================== */}
      {/* 1. PERIOD & PROPERTY FILTER BAR + ANALYTICS LENS TABS                 */}
      {/* ===================================================================== */}
      <div className="ogl-panel p-4 space-y-3.5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[5px] bg-[#EEF8F2] border border-[#BFE6D0] text-[11px] font-bold text-[#075B3D]">
                <BarChart3 className="w-3.5 h-3.5 text-[#16845B]" />
                {data?.period?.periodLabel || 'Portfolio Analytics'}
              </span>
              {propertyId && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-[#FAFBF9] border border-[#DDE5E0] text-[11px] font-semibold text-[#123D32]">
                  Filtered Property
                </span>
              )}
            </div>
            <p className="text-xs text-[#5B6862]">
              Unified executive analytics across occupancy, contracted rent, recurring tenant service bills (tracked separately from rent), and repair &amp; maintenance costs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#D4DDD8] bg-white px-2.5 py-1.5 text-xs">
              <Filter className="w-3.5 h-3.5 text-[#5B6862] shrink-0" />
              <select
                aria-label="Filter analytics by property"
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="bg-transparent text-xs font-semibold text-[#17211D] outline-none cursor-pointer max-w-[200px]"
              >
                <option value="">All Properties ({propertiesList.length})</option>
                {propertiesList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <ActionButton
              variant="outline"
              size="sm"
              loading={loading}
              onClick={() => void loadAnalytics()}
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>Refresh</span>
            </ActionButton>
          </div>
        </div>

        {/* Period Selector Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#E6ECE8]">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[#5B6862] mr-1.5">
            <Calendar className="w-3.5 h-3.5 text-[#16845B]" /> Period:
          </span>
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPeriod(opt.key)}
                className={`px-2.5 py-1.5 rounded-[6px] text-xs font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'ogl-gloss-primary text-white border-[#075B3D]'
                    : 'bg-[#FAFBF9] text-[#33403A] border-[#D8E1DC] hover:border-[#16845B] hover:text-[#123D32]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {period === 'custom' && (
          <div className="flex flex-wrap items-end gap-3 pt-1">
            <div>
              <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#5B6862] mb-1">
                From Date
              </label>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="rounded-[6px] border border-[#D4DDD8] bg-white px-3 py-1.5 text-xs font-semibold text-[#17211D]"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#5B6862] mb-1">
                To Date
              </label>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="rounded-[6px] border border-[#D4DDD8] bg-white px-3 py-1.5 text-xs font-semibold text-[#17211D]"
              />
            </div>
          </div>
        )}

        {/* Sub-Focus Lens Selector */}
        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#E6ECE8]">
          {LENS_TABS.map(({ key, label, icon: Icon }) => {
            const active = lens === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setLens(key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-xs font-bold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#EEF8F2] text-[#075B3D] border-[#16845B]'
                    : 'bg-white text-[#5B6862] border-[#E2E7E4] hover:text-[#17211D]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="ogl-panel border-[#E5B8B8] bg-[#FFF8F8] p-4 text-xs font-semibold text-[#9F2D2D] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 2. EXECUTIVE 6-CARD KPI LEDGER STRIP                                  */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {/* Card 1: Occupancy & Units */}
        <div className="ogl-panel p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">
              Portfolio Occupancy
            </span>
            <Building2 className="w-4 h-4 text-[#16845B] shrink-0" />
          </div>
          <div className="text-2xl font-extrabold text-[#123D32]">
            {Number(portfolio.occupancyRatePercent ?? 0).toFixed(1)}%
          </div>
          <div className="text-xs text-[#5B6862]">
            <strong className="text-[#17211D]">{portfolio.occupiedUnits ?? 0}</strong> occupied ·{' '}
            <strong className="text-[#16845B]">{portfolio.vacantEnabledUnits ?? 0}</strong> vacant of{' '}
            {portfolio.totalUnits ?? 0} units ({portfolio.totalProperties ?? 0} propert
            {(portfolio.totalProperties ?? 0) === 1 ? 'y' : 'ies'})
          </div>
        </div>

        {/* Card 2: Rent + One-Off Lease Payments */}
        <div className="ogl-panel p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">
              Rent &amp; Lease Fees (Excl. Bills)
            </span>
            <TrendingUp className="w-4 h-4 text-[#16845B] shrink-0" />
          </div>
          <div className="text-2xl font-extrabold text-[#123D32] break-words">
            {formatNaira(rentAndOneOff.totalCollectedAmount ?? 0)}
          </div>
          <div className="text-xs text-[#5B6862]">
            Active Rent Roll: <strong className="text-[#17211D]">{formatCompactNaira(portfolio.contractedAnnualRentRoll ?? 0)}/yr</strong>{' '}
            · Arrears:{' '}
            <strong className={Number(rentAndOneOff.outstandingArrearsAmount || 0) > 0 ? 'text-[#B9382C]' : 'text-[#16845B]'}>
              {formatNaira(rentAndOneOff.outstandingArrearsAmount ?? 0)}
            </strong>
          </div>
        </div>

        {/* Card 3: Tenant Service & Utility Bills (Strictly Separate!) */}
        <div className="ogl-panel p-4 space-y-1.5 min-w-0 border-l-4 border-l-[#16845B]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#075B3D]">
              Tenant Bills Paid (Separate)
            </span>
            <Wallet className="w-4 h-4 text-[#16845B] shrink-0" />
          </div>
          <div className="text-2xl font-extrabold text-[#075B3D] break-words">
            {formatNaira(tenantBills.paidAmount ?? 0)}
          </div>
          <div className="text-xs text-[#5B6862]">
            <strong>{Number(tenantBills.collectionRatePercent ?? 0).toFixed(1)}%</strong> collected of{' '}
            {formatNaira(tenantBills.totalBilledAmount ?? 0)} · Overdue:{' '}
            <strong className={Number(tenantBills.overdueAmount || 0) > 0 ? 'text-[#B9382C]' : 'text-[#16845B]'}>
              {formatNaira(tenantBills.overdueAmount ?? 0)}
            </strong>
          </div>
        </div>

        {/* Card 4: Repairs & Maintenance Outflow */}
        <div className="ogl-panel p-4 space-y-1.5 min-w-0 border-l-4 border-l-[#D9A441]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">
              Repairs &amp; Maintenance Spend
            </span>
            <Wrench className="w-4 h-4 text-[#9A6B16] shrink-0" />
          </div>
          <div className="text-2xl font-extrabold text-[#17211D] break-words">
            {formatNaira(repairs.combinedMaintenanceOutflow ?? 0)}
          </div>
          <div className="text-xs text-[#5B6862]">
            Repairs: <strong className="text-[#17211D]">{formatNaira(repairs.totalRepairSpend ?? 0)}</strong> ({repairs.completedCount ?? 0}/{repairs.totalTicketsCount ?? 0} done) · Expenses:{' '}
            <strong>{formatNaira(repairs.loggedPropertyExpenses ?? 0)}</strong>
          </div>
        </div>

        {/* Card 5: Lease Renewals & Agreements */}
        <div className="ogl-panel p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">
              Tenancies &amp; Agreements
            </span>
            <FileCheck2 className="w-4 h-4 text-[#16845B] shrink-0" />
          </div>
          <div className="text-2xl font-extrabold text-[#123D32]">
            {portfolio.activeTenanciesCount ?? 0} Active
          </div>
          <div className="text-xs text-[#5B6862]">
            Expiring ≤60d: <strong className="text-[#9A6B16]">{portfolio.expiringIn60DaysCount ?? 0}</strong> · Agreements confirmed:{' '}
            <strong className="text-[#16845B]">
              {portfolio.agreementsConfirmedCount ?? 0}/{portfolio.agreementsUploadedCount ?? 0}
            </strong>
          </div>
        </div>

        {/* Card 6: Portal Engagement & Activity */}
        <div className="ogl-panel p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">
              Comms &amp; Audit Activity
            </span>
            <Activity className="w-4 h-4 text-[#16845B] shrink-0" />
          </div>
          <div className="text-2xl font-extrabold text-[#123D32]">
            {engagement.activityTrailActionsCount ?? 0} Actions
          </div>
          <div className="text-xs text-[#5B6862]">
            Active Chats: <strong className="text-[#17211D]">{engagement.activeConversationsCount ?? 0}</strong> · Notices Sent:{' '}
            <strong>{engagement.announcementsPublishedCount ?? 0}</strong>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 3. MONTHLY MULTI-SERIES TREND CHART (BILLS PAID VS REPAIR SPEND)      */}
      {/* ===================================================================== */}
      {lens === 'all' && monthlyTrend.length > 0 && (
        <div className="ogl-panel p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#17211D] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#16845B]" />
                Monthly Tenant Bills Paid vs Repairs &amp; Maintenance Spend
              </h3>
              <p className="text-xs text-[#5B6862]">
                Month-by-month comparison of confirmed tenant service bill collections against repair and property maintenance spend.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[#075B3D]">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#16845B]" /> Bills Paid
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#CBD5D0]" /> Bills Open
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#9A6B16]">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#D9A441]" /> Repairs &amp; Expenses
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 pt-2">
            {monthlyTrend.map((m) => {
              const paidPct = Math.round((Number(m.billsPaidAmount || 0) / maxTrendValue) * 100);
              const openPct = Math.round((Number(m.billsOpenAmount || 0) / maxTrendValue) * 100);
              const repPct = Math.round((Number(m.totalMaintenanceSpend || 0) / maxTrendValue) * 100);
              return (
                <div
                  key={m.monthKey}
                  className="rounded-[6px] border border-[#E6ECE8] bg-[#FAFBF9] p-3 flex flex-col justify-between gap-2 min-w-0"
                >
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#123D32]">
                    <span>{m.monthLabel}</span>
                    {Number(m.repairTicketsCount || 0) > 0 && (
                      <span className="px-1.5 py-0.5 rounded-[4px] bg-[#FFF8EB] text-[#9A6B16] text-[10px]">
                        {m.repairTicketsCount} rep
                      </span>
                    )}
                  </div>

                  <div className="h-24 flex items-end justify-center gap-2 border-b border-[#DDE5E0] pb-1">
                    <div
                      title={`Bills Paid: ${formatNaira(m.billsPaidAmount || 0)}`}
                      className="w-4 rounded-t-[3px] bg-[#16845B] transition-all"
                      style={{ height: `${m.billsPaidAmount > 0 ? Math.max(8, paidPct) : 3}%` }}
                    />
                    <div
                      title={`Bills Open: ${formatNaira(m.billsOpenAmount || 0)}`}
                      className="w-4 rounded-t-[3px] bg-[#CBD5D0] transition-all"
                      style={{ height: `${m.billsOpenAmount > 0 ? Math.max(8, openPct) : 3}%` }}
                    />
                    <div
                      title={`Maintenance Spend: ${formatNaira(m.totalMaintenanceSpend || 0)}`}
                      className="w-4 rounded-t-[3px] bg-[#D9A441] transition-all"
                      style={{ height: `${m.totalMaintenanceSpend > 0 ? Math.max(8, repPct) : 3}%` }}
                    />
                  </div>

                  <div className="space-y-0.5 text-[10.5px]">
                    <div className="flex justify-between gap-1 text-[#075B3D] font-semibold">
                      <span>Bills:</span>
                      <span>{formatCompactNaira(m.billsPaidAmount || 0)}</span>
                    </div>
                    <div className="flex justify-between gap-1 text-[#9A6B16] font-semibold">
                      <span>Repairs:</span>
                      <span>{formatCompactNaira(m.totalMaintenanceSpend || 0)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 4. TENANT SERVICE & UTILITY BILLS ANALYTICS (SEPARATE FROM RENT!)     */}
      {/* ===================================================================== */}
      {showBillsSection && (
        <div className="ogl-panel overflow-hidden">
          <div className="px-5 py-4 bg-[#FAFBF9] border-b border-[#E6ECE8] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-[#17211D] flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#16845B]" />
                  Tenant Bills Payment Analytics
                </h3>
                <span className="px-2 py-0.5 rounded-[5px] bg-[#EEF8F2] border border-[#BFE6D0] text-[10.5px] font-bold text-[#075B3D]">
                  Excludes Rent &amp; One-Off Lease Payments
                </span>
              </div>
              <p className="text-xs text-[#5B6862]">
                {tenantBills.scopeNote ||
                  'Recurring & periodic service charges, security, diesel/power, water, and waste bills paid by tenants.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onAskAi && (
                <ActionButton
                  variant="mint"
                  size="xs"
                  onClick={() =>
                    onAskAi('How much in service and utility bills have my tenants paid in the last 6 months?')
                  }
                >
                  <span>Ask AI About Bills</span>
                </ActionButton>
              )}
              {onNavigateTab && (
                <ActionButton
                  variant="outline"
                  size="xs"
                  onClick={() => onNavigateTab('receivables')}
                >
                  <span>Open Upcoming Receivables</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </ActionButton>
              )}
            </div>
          </div>

          <div className="p-5 space-y-5">
            {/* Bills Donut + Rate Cards + Category Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left: Donut & Settlement Metrics */}
              <div className="lg:col-span-5 rounded-[8px] border border-[#E6ECE8] bg-[#FAFBF9] p-4 space-y-4">
                <div className="text-xs font-bold text-[#123D32] flex items-center justify-between">
                  <span>Bills Settlement Distribution</span>
                  <span className="text-[#16845B]">
                    {Number(tenantBills.collectionRatePercent ?? 0).toFixed(1)}% Collected
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div
                    className="w-28 h-28 rounded-full shrink-0 flex items-center justify-center"
                    style={{ background: billsDonut }}
                  >
                    <div className="w-18 h-18 rounded-full bg-white flex flex-col items-center justify-center text-center px-1">
                      <span className="text-xs font-extrabold text-[#123D32]">
                        {tenantBills.paidCount ?? 0}/{tenantBills.totalBillsCount ?? 0}
                      </span>
                      <span className="text-[9.5px] font-semibold text-[#5B6862] uppercase">
                        Bills Paid
                      </span>
                    </div>
                  </div>

                  <div className="flex-1 w-full space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[#17211D]">
                        <span className="w-2.5 h-2.5 rounded-[2px] bg-[#16845B]" /> Confirmed Paid
                      </span>
                      <strong className="text-[#075B3D]">{formatNaira(tenantBills.paidAmount ?? 0)}</strong>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[#17211D]">
                        <span className="w-2.5 h-2.5 rounded-[2px] bg-[#D9A441]" /> Pending Review (
                        {tenantBills.pendingConfirmationCount ?? 0})
                      </span>
                      <strong className="text-[#9A6B16]">
                        {formatNaira(tenantBills.pendingConfirmationAmount ?? 0)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[#17211D]">
                        <span className="w-2.5 h-2.5 rounded-[2px] bg-[#C94B4B]" /> Overdue (
                        {tenantBills.overdueCount ?? 0})
                      </span>
                      <strong className="text-[#B9382C]">{formatNaira(tenantBills.overdueAmount ?? 0)}</strong>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[#17211D]">
                        <span className="w-2.5 h-2.5 rounded-[2px] bg-[#64748B]" /> Disputed (
                        {tenantBills.disputedCount ?? 0})
                      </span>
                      <strong>{formatNaira(tenantBills.disputedAmount ?? 0)}</strong>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#E6ECE8] text-xs">
                  <div className="rounded-[6px] bg-white border border-[#E6ECE8] p-2.5">
                    <div className="text-[10.5px] font-semibold text-[#5B6862]">On-Time Settlement</div>
                    <div className="text-base font-extrabold text-[#123D32]">
                      {Number(tenantBills.onTimeRatePercent ?? 0).toFixed(1)}%
                    </div>
                    <div className="text-[10.5px] text-[#5B6862]">
                      {tenantBills.onTimePaidCount ?? 0} settled on/before due date
                    </div>
                  </div>
                  <div className="rounded-[6px] bg-white border border-[#E6ECE8] p-2.5">
                    <div className="text-[10.5px] font-semibold text-[#5B6862]">Receipt Verification</div>
                    <div className="text-base font-extrabold text-[#123D32]">
                      {tenantBills.paidByTenantUploadCount ?? 0} Tenant
                    </div>
                    <div className="text-[10.5px] text-[#5B6862]">
                      {tenantBills.paidMarkedByLandlordCount ?? 0} marked directly by landlord
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Bills by Category Stacked Bar Chart */}
              <div className="lg:col-span-7 rounded-[8px] border border-[#E6ECE8] bg-white p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#123D32]">
                    Service &amp; Utility Bills by Category
                  </div>
                  <span className="text-[11px] text-[#5B6862]">
                    Total Billed: <strong className="text-[#17211D]">{formatNaira(tenantBills.totalBilledAmount ?? 0)}</strong>
                  </span>
                </div>

                {(tenantBills.byCategory || []).length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#5B6862]">
                    No tenant service or utility bills recorded in the selected period.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(tenantBills.byCategory || []).map((cat: any) => {
                      const catTotal = Math.max(1, Number(cat.totalAmount || 0));
                      const paidW = Math.round((Number(cat.paidAmount || 0) / catTotal) * 100);
                      const pendW = Math.round((Number(cat.pendingAmount || 0) / catTotal) * 100);
                      return (
                        <div key={cat.category} className="space-y-1 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-[#17211D]">
                              {humanizeCategory(cat.category)}{' '}
                              <span className="font-normal text-[#5B6862]">({cat.totalCount} bills)</span>
                            </span>
                            <span className="text-[#5B6862]">
                              Paid <strong className="text-[#075B3D]">{formatNaira(cat.paidAmount)}</strong> /{' '}
                              {formatNaira(cat.totalAmount)}
                            </span>
                          </div>
                          <div className="h-2.5 rounded-[4px] bg-[#EDF2EF] overflow-hidden flex">
                            {paidW > 0 && (
                              <div
                                className="h-full bg-[#16845B]"
                                style={{ width: `${paidW}%` }}
                                title={`Paid: ${formatNaira(cat.paidAmount)}`}
                              />
                            )}
                            {pendW > 0 && (
                              <div
                                className="h-full bg-[#D9A441]"
                                style={{ width: `${pendW}%` }}
                                title={`Pending Review: ${formatNaira(cat.pendingAmount)}`}
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Per-Tenant Bills Payment Scorecard Table */}
            {(tenantBills.perTenantScorecard || []).length > 0 && (
              <div className="rounded-[8px] border border-[#E6ECE8] overflow-hidden">
                <div className="px-4 py-2.5 bg-[#FAFBF9] border-b border-[#E6ECE8] text-xs font-bold text-[#123D32]">
                  Per-Tenant Bills Payment Scorecard
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F6F7F3] text-[#5B6862] uppercase text-[10.5px] border-b border-[#E6ECE8]">
                      <tr>
                        <th className="py-2.5 px-3.5">Tenant &amp; Apartment</th>
                        <th className="py-2.5 px-3.5">Bills</th>
                        <th className="py-2.5 px-3.5">Total Billed</th>
                        <th className="py-2.5 px-3.5">Confirmed Paid</th>
                        <th className="py-2.5 px-3.5">Pending Review</th>
                        <th className="py-2.5 px-3.5">Overdue</th>
                        <th className="py-2.5 px-3.5 text-right">Collection %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6ECE8]">
                      {(tenantBills.perTenantScorecard || []).map((row: any) => (
                        <tr key={row.tenancyId} className="hover:bg-[#FAFBF9]">
                          <td className="py-2.5 px-3.5">
                            <div className="font-bold text-[#17211D]">{row.tenantName}</div>
                            <div className="text-[11px] text-[#5B6862]">
                              {row.propertyName} — {row.unitNumber}
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5 font-semibold">
                            {row.paidCount}/{row.totalBillsCount}
                          </td>
                          <td className="py-2.5 px-3.5 font-semibold">{formatNaira(row.totalBilledAmount)}</td>
                          <td className="py-2.5 px-3.5 font-bold text-[#075B3D]">
                            {formatNaira(row.paidAmount)}
                          </td>
                          <td className="py-2.5 px-3.5 text-[#9A6B16] font-semibold">
                            {formatNaira(row.pendingAmount)}
                          </td>
                          <td className="py-2.5 px-3.5">
                            {Number(row.overdueAmount || 0) > 0 ? (
                              <span className="font-bold text-[#B9382C]">
                                {formatNaira(row.overdueAmount)} ({row.overdueCount})
                              </span>
                            ) : (
                              <span className="text-[#16845B] font-semibold">₦0</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5 text-right">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-[4px] text-[11px] font-bold ${
                                Number(row.collectionRatePercent) >= 80
                                  ? 'bg-[#EEF8F2] text-[#075B3D]'
                                  : Number(row.collectionRatePercent) >= 50
                                  ? 'bg-[#FFF8EB] text-[#9A6B16]'
                                  : 'bg-[#FFF1F0] text-[#B9382C]'
                              }`}
                            >
                              {Number(row.collectionRatePercent).toFixed(1)}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 5. REPAIRS, TURNAROUND & MAINTENANCE COST ANALYTICS                   */}
      {/* ===================================================================== */}
      {showRepairsSection && (
        <div className="ogl-panel overflow-hidden">
          <div className="px-5 py-4 bg-[#FAFBF9] border-b border-[#E6ECE8] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <h3 className="text-sm font-bold text-[#17211D] flex items-center gap-2">
                <Wrench className="w-4 h-4 text-[#9A6B16]" />
                Repairs, Work Orders &amp; Maintenance Cost Analytics
              </h3>
              <p className="text-xs text-[#5B6862]">
                Analyse repair request volumes, technician turnaround times, completed repair costs, and standalone property expenses.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onAskAi && (
                <ActionButton
                  variant="mint"
                  size="xs"
                  onClick={() =>
                    onAskAi('Analyse my repair requests, turnaround time, and total repair costs')
                  }
                >
                  <span>Ask AI About Repairs</span>
                </ActionButton>
              )}
              {onNavigateTab && (
                <ActionButton
                  variant="outline"
                  size="xs"
                  onClick={() => onNavigateTab('maintenance')}
                >
                  <span>Open Maintenance</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </ActionButton>
              )}
            </div>
          </div>

          <div className="p-5 space-y-5">
            {/* 4 Repair Cost & Turnaround Sub-Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-[6px] border border-[#E6ECE8] bg-[#FAFBF9] p-3.5 space-y-1">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#5B6862]">
                  Recorded Repair Spend
                </div>
                <div className="text-lg font-extrabold text-[#17211D]">
                  {formatNaira(repairs.totalRepairSpend ?? 0)}
                </div>
                <div className="text-[11px] text-[#5B6862]">
                  Avg/Completed: <strong>{formatNaira(repairs.averageCostPerCompletedRepair ?? 0)}</strong>
                </div>
              </div>

              <div className="rounded-[6px] border border-[#E6ECE8] bg-[#FAFBF9] p-3.5 space-y-1">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#5B6862]">
                  Combined Maintenance Outflow
                </div>
                <div className="text-lg font-extrabold text-[#123D32]">
                  {formatNaira(repairs.combinedMaintenanceOutflow ?? 0)}
                </div>
                <div className="text-[11px] text-[#5B6862]">
                  Includes {formatNaira(repairs.loggedPropertyExpenses ?? 0)} property expenses
                </div>
              </div>

              <div className="rounded-[6px] border border-[#E6ECE8] bg-[#FAFBF9] p-3.5 space-y-1">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#5B6862]">
                  Completion &amp; Turnaround
                </div>
                <div className="text-lg font-extrabold text-[#075B3D]">
                  {Number(repairs.completionRatePercent ?? 0).toFixed(1)}% Done
                </div>
                <div className="text-[11px] text-[#5B6862]">
                  Avg resolution: <strong>{Number(repairs.averageResolutionDays ?? 0).toFixed(1)} days</strong>
                </div>
              </div>

              <div className="rounded-[6px] border border-[#E6ECE8] bg-[#FAFBF9] p-3.5 space-y-1">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#5B6862]">
                  Initiator Split
                </div>
                <div className="text-lg font-extrabold text-[#17211D]">
                  {repairs.totalTicketsCount ?? 0} Tickets
                </div>
                <div className="text-[11px] text-[#5B6862]">
                  Landlord: <strong>{repairs.landlordInitiatedCount ?? 0}</strong> · Tenant:{' '}
                  <strong>{repairs.tenantReportedCount ?? 0}</strong>
                </div>
              </div>
            </div>

            {/* Repair Status Donut + Spend by Category & Property */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 rounded-[8px] border border-[#E6ECE8] bg-[#FAFBF9] p-4 space-y-4">
                <div className="text-xs font-bold text-[#123D32]">Repair Pipeline Breakdown</div>
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div
                    className="w-26 h-26 rounded-full shrink-0 flex items-center justify-center"
                    style={{ background: repairsDonut }}
                  >
                    <div className="w-16 h-16 rounded-full bg-white flex flex-col items-center justify-center text-center">
                      <span className="text-xs font-extrabold text-[#123D32]">
                        {repairs.totalTicketsCount ?? 0}
                      </span>
                      <span className="text-[9px] font-semibold text-[#5B6862] uppercase">
                        Tickets
                      </span>
                    </div>
                  </div>
                  <div className="flex-1 w-full space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-[2px] bg-[#16845B]" /> Completed
                      </span>
                      <strong>{repairs.completedCount ?? 0}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-[2px] bg-[#0EA5E9]" /> In Progress
                      </span>
                      <strong>{repairs.inProgressCount ?? 0}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-[2px] bg-[#D9A441]" /> Assigned
                      </span>
                      <strong>{repairs.assignedCount ?? 0}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-[2px] bg-[#C94B4B]" /> Open / Unassigned
                      </span>
                      <strong>
                        {Math.max(
                          0,
                          Number(repairs.openCount || 0) -
                            Number(repairs.inProgressCount || 0) -
                            Number(repairs.assignedCount || 0)
                        )}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 rounded-[8px] border border-[#E6ECE8] bg-white p-4 space-y-3">
                <div className="text-xs font-bold text-[#123D32]">Repair Spend by Category</div>
                {(repairs.byCategory || []).length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#5B6862]">
                    No repair requests logged in this period.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {(() => {
                      const maxCatSpend = Math.max(
                        1,
                        ...(repairs.byCategory || []).map((c: any) => Number(c.totalSpend || 0))
                      );
                      return (repairs.byCategory || []).map((cat: any) => {
                        const pct = Math.round((Number(cat.totalSpend || 0) / maxCatSpend) * 100);
                        return (
                          <div key={cat.category} className="space-y-1 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#17211D]">
                                {humanizeCategory(cat.category)}{' '}
                                <span className="text-[#5B6862] font-normal">
                                  ({cat.completedCount}/{cat.ticketCount} completed)
                                </span>
                              </span>
                              <strong className="text-[#123D32]">{formatNaira(cat.totalSpend)}</strong>
                            </div>
                            <div className="h-2 rounded-[4px] bg-[#EDF2EF] overflow-hidden">
                              <div
                                className="h-full bg-[#D9A441]"
                                style={{ width: `${cat.totalSpend > 0 ? Math.max(6, pct) : 4}%` }}
                              />
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>
            </div>

            {/* Top Repairs Cost Table */}
            {(repairs.topRepairs || []).length > 0 && (
              <div className="rounded-[8px] border border-[#E6ECE8] overflow-hidden">
                <div className="px-4 py-2.5 bg-[#FAFBF9] border-b border-[#E6ECE8] text-xs font-bold text-[#123D32]">
                  Repair Work Orders &amp; Recorded Cost Breakdown
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F6F7F3] text-[#5B6862] uppercase text-[10.5px] border-b border-[#E6ECE8]">
                      <tr>
                        <th className="py-2.5 px-3.5">Ticket &amp; Issue</th>
                        <th className="py-2.5 px-3.5">Property / Unit</th>
                        <th className="py-2.5 px-3.5">Initiated By</th>
                        <th className="py-2.5 px-3.5">Technician</th>
                        <th className="py-2.5 px-3.5">Status</th>
                        <th className="py-2.5 px-3.5 text-right">Total Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6ECE8]">
                      {(repairs.topRepairs || []).map((r: any) => (
                        <tr key={r.id} className="hover:bg-[#FAFBF9]">
                          <td className="py-2.5 px-3.5">
                            <div className="font-bold text-[#17211D]">
                              #{r.ticketNumber} — {r.title}
                            </div>
                            <div className="text-[11px] text-[#5B6862]">
                              {humanizeCategory(r.category)} · {new Date(r.createdAtUtc).toLocaleDateString()}
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5">
                            <div className="font-semibold text-[#123D32]">
                              {r.propertyName} — {r.unitNumber}
                            </div>
                            <div className="text-[11px] text-[#5B6862]">{r.tenantName}</div>
                          </td>
                          <td className="py-2.5 px-3.5">
                            <span className="px-2 py-0.5 rounded-[4px] bg-[#FAFBF9] border border-[#DDE5E0] text-[11px] font-semibold">
                              {r.initiatedBy}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-[#5B6862]">
                            {r.assignedTechnician || 'Unassigned'}
                          </td>
                          <td className="py-2.5 px-3.5">
                            <span
                              className={`px-2 py-0.5 rounded-[4px] text-[11px] font-bold ${
                                r.status === 'Completed'
                                  ? 'bg-[#EEF8F2] text-[#075B3D]'
                                  : 'bg-[#FFF8EB] text-[#9A6B16]'
                              }`}
                            >
                              {r.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-extrabold text-[#17211D]">
                            {formatNaira(r.totalRecordedCost ?? 0)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 6. PORTFOLIO OCCUPANCY, RENT ROLL & PER-PROPERTY PERFORMANCE MATRIX   */}
      {/* ===================================================================== */}
      {showPortfolioSection && (
        <div className="ogl-panel overflow-hidden">
          <div className="px-5 py-4 bg-[#FAFBF9] border-b border-[#E6ECE8] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#17211D] flex items-center gap-2">
                <PieChart className="w-4 h-4 text-[#16845B]" />
                Portfolio Occupancy, Rent &amp; Property Performance Matrix
              </h3>
              <p className="text-xs text-[#5B6862]">
                {rentAndOneOff.scopeNote ||
                  'Contracted rent, caution deposits, and initial lease fees alongside per-property occupancy and maintenance outflow.'}
              </p>
            </div>
          </div>

          <div className="p-5 space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Occupancy Donut & Potential Rent */}
              <div className="lg:col-span-5 rounded-[8px] border border-[#E6ECE8] bg-[#FAFBF9] p-4 space-y-4">
                <div className="text-xs font-bold text-[#123D32]">Occupancy &amp; Annual Yield Potential</div>
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div
                    className="w-26 h-26 rounded-full shrink-0 flex items-center justify-center"
                    style={{ background: occupancyDonut }}
                  >
                    <div className="w-16 h-16 rounded-full bg-white flex flex-col items-center justify-center text-center">
                      <span className="text-xs font-extrabold text-[#123D32]">
                        {Number(portfolio.occupancyRatePercent ?? 0).toFixed(0)}%
                      </span>
                      <span className="text-[9px] font-semibold text-[#5B6862] uppercase">
                        Occupied
                      </span>
                    </div>
                  </div>

                  <div className="flex-1 w-full space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span>Contracted Rent Roll</span>
                      <strong className="text-[#075B3D]">
                        {formatNaira(portfolio.contractedAnnualRentRoll ?? 0)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Vacant Units Potential</span>
                      <strong className="text-[#16845B]">
                        {formatNaira(portfolio.vacantAnnualPotentialRent ?? 0)}
                      </strong>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-[#E6ECE8]">
                      <span className="font-bold text-[#123D32]">100% Occupancy Potential</span>
                      <strong className="text-[#123D32]">
                        {formatNaira(portfolio.fullOccupancyPotentialRent ?? 0)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Security Deposits Held</span>
                      <strong>{formatNaira(rentAndOneOff.securityDepositsHeld ?? 0)}</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Rent & One-Off Lease Obligations by Type */}
              <div className="lg:col-span-7 rounded-[8px] border border-[#E6ECE8] bg-white p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#123D32]">
                    Rent &amp; One-Off Lease Obligations Breakdown
                  </div>
                  <span className="text-[11px] text-[#5B6862]">
                    Official Receipts: <strong>{rentAndOneOff.officialReceiptsCount ?? 0}</strong>
                  </span>
                </div>

                {(rentAndOneOff.byType || []).length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#5B6862]">
                    No rent or initial lease fee obligations recorded in this period.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {(rentAndOneOff.byType || []).map((ob: any) => {
                      const billed = Math.max(1, Number(ob.billedAmount || 0));
                      const paidPct = Math.round((Number(ob.paidAmount || 0) / billed) * 100);
                      return (
                        <div key={ob.type} className="space-y-1 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#17211D]">
                              {humanizeCategory(ob.type)} ({ob.count})
                            </span>
                            <span>
                              Paid <strong className="text-[#075B3D]">{formatNaira(ob.paidAmount)}</strong> /{' '}
                              {formatNaira(ob.billedAmount)}
                            </span>
                          </div>
                          <div className="h-2 rounded-[4px] bg-[#EDF2EF] overflow-hidden">
                            <div
                              className="h-full bg-[#075B3D]"
                              style={{ width: `${ob.paidAmount > 0 ? Math.max(6, paidPct) : 0}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Holistic Per-Property Matrix */}
            {(portfolio.byProperty || []).length > 0 && (
              <div className="rounded-[8px] border border-[#E6ECE8] overflow-hidden">
                <div className="px-4 py-2.5 bg-[#FAFBF9] border-b border-[#E6ECE8] text-xs font-bold text-[#123D32]">
                  Property-by-Property Summary ({data?.period?.periodLabel || 'Selected Period'})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F6F7F3] text-[#5B6862] uppercase text-[10.5px] border-b border-[#E6ECE8]">
                      <tr>
                        <th className="py-2.5 px-3.5">Property</th>
                        <th className="py-2.5 px-3.5">Units &amp; Occupancy</th>
                        <th className="py-2.5 px-3.5">Annual Rent Roll</th>
                        <th className="py-2.5 px-3.5">Tenant Bills Paid</th>
                        <th className="py-2.5 px-3.5 text-right">Repairs &amp; Expenses</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6ECE8]">
                      {(portfolio.byProperty || []).map((p: any) => (
                        <tr key={p.propertyId} className="hover:bg-[#FAFBF9]">
                          <td className="py-2.5 px-3.5">
                            <div className="font-bold text-[#17211D]">{p.propertyName}</div>
                            <div className="text-[11px] text-[#5B6862]">{p.location}</div>
                          </td>
                          <td className="py-2.5 px-3.5">
                            <span className="font-bold text-[#123D32]">
                              {Number(p.occupancyRatePercent ?? 0).toFixed(1)}%
                            </span>{' '}
                            <span className="text-[#5B6862]">
                              ({p.occupiedUnits}/{p.totalUnits} occupied)
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 font-bold text-[#123D32]">
                            {formatNaira(p.annualRentRoll ?? 0)}
                          </td>
                          <td className="py-2.5 px-3.5 font-bold text-[#075B3D]">
                            {formatNaira(p.billsPaidInPeriod ?? 0)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-semibold text-[#9A6B16]">
                            {formatNaira(p.repairAndExpenseSpendInPeriod ?? 0)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
