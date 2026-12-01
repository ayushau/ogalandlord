import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  DollarSign,
  Edit3,
  Eye,
  Lock,
  Plus,
  Search,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { ModalErrorAlert, parseApiErrorResponse } from '@shared-ui/StatusBanner';
import { formatMaintenanceStatus } from '@shared-ui/humanise';
import { formatNaira } from '@shared-ui/tokens';
import { API_BASE, apiFetch } from '../lib/api';
import { getAccessToken } from '../lib/tokenStore';

interface LandlordMaintenanceModuleProps {
  maintenance: any[];
  ongoingTenancies: any[];
  onRefresh: () => Promise<void>;
  onBanner: (message: string) => void;
}

export const isRepairCompleted = (status?: string | null): boolean =>
  status === 'Resolved' || status === 'TenantConfirmation';

export const LandlordMaintenanceModule: React.FC<LandlordMaintenanceModuleProps> = ({
  maintenance,
  ongoingTenancies,
  onRefresh,
  onBanner,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'completed'>('all');

  // Selected Ticket for "View" Details Modal
  const [viewingTicketId, setViewingTicketId] = useState<string | null>(null);

  // Sub-Modal 1: Assign Technician
  const [assignTarget, setAssignTarget] = useState<any | null>(null);
  const [techName, setTechName] = useState('');
  const [techTrade, setTechTrade] = useState('Plumber / Technician');
  const [techPhone, setTechPhone] = useState('+234');
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  // Sub-Modal 2: Mark Repair Completed Popup (Note + Total Amount Spent)
  const [completeTarget, setCompleteTarget] = useState<any | null>(null);
  const [completionNote, setCompletionNote] = useState('');
  const [completionCost, setCompletionCost] = useState('');
  const [completeBusy, setCompleteBusy] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);

  // Sub-Modal 3: Edit Repair Cost (Only action allowed besides View once Completed!)
  const [editCostTarget, setEditCostTarget] = useState<any | null>(null);
  const [editedCost, setEditedCost] = useState('');
  const [editCostNote, setEditCostNote] = useState('');
  const [editCostBusy, setEditCostBusy] = useState(false);
  const [editCostError, setEditCostError] = useState<string | null>(null);

  // Sub-Modal 4: Landlord Initiate Repair Modal
  const [initiateOpen, setInitiateOpen] = useState(false);
  const [initTenancyId, setInitTenancyId] = useState('');
  const [initCategory, setInitCategory] = useState('Plumbing');
  const [initPriority, setInitPriority] = useState('Medium');
  const [initTitle, setInitTitle] = useState('');
  const [initDesc, setInitDesc] = useState('');
  const [initPhotos, setInitPhotos] = useState<File[]>([]);
  const [initiating, setInitiating] = useState(false);
  const [initiateError, setInitiateError] = useState<string | null>(null);

  const [markingInProgressId, setMarkingInProgressId] = useState<string | null>(null);

  // Always keep viewingTicket synced with latest `maintenance` array after actions
  const viewingTicket = useMemo(
    () => (viewingTicketId ? maintenance.find((m) => m.id === viewingTicketId) || null : null),
    [maintenance, viewingTicketId]
  );

  useEffect(() => {
    if (!initTenancyId && ongoingTenancies.length > 0) {
      setInitTenancyId(ongoingTenancies[0].id);
    }
  }, [ongoingTenancies, initTenancyId]);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return maintenance.filter((m) => {
      const done = isRepairCompleted(m.status);
      if (statusFilter === 'open' && done) return false;
      if (statusFilter === 'completed' && !done) return false;
      if (q) {
        const hay = `${m.ticketNumber} ${m.title} ${m.tenantName} ${m.propertyName} ${m.unitNumber} ${m.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [maintenance, search, statusFilter]);

  const openCount = useMemo(
    () => maintenance.filter((m) => !isRepairCompleted(m.status)).length,
    [maintenance]
  );
  const completedCount = useMemo(
    () => maintenance.filter((m) => isRepairCompleted(m.status)).length,
    [maintenance]
  );
  const totalSpend = useMemo(
    () => maintenance.reduce((sum, m) => sum + Number(m.totalRecordedCost || 0), 0),
    [maintenance]
  );

  const openAssignPopup = (ticket: any) => {
    setAssignError(null);
    setTechName(ticket.assignedContractorOrStaffName || '');
    setTechTrade(ticket.aiSuggestedTrade || 'Plumber / Technician');
    setTechPhone(ticket.assignedContractorPhone || '+234');
    setAssignTarget(ticket);
  };

  const openCompletePopup = (ticket: any) => {
    setCompleteError(null);
    setCompletionNote(ticket.resolutionNotes || 'Repair completed and tested.');
    setCompletionCost(
      ticket.totalRecordedCost && Number(ticket.totalRecordedCost) > 0
        ? String(ticket.totalRecordedCost)
        : ''
    );
    setCompleteTarget(ticket);
  };

  const openEditCostPopup = (ticket: any) => {
    setEditCostError(null);
    setEditedCost(String(Number(ticket.totalRecordedCost || 0)));
    setEditCostNote('');
    setEditCostTarget(ticket);
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget) return;
    if (!techName.trim()) {
      setAssignError('Please enter the technician or contractor name.');
      return;
    }
    setAssignError(null);
    setAssignBusy(true);
    try {
      await apiFetch(`/maintenance/${assignTarget.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          assigneeName: techName.trim(),
          tradeSpecialty: techTrade.trim() || 'Technician',
          contactPhone: techPhone.trim() || null,
        }),
      });
      const assignedTo = techName.trim();
      const ticketNo = assignTarget.ticketNumber;
      setAssignTarget(null);
      await onRefresh();
      onBanner(`Assigned ${assignedTo} to repair #${ticketNo} and notified the tenant.`);
    } catch (err: any) {
      setAssignError(err.message || 'Unable to assign technician.');
    } finally {
      setAssignBusy(false);
    }
  };

  const handleMarkInProgress = async (ticket: any) => {
    if (isRepairCompleted(ticket.status)) return;
    setMarkingInProgressId(ticket.id);
    try {
      await apiFetch(`/maintenance/${ticket.id}/in-progress`, { method: 'POST' });
      await onRefresh();
      onBanner(`Marked repair #${ticket.ticketNumber} as In Progress and notified the tenant.`);
    } catch (err: any) {
      onBanner(err.message || 'Unable to mark repair as In Progress.');
    } finally {
      setMarkingInProgressId(null);
    }
  };

  const handleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeTarget) return;
    if (!completionNote.trim()) {
      setCompleteError('Please enter a completion note describing the repair work completed.');
      return;
    }
    const parsedCost = completionCost.trim() === '' ? 0 : Number(completionCost);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      setCompleteError('Please enter a valid total amount spent (₦0 or greater).');
      return;
    }
    setCompleteError(null);
    setCompleteBusy(true);
    try {
      await apiFetch(`/maintenance/${completeTarget.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          resolutionNotes: completionNote.trim(),
          repairCost: parsedCost,
        }),
      });
      const ticketNo = completeTarget.ticketNumber;
      setCompleteTarget(null);
      await onRefresh();
      onBanner(
        `Marked repair #${ticketNo} as Completed (Total spent: ${formatNaira(parsedCost)}).`
      );
    } catch (err: any) {
      setCompleteError(err.message || 'Unable to mark repair as completed.');
    } finally {
      setCompleteBusy(false);
    }
  };

  const handleEditCostSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCostTarget) return;
    const parsedCost = Number(editedCost);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      setEditCostError('Please enter a valid total repair cost (₦0 or greater).');
      return;
    }
    setEditCostError(null);
    setEditCostBusy(true);
    try {
      await apiFetch(`/maintenance/${editCostTarget.id}/cost`, {
        method: 'PUT',
        body: JSON.stringify({
          repairCost: parsedCost,
          note: editCostNote.trim() || null,
        }),
      });
      const ticketNo = editCostTarget.ticketNumber;
      setEditCostTarget(null);
      await onRefresh();
      onBanner(`Updated total amount spent on #${ticketNo} to ${formatNaira(parsedCost)}.`);
    } catch (err: any) {
      setEditCostError(err.message || 'Unable to update repair cost.');
    } finally {
      setEditCostBusy(false);
    }
  };

  const handleInitiateRepairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInitiateError(null);
    if (!initTenancyId) {
      setInitiateError('Please select an active apartment / tenancy.');
      return;
    }
    if (!initTitle.trim() || !initDesc.trim()) {
      setInitiateError('Please enter both a repair title and description.');
      return;
    }

    setInitiating(true);
    try {
      const token = getAccessToken() || '';
      const activeOrgId = localStorage.getItem('ogl_active_org_id') || '';
      const photoObjectKeys: string[] = [];

      for (const file of initPhotos) {
        const fd = new FormData();
        fd.append('file', file);
        const resp = await fetch(
          `${API_BASE}/maintenance/upload-photo?tenancyId=${encodeURIComponent(initTenancyId)}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              ...(activeOrgId ? { 'X-Organisation-Id': activeOrgId } : {}),
            },
            body: fd,
          }
        );
        const json = await resp.json().catch(() => null);
        if (!resp.ok || (json && json.success === false)) {
          throw new Error(parseApiErrorResponse(json, resp.status, 'Unable to upload photo.'));
        }
        const d = json?.data ?? json;
        if (d?.objectKey) photoObjectKeys.push(d.objectKey);
      }

      const created = await apiFetch<any>('/maintenance', {
        method: 'POST',
        body: JSON.stringify({
          tenancyId: initTenancyId,
          category: initCategory,
          priority: initPriority,
          title: initTitle.trim(),
          description: initDesc.trim(),
          photoUrls: photoObjectKeys.length > 0 ? photoObjectKeys : undefined,
        }),
      });

      setInitiateOpen(false);
      setInitTitle('');
      setInitDesc('');
      setInitPhotos([]);
      await onRefresh();
      onBanner(
        `Created repair request #${created?.ticketNumber || 'New'} and notified your tenant!`
      );
    } catch (err: any) {
      setInitiateError(err.message || 'Unable to initiate repair request.');
    } finally {
      setInitiating(false);
    }
  };

  const renderStatusPill = (status: string) => {
    const completed = isRepairCompleted(status);
    if (completed) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#DCFCE7] text-[#166534] border border-[#86EFAC] text-xs font-extrabold whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5" /> Completed
        </span>
      );
    }
    if (status === 'InProgress') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E0F2FE] text-[#075985] border border-[#7DD3FC] text-xs font-extrabold whitespace-nowrap">
          <Wrench className="w-3.5 h-3.5" /> In Progress
        </span>
      );
    }
    if (status === 'Assigned') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D] text-xs font-extrabold whitespace-nowrap">
          <UserCheck className="w-3.5 h-3.5" /> Technician Assigned
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F6F7F3] text-[#17211D] border border-[#D8DFDC] text-xs font-extrabold whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 text-[#16845B]" /> {formatMaintenanceStatus(status)}
      </span>
    );
  };

  return (
    <div className="space-y-5 tabular-nums">
      {/* Top KPI Summary + Landlord Initiate Repair CTA */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
          <div className="text-xs font-bold text-[#65716B] uppercase tracking-wider">
            Total Repair Requests
          </div>
          <div className="text-2xl font-extrabold text-[#17211D] mt-1">{maintenance.length}</div>
          <div className="text-xs text-[#65716B] mt-0.5">Tenant &amp; Landlord initiated</div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
          <div className="text-xs font-bold text-[#92400E] uppercase tracking-wider">
            Open / In Progress
          </div>
          <div className="text-2xl font-extrabold text-[#D97706] mt-1">{openCount}</div>
          <div className="text-xs text-[#65716B] mt-0.5">Click View to assign or complete</div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
          <div className="text-xs font-bold text-[#16845B] uppercase tracking-wider">
            Completed &amp; Total Spend
          </div>
          <div className="text-2xl font-extrabold text-[#123D32] mt-1">
            {completedCount}{' '}
            <span className="text-sm font-bold text-[#16845B]">({formatNaira(totalSpend)})</span>
          </div>
          <div className="text-xs text-[#65716B] mt-0.5">Locked · Cost editable anytime</div>
        </div>

        <div className="bg-[#123D32] text-white rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-[#6EE7B7] uppercase tracking-wider">
              Landlord Work Order
            </div>
            <div className="text-xs text-emerald-100 mt-0.5">
              Schedule a repair and notify your tenant automatically
            </div>
          </div>
          <button
            type="button"
            disabled={ongoingTenancies.length === 0}
            onClick={() => {
              setInitiateError(null);
              if (ongoingTenancies.length > 0 && !initTenancyId) {
                setInitTenancyId(ongoingTenancies[0].id);
              }
              setInitiateOpen(true);
            }}
            className="min-h-10 w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-b from-[#1EA371] to-[#147A53] hover:from-[#22B57E] hover:to-[#16845B] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold shadow-sm cursor-pointer transition-all"
          >
            <Plus className="w-4 h-4" /> Initiate Repair Request
          </button>
        </div>
      </div>

      {/* Filter Pills + Search */}
      <div className="bg-white rounded-2xl border border-[#E2E7E4] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', `All Requests (${maintenance.length})`],
              ['open', `Open / Active (${openCount})`],
              ['completed', `Completed (${completedCount})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`min-h-9 px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition-colors ${
                statusFilter === key
                  ? 'bg-[#123D32] text-white'
                  : 'bg-[#F6F7F3] text-[#4A5550] hover:bg-[#EAF6EE]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#65716B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ticket #, issue, tenant, or flat…"
            className="w-full min-h-9 pl-9 pr-3 py-1.5 rounded-xl bg-[#F6F7F3] border border-[#D8DFDC] focus:border-[#16845B] outline-none text-xs text-[#17211D]"
          />
        </div>
      </div>

      {/* Repair Requests Table */}
      <div className="bg-white rounded-2xl border border-[#E2E7E4] overflow-hidden shadow-2xs">
        {filteredTickets.length === 0 ? (
          <div className="p-12 text-center text-xs sm:text-sm text-[#65716B]">
            No repair requests match your current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAFBF9] border-b border-[#E2E7E4] text-[11px] font-extrabold uppercase tracking-wider text-[#65716B]">
                  <th className="py-3.5 px-4">Ticket #</th>
                  <th className="py-3.5 px-4">Repair Request</th>
                  <th className="py-3.5 px-4">Apartment &amp; Tenant</th>
                  <th className="py-3.5 px-4">Initiated By</th>
                  <th className="py-3.5 px-4">Technician</th>
                  <th className="py-3.5 px-4 text-right">Amount Spent</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F3F1]">
                {filteredTickets.map((m) => {
                  const completed = isRepairCompleted(m.status);
                  return (
                    <tr
                      key={m.id}
                      className="hover:bg-[#FAFBF9] transition-colors align-middle"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-mono font-extrabold text-[#123D32]">
                          #{m.ticketNumber}
                        </div>
                        <div className="text-[11px] text-[#65716B]">
                          {m.createdAtUtc
                            ? new Date(m.createdAtUtc).toLocaleDateString()
                            : ''}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="font-bold text-sm text-[#17211D] truncate">
                          {m.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="text-[11px] text-[#65716B]">{m.category}</span>
                          {m.isSafetyCriticalEscalated && (
                            <span className="px-1.5 py-0.5 rounded bg-red-100 text-[#991B1B] text-[10px] font-extrabold">
                              Safety Urgent
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#17211D]">
                          {m.propertyName} ({m.unitNumber})
                        </div>
                        <div className="text-[11px] text-[#65716B]">{m.tenantName}</div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            m.initiatedBy === 'Landlord'
                              ? 'bg-[#EAF6EE] text-[#123D32]'
                              : 'bg-[#F6F7F3] text-[#4A5550]'
                          }`}
                        >
                          {m.initiatedBy === 'Landlord' ? '🏢 Landlord' : '👤 Tenant'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        {m.assignedContractorOrStaffName ? (
                          <div>
                            <div className="font-semibold text-[#17211D]">
                              {m.assignedContractorOrStaffName}
                            </div>
                            {m.assignedContractorPhone && (
                              <div className="text-[11px] text-[#65716B]">
                                {m.assignedContractorPhone}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[#8C9A93]">Unassigned</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap font-bold text-[#123D32]">
                        {completed || Number(m.totalRecordedCost || 0) > 0
                          ? formatNaira(Number(m.totalRecordedCost || 0))
                          : '—'}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {renderStatusPill(m.status)}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setViewingTicketId(m.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] hover:border-[#16845B] font-extrabold text-[#123D32] cursor-pointer transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#16845B]" /> View
                          </button>
                          {completed && (
                            <button
                              type="button"
                              onClick={() => openEditCostPopup(m)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#F6F7F3] hover:bg-[#EAF6EE] border border-[#D8DFDC] font-bold text-[#17211D] cursor-pointer transition-colors"
                              title="Edit total amount spent on repair"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-[#16845B]" /> Edit Cost
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* MODAL 1: VIEW REPAIR DETAILS & 3 ACTION BUTTONS (OR COMPLETED LOCK)   */}
      {/* ===================================================================== */}
      {viewingTicket && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#E2E7E4] shadow-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-[#F0F3F1] pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-extrabold text-[#123D32]">
                    #{viewingTicket.ticketNumber}
                  </span>
                  {renderStatusPill(viewingTicket.status)}
                  <span className="px-2 py-0.5 rounded-md bg-[#F6F7F3] border border-[#E2E7E4] text-[11px] font-bold text-[#4A5550]">
                    Initiated by {viewingTicket.initiatedBy === 'Landlord' ? 'Landlord' : 'Tenant'}
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-extrabold text-[#17211D]">
                  {viewingTicket.title}
                </h3>
                <div className="text-xs text-[#65716B]">
                  <strong>Apartment:</strong> {viewingTicket.propertyName} (
                  {viewingTicket.unitNumber}) · <strong>Tenant:</strong>{' '}
                  {viewingTicket.tenantName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingTicketId(null)}
                className="p-2 rounded-xl hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-5 h-5 text-[#65716B]" />
              </button>
            </div>

            {viewingTicket.isSafetyCriticalEscalated && (
              <div className="rounded-2xl bg-red-50 border border-red-300 p-3.5 flex items-center gap-2.5 text-xs font-bold text-[#991B1B]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{viewingTicket.aiUrgencyRationale}</span>
              </div>
            )}

            {/* Issue Description & Details Grid */}
            <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-3 text-xs sm:text-sm">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#65716B]">
                  Issue Description
                </div>
                <p className="text-[#17211D] mt-1 leading-relaxed">
                  {viewingTicket.description}
                </p>
              </div>

              <div className="grid sm:grid-cols-3 gap-3 pt-3 border-t border-[#E2E7E4] text-xs">
                <div>
                  <div className="text-[#65716B]">Category &amp; Priority</div>
                  <div className="font-bold text-[#17211D]">
                    {viewingTicket.category} · {viewingTicket.priority}
                  </div>
                </div>
                <div>
                  <div className="text-[#65716B]">Assigned Technician</div>
                  <div className="font-bold text-[#17211D]">
                    {viewingTicket.assignedContractorOrStaffName || 'Not yet assigned'}
                    {viewingTicket.assignedContractorPhone
                      ? ` (${viewingTicket.assignedContractorPhone})`
                      : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[#65716B]">Total Amount Spent</div>
                  <div className="font-extrabold text-[#123D32] text-sm">
                    {formatNaira(Number(viewingTicket.totalRecordedCost || 0))}
                  </div>
                </div>
              </div>

              {viewingTicket.resolutionNotes && (
                <div className="pt-3 border-t border-[#E2E7E4]">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#16845B]">
                    Completion Note
                  </div>
                  <p className="text-xs sm:text-sm text-[#17211D] font-medium mt-0.5">
                    {viewingTicket.resolutionNotes}
                  </p>
                </div>
              )}
            </div>

            {/* Attached Photos */}
            {viewingTicket.photos?.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#65716B]">
                  Attached Photos ({viewingTicket.photos.length})
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {viewingTicket.photos.map((ph: any) => (
                    <a
                      key={ph.id}
                      href={ph.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block w-24 h-24 rounded-xl overflow-hidden border border-[#E2E7E4] hover:ring-2 hover:ring-[#16845B]"
                    >
                      <img
                        src={ph.url}
                        alt={viewingTicket.title}
                        className="w-full h-full object-cover"
                      />
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Chronological Activity Timeline */}
            {Array.isArray(viewingTicket.updates) && viewingTicket.updates.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#65716B]">
                  Repair Progress Log
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {viewingTicket.updates.map((up: any) => (
                    <div
                      key={up.id}
                      className="rounded-xl bg-[#FAFBF9] border border-[#E2E7E4] px-3 py-2 text-xs flex items-start justify-between gap-2"
                    >
                      <span className="text-[#17211D] font-medium">{up.note}</span>
                      <span className="text-[10.5px] text-[#65716B] shrink-0">
                        {up.createdAtUtc
                          ? new Date(up.createdAtUtc).toLocaleDateString()
                          : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* STRICT ACTION FOOTER: 3 Action Buttons When Open vs Locked Edit-Cost-Only When Completed */}
            <div className="pt-4 border-t border-[#E2E7E4]">
              {isRepairCompleted(viewingTicket.status) ? (
                <div className="rounded-2xl bg-[#EAF6EE] border border-[#86EFAC] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs text-[#123D32]">
                    <Lock className="w-4 h-4 text-[#16845B] shrink-0" />
                    <span>
                      <strong>Completed &amp; Locked:</strong> No status changes can be made on a
                      completed repair. You may only view details or edit the total repair cost.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditCostPopup(viewingTicket)}
                    className="min-h-10 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#123D32] hover:bg-[#0E2F26] text-white text-xs font-extrabold cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit Cost
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <ActionButton
                      variant="outline"
                      size="sm"
                      onClick={() => openAssignPopup(viewingTicket)}
                    >
                      <UserCheck className="w-3.5 h-3.5 mr-1 inline" /> Assign Technician
                    </ActionButton>

                    <ActionButton
                      variant="forest"
                      size="sm"
                      loading={markingInProgressId === viewingTicket.id}
                      loadingText="Updating…"
                      onClick={() => handleMarkInProgress(viewingTicket)}
                    >
                      <Wrench className="w-3.5 h-3.5 mr-1 inline" /> Mark In Progress
                    </ActionButton>

                    <ActionButton
                      variant="primary"
                      size="sm"
                      onClick={() => openCompletePopup(viewingTicket)}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1 inline" /> Mark Repair Completed
                    </ActionButton>
                  </div>

                  <button
                    type="button"
                    onClick={() => setViewingTicketId(null)}
                    className="px-3.5 py-2 rounded-xl border border-[#D8DFDC] text-xs font-bold text-[#4A5550] cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* POPUP A: ASSIGN TECHNICIAN                                            */}
      {/* ===================================================================== */}
      {assignTarget && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-2xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAssignSubmit}
            className="bg-white rounded-3xl border border-[#E2E7E4] shadow-2xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#16845B]">
                  Assign Technician
                </div>
                <h3 className="text-lg font-extrabold text-[#17211D]">
                  #{assignTarget.ticketNumber} — {assignTarget.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="p-1.5 rounded-xl hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-5 h-5 text-[#65716B]" />
              </button>
            </div>

            <ModalErrorAlert error={assignError} onDismiss={() => setAssignError(null)} />

            <div className="space-y-3 text-xs sm:text-sm">
              <div className="space-y-1">
                <label className="block font-bold text-[#17211D]">Technician / Contractor Name</label>
                <input
                  required
                  value={techName}
                  onChange={(e) => setTechName(e.target.value)}
                  placeholder="e.g. Engr. Kunle Plumbing Services"
                  className="w-full min-h-11 rounded-xl border border-[#D8DFDC] px-3.5 py-2"
                />
              </div>
              <div className="space-y-1">
                <label className="block font-bold text-[#17211D]">Trade Specialty</label>
                <input
                  required
                  value={techTrade}
                  onChange={(e) => setTechTrade(e.target.value)}
                  placeholder="e.g. Plumber / Electrician"
                  className="w-full min-h-11 rounded-xl border border-[#D8DFDC] px-3.5 py-2"
                />
              </div>
              <div className="space-y-1">
                <label className="block font-bold text-[#17211D]">Contact Phone</label>
                <input
                  value={techPhone}
                  onChange={(e) => setTechPhone(e.target.value)}
                  placeholder="+2348090001111"
                  className="w-full min-h-11 rounded-xl border border-[#D8DFDC] px-3.5 py-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="min-h-10 px-4 py-2 rounded-xl border border-[#D8DFDC] text-xs font-bold text-[#4A5550] cursor-pointer"
              >
                Cancel
              </button>
              <ActionButton
                type="submit"
                variant="primary"
                size="sm"
                loading={assignBusy}
                loadingText="Assigning…"
              >
                Assign Technician
              </ActionButton>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* POPUP B: MARK REPAIR COMPLETED (COMPLETION NOTE + TOTAL AMOUNT SPENT) */}
      {/* ===================================================================== */}
      {completeTarget && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-2xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCompleteSubmit}
            className="bg-white rounded-3xl border border-[#E2E7E4] shadow-2xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#16845B]">
                  Completion Details
                </div>
                <h3 className="text-lg font-extrabold text-[#17211D]">
                  Mark Repair Completed
                </h3>
                <p className="text-xs text-[#65716B]">
                  #{completeTarget.ticketNumber} · {completeTarget.propertyName} (
                  {completeTarget.unitNumber})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompleteTarget(null)}
                className="p-1.5 rounded-xl hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-5 h-5 text-[#65716B]" />
              </button>
            </div>

            <ModalErrorAlert error={completeError} onDismiss={() => setCompleteError(null)} />

            <div className="space-y-3 text-xs sm:text-sm">
              <div className="space-y-1">
                <label className="block font-bold text-[#17211D]">
                  Completion Note <span className="text-[#C94B4B]">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={completionNote}
                  onChange={(e) => setCompletionNote(e.target.value)}
                  placeholder="Describe the repair work completed…"
                  className="w-full rounded-xl border border-[#D8DFDC] p-3"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-bold text-[#17211D]">
                  Total Amount Spent on Repair (₦) <span className="text-[#C94B4B]">*</span>
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={completionCost}
                  onChange={(e) => setCompletionCost(e.target.value)}
                  placeholder="e.g. 25000"
                  className="w-full min-h-11 rounded-xl border border-[#D8DFDC] px-3.5 py-2 font-bold"
                />
                <p className="text-[11px] text-[#65716B]">
                  Once submitted, status becomes Completed. You can still edit the repair cost later if needed.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCompleteTarget(null)}
                className="min-h-10 px-4 py-2 rounded-xl border border-[#D8DFDC] text-xs font-bold text-[#4A5550] cursor-pointer"
              >
                Cancel
              </button>
              <ActionButton
                type="submit"
                variant="primary"
                size="sm"
                loading={completeBusy}
                loadingText="Completing…"
              >
                <CheckCircle2 className="w-3.5 h-3.5 mr-1 inline" /> Submit &amp; Mark Completed
              </ActionButton>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* POPUP C: EDIT TOTAL REPAIR COST (ON COMPLETED REPAIRS)                */}
      {/* ===================================================================== */}
      {editCostTarget && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-2xs flex items-center justify-center p-4">
          <form
            onSubmit={handleEditCostSubmit}
            className="bg-white rounded-3xl border border-[#E2E7E4] shadow-2xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#16845B]">
                  Completed Repair Cost Adjustment
                </div>
                <h3 className="text-lg font-extrabold text-[#17211D]">
                  Edit Total Amount Spent
                </h3>
                <p className="text-xs text-[#65716B]">
                  #{editCostTarget.ticketNumber} — {editCostTarget.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditCostTarget(null)}
                className="p-1.5 rounded-xl hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-5 h-5 text-[#65716B]" />
              </button>
            </div>

            <ModalErrorAlert error={editCostError} onDismiss={() => setEditCostError(null)} />

            <div className="space-y-3 text-xs sm:text-sm">
              <div className="space-y-1">
                <label className="block font-bold text-[#17211D]">
                  Corrected Total Amount Spent (₦) <span className="text-[#C94B4B]">*</span>
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={editedCost}
                  onChange={(e) => setEditedCost(e.target.value)}
                  className="w-full min-h-11 rounded-xl border border-[#D8DFDC] px-3.5 py-2 font-extrabold text-base"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-bold text-[#17211D]">
                  Optional Correction Reason
                </label>
                <input
                  type="text"
                  value={editCostNote}
                  onChange={(e) => setEditCostNote(e.target.value)}
                  placeholder="e.g. Corrected typo / added spare part invoice"
                  className="w-full min-h-11 rounded-xl border border-[#D8DFDC] px-3.5 py-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditCostTarget(null)}
                className="min-h-10 px-4 py-2 rounded-xl border border-[#D8DFDC] text-xs font-bold text-[#4A5550] cursor-pointer"
              >
                Cancel
              </button>
              <ActionButton
                type="submit"
                variant="primary"
                size="sm"
                loading={editCostBusy}
                loadingText="Saving Cost…"
              >
                <DollarSign className="w-3.5 h-3.5 mr-1 inline" /> Save Updated Cost
              </ActionButton>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* POPUP D: LANDLORD INITIATE REPAIR WORK ORDER                          */}
      {/* ===================================================================== */}
      {initiateOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-2xs flex items-center justify-center p-4">
          <form
            onSubmit={handleInitiateRepairSubmit}
            className="bg-white rounded-3xl border border-[#E2E7E4] shadow-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#16845B]">
                  Landlord Initiated Repair
                </div>
                <h3 className="text-lg font-extrabold text-[#17211D]">
                  Schedule Apartment Repair &amp; Notify Tenant
                </h3>
                <p className="text-xs text-[#65716B]">
                  Your tenant will receive an instant notification and see live progress updates.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInitiateOpen(false)}
                className="p-1.5 rounded-xl hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-5 h-5 text-[#65716B]" />
              </button>
            </div>

            <ModalErrorAlert error={initiateError} onDismiss={() => setInitiateError(null)} />

            <div className="space-y-3 text-xs sm:text-sm">
              <div className="space-y-1">
                <label className="block font-bold text-[#17211D]">
                  Apartment &amp; Running Tenant
                </label>
                <select
                  value={initTenancyId}
                  onChange={(e) => setInitTenancyId(e.target.value)}
                  className="w-full min-h-11 rounded-xl border border-[#D8DFDC] px-3.5 py-2"
                >
                  {ongoingTenancies.map((t: any) => (
                    <option key={t.id} value={t.id}>
                      {t.propertyName} ({t.unitNumber}) — {t.tenantName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-bold text-[#17211D]">Category</label>
                  <select
                    value={initCategory}
                    onChange={(e) => setInitCategory(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-[#D8DFDC] px-3.5 py-2"
                  >
                    <option value="Plumbing">Plumbing &amp; Pipes</option>
                    <option value="Electrical">Electrical &amp; Wiring</option>
                    <option value="WaterSupply">Water / Borehole</option>
                    <option value="PowerGenerator">Power / Generator</option>
                    <option value="Structural">Walls, Doors &amp; Roof</option>
                    <option value="General">General Maintenance</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block font-bold text-[#17211D]">Priority</label>
                  <select
                    value={initPriority}
                    onChange={(e) => setInitPriority(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-[#D8DFDC] px-3.5 py-2"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block font-bold text-[#17211D]">Repair Title</label>
                <input
                  required
                  value={initTitle}
                  onChange={(e) => setInitTitle(e.target.value)}
                  placeholder="e.g. Scheduled Water Heater Servicing"
                  className="w-full min-h-11 rounded-xl border border-[#D8DFDC] px-3.5 py-2"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-bold text-[#17211D]">Work Description</label>
                <textarea
                  rows={3}
                  required
                  value={initDesc}
                  onChange={(e) => setInitDesc(e.target.value)}
                  placeholder="Explain the repair or preventive maintenance being carried out…"
                  className="w-full rounded-xl border border-[#D8DFDC] p-3"
                />
              </div>

              <div className="rounded-2xl bg-[#F6F7F3] border border-dashed border-[#16845B]/45 p-3.5 space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-[#123D32]">
                  <Camera className="w-4 h-4 text-[#16845B]" /> Optional Photos
                </label>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => setInitPhotos(Array.from(e.target.files || []))}
                  className="w-full text-xs cursor-pointer"
                />
                {initPhotos.length > 0 && (
                  <div className="text-[11px] font-semibold text-[#16845B]">
                    {initPhotos.length} photo(s) attached
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInitiateOpen(false)}
                className="min-h-10 px-4 py-2 rounded-xl border border-[#D8DFDC] text-xs font-bold text-[#4A5550] cursor-pointer"
              >
                Cancel
              </button>
              <ActionButton
                type="submit"
                variant="primary"
                size="sm"
                loading={initiating}
                loadingText="Creating & Notifying…"
              >
                <Plus className="w-3.5 h-3.5 mr-1 inline" /> Initiate Repair
              </ActionButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
