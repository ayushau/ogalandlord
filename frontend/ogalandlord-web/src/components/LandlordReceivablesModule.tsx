import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  ListFilter,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { ModalErrorAlert } from '@shared-ui/StatusBanner';
import { formatCompactNaira, formatNaira } from '@shared-ui/tokens';
import { apiFetch } from '../lib/api';
import { TenantBillItem } from './TenantUpcomingBillsModule';

export interface LandlordReceivableTenantGroup {
  tenancyId: string;
  tenantId: string;
  tenantName: string;
  tenantEmail: string;
  tenantPhone: string;
  propertyId: string;
  propertyName: string;
  unitId: string;
  unitNumber: string;
  dueIn10DaysOrOverdueTotal: number;
  overdueCount: number;
  overdueAmount: number;
  dueWithin10DaysCount: number;
  pendingConfirmationCount: number;
  pendingConfirmationAmount: number;
  disputedCount: number;
  paidCount: number;
  totalBillsCount: number;
  actionableBills: TenantBillItem[];
  allTenantBills: TenantBillItem[];
}

export interface LandlordReceivablesPayload {
  upcomingWindowDays: number;
  totalReceivableNext10DaysOrOverdue: number;
  overdueCount: number;
  overdueAmount: number;
  dueWithin10DaysCount: number;
  pendingConfirmationCount: number;
  pendingConfirmationAmount: number;
  tenantGroups: LandlordReceivableTenantGroup[];
}

interface LandlordReceivablesModuleProps {
  data: LandlordReceivablesPayload | null;
  loading?: boolean;
  onRefresh: () => Promise<void>;
  onBanner: (message: string) => void;
  onOpenChatWithTenant: (tenancyId: string) => void;
}

type ReceivableFilter = 'actionable' | 'overdue' | 'pending' | 'all_tenants';

const BILL_PRESETS = [
  { title: 'Estate Security & Gate Levy', category: 'Security' },
  { title: 'Generator & Diesel Contribution', category: 'PowerDiesel' },
  { title: 'Waste Management (LAWMA)', category: 'WasteDisposal' },
  { title: 'Water Treatment & Borehole Charge', category: 'Water' },
  { title: 'Common Area Cleaning & Lighting', category: 'ServiceCharge' },
];

export const LandlordReceivablesModule: React.FC<LandlordReceivablesModuleProps> = ({
  data,
  loading = false,
  onRefresh,
  onBanner,
  onOpenChatWithTenant,
}) => {
  const [filter, setFilter] = useState<ReceivableFilter>('actionable');
  const [search, setSearch] = useState('');
  const [expandedAllBillsByTenancy, setExpandedAllBillsByTenancy] = useState<
    Record<string, boolean>
  >({});
  const [selectedBillIds, setSelectedBillIds] = useState<string[]>([]);

  // Confirm / Initiate Paid Modal
  const [confirmTargetBills, setConfirmTargetBills] = useState<TenantBillItem[] | null>(null);
  const [confirmationNote, setConfirmationNote] = useState('');
  const [confirmSubmitting, setConfirmSubmitting] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const confirmLockRef = React.useRef(false);

  // Dispute Modal
  const [disputeTargetBills, setDisputeTargetBills] = useState<TenantBillItem[] | null>(null);
  const [disputeComment, setDisputeComment] = useState('');
  const [disputeSubmitting, setDisputeSubmitting] = useState(false);
  const [disputeError, setDisputeError] = useState<string | null>(null);

  // Add / Schedule Service Bill Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTenancyId, setNewTenancyId] = useState('');
  const [newTitle, setNewTitle] = useState('Estate Security & Gate Levy');
  const [newCategory, setNewCategory] = useState('Security');
  const [newAmount, setNewAmount] = useState<string>('45000');
  const [newCycle, setNewCycle] = useState('Monthly');
  const [newDueDate, setNewDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return d.toISOString().split('T')[0];
  });
  const [newPeriodLabel, setNewPeriodLabel] = useState('');
  const [creatingBill, setCreatingBill] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const tenantGroups = data?.tenantGroups || [];

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tenantGroups.filter((g) => {
      if (q) {
        const hay = `${g.tenantName} ${g.propertyName} ${g.unitNumber} ${g.tenantEmail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filter === 'overdue') return g.overdueCount > 0;
      if (filter === 'pending') return g.pendingConfirmationCount > 0;
      if (filter === 'actionable') {
        return g.actionableBills.length > 0 || expandedAllBillsByTenancy[g.tenancyId];
      }
      return true;
    });
  }, [tenantGroups, search, filter, expandedAllBillsByTenancy]);

  const toggleSelectBill = (billId: string) => {
    setSelectedBillIds((prev) =>
      prev.includes(billId) ? prev.filter((id) => id !== billId) : [...prev, billId]
    );
  };

  const openCreateBillModal = (preselectedTenancyId?: string) => {
    setCreateError(null);
    const chosen = preselectedTenancyId || tenantGroups[0]?.tenancyId || '';
    setNewTenancyId(chosen);
    setCreateOpen(true);
  };

  const handleCreateServiceBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const amt = Number(newAmount);
    if (!newTenancyId) {
      setCreateError('Please select a running tenant / apartment.');
      return;
    }
    if (!newTitle.trim()) {
      setCreateError('Please enter a clear bill title.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setCreateError('Please enter a valid bill amount greater than ₦0.');
      return;
    }

    setCreatingBill(true);
    try {
      await apiFetch('/landlord/receivables/bills', {
        method: 'POST',
        body: JSON.stringify({
          tenancyId: newTenancyId,
          title: newTitle.trim(),
          category: newCategory,
          amount: amt,
          billingCycle: newCycle,
          dueDateUtc: new Date(`${newDueDate}T12:00:00Z`).toISOString(),
          periodLabel: newPeriodLabel.trim() || null,
        }),
      });
      setCreateOpen(false);
      setNewPeriodLabel('');
      await onRefresh();
      onBanner(`Scheduled "${newTitle.trim()}" (${formatNaira(amt)}) and notified the tenant.`);
    } catch (err: any) {
      setCreateError(err.message || 'Unable to schedule service bill.');
    } finally {
      setCreatingBill(false);
    }
  };

  const handleConfirmOrMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (confirmLockRef.current) return;
    if (!confirmTargetBills || confirmTargetBills.length === 0) return;
    confirmLockRef.current = true;
    const targetBills = [...confirmTargetBills];
    const note = confirmationNote.trim() || null;
    setConfirmError(null);
    setConfirmSubmitting(true);
    try {
      await apiFetch('/landlord/receivables/confirm-paid', {
        method: 'POST',
        body: JSON.stringify({
          billIds: targetBills.map((b) => b.id),
          confirmationNote: note,
        }),
      });
      const count = targetBills.length;
      const total = targetBills.reduce((s, b) => s + Number(b.amount || 0), 0);
      setSelectedBillIds((prev) =>
        prev.filter((id) => !targetBills.some((b) => b.id === id))
      );
      setConfirmTargetBills(null);
      setConfirmationNote('');
      onBanner(
        `Approved ${count} bill(s) (${formatNaira(total)}) as Paid. Tenant push notification & receipt sync queued in background.`
      );
      // Refresh receivables in background so UI never freezes
      void Promise.resolve(onRefresh()).catch(() => {});
    } catch (err: any) {
      setConfirmError(err.message || 'Unable to mark bill(s) as paid.');
    } finally {
      confirmLockRef.current = false;
      setConfirmSubmitting(false);
    }
  };

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeTargetBills || disputeTargetBills.length === 0) return;
    if (!disputeComment.trim()) {
      setDisputeError('Please write a clear comment explaining the issue so your tenant can fix it.');
      return;
    }
    setDisputeError(null);
    setDisputeSubmitting(true);
    try {
      await apiFetch('/landlord/receivables/dispute', {
        method: 'POST',
        body: JSON.stringify({
          billIds: disputeTargetBills.map((b) => b.id),
          comment: disputeComment.trim(),
        }),
      });
      const tName = disputeTargetBills[0].tenantName;
      setSelectedBillIds((prev) =>
        prev.filter((id) => !disputeTargetBills.some((b) => b.id === id))
      );
      setDisputeTargetBills(null);
      setDisputeComment('');
      await onRefresh();
      onBanner(
        `Dispute comment sent to ${tName} via Direct Chat, Email, and In-App notification.`
      );
    } catch (err: any) {
      setDisputeError(err.message || 'Unable to submit dispute comment.');
    } finally {
      setDisputeSubmitting(false);
    }
  };

  const handleOpenReceipt = async (bill: TenantBillItem) => {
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

  const getInitials = (name: string) =>
    (name || 'T')
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');

  return (
    <div className="space-y-5 tabular-nums">
      {/* Direct-Settlement Compliance Callout + Primary Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="ogl-compliance-callout px-3.5 py-2.5 flex items-start gap-2.5 flex-1 min-w-0">
          <ShieldCheck className="w-4 h-4 text-[#9A6B16] shrink-0 mt-0.5" />
          <p className="text-xs leading-relaxed text-[#4E3B14] font-medium">
            Rent, service charges, deposits and utility bills are paid directly between tenant and landlord — never collected in-app.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <ActionButton
            variant="primary"
            size="sm"
            disabled={tenantGroups.length === 0}
            onClick={() => openCreateBillModal()}
            className="flex-1 sm:flex-none"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add Service Bill</span>
          </ActionButton>
          <ActionButton
            variant="outline"
            size="sm"
            loading={loading}
            onClick={() => onRefresh()}
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>Refresh</span>
          </ActionButton>
        </div>
      </div>

      {/* Unified Institutional 4-Metric Receivables Ledger Panel */}
      <div className="ogl-panel overflow-hidden">
        <div className="px-4 py-3 bg-[#FAFBF9] border-b border-[#E6ECE8] flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#17211D]">Upcoming Receivables</h2>
            <p className="text-xs text-[#5B6862] mt-0.5">
              Service bills grouped per tenant · Confirm receipts or mark Paid.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E6ECE8]">
          <div className="p-4 space-y-1 min-w-0">
            <div className="text-[11px] font-bold text-[#5B6862] uppercase tracking-wider">
              Due ≤ 10d &amp; Overdue
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#123D32] break-words">
              {formatNaira(data?.totalReceivableNext10DaysOrOverdue ?? 0)}
            </div>
            <div className="text-xs text-[#5B6862]">
              {data?.dueWithin10DaysCount ?? 0} upcoming · {data?.overdueCount ?? 0} overdue
            </div>
          </div>

          <div
            className={`p-4 space-y-1 min-w-0 ${
              (data?.overdueCount ?? 0) > 0 ? 'bg-[#FFF9F9]' : 'bg-white'
            }`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#C94B4B]">
              Overdue Bills
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#C94B4B] break-words">
              {data?.overdueCount ?? 0}{' '}
              <span className="text-sm font-bold">
                · {formatCompactNaira(data?.overdueAmount ?? 0)}
              </span>
            </div>
            <div className="text-xs text-[#5B6862]">
              Past due date — highlighted for tenant
            </div>
          </div>

          <div
            className={`p-4 space-y-1 min-w-0 sm:border-t lg:border-t-0 border-[#E6ECE8] ${
              (data?.pendingConfirmationCount ?? 0) > 0 ? 'bg-[#F3FAF6]' : 'bg-white'
            }`}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#075B3D]">
              Receipts to Confirm
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#075B3D] break-words">
              {data?.pendingConfirmationCount ?? 0}{' '}
              <span className="text-sm font-bold">Pending</span>
            </div>
            <div className="text-xs text-[#5B6862]">
              {formatCompactNaira(data?.pendingConfirmationAmount ?? 0)} awaiting review
            </div>
          </div>

          <div className="p-4 space-y-1 min-w-0 sm:border-t lg:border-t-0 border-[#E6ECE8]">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">
              Due in 10 Days
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#17211D] break-words">
              {data?.dueWithin10DaysCount ?? 0}{' '}
              <span className="text-sm font-bold text-[#5B6862]">Upcoming</span>
            </div>
            <div className="text-xs text-[#5B6862]">
              Active 10-day service charge window
            </div>
          </div>
        </div>
      </div>

      {/* Structured Wrapping Filters + Labelled Search Input */}
      <div className="ogl-panel p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="text-[11px] font-semibold text-[#5B6862]">Filter Tenant Receivables</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['actionable', `Due ≤ 10d & Review`],
                ['overdue', `Overdue (${data?.overdueCount ?? 0})`],
                ['pending', `To Confirm (${data?.pendingConfirmationCount ?? 0})`],
                ['all_tenants', `All Tenants (${tenantGroups.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-[6px] border text-xs font-semibold transition-colors cursor-pointer ${
                  filter === id
                    ? 'bg-[#075B3D] border-[#054830] text-white'
                    : id === 'overdue' && (data?.overdueCount ?? 0) > 0
                    ? 'bg-white border-[#E5B8B8] text-[#C94B4B] hover:bg-[#FDF2F2]'
                    : 'bg-white border-[#D4DDD8] text-[#17211D] hover:bg-[#F6F7F3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="w-full lg:w-80 space-y-1">
          <label htmlFor="receivables-search-input" className="block text-[11px] font-semibold text-[#394640]">
            Search Tenant or Apartment
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-[#5B6862] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="receivables-search-input"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by tenant name, property or unit…"
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-[6px] bg-white border border-[#C5D2CC] focus:border-[#16845B] outline-none text-xs sm:text-sm text-[#17211D]"
            />
          </div>
        </div>
      </div>

      {/* Grouped Per Tenant Receivables List */}
      {tenantGroups.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#E2E7E4] p-10 text-center space-y-2">
          <Wallet className="w-10 h-10 text-[#16845B] mx-auto" />
          <h3 className="text-base sm:text-lg font-extrabold text-[#17211D]">
            No Running Tenancies Yet
          </h3>
          <p className="text-xs sm:text-sm text-[#65716B] max-w-md mx-auto">
            Once you have active tenants in your apartments, their upcoming service charges (due in ≤ 10 days) and payment receipts will be grouped per tenant right here.
          </p>
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#E2E7E4] p-8 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 text-[#16845B] mx-auto" />
          <h3 className="text-base sm:text-lg font-extrabold text-[#17211D]">
            No Matching Tenant Bills in This Filter
          </h3>
          <p className="text-xs sm:text-sm text-[#65716B]">
            Switch to &ldquo;All Running Tenants&rdquo; to inspect any tenant&apos;s complete bill ledger or schedule a new bill.
          </p>
          <button
            type="button"
            onClick={() => setFilter('all_tenants')}
            className="min-h-10 px-4 py-2 rounded-xl bg-[#123D32] text-white text-xs font-extrabold cursor-pointer"
          >
            Show All Running Tenants ({tenantGroups.length})
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredGroups.map((group) => {
            const showAll = Boolean(expandedAllBillsByTenancy[group.tenancyId]);
            const billsToRender = showAll ? group.allTenantBills : group.actionableBills;
            const groupUnpaidBills = billsToRender.filter((b) => b.status !== 'Paid');
            const selectedInGroup = groupUnpaidBills.filter((b) =>
              selectedBillIds.includes(b.id)
            );

            return (
              <div
                key={group.tenancyId}
                className={`rounded-[8px] bg-white border overflow-hidden shadow-[0_1px_2px_rgba(18,61,50,0.04)] ${
                  group.overdueCount > 0
                    ? 'border-[#E5B8B8]'
                    : group.pendingConfirmationCount > 0
                    ? 'border-[#9ED7BA]'
                    : 'border-[#DCE3DF]'
                }`}
              >
                {/* Tenant Group Header */}
                <div className="bg-[#FAFBF9] border-b border-[#E6ECE8] p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-[6px] bg-[#123D32] text-[#D9F2E4] font-bold text-sm flex items-center justify-center shrink-0">
                      {getInitials(group.tenantName)}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm sm:text-base font-bold text-[#17211D] break-words">
                          {group.tenantName}
                        </h3>
                        <span className="px-2 py-0.5 rounded-[4px] bg-[#E9F6EE] border border-[#B7E1C9] text-[#075B3D] text-[11px] font-bold">
                          {group.propertyName} — {group.unitNumber}
                        </span>
                        {group.overdueCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[#FDF2F2] border border-[#EBC2C2] text-[#B83B3B] text-[11px] font-bold">
                            <AlertTriangle className="w-3 h-3" /> {group.overdueCount} Overdue
                          </span>
                        )}
                        {group.pendingConfirmationCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[#E9F6EE] border border-[#B7E1C9] text-[#075B3D] text-[11px] font-bold">
                            <FileText className="w-3 h-3" /> {group.pendingConfirmationCount} Receipt{group.pendingConfirmationCount === 1 ? '' : 's'} Ready
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#5B6862] break-words">
                        {group.tenantEmail}
                        {group.tenantPhone ? ` · ${group.tenantPhone}` : ''} ·{' '}
                        <strong className="text-[#17211D]">
                          Due ≤ 10d / Overdue: {formatNaira(group.dueIn10DaysOrOverdueTotal)}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* Per-Tenant Action Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedAllBillsByTenancy((prev) => ({
                          ...prev,
                          [group.tenancyId]: !prev[group.tenancyId],
                        }))
                      }
                      className={`min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-extrabold cursor-pointer transition-colors ${
                        showAll
                          ? 'bg-[#123D32] border-[#123D32] text-white'
                          : 'bg-white border-[#D8DFDC] hover:border-[#16845B] text-[#123D32]'
                      }`}
                    >
                      <ListFilter className="w-3.5 h-3.5" />
                      <span>
                        {showAll
                          ? `Showing All Tenant Bills (${group.totalBillsCount})`
                          : `View All Tenant Bills (${group.totalBillsCount})`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openCreateBillModal(group.tenancyId)}
                      className="min-h-10 inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] text-xs font-bold text-[#123D32] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Bill
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenChatWithTenant(group.tenancyId)}
                      className="min-h-10 inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] text-xs font-bold text-[#123D32] cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#16845B]" /> Chat
                    </button>
                  </div>
                </div>

                {/* Bulk Selection Action Bar inside Tenant Group */}
                {selectedInGroup.length > 0 && (
                  <div className="bg-[#EAF6EE] border-b border-[#B7E4C7] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs sm:text-sm font-extrabold text-[#123D32]">
                      {selectedInGroup.length} bill(s) selected for {group.tenantName} (
                      {formatNaira(
                        selectedInGroup.reduce((s, b) => s + Number(b.amount || 0), 0)
                      )}
                      )
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmError(null);
                          setConfirmationNote('');
                          setConfirmTargetBills(selectedInGroup);
                        }}
                        className="min-h-10 px-4 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-xs font-extrabold cursor-pointer"
                      >
                        ✓ Confirm / Mark Selected as Paid
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDisputeError(null);
                          setDisputeComment('');
                          setDisputeTargetBills(selectedInGroup);
                        }}
                        className="min-h-10 px-3.5 py-2 rounded-xl bg-white hover:bg-red-50 border border-[#C94B4B] text-[#C94B4B] text-xs font-extrabold cursor-pointer"
                      >
                        ⚠ Dispute Selected
                      </button>
                    </div>
                  </div>
                )}

                {/* Tenant Bills List */}
                <div className="divide-y divide-[#F0F3F1]">
                  {billsToRender.length === 0 ? (
                    <div className="p-6 text-center text-xs sm:text-sm text-[#65716B]">
                      No bills due in the next 10 days or awaiting confirmation for{' '}
                      <strong>{group.tenantName}</strong>. Click{' '}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedAllBillsByTenancy((prev) => ({
                            ...prev,
                            [group.tenancyId]: true,
                          }))
                        }
                        className="text-[#16845B] font-extrabold underline cursor-pointer"
                      >
                        View All Tenant Bills ({group.totalBillsCount})
                      </button>{' '}
                      to inspect paid or future bills.
                    </div>
                  ) : (
                    billsToRender.map((bill) => {
                      const isPaid = bill.status === 'Paid';
                      const isPending = bill.status === 'PendingConfirmation';
                      const isDisputed = bill.status === 'Disputed';
                      const isSelected = selectedBillIds.includes(bill.id);

                      return (
                        <div
                          key={bill.id}
                          className={`p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                            isPending
                              ? 'bg-[#F2FBF6]'
                              : bill.isOverdue && !isPaid
                              ? 'bg-[#FFFBFB]'
                              : 'bg-white'
                          }`}
                        >
                          <div className="flex items-start gap-3.5 min-w-0">
                            {!isPaid ? (
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={isSelected}
                                aria-label={`Select ${bill.title}`}
                                onClick={() => toggleSelectBill(bill.id)}
                                className={`w-7 h-7 rounded-xl border-2 flex items-center justify-center shrink-0 mt-0.5 cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#16845B] border-[#16845B] text-white'
                                    : 'bg-white border-[#8C9A93] hover:border-[#16845B]'
                                }`}
                              >
                                {isSelected && <Check className="w-4 h-4 stroke-[3]" />}
                              </button>
                            ) : (
                              <div className="w-7 h-7 rounded-xl bg-[#EAF6EE] text-[#16845B] flex items-center justify-center shrink-0 mt-0.5">
                                <CheckCircle2 className="w-4 h-4" />
                              </div>
                            )}

                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                {isPaid ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EAF6EE] text-[#16845B] text-xs font-extrabold">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Paid
                                    {bill.paidInitiatedByLandlord ? ' (Initiated by Landlord)' : ' (Confirmed)'}
                                  </span>
                                ) : isPending ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#166534] text-xs font-extrabold">
                                    <Clock className="w-3.5 h-3.5" /> Receipt Uploaded — Please Confirm
                                  </span>
                                ) : isDisputed ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FEE2E2] text-[#991B1B] text-xs font-extrabold">
                                    <AlertTriangle className="w-3.5 h-3.5" /> Disputed
                                    {bill.isOverdue ? ` · Overdue (${bill.daysOverdue}d)` : ''}
                                  </span>
                                ) : bill.isOverdue ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#C94B4B] text-white text-xs font-extrabold uppercase tracking-wide">
                                    <AlertTriangle className="w-3.5 h-3.5" /> Overdue ({bill.daysOverdue} day{bill.daysOverdue === 1 ? '' : 's'} late)
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-xs font-extrabold">
                                    <Clock className="w-3.5 h-3.5" />{' '}
                                    {bill.daysUntilDue <= 0
                                      ? 'Due Today'
                                      : `Due in ${bill.daysUntilDue} day${bill.daysUntilDue === 1 ? '' : 's'}`}
                                  </span>
                                )}

                                <span className="text-xs font-semibold text-[#65716B]">
                                  {bill.billingCycle}
                                  {bill.periodLabel ? ` · ${bill.periodLabel}` : ''}
                                </span>
                              </div>

                              <div className="text-sm sm:text-base font-extrabold text-[#17211D]">
                                {bill.title}
                              </div>

                              <div className="text-xs text-[#4A5550]">
                                Due Date:{' '}
                                <strong>
                                  {new Date(bill.dueDateUtc).toLocaleDateString(undefined, {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                  })}
                                </strong>
                                {bill.tenantPaymentNote
                                  ? ` · Tenant note: "${bill.tenantPaymentNote}"`
                                  : ''}
                              </div>

                              {bill.disputeComment && (
                                <div className="text-xs text-[#991B1B] bg-[#FFF5F5] border border-[#FECACA] rounded-xl px-3 py-2 mt-1">
                                  <strong>Dispute comment sent:</strong> &ldquo;{bill.disputeComment}&rdquo;
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Right Side Amount & High-Contrast Actions */}
                          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 shrink-0">
                            <div className="text-lg font-extrabold text-[#123D32] mr-2">
                              {formatNaira(bill.amount)}
                            </div>

                            {bill.receiptFileName && (
                              <button
                                type="button"
                                onClick={() => handleOpenReceipt(bill)}
                                className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#16845B] text-xs font-extrabold text-[#123D32] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5 text-[#16845B]" /> View Receipt
                              </button>
                            )}

                            {!isPaid && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmError(null);
                                    setConfirmationNote('');
                                    setConfirmTargetBills([bill]);
                                  }}
                                  className="min-h-10 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-xs font-extrabold cursor-pointer transition-colors"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>
                                    {isPending ? 'Confirm Payment' : 'Mark as Paid'}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setDisputeError(null);
                                    setDisputeComment(bill.disputeComment || '');
                                    setDisputeTargetBills([bill]);
                                  }}
                                  className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-red-50 border border-[#C94B4B] text-[#C94B4B] text-xs font-extrabold cursor-pointer transition-colors"
                                >
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  <span>Dispute</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: CONFIRM RECEIPT OR INITIATE BILL AS PAID                     */}
      {/* ===================================================================== */}
      {confirmTargetBills && confirmTargetBills.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-2xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmOrMarkPaid}
            className="bg-white rounded-3xl border border-[#E2E7E4] shadow-2xl max-w-lg w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#16845B]">
                  {confirmTargetBills.every((b) => b.status === 'PendingConfirmation')
                    ? 'Confirm Tenant Payment'
                    : 'Initiate Bill as Paid'}
                </div>
                <h3 className="text-lg font-extrabold text-[#17211D]">
                  Mark {confirmTargetBills.length} Bill{confirmTargetBills.length === 1 ? '' : 's'} as Paid
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmTargetBills(null)}
                className="p-1.5 rounded-xl hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-5 h-5 text-[#65716B]" />
              </button>
            </div>

            <ModalErrorAlert error={confirmError} onDismiss={() => setConfirmError(null)} />

            <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-1.5 text-xs sm:text-sm">
              <div className="font-bold text-[#123D32]">
                Tenant: {confirmTargetBills[0].tenantName} ({confirmTargetBills[0].unitNumber})
              </div>
              {confirmTargetBills.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-2 text-[#4A5550]">
                  <span>• {b.title}</span>
                  <span className="font-extrabold text-[#17211D]">{formatNaira(b.amount)}</span>
                </div>
              ))}
              <div className="pt-2 border-t border-[#E2E7E4] flex items-center justify-between font-extrabold text-base text-[#16845B]">
                <span>Total Confirmed:</span>
                <span>
                  {formatNaira(
                    confirmTargetBills.reduce((s, b) => s + Number(b.amount || 0), 0)
                  )}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs sm:text-sm font-bold text-[#17211D]">
                Optional Confirmation Note (shared with tenant)
              </label>
              <input
                type="text"
                value={confirmationNote}
                onChange={(e) => setConfirmationNote(e.target.value)}
                placeholder="e.g. Confirmed credit alert / Paid directly to landlord"
                className="w-full min-h-11 rounded-xl bg-[#FAFBF9] border border-[#D8DFDC] focus:border-[#16845B] outline-none px-3.5 py-2 text-sm"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmTargetBills(null)}
                className="min-h-11 px-4 py-2 rounded-xl border border-[#D8DFDC] font-bold text-xs sm:text-sm text-[#4A5550] cursor-pointer"
              >
                Cancel
              </button>
              <ActionButton
                type="submit"
                variant="primary"
                size="md"
                disabled={confirmSubmitting}
                loadingText="Confirming Payment…"
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5 inline" /> Confirm as Paid
              </ActionButton>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: DISPUTE BILL PAYMENT (SENDS CHAT + EMAIL + IN-APP TO TENANT) */}
      {/* ===================================================================== */}
      {disputeTargetBills && disputeTargetBills.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-2xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitDispute}
            className="bg-white rounded-3xl border border-[#FECACA] shadow-2xl max-w-lg w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#C94B4B]">
                  Dispute Payment &amp; Notify Tenant
                </div>
                <h3 className="text-lg font-extrabold text-[#17211D]">
                  Add Comment for {disputeTargetBills[0].tenantName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDisputeTargetBills(null)}
                className="p-1.5 rounded-xl hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-5 h-5 text-[#65716B]" />
              </button>
            </div>

            <ModalErrorAlert error={disputeError} onDismiss={() => setDisputeError(null)} />

            <div className="rounded-2xl bg-[#FFF5F5] border border-[#FECACA] p-3.5 text-xs text-[#991B1B] leading-relaxed">
              Your comment will be delivered immediately to <strong>{disputeTargetBills[0].tenantName}</strong>{' '}
              via <strong>Direct Chat</strong> and <strong>Email</strong>, and the bill will blink again on their Upcoming Bills screen until resolved.
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs sm:text-sm font-extrabold text-[#17211D]">
                Reason / Dispute Comment <span className="text-[#C94B4B]">*</span>
              </label>
              <textarea
                rows={4}
                required
                value={disputeComment}
                onChange={(e) => setDisputeComment(e.target.value)}
                placeholder="e.g. Receipt image is blurry / Amount transferred was ₦30,000 instead of ₦45,000. Please upload the complete transfer receipt."
                className="w-full rounded-2xl bg-[#FAFBF9] border border-[#D8DFDC] focus:border-[#C94B4B] outline-none p-3.5 text-sm text-[#17211D]"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDisputeTargetBills(null)}
                className="min-h-11 px-4 py-2 rounded-xl border border-[#D8DFDC] font-bold text-xs sm:text-sm text-[#4A5550] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={disputeSubmitting}
                className="min-h-11 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#C94B4B] hover:bg-[#A93838] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                <span>
                  {disputeSubmitting ? 'Sending Chat & Email…' : 'Send Dispute (Chat & Email)'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: SCHEDULE / ADD NEW SERVICE CHARGE BILL                       */}
      {/* ===================================================================== */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-2xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateServiceBill}
            className="bg-white rounded-3xl border border-[#E2E7E4] shadow-2xl max-w-lg w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#16845B]">
                  Receivables Module
                </div>
                <h3 className="text-lg font-extrabold text-[#17211D]">
                  Schedule Service Charge / Utility Bill
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-xl hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-5 h-5 text-[#65716B]" />
              </button>
            </div>

            <ModalErrorAlert error={createError} onDismiss={() => setCreateError(null)} />

            <div className="space-y-1.5">
              <label className="block text-xs sm:text-sm font-bold text-[#17211D]">
                Select Tenant &amp; Apartment
              </label>
              <select
                value={newTenancyId}
                onChange={(e) => setNewTenancyId(e.target.value)}
                className="w-full min-h-11 rounded-xl bg-[#FAFBF9] border border-[#D8DFDC] px-3.5 py-2 text-sm text-[#17211D]"
              >
                {tenantGroups.map((g) => (
                  <option key={g.tenancyId} value={g.tenancyId}>
                    {g.tenantName} — {g.propertyName} ({g.unitNumber})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-bold text-[#65716B]">Quick Presets (tap one):</div>
              <div className="flex flex-wrap gap-1.5">
                {BILL_PRESETS.map((p) => (
                  <button
                    key={p.title}
                    type="button"
                    onClick={() => {
                      setNewTitle(p.title);
                      setNewCategory(p.category);
                    }}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${
                      newTitle === p.title
                        ? 'bg-[#EAF6EE] border-[#16845B] text-[#123D32]'
                        : 'bg-[#F6F7F3] border-[#E2E7E4] text-[#4A5550]'
                    }`}
                  >
                    {p.title}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs sm:text-sm font-bold text-[#17211D]">Bill Title</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full min-h-11 rounded-xl bg-[#FAFBF9] border border-[#D8DFDC] px-3.5 py-2 text-sm"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs sm:text-sm font-bold text-[#17211D]">
                  Amount (₦)
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={newAmount}
                  onChange={(e) => setNewAmount(e.target.value)}
                  className="w-full min-h-11 rounded-xl bg-[#FAFBF9] border border-[#D8DFDC] px-3.5 py-2 text-sm font-bold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs sm:text-sm font-bold text-[#17211D]">
                  Due Date
                </label>
                <input
                  type="date"
                  required
                  value={newDueDate}
                  onChange={(e) => setNewDueDate(e.target.value)}
                  className="w-full min-h-11 rounded-xl bg-[#FAFBF9] border border-[#D8DFDC] px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs sm:text-sm font-bold text-[#17211D]">
                  Billing Cycle
                </label>
                <select
                  value={newCycle}
                  onChange={(e) => setNewCycle(e.target.value)}
                  className="w-full min-h-11 rounded-xl bg-[#FAFBF9] border border-[#D8DFDC] px-3.5 py-2 text-sm"
                >
                  <option value="Monthly">Monthly</option>
                  <option value="Quarterly">Quarterly</option>
                  <option value="Biannual">Biannual</option>
                  <option value="Annual">Annual</option>
                  <option value="OneOff">One-Off Levy</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs sm:text-sm font-bold text-[#17211D]">
                  Period Label (optional)
                </label>
                <input
                  type="text"
                  value={newPeriodLabel}
                  onChange={(e) => setNewPeriodLabel(e.target.value)}
                  placeholder="e.g. Dec 2026"
                  className="w-full min-h-11 rounded-xl bg-[#FAFBF9] border border-[#D8DFDC] px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="min-h-11 px-4 py-2 rounded-xl border border-[#D8DFDC] font-bold text-xs sm:text-sm text-[#4A5550] cursor-pointer"
              >
                Cancel
              </button>
              <ActionButton
                type="submit"
                variant="primary"
                size="md"
                disabled={creatingBill}
                loadingText="Scheduling Bill…"
              >
                <FileText className="w-4 h-4 mr-1.5 inline" /> Schedule Service Bill
              </ActionButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
