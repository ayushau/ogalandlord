import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  History,
  MessageSquare,
  Paperclip,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { ModalErrorAlert, parseApiErrorResponse } from '@shared-ui/StatusBanner';
import { formatNaira } from '@shared-ui/tokens';
import { API_BASE, apiFetch } from '../lib/api';
import { getAccessToken } from '../lib/tokenStore';

export interface TenantBillItem {
  id: string;
  organisationId: string;
  tenancyId: string;
  propertyId: string;
  propertyName: string;
  unitId: string;
  unitNumber: string;
  tenantId: string;
  tenantName: string;
  landlordName: string;
  title: string;
  category: string;
  billingCycle: string;
  periodLabel?: string | null;
  amount: number;
  currency: string;
  dueDateUtc: string;
  daysUntilDue: number;
  daysOverdue: number;
  isOverdue: boolean;
  isWithin10Days: boolean;
  isBlinking: boolean;
  status: 'Unpaid' | 'PendingConfirmation' | 'Disputed' | 'Paid' | string;
  receiptFileName?: string | null;
  receiptContentType?: string | null;
  receiptUrl?: string | null;
  tenantPaymentNote?: string | null;
  markedPaidByTenantAtUtc?: string | null;
  confirmedAtUtc?: string | null;
  confirmationNote?: string | null;
  paidInitiatedByLandlord?: boolean;
  disputeComment?: string | null;
  disputedAtUtc?: string | null;
}

export interface TenantUpcomingBillsPayload {
  hasRunningTenancy: boolean;
  upcomingWindowDays: number;
  shouldBlink: boolean;
  actionRequiredCount: number;
  actionRequiredTotalAmount: number;
  pendingConfirmationCount?: number;
  upcomingBills: TenantBillItem[];
  paidHistory: TenantBillItem[];
}

interface UploadedReceiptDraft {
  storageFileId: string;
  objectKey: string;
  fileName: string;
  contentType: string;
  previewUrl?: string;
}

interface TenantUpcomingBillsModuleProps {
  activeTenancyId?: string;
  data: TenantUpcomingBillsPayload | null;
  loading?: boolean;
  onRefresh: () => Promise<void>;
  onBanner: (message: string) => void;
  onOpenLandlordChat: () => void;
}

export const TenantUpcomingBillsModule: React.FC<TenantUpcomingBillsModuleProps> = ({
  activeTenancyId,
  data,
  loading = false,
  onRefresh,
  onBanner,
  onOpenLandlordChat,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [uploadedReceipt, setUploadedReceipt] = useState<UploadedReceiptDraft | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [submittingPaid, setSubmittingPaid] = useState(false);
  const [paymentNote, setPaymentNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<'upcoming' | 'history'>('upcoming');
  const receiptInputRef = useRef<HTMLInputElement | null>(null);

  const upcomingBills = useMemo(
    () => (data?.upcomingBills || []).filter((b) => b.isWithin10Days || b.isOverdue),
    [data?.upcomingBills]
  );
  const paidHistory = data?.paidHistory || [];

  const selectableBills = useMemo(
    () => upcomingBills.filter((b) => b.status === 'Unpaid' || b.status === 'Disputed'),
    [upcomingBills]
  );

  // Prune selections if bills move to PendingConfirmation / Paid
  useEffect(() => {
    const validSet = new Set(selectableBills.map((b) => b.id));
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => validSet.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [selectableBills]);

  const selectedBills = useMemo(
    () => selectableBills.filter((b) => selectedIds.includes(b.id)),
    [selectableBills, selectedIds]
  );

  const selectedTotal = useMemo(
    () => selectedBills.reduce((sum, b) => sum + Number(b.amount || 0), 0),
    [selectedBills]
  );

  const toggleBillSelection = (billId: string) => {
    setFormError(null);
    setSelectedIds((prev) =>
      prev.includes(billId) ? prev.filter((id) => id !== billId) : [...prev, billId]
    );
  };

  const handleSelectAllActionable = () => {
    setFormError(null);
    if (selectedIds.length === selectableBills.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableBills.map((b) => b.id));
    }
  };

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFormError(null);
    if (file.size > 15 * 1024 * 1024) {
      setFormError('Receipt file is too large. Please choose a PDF or image up to 15 MB.');
      return;
    }

    setUploadingReceipt(true);
    try {
      const token = getAccessToken() || '';
      const fd = new FormData();
      fd.append('file', file);
      const qs = activeTenancyId ? `?tenancyId=${encodeURIComponent(activeTenancyId)}` : '';
      const resp = await fetch(`${API_BASE}/tenant-portal/upcoming-bills/upload-receipt${qs}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || (json && json.success === false)) {
        throw new Error(
          parseApiErrorResponse(json, resp.status, 'Unable to upload payment receipt.')
        );
      }
      const resData = json?.data ?? json;
      setUploadedReceipt({
        storageFileId: resData.storageFileId,
        objectKey: resData.objectKey,
        fileName: resData.fileName || file.name,
        contentType: resData.contentType || file.type || 'application/octet-stream',
        previewUrl: resData.previewUrl,
      });
    } catch (err: any) {
      setFormError(err.message || 'Unable to upload payment receipt.');
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleMarkSelectedPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (selectedBills.length === 0) {
      setFormError('Step 1: Please tick at least one bill above that you have paid.');
      return;
    }
    if (!uploadedReceipt?.objectKey) {
      setFormError('Step 2: Please upload your payment receipt (photo or PDF) before submitting.');
      return;
    }

    setSubmittingPaid(true);
    try {
      await apiFetch('/tenant-portal/upcoming-bills/mark-paid', {
        method: 'POST',
        body: JSON.stringify({
          billIds: selectedBills.map((b) => b.id),
          receiptStoredFileId: uploadedReceipt.storageFileId,
          receiptObjectKey: uploadedReceipt.objectKey,
          receiptFileName: uploadedReceipt.fileName,
          receiptContentType: uploadedReceipt.contentType,
          paymentNote: paymentNote.trim() || null,
        }),
      });

      const count = selectedBills.length;
      const total = selectedTotal;
      setSelectedIds([]);
      setUploadedReceipt(null);
      setPaymentNote('');
      await onRefresh();
      onBanner(
        `Payment submitted for ${count} bill(s) (${formatNaira(
          total
        )})! Blinking has stopped and your landlord has been notified by email and in-app to confirm.`
      );
    } catch (err: any) {
      setFormError(err.message || 'Unable to submit bill payment.');
    } finally {
      setSubmittingPaid(false);
    }
  };

  const handleOpenBillReceipt = async (bill: TenantBillItem) => {
    try {
      if (bill.receiptUrl) {
        window.open(bill.receiptUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      const res = await apiFetch<any>(`/tenancy-bills/${bill.id}/receipt-url`);
      if (res?.url) {
        window.open(res.url, '_blank', 'noopener,noreferrer');
      }
    } catch (err: any) {
      onBanner(err.message || 'Unable to open uploaded receipt.');
    }
  };

  const formatCategoryLabel = (cat?: string) => {
    if (!cat) return 'Service Charge';
    return cat.replace(/([a-z])([A-Z])/g, '$1 $2');
  };

  const shouldBlink = Boolean(data?.shouldBlink);
  const actionCount = Number(data?.actionRequiredCount ?? 0);
  const actionTotal = Number(data?.actionRequiredTotalAmount ?? 0);
  const pendingCount = Number(data?.pendingConfirmationCount ?? 0);

  if (!loading && upcomingBills.length === 0) {
    return null;
  }

  return (
    <div className="space-y-6 tabular-nums">
      <style>{`
        @keyframes oglBillAttentionPulse {
          0%, 100% {
            opacity: 1;
            box-shadow: 0 0 0 0 rgba(217, 119, 6, 0.42);
          }
          50% {
            opacity: 0.72;
            box-shadow: 0 0 0 8px rgba(217, 119, 6, 0);
          }
        }
        @keyframes oglBillOverduePulse {
          0%, 100% {
            opacity: 1;
            box-shadow: 0 0 0 0 rgba(201, 75, 75, 0.48);
          }
          50% {
            opacity: 0.68;
            box-shadow: 0 0 0 8px rgba(201, 75, 75, 0);
          }
        }
        .ogl-blink-amber {
          animation: oglBillAttentionPulse 1.35s ease-in-out infinite;
        }
        .ogl-blink-red {
          animation: oglBillOverduePulse 1.15s ease-in-out infinite;
        }
      `}</style>

      {/* Top High-Contrast Blinking Alert Banner (Stops Immediately Once Marked as Paid) */}
      {shouldBlink ? (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-3xl p-5 sm:p-6 border-2 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
            upcomingBills.some((b) => b.isOverdue || b.status === 'Disputed')
              ? 'bg-[#FFF5F5] border-[#C94B4B] ogl-blink-red'
              : 'bg-[#FFFBEB] border-[#D97706] ogl-blink-amber'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                upcomingBills.some((b) => b.isOverdue || b.status === 'Disputed')
                  ? 'bg-[#C94B4B] text-white'
                  : 'bg-[#D97706] text-white'
              }`}
            >
              <BellRing className="w-6 h-6 animate-bounce" />
            </div>
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-black/10 text-xs font-extrabold uppercase tracking-wider text-[#17211D]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#C94B4B] animate-ping" />
                Action Required — Blinking Until Paid
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold text-[#17211D]">
                You have {actionCount} service bill{actionCount === 1 ? '' : 's'} ({formatNaira(actionTotal)}) due within 10 days
              </h2>
              <p className="text-xs sm:text-sm text-[#37413D] leading-relaxed">
                Pay your landlord directly as usual, then <strong>tick the paid bill(s) below</strong>,{' '}
                <strong>upload your payment receipt</strong>, and tap <strong>Mark as Paid</strong> to stop this alert.
              </p>
            </div>
          </div>

          {selectableBills.length > 0 && (
            <button
              type="button"
              onClick={handleSelectAllActionable}
              className="min-h-12 px-5 py-3 rounded-2xl bg-[#123D32] hover:bg-[#0E2F26] text-white text-sm font-extrabold shrink-0 cursor-pointer transition-colors shadow-sm"
            >
              {selectedIds.length === selectableBills.length
                ? 'Clear Selection'
                : `Select All (${selectableBills.length})`}
            </button>
          )}
        </div>
      ) : pendingCount > 0 ? (
        <div className="rounded-3xl bg-[#EAF6EE] border-2 border-[#16845B] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#16845B] text-white flex items-center justify-center shrink-0">
              <Clock className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#16845B]">
                Receipt Submitted · Alert Paused
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-[#123D32]">
                {pendingCount} bill payment{pendingCount === 1 ? ' is' : 's are'} awaiting your landlord&apos;s confirmation
              </h2>
              <p className="text-xs sm:text-sm text-[#37413D]">
                Your landlord has been notified via email and in-app. You will be notified as soon as it is confirmed.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-3xl bg-white border border-[#E2E7E4] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#EAF6EE] text-[#16845B] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-[#17211D]">
                All Clear — No Unpaid Service Bills Due in the Next 10 Days
              </h2>
              <p className="text-xs sm:text-sm text-[#65716B]">
                Whenever a service charge or apartment utility bill is within 10 days of its due date, it will appear and blink here automatically.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Easy 3-Step Visual Guide for Any Age Range */}
      <div className="grid sm:grid-cols-3 gap-3 text-xs sm:text-sm">
        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-4 flex items-center gap-3">
          <span className="w-9 h-9 rounded-full bg-[#123D32] text-[#6EE7B7] font-extrabold text-base flex items-center justify-center shrink-0">
            1
          </span>
          <div>
            <div className="font-extrabold text-[#17211D]">Tick Paid Bill(s)</div>
            <div className="text-xs text-[#65716B]">Tap the box beside each bill you paid</div>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-4 flex items-center gap-3">
          <span className="w-9 h-9 rounded-full bg-[#123D32] text-[#6EE7B7] font-extrabold text-base flex items-center justify-center shrink-0">
            2
          </span>
          <div>
            <div className="font-extrabold text-[#17211D]">Attach Receipt</div>
            <div className="text-xs text-[#65716B]">Upload bank transfer image or PDF</div>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-4 flex items-center gap-3">
          <span className="w-9 h-9 rounded-full bg-[#123D32] text-[#6EE7B7] font-extrabold text-base flex items-center justify-center shrink-0">
            3
          </span>
          <div>
            <div className="font-extrabold text-[#17211D]">Mark as Paid</div>
            <div className="text-xs text-[#65716B]">Landlord gets email &amp; confirms</div>
          </div>
        </div>
      </div>

      {/* View Switcher & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1.5 rounded-2xl bg-white border border-[#D8DFDC] gap-1">
          <button
            type="button"
            onClick={() => setActiveView('upcoming')}
            className={`min-h-11 px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer flex items-center gap-2 ${
              activeView === 'upcoming'
                ? 'bg-[#123D32] text-white'
                : 'text-[#4A5550] hover:bg-[#F6F7F3]'
            }`}
          >
            <BellRing className="w-4 h-4" />
            <span>Upcoming &amp; Pending ({upcomingBills.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView('history')}
            className={`min-h-11 px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer flex items-center gap-2 ${
              activeView === 'history'
                ? 'bg-[#123D32] text-white'
                : 'text-[#4A5550] hover:bg-[#F6F7F3]'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Confirmed Paid History ({paidHistory.length})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onRefresh()}
          disabled={loading}
          className="min-h-11 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] text-xs sm:text-sm font-bold text-[#123D32] cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Bills</span>
        </button>
      </div>

      {activeView === 'upcoming' ? (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Selectable Upcoming Bill Cards */}
          <div className="lg:col-span-7 space-y-4">
            {upcomingBills.length === 0 ? (
              <div className="bg-white rounded-3xl border border-[#E2E7E4] p-8 text-center space-y-2">
                <ShieldCheck className="w-10 h-10 text-[#16845B] mx-auto" />
                <h3 className="text-base font-extrabold text-[#17211D]">
                  No Service Charges Due in the Next 10 Days
                </h3>
                <p className="text-xs sm:text-sm text-[#65716B] max-w-md mx-auto">
                  You have no unpaid or disputed service charges due within the next 10 days for your running tenancy.
                </p>
              </div>
            ) : (
              upcomingBills.map((bill) => {
                const isSelectable = bill.status === 'Unpaid' || bill.status === 'Disputed';
                const isSelected = selectedIds.includes(bill.id);
                const isDisputed = bill.status === 'Disputed';
                const isPending = bill.status === 'PendingConfirmation';

                return (
                  <div
                    key={bill.id}
                    onClick={() => {
                      if (isSelectable) toggleBillSelection(bill.id);
                    }}
                    className={`rounded-3xl bg-white border-2 p-5 transition-all space-y-4 ${
                      isSelectable ? 'cursor-pointer' : ''
                    } ${
                      isSelected
                        ? 'border-[#16845B] bg-[#F2FBF6] shadow-md'
                        : isDisputed
                        ? 'border-[#C94B4B] ogl-blink-red'
                        : bill.isBlinking && bill.isOverdue
                        ? 'border-[#C94B4B] ogl-blink-red'
                        : bill.isBlinking
                        ? 'border-[#D97706] ogl-blink-amber'
                        : 'border-[#E2E7E4]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3.5">
                      <div className="flex items-start gap-3.5 min-w-0">
                        {/* Large Senior-Friendly Checkbox Target */}
                        {isSelectable ? (
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isSelected}
                            aria-label={`Select ${bill.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleBillSelection(bill.id);
                            }}
                            className={`w-8 h-8 rounded-xl border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#16845B] border-[#16845B] text-white'
                                : 'bg-white border-[#8C9A93] hover:border-[#16845B]'
                            }`}
                          >
                            {isSelected && <Check className="w-5 h-5 stroke-[3]" />}
                          </button>
                        ) : (
                          <div className="w-8 h-8 rounded-xl bg-[#EAF6EE] text-[#16845B] flex items-center justify-center shrink-0 mt-0.5">
                            <Clock className="w-5 h-5" />
                          </div>
                        )}

                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            {isDisputed ? (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FEE2E2] text-[#991B1B] text-xs font-extrabold">
                                <AlertTriangle className="w-3.5 h-3.5" /> Disputed — Please Review Comment
                              </span>
                            ) : isPending ? (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E0F2FE] text-[#075985] text-xs font-extrabold">
                                <Clock className="w-3.5 h-3.5" /> Receipt Sent — Awaiting Confirmation
                              </span>
                            ) : bill.isOverdue ? (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FEE2E2] text-[#991B1B] text-xs font-extrabold">
                                <AlertTriangle className="w-3.5 h-3.5" /> Overdue by {bill.daysOverdue} day{bill.daysOverdue === 1 ? '' : 's'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FEF3C7] text-[#92400E] text-xs font-extrabold">
                                <BellRing className="w-3.5 h-3.5" />{' '}
                                {bill.daysUntilDue <= 0
                                  ? 'Due Today'
                                  : `Due in ${bill.daysUntilDue} day${bill.daysUntilDue === 1 ? '' : 's'}`}
                              </span>
                            )}

                            <span className="px-2.5 py-0.5 rounded-lg bg-[#F6F7F3] border border-[#E2E7E4] text-[11px] font-bold text-[#4A5550]">
                              {formatCategoryLabel(bill.category)} · {bill.billingCycle}
                            </span>
                          </div>

                          <h3 className="text-base sm:text-lg font-extrabold text-[#17211D] leading-snug">
                            {bill.title}
                          </h3>
                          <div className="text-xs sm:text-sm text-[#4A5550]">
                            {bill.propertyName} ({bill.unitNumber})
                            {bill.periodLabel ? ` · Period: ${bill.periodLabel}` : ''} ·{' '}
                            <strong>
                              Due {new Date(bill.dueDateUtc).toLocaleDateString(undefined, {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </strong>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-lg sm:text-xl font-extrabold text-[#123D32]">
                          {formatNaira(bill.amount)}
                        </div>
                        {isSelectable && (
                          <div className="text-[11px] font-bold text-[#16845B] mt-0.5">
                            {isSelected ? '✓ Selected' : 'Tap to select'}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Landlord Dispute Comment Callout */}
                    {isDisputed && bill.disputeComment && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="rounded-2xl bg-[#FFF5F5] border border-[#FECACA] p-4 space-y-2.5 text-xs sm:text-sm"
                      >
                        <div className="font-extrabold text-[#991B1B] flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" /> Landlord Dispute Note ({bill.landlordName}):
                        </div>
                        <p className="text-[#17211D] font-medium leading-relaxed">
                          &ldquo;{bill.disputeComment}&rdquo;
                        </p>
                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <button
                            type="button"
                            onClick={onOpenLandlordChat}
                            className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#123D32] hover:bg-[#0E2F26] text-white text-xs font-extrabold cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" /> Open Landlord Chat
                          </button>
                          <span className="text-xs text-[#65716B]">
                            Or tick this bill, attach a clear receipt, and Mark as Paid again.
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Uploaded Receipt Footer when Pending Confirmation */}
                    {isPending && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="pt-3 border-t border-[#E2E7E4] flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-[#4A5550]">
                          Submitted{' '}
                          {bill.markedPaidByTenantAtUtc
                            ? new Date(bill.markedPaidByTenantAtUtc).toLocaleString()
                            : 'recently'}
                          {bill.tenantPaymentNote ? ` · Note: "${bill.tenantPaymentNote}"` : ''}
                        </span>
                        {bill.receiptFileName && (
                          <button
                            type="button"
                            onClick={() => handleOpenBillReceipt(bill)}
                            className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F6F7F3] hover:bg-[#EAF6EE] border border-[#D8DFDC] font-bold text-[#123D32] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" /> View Receipt ({bill.receiptFileName})
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Right Column: Large, Clear Receipt Upload & Mark as Paid Submission Box */}
          <form
            onSubmit={handleMarkSelectedPaid}
            className="lg:col-span-5 bg-white rounded-3xl border-2 border-[#123D32]/20 shadow-sm p-6 space-y-5 lg:sticky lg:top-6"
          >
            <div className="space-y-1 border-b border-[#F0F3F1] pb-4">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#16845B]">
                Submit Proof of Payment
              </div>
              <h3 className="text-lg font-extrabold text-[#17211D]">
                Upload Receipt &amp; Mark as Paid
              </h3>
              <p className="text-xs text-[#65716B] leading-relaxed">
                Select one or more bills you have paid on the left, attach your payment receipt, and submit.
              </p>
            </div>

            <ModalErrorAlert error={formError} onDismiss={() => setFormError(null)} />

            {/* Selected Summary Box */}
            <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs sm:text-sm">
                <span className="font-bold text-[#4A5550]">Bills Selected:</span>
                <span className="font-extrabold text-[#17211D]">
                  {selectedBills.length} bill{selectedBills.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs sm:text-sm font-bold text-[#4A5550]">Total Paid Amount:</span>
                <span className="text-xl font-extrabold text-[#16845B]">
                  {formatNaira(selectedTotal)}
                </span>
              </div>
              {selectedBills.length > 0 && (
                <div className="pt-2 border-t border-[#E2E7E4] text-xs text-[#4A5550] space-y-1">
                  {selectedBills.map((b) => (
                    <div key={b.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">• {b.title}</span>
                      <span className="font-bold shrink-0">{formatNaira(b.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Step 2: Upload Payment Receipt */}
            <div className="space-y-2">
              <label className="block text-sm font-extrabold text-[#17211D]">
                Payment Receipt (Photo or PDF) <span className="text-[#C94B4B]">*</span>
              </label>
              <input
                ref={receiptInputRef}
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                onChange={handleReceiptFileChange}
                className="hidden"
              />

              {uploadedReceipt ? (
                <div className="rounded-2xl bg-[#EAF6EE] border-2 border-[#16845B] p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#16845B] text-white flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-[#16845B] uppercase">
                        ✓ Receipt Attached
                      </div>
                      <div className="text-sm font-bold text-[#123D32] truncate">
                        {uploadedReceipt.fileName}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {uploadedReceipt.previewUrl && (
                      <a
                        href={uploadedReceipt.previewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2 rounded-xl bg-white text-[#123D32] border border-[#D8DFDC] hover:border-[#16845B]"
                        title="Preview uploaded receipt"
                      >
                        <Eye className="w-4 h-4" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setUploadedReceipt(null)}
                      className="p-2 rounded-xl bg-white text-[#C94B4B] border border-[#D8DFDC] hover:bg-red-50 cursor-pointer"
                      title="Remove receipt"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploadingReceipt}
                  onClick={() => receiptInputRef.current?.click()}
                  className="w-full min-h-24 rounded-2xl border-2 border-dashed border-[#8C9A93] hover:border-[#16845B] bg-[#FAFBF9] hover:bg-[#EAF6EE]/50 p-5 flex flex-col items-center justify-center gap-2 text-center cursor-pointer transition-colors"
                >
                  <div className="w-11 h-11 rounded-full bg-[#EAF6EE] text-[#16845B] flex items-center justify-center">
                    {uploadingReceipt ? (
                      <RefreshCw className="w-5 h-5 animate-spin" />
                    ) : (
                      <Upload className="w-5 h-5" />
                    )}
                  </div>
                  <div className="text-sm font-extrabold text-[#123D32]">
                    {uploadingReceipt
                      ? 'Uploading Receipt…'
                      : 'Tap Here to Upload Receipt (Image or PDF)'}
                  </div>
                  <div className="text-xs text-[#65716B]">
                    Supports JPG, PNG, WebP, or PDF up to 15 MB
                  </div>
                </button>
              )}
            </div>

            {/* Optional Note */}
            <div className="space-y-1.5">
              <label className="block text-xs sm:text-sm font-bold text-[#17211D]">
                Optional Payment Note / Bank Reference
              </label>
              <input
                type="text"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder="e.g. Paid via GTBank transfer on Tuesday"
                className="w-full min-h-12 rounded-xl bg-[#FAFBF9] border border-[#D8DFDC] focus:border-[#16845B] outline-none px-4 py-2.5 text-sm text-[#17211D]"
              />
            </div>

            {/* Large Senior-Friendly Submit Button */}
            <ActionButton
              type="submit"
              variant="primary"
              size="md"
              className="w-full min-h-13 py-3.5 text-sm sm:text-base font-extrabold justify-center"
              disabled={submittingPaid || uploadingReceipt || selectedBills.length === 0}
              loadingText="Submitting & Notifying Landlord…"
            >
              <Paperclip className="w-4 h-4 mr-1.5 inline" />
              {selectedBills.length > 0
                ? `Mark ${selectedBills.length} Bill${selectedBills.length === 1 ? '' : 's'} as Paid (${formatNaira(
                    selectedTotal
                  )})`
                : 'Select Paid Bill(s) to Continue'}
            </ActionButton>
          </form>
        </div>
      ) : (
        /* Confirmed Paid History View */
        <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-4">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-[#17211D]">
              Confirmed Paid Service Bills
            </h3>
            <p className="text-xs sm:text-sm text-[#65716B]">
              Verified service charges and apartment bills confirmed by your landlord.
            </p>
          </div>

          {paidHistory.length === 0 ? (
            <p className="text-xs sm:text-sm text-[#65716B] bg-[#F6F7F3] rounded-2xl p-6 text-center">
              No confirmed service charge payments yet.
            </p>
          ) : (
            <div className="space-y-3">
              {paidHistory.map((bill) => (
                <div
                  key={bill.id}
                  className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EAF6EE] text-[#16845B] text-xs font-extrabold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Confirmed Paid
                      </span>
                      <span className="text-xs text-[#65716B]">
                        {bill.paidInitiatedByLandlord
                          ? 'Recorded directly by Landlord'
                          : 'Verified from your receipt'}
                      </span>
                    </div>
                    <div className="text-sm sm:text-base font-extrabold text-[#17211D]">
                      {bill.title}
                    </div>
                    <div className="text-xs text-[#4A5550]">
                      {bill.propertyName} ({bill.unitNumber})
                      {bill.periodLabel ? ` · ${bill.periodLabel}` : ''} · Confirmed{' '}
                      {bill.confirmedAtUtc
                        ? new Date(bill.confirmedAtUtc).toLocaleDateString()
                        : new Date(bill.dueDateUtc).toLocaleDateString()}
                    </div>
                    {bill.confirmationNote && (
                      <div className="text-xs text-[#123D32] font-medium">
                        Landlord note: &ldquo;{bill.confirmationNote}&rdquo;
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-base sm:text-lg font-extrabold text-[#123D32]">
                      {formatNaira(bill.amount)}
                    </div>
                    {bill.receiptFileName && (
                      <button
                        type="button"
                        onClick={() => handleOpenBillReceipt(bill)}
                        className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] text-xs font-bold text-[#123D32] cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" /> Receipt
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
