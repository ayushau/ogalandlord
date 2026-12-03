import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, FileText, RefreshCw, Search, Wallet } from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { formatNaira } from '@shared-ui/tokens';
import { apiFetch } from '../lib/api';

export interface PaidPaymentHistoryItem {
  id: string;
  source: 'BillPayment' | 'OfficialReceipt' | string;
  billId?: string | null;
  receiptId?: string | null;
  tenancyId?: string | null;
  propertyId?: string | null;
  propertyName: string;
  unitNumber: string;
  tenantName?: string | null;
  tenantEmail?: string | null;
  landlordName?: string | null;
  title: string;
  category: string;
  periodLabel?: string | null;
  amount: number;
  currency: string;
  paidAtUtc: string;
  paymentMethod?: string | null;
  reference?: string | null;
  receiptFileName?: string | null;
  receiptUrl?: string | null;
}

interface PaidPaymentsHistoryResponse {
  fromDate?: string | null;
  toDate?: string | null;
  count: number;
  totalAmount: number;
  items: PaidPaymentHistoryItem[];
}

interface PaidPaymentsHistoryModuleProps {
  mode: 'tenant' | 'landlord';
  refreshSignal?: number;
  onBanner?: (msg: string) => void;
}

const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);

export const PaidPaymentsHistoryModule: React.FC<PaidPaymentsHistoryModuleProps> = ({
  mode,
  refreshSignal = 0,
  onBanner,
}) => {
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PaidPaymentsHistoryResponse | null>(null);

  const endpoint =
    mode === 'tenant' ? '/tenant-portal/paid-payments' : '/landlord/payments-received';

  const loadHistory = useCallback(
    async (f = fromDate, t = toDate) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (f) params.set('fromDate', f);
        if (t) params.set('toDate', t);
        const qs = params.toString();
        const res = await apiFetch<PaidPaymentsHistoryResponse>(
          `${endpoint}${qs ? `?${qs}` : ''}`
        );
        setData(res);
      } catch (err: any) {
        setError(err?.message || 'Unable to load payment history.');
      } finally {
        setLoading(false);
      }
    },
    [endpoint, fromDate, toDate]
  );

  useEffect(() => {
    loadHistory(fromDate, toDate);
  }, [endpoint, refreshSignal]);

  const applyPreset = (preset: 'all' | 'month' | 'quarter' | 'year') => {
    const now = new Date();
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
      loadHistory('', '');
      return;
    }
    const end = toIsoDate(now);
    const start = new Date(now);
    if (preset === 'month') {
      start.setDate(1);
    } else if (preset === 'quarter') {
      start.setMonth(start.getMonth() - 3);
    } else {
      start.setMonth(0, 1);
    }
    const f = toIsoDate(start);
    setFromDate(f);
    setToDate(end);
    loadHistory(f, end);
  };

  const filteredItems = useMemo(() => {
    const list = data?.items || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((it) => {
      const hay = `${it.title} ${it.category} ${it.propertyName} ${it.unitNumber} ${it.tenantName || ''} ${it.landlordName || ''} ${it.reference || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [data, search]);

  const filteredTotal = useMemo(
    () => filteredItems.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [filteredItems]
  );

  const handleOpenReceipt = async (item: PaidPaymentHistoryItem) => {
    try {
      if (item.receiptUrl) {
        window.open(item.receiptUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      if (item.billId) {
        const res = await apiFetch<{ url: string }>(`/tenancy-bills/${item.billId}/receipt-url`);
        if (res?.url) {
          window.open(res.url, '_blank', 'noopener,noreferrer');
          return;
        }
      }
      onBanner?.('No downloadable receipt file is attached to this payment record.');
    } catch (err: any) {
      onBanner?.(err?.message || 'Unable to open receipt.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Summary */}
      <div className="bg-white rounded-3xl border border-[#E2E7E4] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#16845B]">
            <Wallet className="w-4 h-4" />
            {mode === 'tenant' ? 'Tenant Payment Bucket' : 'Landlord Collections Ledger'}
          </div>
          <h2 className="text-xl font-extrabold text-[#17211D]">
            {mode === 'tenant' ? 'Paid Rent & Bill Payments' : 'Payments Received'}
          </h2>
          <p className="text-xs text-[#65716B]">
            {mode === 'tenant'
              ? 'All approved rent, service-charge, and utility payments appear here automatically once confirmed by your landlord.'
              : 'All confirmed tenant rent and service-charge payments received across your portfolio.'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-[#E9F6EE] border border-[#BFE6CE] px-4 py-3 text-right tabular-nums">
            <div className="text-[11px] font-bold text-[#123D32] uppercase">
              {mode === 'tenant' ? 'Total Paid' : 'Total Received'} ({filteredItems.length})
            </div>
            <div className="text-xl font-extrabold text-[#16845B]">
              {formatNaira(filteredTotal)}
            </div>
          </div>
          <ActionButton
            variant="outline"
            size="sm"
            loading={loading}
            onClick={() => loadHistory(fromDate, toDate)}
          >
            <RefreshCw className="w-4 h-4 mr-1 inline" /> Refresh
          </ActionButton>
        </div>
      </div>

      {/* Date Range Filter & Search Bar */}
      <div className="bg-white rounded-2xl border border-[#E2E7E4] p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-bold text-[#65716B] mb-1">
              <Calendar className="w-3 h-3 inline mr-1" /> From Date
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs font-semibold text-[#17211D]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-[#65716B] mb-1">
              <Calendar className="w-3 h-3 inline mr-1" /> To Date
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs font-semibold text-[#17211D]"
            />
          </div>
          <ActionButton
            variant="primary"
            size="sm"
            loading={loading}
            onClick={() => loadHistory(fromDate, toDate)}
          >
            Apply Date Filter
          </ActionButton>
          {(fromDate || toDate) && (
            <ActionButton variant="outline" size="sm" onClick={() => applyPreset('all')}>
              Clear Dates
            </ActionButton>
          )}

          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] font-bold text-[#65716B] mb-1">
              <Search className="w-3 h-3 inline mr-1" /> Search
            </label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                mode === 'tenant'
                  ? 'Filter by bill title, category, or apartment…'
                  : 'Filter by tenant, property, apartment, or bill…'
              }
              className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] font-semibold text-[#65716B]">Quick Range:</span>
          {(
            [
              ['all', 'All Time'],
              ['month', 'This Month'],
              ['quarter', 'Last 3 Months'],
              ['year', 'This Year'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => applyPreset(key)}
              className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#F6F7F3] text-[#123D32] hover:bg-[#E9F6EE] border border-[#E2E7E4] cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-[#C94B4B]">
          {error}
        </div>
      )}

      {/* Payment History Table */}
      <div className="bg-white rounded-2xl border border-[#E2E7E4] overflow-hidden">
        {loading && !data ? (
          <div className="p-8 text-center text-xs text-[#65716B]">Loading payment history…</div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-[#94A39B] mx-auto" />
            <div className="font-bold text-sm text-[#17211D]">No paid payments found</div>
            <p className="text-xs text-[#65716B]">
              {fromDate || toDate
                ? 'Try widening or clearing the selected date range.'
                : mode === 'tenant'
                ? 'Approved rent and service-charge bills will appear here automatically.'
                : 'Confirmed tenant rent and bill payments will appear here.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="bg-[#F6F7F3] text-[#65716B] uppercase border-b border-[#E2E7E4]">
                <tr>
                  <th className="p-4">Date Paid</th>
                  <th className="p-4">Payment / Category</th>
                  <th className="p-4">
                    {mode === 'tenant' ? 'Property & Unit' : 'Tenant & Apartment'}
                  </th>
                  <th className="p-4">Method / Note</th>
                  <th className="p-4 text-right">Amount</th>
                  <th className="p-4 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E7E4]">
                {filteredItems.map((it) => (
                  <tr key={`${it.source}-${it.id}`} className="hover:bg-[#FAFBF9]">
                    <td className="p-4 whitespace-nowrap font-semibold text-[#17211D]">
                      {new Date(it.paidAtUtc).toLocaleDateString()}
                    </td>
                    <td className="p-4">
                      <div className="font-bold text-[#17211D]">{it.title}</div>
                      <div className="text-[11px] text-[#65716B]">
                        {it.category}
                        {it.periodLabel ? ` · ${it.periodLabel}` : ''}
                      </div>
                    </td>
                    <td className="p-4">
                      {mode === 'landlord' && it.tenantName && (
                        <div className="font-bold text-[#123D32]">{it.tenantName}</div>
                      )}
                      <div className="text-[11px] text-[#4A5550]">
                        {it.propertyName} — {it.unitNumber}
                      </div>
                    </td>
                    <td className="p-4 text-[#4A5550]">
                      <div className="font-semibold">{it.paymentMethod || 'Confirmed'}</div>
                      {it.reference && (
                        <div className="text-[11px] text-[#65716B] truncate max-w-[220px]">
                          {it.reference}
                        </div>
                      )}
                    </td>
                    <td className="p-4 text-right font-extrabold text-[#16845B] whitespace-nowrap">
                      {formatNaira(it.amount)}
                    </td>
                    <td className="p-4 text-right whitespace-nowrap">
                      {it.receiptUrl || it.billId ? (
                        <ActionButton
                          variant="outline"
                          size="xs"
                          onClick={() => handleOpenReceipt(it)}
                        >
                          <FileText className="w-3.5 h-3.5 mr-1 inline" /> View
                        </ActionButton>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-[#E9F6EE] text-[#16845B] font-bold text-[10px]">
                          ✓ Paid
                        </span>
                      )}
                    </td>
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
