import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, FLAT_GLOSS, formatNaira, formatShortDate, useResponsiveLayout } from '../../theme/colors';
import {
  appendMobileFileToFormData,
  mobileApiFetch,
  mobileMultipartUpload,
  resolveBackendUrl,
} from '../../lib/api';
import * as ImagePicker from 'expo-image-picker';
import { openExternalUrlSafely } from '../../components/CommonUI';
import { usePreferences } from '../../i18n/translations';
import {
  AppIcon,
  ComplianceCalloutBanner,
  EmptyStateCard,
  FormField,
  ImageLightboxModal,
  MobileSubScreenHeader,
  PickerModalField,
  PrimaryButton,
  ReadAloudButton,
  SecondaryButton,
  SegmentedTabBar,
  StatusBadge,
} from '../../design-system/DesignSystem';
import { LandlordReceivablesMobileView } from '../shared/BillsAndReceivablesViews';

/**
 * 1. LANDLORD PAYMENTS, RECEIVABLES & OFF-PLATFORM RENT LEDGER VIEW
 * Strictly enforces Commercial Rule §10: Rent, service charges, deposits & utilities are paid directly off-platform!
 */
export const LandlordPaymentsView: React.FC<{
  organisationId: string | null;
  properties: any[];
  tenancies?: any[];
  initialFilter?: 'receivables' | 'all' | 'arrears' | 'receipts' | 'expenses';
  onOpenChatWithTenant?: (tenancyId: string) => void;
}> = ({
  organisationId,
  properties,
  tenancies = [],
  initialFilter = 'receivables',
  onOpenChatWithTenant,
}) => {
  const { fs, t } = usePreferences();
  const { isUltraNarrow } = useResponsiveLayout();
  const [subView, setSubView] = useState<'receivables' | 'all' | 'arrears' | 'receipts' | 'expenses'>(
    initialFilter
  );
  const [openAddBillSignal, setOpenAddBillSignal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [obligations, setObligations] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);

  // Record Property Expense Modal
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expPropId, setExpPropId] = useState('');
  const [expCategory, setExpCategory] = useState('Maintenance');
  const [expVendor, setExpVendor] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [savingExp, setSavingExp] = useState(false);

  useEffect(() => {
    setSubView(initialFilter);
  }, [initialFilter]);

  const loadFinanceRecords = async () => {
    if (!organisationId) return;
    setLoading(true);
    try {
      const [obList, rcList, exList] = await Promise.all([
        mobileApiFetch<any[]>('/rent-obligations', { organisationId }).catch(() => []),
        mobileApiFetch<any[]>('/receipts', { organisationId }).catch(() => []),
        mobileApiFetch<any[]>('/expenses', { organisationId }).catch(() => []),
      ]);
      setObligations(Array.isArray(obList) ? obList : []);
      setReceipts(Array.isArray(rcList) ? rcList : []);
      setExpenses(Array.isArray(exList) ? exList : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFinanceRecords();
  }, [organisationId]);

  const handleRecordExpense = async () => {
    if (!expPropId || !expVendor.trim() || !expDesc.trim() || !(Number(expAmount) > 0)) return;
    setSavingExp(true);
    try {
      await mobileApiFetch('/expenses', {
        method: 'POST',
        organisationId,
        body: {
          propertyId: expPropId,
          category: expCategory,
          vendorName: expVendor.trim(),
          description: expDesc.trim(),
          amount: Number(expAmount),
          incurredDateUtc: new Date().toISOString(),
        },
      });
      setExpModalOpen(false);
      setExpVendor('');
      setExpDesc('');
      setExpAmount('');
      await loadFinanceRecords();
    } finally {
      setSavingExp(false);
    }
  };

  const arrearsOnly = obligations.filter((o) => Number(o.balanceAmount || 0) > 0);
  const displayedObligations = subView === 'arrears' ? arrearsOnly : obligations;

  if (expModalOpen) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title="Log Property Expense"
          subtitle="Record a property maintenance or utility expense in your ledger"
          backLabel="Back to Records"
          onBack={() => setExpModalOpen(false)}
        />
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
          <PickerModalField
            label="Property"
            value={expPropId}
            options={properties.map((p) => ({ value: p.id, label: p.name }))}
            onSelect={setExpPropId}
          />
          <FormField
            label="Expense Category"
            value={expCategory}
            onChangeText={setExpCategory}
            placeholder="e.g. Plumbing Repair or Generator Diesel"
          />
          <FormField
            label="Vendor / Technician Name"
            value={expVendor}
            onChangeText={setExpVendor}
            placeholder="e.g. Musa Plumbing Services"
          />
          <FormField
            label="Amount (₦)"
            value={expAmount}
            onChangeText={setExpAmount}
            keyboardType="numeric"
          />
          <FormField
            label="Description"
            value={expDesc}
            onChangeText={setExpDesc}
            placeholder="Replaced pressure pump valve"
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SecondaryButton
              label="Cancel"
              onPress={() => setExpModalOpen(false)}
              style={{ flex: 1 }}
            />
            <PrimaryButton
              label="Save Expense"
              loading={savingExp}
              onPress={handleRecordExpense}
              style={{ flex: 1.3 }}
            />
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      {/* B. Page Heading & Primary Actions (Stacks cleanly on narrow viewports) */}
      <View style={{ gap: 10 }}>
        <View style={{ minWidth: 0 }}>
          <Text style={[styles.heading, { fontSize: fs(18) }]}>
            Rent &amp; Financial Records
          </Text>
          <Text style={[styles.subText, { fontSize: fs(12.5), marginTop: 2 }]}>
            Off-platform rent schedules, official receipts and expenses.
          </Text>
        </View>

        <View
          style={{
            flexDirection: isUltraNarrow ? 'column' : 'row',
            gap: 8,
          }}
        >
          <PrimaryButton
            icon="plus"
            label="Add Bill"
            onPress={() => {
              setSubView('receivables');
              setOpenAddBillSignal((n) => n + 1);
            }}
            style={{ flex: isUltraNarrow ? undefined : 1 }}
          />
          <SecondaryButton
            icon="file-text"
            label="Add Expense"
            onPress={() => {
              setExpPropId(properties[0]?.id || '');
              setExpModalOpen(true);
            }}
            style={{ flex: isUltraNarrow ? undefined : 1 }}
          />
        </View>
      </View>

      {/* C. Mandatory Direct-Settlement Financial Disclaimer */}
      <ComplianceCalloutBanner message={t('directSettlementRule')} icon="shield" />

      {/* D. Financial Record Navigation (Wrapping Rectangular Segmented Controls — Zero Cutoff) */}
      <SegmentedTabBar
        activeKey={subView}
        onSelect={(next) => setSubView(next)}
        items={[
          { key: 'receivables', label: 'Upcoming Receivables' },
          { key: 'all', label: 'All Rent Records', count: obligations.length },
          {
            key: 'arrears',
            label: 'Arrears',
            count: arrearsOnly.length,
            tone: arrearsOnly.length > 0 ? 'danger' : 'default',
          },
          { key: 'receipts', label: 'Receipts', count: receipts.length },
          { key: 'expenses', label: 'Expenses', count: expenses.length },
        ]}
      />

      {subView === 'receivables' ? (
        <LandlordReceivablesMobileView
          organisationId={organisationId}
          tenancies={tenancies}
          embeddedInPaymentsView
          openScheduleSignal={openAddBillSignal}
          onOpenChatWithTenant={(tenancyId) => onOpenChatWithTenant?.(tenancyId)}
        />
      ) : loading ? (
        <ActivityIndicator size="large" color={COLORS.emerald} />
      ) : subView === 'all' || subView === 'arrears' ? (
        displayedObligations.length === 0 ? (
          <EmptyStateCard
            icon="check"
            title={subView === 'arrears' ? 'No Unpaid Rent Arrears' : 'No Rent Obligations Yet'}
            message={
              subView === 'arrears'
                ? 'Every active tenancy obligation in this portfolio is currently settled.'
                : 'Rent obligations appear automatically when you create or renew a tenancy.'
            }
          />
        ) : (
          displayedObligations.map((ob) => {
            const bal = Number(ob.balanceAmount || 0);
            return (
              <View key={ob.id} style={styles.card}>
                <View style={[styles.headerBetween, { alignItems: 'flex-start', flexWrap: 'wrap' }]}>
                  <View style={{ flex: 1, minWidth: 160 }}>
                    <Text style={[styles.cardTitle, { fontSize: fs(15) }]}>
                      {ob.tenantName}
                    </Text>
                    <Text style={[styles.subText, { fontSize: fs(12) }]}>
                      {ob.propertyName} — {ob.unitNumber} · {ob.title}
                    </Text>
                  </View>
                  <StatusBadge
                    label={bal > 0 ? `${formatNaira(bal)} Unpaid` : 'Settled Direct'}
                    tone={bal > 0 ? 'warning' : 'success'}
                  />
                </View>

                <View
                  style={[
                    styles.stripGrid,
                    { flexDirection: isUltraNarrow ? 'column' : 'row', flexWrap: 'wrap' },
                  ]}
                >
                  <View style={{ flex: isUltraNarrow ? undefined : 1, minWidth: isUltraNarrow ? '100%' : '45%' }}>
                    <Text style={styles.microLabel}>CONTRACTED</Text>
                    <Text style={[styles.moneyText, { fontSize: fs(14.5) }]}>
                      {formatNaira(ob.totalAmount)}
                    </Text>
                  </View>
                  <View style={{ flex: isUltraNarrow ? undefined : 1, minWidth: isUltraNarrow ? '100%' : '45%' }}>
                    <Text style={styles.microLabel}>RECORDED PAID</Text>
                    <Text style={[styles.moneyText, { fontSize: fs(14.5), color: COLORS.emerald }]}>
                      {formatNaira(ob.amountPaid)}
                    </Text>
                  </View>
                  <View style={{ width: '100%', paddingTop: 4, borderTopWidth: 1, borderTopColor: COLORS.divider }}>
                    <Text style={{ fontSize: fs(11.5), fontWeight: '600', color: COLORS.slate }}>
                      Due Date: {formatShortDate(ob.dueDateUtc)}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })
        )
      ) : subView === 'receipts' ? (
        receipts.length === 0 ? (
          <EmptyStateCard
            icon="file-text"
            title="No Official Receipts Issued Yet"
            message="Official receipts generated for verified direct tenancy records appear here."
          />
        ) : (
          receipts.map((rc) => (
            <View key={rc.id} style={styles.card}>
              <View style={[styles.headerBetween, { flexWrap: 'wrap' }]}>
                <View style={{ flex: 1, minWidth: 150 }}>
                  <Text style={[styles.cardTitle, { fontSize: fs(14.5) }]}>
                    Receipt #{rc.receiptNumber}
                  </Text>
                  <Text style={[styles.subText, { fontSize: fs(12) }]}>
                    {formatShortDate(rc.paymentDateUtc)} · {rc.paymentMethod}
                  </Text>
                </View>
                <Text style={[styles.moneyText, { fontSize: fs(15.5) }]}>
                  {formatNaira(rc.amount)}
                </Text>
              </View>
              <SecondaryButton
                icon="download"
                label="Download Official Receipt"
                onPress={() => {
                  const u = resolveBackendUrl(`/api/v1/receipts/${rc.id}/download`);
                  if (u) openExternalUrlSafely(u);
                }}
              />
            </View>
          ))
        )
      ) : expenses.length === 0 ? (
        <EmptyStateCard
          icon="briefcase"
          title="No Property Expenses Logged"
          message="Record repair, diesel, or estate maintenance expenses to track net cashflow."
        />
      ) : (
        expenses.map((ex) => (
          <View key={ex.id} style={styles.card}>
            <View style={[styles.headerBetween, { flexWrap: 'wrap' }]}>
              <View style={{ flex: 1, minWidth: 160 }}>
                <Text style={[styles.cardTitle, { fontSize: fs(14.5) }]}>
                  {ex.category} — {ex.vendorName}
                </Text>
                <Text style={[styles.subText, { fontSize: fs(12) }]}>{ex.description}</Text>
              </View>
              <Text style={[styles.moneyText, { fontSize: fs(15), color: COLORS.error }]}>
                -{formatNaira(ex.amount)}
              </Text>
            </View>
          </View>
        ))
      )}
    </View>
  );
};

/**
 * 2. LANDLORD MAINTENANCE MANAGEMENT VIEW (BR-LLD-006)
 * Table rows with View -> Details + 3 Action Buttons (Assign Technician, Mark In Progress, Mark Repair Completed),
 * Completion popup with Note + Total Amount Spent, Completed lock (only View & Edit Cost), and Landlord Initiate Repair!
 */
export const LandlordMaintenanceView: React.FC<{
  organisationId: string | null;
  tickets: any[];
  tenancies?: any[];
  onRefresh: () => Promise<void>;
}> = ({ organisationId, tickets, tenancies = [], onRefresh }) => {
  const { fs } = usePreferences();
  const [filter, setFilter] = useState<'all' | 'open' | 'completed'>('all');
  const [viewingTicketId, setViewingTicketId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Assign Technician Modal
  const [assignTicket, setAssignTicket] = useState<any | null>(null);
  const [assigneeName, setAssigneeName] = useState('');
  const [tradeSpecialty, setTradeSpecialty] = useState('Plumber / Technician');
  const [contractorPhone, setContractorPhone] = useState('+234');

  // Completion Popup (Note + Total Amount Spent on Repair)
  const [resolveTicket, setResolveTicket] = useState<any | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [repairCost, setRepairCost] = useState('');

  // Edit Cost Popup (Only action allowed besides View when Completed!)
  const [editCostTicket, setEditCostTicket] = useState<any | null>(null);
  const [editedCost, setEditedCost] = useState('');
  const [editCostNote, setEditCostNote] = useState('');

  // Landlord Initiate Repair Modal
  const [initiateOpen, setInitiateOpen] = useState(false);
  const [initTenancyId, setInitTenancyId] = useState('');
  const [initCategory, setInitCategory] = useState('Plumbing');
  const [initPriority, setInitPriority] = useState('Medium');
  const [initTitle, setInitTitle] = useState('');
  const [initDesc, setInitDesc] = useState('');
  const [initPhotoKeys, setInitPhotoKeys] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [busy, setBusy] = useState(false);
  const [lightboxPhotos, setLightboxPhotos] = useState<Array<{ url: string; caption?: string | null }>>([]);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const isCompletedStatus = (status?: string | null) =>
    status === 'Resolved' || status === 'TenantConfirmation';

  const formatRowStatusLabel = (status?: string | null) => {
    if (isCompletedStatus(status)) return 'Completed';
    if (status === 'InProgress') return 'In Progress';
    if (status === 'Assigned') return 'Assigned';
    return 'New';
  };

  const viewingTicket = viewingTicketId
    ? tickets.find((x) => x.id === viewingTicketId) || null
    : null;

  const ongoingTenancies = tenancies.filter((t) => t.isOngoing !== false);

  useEffect(() => {
    if (!initTenancyId && ongoingTenancies.length > 0) {
      setInitTenancyId(ongoingTenancies[0].id);
    }
  }, [ongoingTenancies.length, initTenancyId]);

  const filteredTickets = tickets.filter((m) => {
    const done = isCompletedStatus(m.status);
    if (filter === 'open' && done) return false;
    if (filter === 'completed' && !done) return false;
    return true;
  });

  const handleAssignContractor = async () => {
    if (!assignTicket?.id || !assigneeName.trim()) return;
    setBusy(true);
    try {
      await mobileApiFetch(`/maintenance/${assignTicket.id}/assign`, {
        method: 'POST',
        organisationId,
        body: {
          assigneeName: assigneeName.trim(),
          tradeSpecialty: tradeSpecialty.trim() || 'Technician',
          contactPhone: contractorPhone.trim() || null,
        },
      });
      const assigned = assigneeName.trim();
      setAssignTicket(null);
      setAssigneeName('');
      await onRefresh();
      setNotice({ tone: 'ok', text: `Assigned ${assigned} and notified tenant.` });
    } catch (err: any) {
      setNotice({ tone: 'err', text: err.message || 'Unable to assign technician.' });
    } finally {
      setBusy(false);
    }
  };

  const handleMarkInProgress = async (ticketId: string) => {
    setBusy(true);
    try {
      await mobileApiFetch(`/maintenance/${ticketId}/in-progress`, {
        method: 'POST',
        organisationId,
      });
      await onRefresh();
      setNotice({ tone: 'ok', text: 'Marked In Progress and notified tenant.' });
    } catch (err: any) {
      setNotice({ tone: 'err', text: err.message || 'Unable to update repair status.' });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveTicket = async () => {
    if (!resolveTicket?.id || !resolutionNotes.trim()) return;
    const costVal = repairCost.trim() === '' ? 0 : Number(repairCost);
    if (!Number.isFinite(costVal) || costVal < 0) {
      setNotice({ tone: 'err', text: 'Please enter a valid total amount spent (₦0 or greater).' });
      return;
    }
    setBusy(true);
    try {
      await mobileApiFetch(`/maintenance/${resolveTicket.id}/resolve`, {
        method: 'POST',
        organisationId,
        body: {
          resolutionNotes: resolutionNotes.trim(),
          repairCost: costVal,
          vendorName: resolveTicket.assignedContractorOrStaffName || null,
        },
      });
      const tNo = resolveTicket.ticketNumber;
      setResolveTicket(null);
      setResolutionNotes('');
      setRepairCost('');
      await onRefresh();
      setNotice({
        tone: 'ok',
        text: `Marked #${tNo} as Completed (${formatNaira(costVal)}).`,
      });
    } catch (err: any) {
      setNotice({ tone: 'err', text: err.message || 'Unable to complete repair.' });
    } finally {
      setBusy(false);
    }
  };

  const handleEditCostSave = async () => {
    if (!editCostTicket?.id) return;
    const nextCost = Number(editedCost);
    if (!Number.isFinite(nextCost) || nextCost < 0) {
      setNotice({ tone: 'err', text: 'Please enter a valid repair cost (₦0 or greater).' });
      return;
    }
    setBusy(true);
    try {
      await mobileApiFetch(`/maintenance/${editCostTicket.id}/cost`, {
        method: 'PUT',
        organisationId,
        body: {
          repairCost: nextCost,
          note: editCostNote.trim() || null,
        },
      });
      const tNo = editCostTicket.ticketNumber;
      setEditCostTicket(null);
      setEditCostNote('');
      await onRefresh();
      setNotice({
        tone: 'ok',
        text: `Updated repair cost on #${tNo} to ${formatNaira(nextCost)}.`,
      });
    } catch (err: any) {
      setNotice({ tone: 'err', text: err.message || 'Unable to edit repair cost.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePickInitiatePhoto = async () => {
    if (!initTenancyId) return;
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.78,
      });
      if (res.canceled || !res.assets?.[0]) return;
      setUploadingPhoto(true);
      const asset = res.assets[0];
      const fd = new FormData();
      await appendMobileFileToFormData(fd, 'file', {
        uri: asset.uri,
        name: asset.fileName || `workorder-${Date.now()}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
      });
      const uploaded = await mobileMultipartUpload<any>(
        `/maintenance/upload-photo?tenancyId=${encodeURIComponent(initTenancyId)}`,
        fd,
        organisationId
      );
      if (uploaded?.objectKey) {
        setInitPhotoKeys((prev) => [...prev, uploaded.objectKey]);
      }
    } catch (err: any) {
      setNotice({ tone: 'err', text: err.message || 'Unable to upload photo.' });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleInitiateRepair = async () => {
    if (!initTenancyId || !initTitle.trim() || !initDesc.trim()) return;
    setBusy(true);
    try {
      const created = await mobileApiFetch<any>('/maintenance', {
        method: 'POST',
        organisationId,
        body: {
          tenancyId: initTenancyId,
          category: initCategory,
          priority: initPriority,
          title: initTitle.trim(),
          description: initDesc.trim(),
          photoUrls: initPhotoKeys.length > 0 ? initPhotoKeys : undefined,
        },
      });
      setInitiateOpen(false);
      setInitTitle('');
      setInitDesc('');
      setInitPhotoKeys([]);
      await onRefresh();
      setNotice({
        tone: 'ok',
        text: `Initiated repair #${created?.ticketNumber || 'New'} and notified tenant!`,
      });
    } catch (err: any) {
      setNotice({ tone: 'err', text: err.message || 'Unable to initiate repair.' });
    } finally {
      setBusy(false);
    }
  };

  if (lightboxOpen) {
    return (
      <ImageLightboxModal
        visible
        images={lightboxPhotos}
        onClose={() => setLightboxOpen(false)}
      />
    );
  }

  if (assignTicket) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title={`Assign Technician — #${assignTicket.ticketNumber}`}
          subtitle={assignTicket.title}
          backLabel="Back to Repair"
          onBack={() => setAssignTicket(null)}
        />
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
          <FormField
            label="Technician / Contractor Name"
            value={assigneeName}
            onChangeText={setAssigneeName}
            placeholder="e.g. Engr. Kunle Electricals"
          />
          <FormField
            label="Trade Specialty"
            value={tradeSpecialty}
            onChangeText={setTradeSpecialty}
            placeholder="e.g. Plumber / Electrician"
          />
          <FormField
            label="Phone Number"
            value={contractorPhone}
            onChangeText={setContractorPhone}
            keyboardType="phone-pad"
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SecondaryButton label="Cancel" onPress={() => setAssignTicket(null)} style={{ flex: 1 }} />
            <PrimaryButton
              label="Assign Technician"
              loading={busy}
              onPress={handleAssignContractor}
              style={{ flex: 1.3 }}
            />
          </View>
        </View>
      </View>
    );
  }

  if (resolveTicket) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title={`Complete Repair — #${resolveTicket.ticketNumber}`}
          subtitle="Record completion note and total amount spent on this repair"
          backLabel="Back to Repair"
          onBack={() => setResolveTicket(null)}
        />
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
          <FormField
            label="Completion Note"
            value={resolutionNotes}
            onChangeText={setResolutionNotes}
            placeholder="Describe the repair work completed…"
            multiline
          />
          <FormField
            label="Total Amount Spent on Repair (₦)"
            value={repairCost}
            onChangeText={setRepairCost}
            keyboardType="numeric"
            placeholder="e.g. 25000"
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SecondaryButton label="Cancel" onPress={() => setResolveTicket(null)} style={{ flex: 1 }} />
            <PrimaryButton
              icon="check"
              label="Submit & Complete"
              loading={busy}
              onPress={handleResolveTicket}
              style={{ flex: 1.4 }}
            />
          </View>
        </View>
      </View>
    );
  }

  if (editCostTicket) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title={`Edit Repair Cost — #${editCostTicket.ticketNumber}`}
          subtitle="Adjust the total amount spent on this completed repair"
          backLabel="Back to Repair"
          onBack={() => setEditCostTicket(null)}
        />
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
          <FormField
            label="Corrected Total Amount Spent (₦)"
            value={editedCost}
            onChangeText={setEditedCost}
            keyboardType="numeric"
            placeholder="e.g. 25000"
          />
          <FormField
            label="Correction Note (Optional)"
            value={editCostNote}
            onChangeText={setEditCostNote}
            placeholder="e.g. Adjusted invoice total"
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SecondaryButton label="Cancel" onPress={() => setEditCostTicket(null)} style={{ flex: 1 }} />
            <PrimaryButton
              label="Save Cost"
              loading={busy}
              onPress={handleEditCostSave}
              style={{ flex: 1.3 }}
            />
          </View>
        </View>
      </View>
    );
  }

  if (initiateOpen) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title="Initiate Apartment Repair"
          subtitle="Create a repair work order and automatically notify the tenant"
          backLabel="Back to Repairs"
          onBack={() => setInitiateOpen(false)}
        />
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
          <PickerModalField
            label="Apartment & Tenant"
            value={initTenancyId}
            options={ongoingTenancies.map((t: any) => ({
              value: t.id,
              label: `${t.propertyName} (${t.unitNumber}) — ${t.tenantName}`,
            }))}
            onSelect={setInitTenancyId}
          />
          <PickerModalField
            label="Category"
            value={initCategory}
            options={[
              { value: 'Plumbing', label: 'Plumbing & Pipes' },
              { value: 'Electrical', label: 'Electrical & Wiring' },
              { value: 'WaterSupply', label: 'Water / Borehole' },
              { value: 'PowerGenerator', label: 'Power / Generator' },
              { value: 'Structural', label: 'Walls, Doors & Roof' },
              { value: 'General', label: 'General Maintenance' },
            ]}
            onSelect={setInitCategory}
          />
          <FormField
            label="Repair Title"
            value={initTitle}
            onChangeText={setInitTitle}
            placeholder="e.g. Water Heater Servicing"
          />
          <FormField
            label="Description"
            value={initDesc}
            onChangeText={setInitDesc}
            placeholder="Describe the repair scheduled for the apartment…"
            multiline
          />
          <SecondaryButton
            icon="image"
            label={
              uploadingPhoto
                ? 'Uploading Photo…'
                : initPhotoKeys.length > 0
                ? `Add Photo (${initPhotoKeys.length} attached)`
                : 'Attach Optional Photo'
            }
            disabled={uploadingPhoto}
            onPress={handlePickInitiatePhoto}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SecondaryButton label="Cancel" onPress={() => setInitiateOpen(false)} style={{ flex: 1 }} />
            <PrimaryButton
              icon="plus"
              label="Initiate & Notify"
              loading={busy}
              disabled={!initTitle.trim() || !initDesc.trim()}
              onPress={handleInitiateRepair}
              style={{ flex: 1.4 }}
            />
          </View>
        </View>
      </View>
    );
  }

  if (viewingTicket) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title={`#${viewingTicket.ticketNumber} — ${viewingTicket.title}`}
          subtitle={`Initiated by ${viewingTicket.initiatedBy === 'Landlord' ? 'Landlord' : 'Tenant'}`}
          backLabel="Back to Repairs"
          onBack={() => setViewingTicketId(null)}
        />
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <StatusBadge
              label={formatRowStatusLabel(viewingTicket.status)}
              tone={
                isCompletedStatus(viewingTicket.status)
                  ? 'success'
                  : viewingTicket.status === 'InProgress'
                  ? 'info'
                  : 'warning'
              }
            />
            <StatusBadge
              label={`${viewingTicket.category || 'General'} · ${viewingTicket.priority || 'Medium'}`}
              tone="neutral"
            />
          </View>

          <View style={styles.detailBox}>
            <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: COLORS.forest }}>
              {viewingTicket.propertyName} ({viewingTicket.unitNumber}) · {viewingTicket.tenantName}
            </Text>
            <Text style={{ fontSize: fs(13), color: COLORS.charcoal, lineHeight: 19 }}>
              {viewingTicket.description}
            </Text>
            <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: COLORS.deepGreen }}>
              Technician: {viewingTicket.assignedContractorOrStaffName || 'Not yet assigned'}
              {viewingTicket.assignedContractorPhone
                ? ` (${viewingTicket.assignedContractorPhone})`
                : ''}
            </Text>
            <Text style={{ fontSize: fs(13), fontWeight: '900', color: COLORS.forest }}>
              Total Amount Spent: {formatNaira(Number(viewingTicket.totalRecordedCost || 0))}
            </Text>
            {viewingTicket.resolutionNotes ? (
              <Text style={{ fontSize: fs(12.5), color: COLORS.charcoal }}>
                Completion Note: {viewingTicket.resolutionNotes}
              </Text>
            ) : null}
          </View>

          {Array.isArray(viewingTicket.photos) && viewingTicket.photos.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {viewingTicket.photos.map((ph: any, idx: number) => (
                <TouchableOpacity
                  key={ph.id || idx}
                  onPress={() => {
                    setLightboxPhotos(
                      viewingTicket.photos.map((x: any) => ({ url: x.url, caption: x.caption }))
                    );
                    setLightboxOpen(true);
                  }}
                >
                  <Image source={{ uri: ph.url }} style={styles.defectThumb} />
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}

          {isCompletedStatus(viewingTicket.status) ? (
            <View style={styles.completedLockBox}>
              <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: COLORS.deepGreen }}>
                Completed &amp; Locked — No status actions can be taken. You may only view details or edit the total repair cost.
              </Text>
              <PrimaryButton
                icon="edit-2"
                label="Edit Repair Cost"
                onPress={() => {
                  setEditedCost(String(Number(viewingTicket.totalRecordedCost || 0)));
                  setEditCostNote('');
                  setEditCostTicket(viewingTicket);
                }}
              />
            </View>
          ) : (
            <View style={{ gap: 9 }}>
              <SecondaryButton
                icon="user-check"
                label="Assign Technician"
                onPress={() => {
                  setAssigneeName(viewingTicket.assignedContractorOrStaffName || '');
                  setTradeSpecialty(viewingTicket.aiSuggestedTrade || 'Plumber / Technician');
                  setContractorPhone(viewingTicket.assignedContractorPhone || '+234');
                  setAssignTicket(viewingTicket);
                }}
              />
              <SecondaryButton
                icon="play"
                label="Mark In Progress"
                disabled={busy}
                onPress={() => handleMarkInProgress(viewingTicket.id)}
              />
              <PrimaryButton
                icon="check"
                label="Mark Repair Completed"
                onPress={() => {
                  setResolutionNotes(
                    viewingTicket.resolutionNotes || 'Repair completed and tested.'
                  );
                  setRepairCost(
                    Number(viewingTicket.totalRecordedCost || 0) > 0
                      ? String(viewingTicket.totalRecordedCost)
                      : ''
                  );
                  setResolveTicket(viewingTicket);
                }}
              />
            </View>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={[styles.headerBetween, { flexWrap: 'wrap' }]}>
        <View style={{ flex: 1, minWidth: 180 }}>
          <Text style={[styles.heading, { fontSize: fs(17.5) }]}>
            Repair Requests
          </Text>
          <Text style={[styles.subText, { fontSize: fs(12) }]}>
            Select View on any row to manage progress or edit repair cost.
          </Text>
        </View>
        {ongoingTenancies.length > 0 ? (
          <PrimaryButton
            icon="plus"
            label="Initiate Repair"
            onPress={() => {
              if (!initTenancyId && ongoingTenancies[0]) {
                setInitTenancyId(ongoingTenancies[0].id);
              }
              setInitiateOpen(true);
            }}
          />
        ) : null}
      </View>

      {notice ? (
        <View
          style={[
            styles.directRuleCard,
            {
              backgroundColor: notice.tone === 'ok' ? COLORS.softMint : COLORS.errorBg,
              borderColor: notice.tone === 'ok' ? COLORS.emerald : COLORS.error,
            },
          ]}
        >
          <Text
            style={{
              flex: 1,
              fontSize: fs(12.5),
              fontWeight: '700',
              color: notice.tone === 'ok' ? COLORS.deepGreen : COLORS.error,
            }}
          >
            {notice.text}
          </Text>
          <TouchableOpacity onPress={() => setNotice(null)}>
            <AppIcon name="x" size={16} color={COLORS.charcoal} />
          </TouchableOpacity>
        </View>
      ) : null}

      <SegmentedTabBar
        variant="chips"
        activeKey={filter}
        onSelect={(next) => setFilter(next)}
        items={[
          { key: 'all', label: 'All', count: tickets.length },
          {
            key: 'open',
            label: 'Open',
            count: tickets.filter((x) => !isCompletedStatus(x.status)).length,
          },
          {
            key: 'completed',
            label: 'Completed',
            count: tickets.filter((x) => isCompletedStatus(x.status)).length,
          },
        ]}
      />

      {filteredTickets.length === 0 ? (
        <EmptyStateCard
          icon="🛠️"
          title="No Repair Requests"
          message="Tenant repair reports and Landlord-initiated work orders appear as rows here."
        />
      ) : (
        <View style={styles.repairTableWrap}>
          {/* Table Header Row */}
          <View style={styles.repairTableHeader}>
            <Text style={[styles.repairTh, { flex: 1.5 }]}>REPAIR / APARTMENT</Text>
            <Text style={[styles.repairTh, { flex: 0.95 }]}>STATUS</Text>
            <Text style={[styles.repairTh, { width: 74, textAlign: 'right' }]}>ACTION</Text>
          </View>

          {filteredTickets.map((m, idx) => {
            const isDone = isCompletedStatus(m.status);
            return (
              <View
                key={m.id}
                style={[
                  styles.repairTableRow,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: '#EEF2EF' },
                ]}
              >
                <View style={{ flex: 1.5, minWidth: 0, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    <Text
                      style={{ fontSize: fs(11), fontWeight: '900', color: COLORS.forest }}
                      numberOfLines={1}
                    >
                      #{m.ticketNumber}
                    </Text>
                    <Text
                      style={{ fontSize: fs(10), fontWeight: '800', color: COLORS.slate }}
                      numberOfLines={1}
                    >
                      {m.initiatedBy === 'Landlord' ? '· 🏢 Landlord' : '· 👤 Tenant'}
                    </Text>
                  </View>
                  <Text
                    style={{ fontSize: fs(13.5), fontWeight: '800', color: COLORS.charcoal }}
                    numberOfLines={1}
                  >
                    {m.title}
                  </Text>
                  <Text style={{ fontSize: fs(11.5), color: COLORS.slate }} numberOfLines={1}>
                    {m.propertyName} ({m.unitNumber}) · {m.tenantName}
                  </Text>
                  {isDone || Number(m.totalRecordedCost || 0) > 0 ? (
                    <Text
                      style={{ fontSize: fs(11.5), fontWeight: '900', color: COLORS.deepGreen }}
                      numberOfLines={1}
                    >
                      Spent: {formatNaira(Number(m.totalRecordedCost || 0))}
                    </Text>
                  ) : null}
                </View>

                <View style={{ flex: 0.95, justifyContent: 'center', paddingHorizontal: 4 }}>
                  <StatusBadge
                    label={formatRowStatusLabel(m.status)}
                    tone={isDone ? 'success' : m.status === 'InProgress' ? 'info' : 'warning'}
                  />
                </View>

                <View style={{ width: 74, alignItems: 'flex-end', justifyContent: 'center' }}>
                  <SecondaryButton
                    label="View"
                    onPress={() => setViewingTicketId(m.id)}
                    style={{ minHeight: 38, paddingHorizontal: 11, paddingVertical: 6 }}
                  />
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};

/**
 * 3. LANDLORD ESTATE ANNOUNCEMENTS VIEW (BR-LLD-008)
 */
export const LandlordAnnouncementsView: React.FC<{
  organisationId: string | null;
  properties: any[];
}> = ({ organisationId, properties }) => {
  const { fs } = usePreferences();
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [scope, setScope] = useState<'all' | 'property'>('all');
  const [targetPropId, setTargetPropId] = useState('');
  const [isUrgent, setIsUrgent] = useState(false);
  const [posting, setPosting] = useState(false);

  const loadAnnouncements = async () => {
    if (!organisationId) return;
    const list = await mobileApiFetch<any[]>('/announcements', { organisationId }).catch(() => []);
    setAnnouncements(Array.isArray(list) ? list : []);
  };

  useEffect(() => {
    loadAnnouncements();
  }, [organisationId]);

  const applyTemplate = (tplTitle: string, tplBody: string) => {
    setTitle(tplTitle);
    setBody(tplBody);
  };

  const handlePublish = async () => {
    if (!title.trim() || !body.trim()) return;
    setPosting(true);
    try {
      await mobileApiFetch('/announcements', {
        method: 'POST',
        organisationId,
        body: {
          title: title.trim(),
          body: body.trim(),
          targetType: scope === 'property' && targetPropId ? 'SelectedProperties' : 'AllTenants',
          targetIds: scope === 'property' && targetPropId ? [targetPropId] : null,
          isUrgent,
        },
      });
      setTitle('');
      setBody('');
      setIsUrgent(false);
      await loadAnnouncements();
    } finally {
      setPosting(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      <Text style={[styles.heading, { fontSize: fs(18) }]}>Estate Announcements</Text>

      <View style={styles.card}>
        <Text style={styles.microLabel}>COMMON ESTATE TEMPLATES</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {[
            ['Generator Servicing', 'Scheduled standby generator servicing will take place this Saturday from 10:00 AM to 1:00 PM.'],
            ['Borehole Maintenance', 'Water tank washing and borehole filter maintenance will run tomorrow between 9:00 AM and 12:00 PM.'],
            ['Security Advisory', 'Please ensure visitor gate codes are requested in advance through estate security.'],
          ].map(([tLabel, tBody]) => (
            <TouchableOpacity
              key={tLabel}
              onPress={() => applyTemplate(tLabel, tBody)}
              style={styles.filterPill}
            >
              <Text style={{ fontSize: fs(12), fontWeight: '600', color: COLORS.forest }}>
                {tLabel}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <PickerModalField
          label="Who Should Receive This Notice?"
          value={scope}
          options={[
            { value: 'all', label: 'All Tenants in Portfolio' },
            { value: 'property', label: 'Tenants in a Specific Property' },
          ]}
          onSelect={(v) => {
            setScope(v as any);
            if (v === 'property' && !targetPropId && properties[0]?.id) {
              setTargetPropId(properties[0].id);
            }
          }}
        />

        {scope === 'property' && properties.length > 0 ? (
          <PickerModalField
            label="Select Property"
            value={targetPropId}
            options={properties.map((p) => ({ value: p.id, label: p.name }))}
            onSelect={setTargetPropId}
          />
        ) : null}

        <FormField
          label="Announcement Title"
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. Generator Servicing Notice"
        />
        <FormField
          label="Message"
          value={body}
          onChangeText={setBody}
          placeholder="Write a clear, short message for your tenants…"
          multiline
        />

        <View style={styles.headerBetween}>
          <Text style={{ fontSize: fs(13), fontWeight: '700', color: COLORS.charcoal }}>
            🚨 Mark as Urgent Notice
          </Text>
          <Switch
            value={isUrgent}
            onValueChange={setIsUrgent}
            trackColor={{ false: '#CBD5D0', true: COLORS.error }}
          />
        </View>

        <PrimaryButton
          icon="📢"
          label="Publish Announcement"
          loading={posting}
          disabled={!title.trim() || !body.trim()}
          onPress={handlePublish}
        />
      </View>

      <Text style={[styles.heading, { fontSize: fs(16) }]}>Published History</Text>
      {announcements.map((a) => (
        <View key={a.id} style={styles.card}>
          <View style={styles.headerBetween}>
            <Text style={[styles.cardTitle, { fontSize: fs(15), flex: 1 }]}>{a.title}</Text>
            <ReadAloudButton speechText={`${a.title}. ${a.body}`} />
          </View>
          <Text style={{ fontSize: fs(13), color: COLORS.charcoal }}>{a.body}</Text>
          <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
            Published {formatShortDate(a.publishAtUtc || a.createdAtUtc)}
          </Text>
        </View>
      ))}
    </View>
  );
};

/**
 * 4. HUMAN-READABLE ACTIVITY TRAIL VIEW (BR-LLD-010)
 * Plain everyday English — zero raw UUIDs, internal codes, or technical logs!
 */
export const LandlordActivityTrailView: React.FC<{
  organisationId: string | null;
}> = ({ organisationId }) => {
  const { fs } = usePreferences();
  const [items, setItems] = useState<any[]>([]);
  const [modules, setModules] = useState<string[]>([]);
  const [selectedModule, setSelectedModule] = useState('');
  const [loading, setLoading] = useState(false);

  const loadTrail = async (modFilter = selectedModule) => {
    if (!organisationId) return;
    setLoading(true);
    try {
      const qs = modFilter ? `?page=1&pageSize=35&module=${encodeURIComponent(modFilter)}` : '?page=1&pageSize=35';
      const data = await mobileApiFetch<any>(`/landlord/activity-trail${qs}`, {
        organisationId,
      });
      setItems(Array.isArray(data?.items) ? data.items : []);
      if (Array.isArray(data?.availableModules)) setModules(data.availableModules);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrail('');
  }, [organisationId]);

  return (
    <View style={{ gap: 12 }}>
      <Text style={[styles.heading, { fontSize: fs(18) }]}>Activity History</Text>
      <Text style={[styles.subText, { fontSize: fs(12.5), marginTop: -6 }]}>
        Plain-English record of recent actions across your organisation
      </Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <TouchableOpacity
          onPress={() => {
            setSelectedModule('');
            loadTrail('');
          }}
          style={[styles.filterPill, selectedModule === '' && styles.filterPillActive]}
        >
          <Text style={[styles.filterPillText, { fontSize: fs(12) }]}>All Activity</Text>
        </TouchableOpacity>
        {modules.map((m) => (
          <TouchableOpacity
            key={m}
            onPress={() => {
              setSelectedModule(m);
              loadTrail(m);
            }}
            style={[styles.filterPill, selectedModule === m && styles.filterPillActive]}
          >
            <Text style={[styles.filterPillText, { fontSize: fs(12) }]}>{m}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={COLORS.emerald} />
      ) : items.length === 0 ? (
        <EmptyStateCard
          icon="🕒"
          title="No Activity Recorded Yet"
          message="Portfolio updates such as adding apartments, uploading agreements, and completing repairs appear here."
        />
      ) : (
        items.map((it) => (
          <View key={it.id} style={styles.card}>
            <View style={styles.headerBetween}>
              <StatusBadge label={it.module || it.category || 'Portfolio'} tone="info" icon="•" />
              <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                {formatShortDate(it.createdAtUtc)}
              </Text>
            </View>
            <Text style={{ fontSize: fs(14), fontWeight: '700', color: COLORS.charcoal }}>
              {it.summary}
            </Text>
            {it.actorName ? (
              <Text style={{ fontSize: fs(12), color: COLORS.slate }}>By {it.actorName}</Text>
            ) : null}
          </View>
        ))
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  headerBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heading: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  subText: {
    color: COLORS.slate,
    marginTop: 2,
  },
  directRuleCard: {
    backgroundColor: COLORS.warningBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.mutedGold,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  filterPill: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    justifyContent: 'center',
    ...FLAT_GLOSS.pill,
  },
  filterPillActive: {
    ...FLAT_GLOSS.pillActive,
  },
  filterPillText: {
    color: COLORS.slate,
    fontWeight: '800',
  },
  repairTableWrap: {
    ...FLAT_GLOSS.card,
    overflow: 'hidden',
  },
  repairTableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF7F3',
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#D6E4DC',
  },
  repairTh: {
    fontSize: 10,
    fontWeight: '900',
    color: COLORS.forest,
    letterSpacing: 0.4,
  },
  repairTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 12,
    gap: 8,
    backgroundColor: COLORS.white,
  },
  detailBox: {
    padding: 13,
    gap: 7,
    ...FLAT_GLOSS.subCard,
  },
  completedLockBox: {
    backgroundColor: '#ECFDF5',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#6EE7B7',
    padding: 13,
    gap: 10,
    elevation: 0,
    shadowOpacity: 0,
  },
  card: {
    padding: 15,
    gap: 10,
    ...FLAT_GLOSS.card,
  },
  cardTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  stripGrid: {
    padding: 11,
    flexDirection: 'row',
    gap: 8,
    ...FLAT_GLOSS.subCard,
  },
  microLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.slate,
    letterSpacing: 0.3,
  },
  moneyText: {
    fontWeight: '900',
    color: COLORS.forest,
    marginTop: 2,
  },
  safetyAlert: {
    backgroundColor: COLORS.errorBg,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1.5,
    borderColor: COLORS.error,
  },
  defectThumb: {
    width: 84,
    height: 84,
    borderRadius: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 61, 50, 0.54)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
  },
  closeBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: COLORS.warmIvory,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
