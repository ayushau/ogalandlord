import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, formatNaira, formatShortDate } from '../../theme/colors';
import { mobileApiFetch, resolveBackendUrl } from '../../lib/api';
import { openExternalUrlSafely } from '../../components/CommonUI';
import { usePreferences } from '../../i18n/translations';
import {
  EmptyStateCard,
  FormField,
  ImageLightboxModal,
  PickerModalField,
  PrimaryButton,
  ReadAloudButton,
  SecondaryButton,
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
  initialFilter?: 'receivables' | 'all' | 'arrears' | 'receipts' | 'expenses';
  onOpenChatWithTenant?: (tenancyId: string) => void;
}> = ({ organisationId, properties, initialFilter = 'receivables', onOpenChatWithTenant }) => {
  const { fs, t } = usePreferences();
  const [subView, setSubView] = useState<'receivables' | 'all' | 'arrears' | 'receipts' | 'expenses'>(
    initialFilter
  );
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

  return (
    <View style={{ gap: 14 }}>
      <View style={styles.headerBetween}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={[styles.heading, { fontSize: fs(17) }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            Rent &amp; Financial Records
          </Text>
          <Text style={[styles.subText, { fontSize: fs(12) }]} numberOfLines={2}>
            Off-platform rent schedules, official receipts &amp; expenses
          </Text>
        </View>
        {properties.length > 0 ? (
          <SecondaryButton
            icon="＋"
            label="Expense"
            onPress={() => {
              setExpPropId(properties[0]?.id || '');
              setExpModalOpen(true);
            }}
          />
        ) : null}
      </View>

      {/* Mandatory Direct-Settlement Notice */}
      <View style={styles.directRuleCard}>
        <Text style={{ fontSize: 18 }}>🤝</Text>
        <Text style={{ flex: 1, fontSize: fs(12), fontWeight: '700', color: '#784F00' }}>
          {t('directSettlementRule')}
        </Text>
      </View>

      {/* Filter Pills */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {[
          ['receivables', '💰 Receivables (≤ 10d)'],
          ['all', `All Rent Records (${obligations.length})`],
          ['arrears', `Outstanding (${arrearsOnly.length})`],
          ['receipts', `Receipts (${receipts.length})`],
          ['expenses', `Expenses (${expenses.length})`],
        ].map(([k, lbl]) => {
          const active = subView === k;
          return (
            <TouchableOpacity
              key={k}
              onPress={() => setSubView(k as any)}
              style={[styles.filterPill, active && styles.filterPillActive]}
            >
              <Text
                style={[
                  styles.filterPillText,
                  { fontSize: fs(12.5) },
                  active && { color: COLORS.deepGreen, fontWeight: '800' },
                ]}
              >
                {lbl}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {subView === 'receivables' ? (
        <LandlordReceivablesMobileView
          organisationId={organisationId}
          onOpenChatWithTenant={(tenancyId) => onOpenChatWithTenant?.(tenancyId)}
        />
      ) : loading ? (
        <ActivityIndicator size="large" color={COLORS.emerald} />
      ) : subView === 'all' || subView === 'arrears' ? (
        displayedObligations.length === 0 ? (
          <EmptyStateCard
            icon="✓"
            title={subView === 'arrears' ? 'Zero Unpaid Rent Arrears!' : 'No Rent Obligations Yet'}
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
                <View style={styles.headerBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>
                      {ob.tenantName}
                    </Text>
                    <Text style={[styles.subText, { fontSize: fs(12.5) }]}>
                      {ob.propertyName} — {ob.unitNumber} · {ob.title}
                    </Text>
                  </View>
                  <StatusBadge
                    label={bal > 0 ? `${formatNaira(bal)} Unpaid` : 'Settled Direct'}
                    tone={bal > 0 ? 'warning' : 'success'}
                  />
                </View>

                <View style={[styles.stripGrid, { flexWrap: 'wrap' }]}>
                  <View style={{ flex: 1, minWidth: '45%' }}>
                    <Text style={styles.microLabel} numberOfLines={1}>
                      CONTRACTED
                    </Text>
                    <Text
                      style={[styles.moneyText, { fontSize: fs(14) }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      {formatNaira(ob.totalAmount)}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: '45%' }}>
                    <Text style={styles.microLabel} numberOfLines={1}>
                      RECORDED PAID
                    </Text>
                    <Text
                      style={[styles.moneyText, { fontSize: fs(14), color: COLORS.emerald }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      {formatNaira(ob.amountPaid)}
                    </Text>
                  </View>
                  <View style={{ minWidth: '100%', marginTop: 2 }}>
                    <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: COLORS.slate }}>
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
            icon="🧾"
            title="No Official Receipts Issued Yet"
            message="Official receipts generated for verified direct tenancy records appear here."
          />
        ) : (
          receipts.map((rc) => (
            <View key={rc.id} style={styles.card}>
              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { fontSize: fs(15) }]}>
                    Receipt #{rc.receiptNumber}
                  </Text>
                  <Text style={[styles.subText, { fontSize: fs(12) }]}>
                    {formatShortDate(rc.paymentDateUtc)} · {rc.paymentMethod}
                  </Text>
                </View>
                <Text style={[styles.moneyText, { fontSize: fs(16) }]}>
                  {formatNaira(rc.amount)}
                </Text>
              </View>
              <SecondaryButton
                icon="📥"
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
          icon="🧰"
          title="No Property Expenses Logged"
          message="Record repair, diesel, or estate maintenance expenses to track net cashflow."
        />
      ) : (
        expenses.map((ex) => (
          <View key={ex.id} style={styles.card}>
            <View style={styles.headerBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { fontSize: fs(15) }]}>
                  {ex.category} — {ex.vendorName}
                </Text>
                <Text style={[styles.subText, { fontSize: fs(12.5) }]}>{ex.description}</Text>
              </View>
              <Text style={[styles.moneyText, { fontSize: fs(15.5), color: COLORS.error }]}>
                -{formatNaira(ex.amount)}
              </Text>
            </View>
          </View>
        ))
      )}

      {/* Record Expense Modal */}
      <Modal
        visible={expModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setExpModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.headerBetween}>
              <Text style={[styles.heading, { fontSize: fs(17) }]}>Log Property Expense</Text>
              <TouchableOpacity onPress={() => setExpModalOpen(false)} style={styles.closeBtn}>
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ gap: 12, paddingVertical: 8 }}>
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
              <PrimaryButton
                label="Save Expense Record"
                loading={savingExp}
                onPress={handleRecordExpense}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

/**
 * 2. LANDLORD MAINTENANCE MANAGEMENT VIEW (BR-LLD-006)
 * Supports Submitted → InProgress → TenantConfirmation / Resolved + Contractor & Repair Cost notes + Defect Lightbox
 */
export const LandlordMaintenanceView: React.FC<{
  organisationId: string | null;
  tickets: any[];
  onRefresh: () => Promise<void>;
}> = ({ organisationId, tickets, onRefresh }) => {
  const { fs } = usePreferences();
  const [assignTicket, setAssignTicket] = useState<any | null>(null);
  const [assigneeName, setAssigneeName] = useState('');
  const [tradeSpecialty, setTradeSpecialty] = useState('Plumber / Technician');
  const [contractorPhone, setContractorPhone] = useState('+234');
  const [resolveTicket, setResolveTicket] = useState<any | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [repairCost, setRepairCost] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [busy, setBusy] = useState(false);
  const [lightboxPhotos, setLightboxPhotos] = useState<Array<{ url: string; caption?: string | null }>>([]);
  const [lightboxOpen, setLightboxOpen] = useState(false);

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
      setAssignTicket(null);
      setAssigneeName('');
      await onRefresh();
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
    } finally {
      setBusy(false);
    }
  };

  const handleResolveTicket = async () => {
    if (!resolveTicket?.id || !resolutionNotes.trim()) return;
    setBusy(true);
    try {
      await mobileApiFetch(`/maintenance/${resolveTicket.id}/resolve`, {
        method: 'POST',
        organisationId,
        body: {
          resolutionNotes: resolutionNotes.trim(),
          repairCost: repairCost.trim() ? Number(repairCost) : null,
          vendorName: vendorName.trim() || resolveTicket.assignedContractorOrStaffName || null,
        },
      });
      setResolveTicket(null);
      setResolutionNotes('');
      setRepairCost('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      <Text style={[styles.heading, { fontSize: fs(19) }]}>🛠️ Maintenance Requests</Text>

      {tickets.length === 0 ? (
        <EmptyStateCard
          icon="🛠️"
          title="No Maintenance Tickets"
          message="Tenant repair reports with defect photos and safety triage will appear here."
        />
      ) : (
        tickets.map((m) => {
          const photos: any[] = Array.isArray(m.photos) ? m.photos : [];
          const isDone = m.status === 'Resolved' || m.status === 'TenantConfirmation';
          return (
            <View key={m.id} style={styles.card}>
              {m.isSafetyCriticalEscalated || m.priority === 'SafetyCritical' ? (
                <View style={styles.safetyAlert}>
                  <Text style={{ fontWeight: '900', color: '#9F2D2D', fontSize: fs(12.5) }}>
                    🚨 SAFETY-CRITICAL ESCALATION — Immediate Professional Attention Required
                  </Text>
                </View>
              ) : null}

              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.microLabel}>#{m.ticketNumber} · {m.category}</Text>
                  <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>{m.title}</Text>
                  <Text style={[styles.subText, { fontSize: fs(12.5) }]}>
                    👤 {m.tenantName} · 🏠 {m.propertyName} ({m.unitNumber})
                  </Text>
                </View>
                <StatusBadge
                  label={m.status}
                  tone={isDone ? 'success' : m.status === 'InProgress' ? 'info' : 'warning'}
                />
              </View>

              <Text style={{ fontSize: fs(13), color: COLORS.charcoal, lineHeight: 19 }}>
                {m.description}
              </Text>

              {photos.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {photos.map((ph, idx) => (
                    <TouchableOpacity
                      key={ph.id || idx}
                      onPress={() => {
                        setLightboxPhotos(photos.map((x) => ({ url: x.url, caption: x.caption })));
                        setLightboxOpen(true);
                      }}
                    >
                      <Image source={{ uri: ph.url }} style={styles.defectThumb} />
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : null}

              {m.assignedContractorOrStaffName ? (
                <Text style={{ fontSize: fs(12), fontWeight: '700', color: COLORS.deepGreen }}>
                  👷 Contractor: {m.assignedContractorOrStaffName}{' '}
                  {m.assignedContractorPhone ? `(${m.assignedContractorPhone})` : ''}
                </Text>
              ) : null}

              {m.resolutionNotes ? (
                <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                  ✓ Resolution Notes: {m.resolutionNotes}{' '}
                  {m.totalRecordedCost > 0 ? `· Cost: ${formatNaira(m.totalRecordedCost)}` : ''}
                </Text>
              ) : null}

              {!isDone ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <SecondaryButton
                    label="👷 Assign Technician"
                    onPress={() => setAssignTicket(m)}
                  />
                  {m.status !== 'InProgress' ? (
                    <SecondaryButton
                      label="▶ Mark In Progress"
                      onPress={() => handleMarkInProgress(m.id)}
                    />
                  ) : null}
                  <PrimaryButton
                    label="✓ Mark Completed"
                    onPress={() => setResolveTicket(m)}
                  />
                </View>
              ) : null}
            </View>
          );
        })
      )}

      {/* Assign Contractor Modal */}
      <Modal
        visible={Boolean(assignTicket)}
        transparent
        animationType="slide"
        onRequestClose={() => setAssignTicket(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={[styles.heading, { fontSize: fs(17), marginBottom: 10 }]}>
              👷 Assign Contractor — #{assignTicket?.ticketNumber}
            </Text>
            <View style={{ gap: 12 }}>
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
                  label="Assign"
                  loading={busy}
                  onPress={handleAssignContractor}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Resolve Ticket Modal */}
      <Modal
        visible={Boolean(resolveTicket)}
        transparent
        animationType="slide"
        onRequestClose={() => setResolveTicket(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={[styles.heading, { fontSize: fs(17), marginBottom: 10 }]}>
              ✓ Complete Repair — #{resolveTicket?.ticketNumber}
            </Text>
            <View style={{ gap: 12 }}>
              <FormField
                label="Resolution Notes (Shared with Tenant)"
                value={resolutionNotes}
                onChangeText={setResolutionNotes}
                placeholder="Replaced leaking mixer tap and tested water pressure."
                multiline
              />
              <FormField
                label="Repair Cost Notes in ₦ (Optional)"
                value={repairCost}
                onChangeText={setRepairCost}
                keyboardType="numeric"
                placeholder="e.g. 25000"
              />
              <FormField
                label="Contractor / Vendor (Optional)"
                value={vendorName}
                onChangeText={setVendorName}
                placeholder="Technician name"
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <SecondaryButton label="Cancel" onPress={() => setResolveTicket(null)} style={{ flex: 1 }} />
                <PrimaryButton
                  label="Mark Resolved"
                  loading={busy}
                  onPress={handleResolveTicket}
                  style={{ flex: 1.4 }}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      <ImageLightboxModal
        visible={lightboxOpen}
        images={lightboxPhotos}
        onClose={() => setLightboxOpen(false)}
      />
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
      <Text style={[styles.heading, { fontSize: fs(19) }]}>📢 Estate Announcements</Text>

      <View style={styles.card}>
        <Text style={styles.microLabel}>ONE-TAP COMMON ESTATE TEMPLATES</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {[
            ['⚡ Generator Servicing', 'Scheduled standby generator servicing will take place this Saturday from 10:00 AM to 1:00 PM.'],
            ['💧 Borehole Maintenance', 'Water tank washing and borehole filter maintenance will run tomorrow between 9:00 AM and 12:00 PM.'],
            ['🛡️ Security Advisory', 'Please ensure visitor gate codes are requested in advance through estate security.'],
          ].map(([tLabel, tBody]) => (
            <TouchableOpacity
              key={tLabel}
              onPress={() => applyTemplate(tLabel.replace(/^[^\s]+\s/, ''), tBody)}
              style={styles.filterPill}
            >
              <Text style={{ fontSize: fs(12), fontWeight: '700', color: COLORS.forest }}>
                {tLabel}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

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
      <Text style={[styles.heading, { fontSize: fs(19) }]}>🕒 Activity History</Text>
      <Text style={[styles.subText, { fontSize: fs(12.5), marginTop: -6 }]}>
        Plain-English record of recent actions across your organisation
      </Text>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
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
      </ScrollView>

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
    minHeight: 42,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: 'center',
  },
  filterPillActive: {
    backgroundColor: COLORS.lightMint,
    borderColor: COLORS.emerald,
  },
  filterPillText: {
    color: COLORS.slate,
    fontWeight: '700',
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 15,
    gap: 10,
  },
  cardTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  stripGrid: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 14,
    padding: 11,
    flexDirection: 'row',
    gap: 8,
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
