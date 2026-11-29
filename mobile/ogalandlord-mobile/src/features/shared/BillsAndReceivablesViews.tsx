import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { COLORS, formatNaira, formatShortDate } from '../../theme/colors';
import {
  appendMobileFileToFormData,
  mobileApiFetch,
  mobileMultipartUpload,
  resolveBackendUrl,
} from '../../lib/api';
import { openExternalUrlSafely } from '../../components/CommonUI';
import { usePreferences } from '../../i18n/translations';
import {
  EmptyStateCard,
  PrimaryButton,
  ReadAloudButton,
  SecondaryButton,
  StatusBadge,
} from '../../design-system/DesignSystem';

export interface MobileBillDto {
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
  status: string;
  receiptFileName?: string | null;
  receiptContentType?: string | null;
  receiptUrl?: string | null;
  tenantPaymentNote?: string | null;
  markedPaidByTenantAtUtc?: string | null;
  confirmedAtUtc?: string | null;
  confirmationNote?: string | null;
  paidInitiatedByLandlord?: boolean;
  disputeComment?: string | null;
}

export interface MobileTenantUpcomingBillsData {
  hasRunningTenancy: boolean;
  upcomingWindowDays: number;
  shouldBlink: boolean;
  actionRequiredCount: number;
  actionRequiredTotalAmount: number;
  pendingConfirmationCount?: number;
  upcomingBills: MobileBillDto[];
  paidHistory: MobileBillDto[];
}

export interface MobileLandlordTenantReceivableGroup {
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
  actionableBills: MobileBillDto[];
  allTenantBills: MobileBillDto[];
}

export interface MobileLandlordReceivablesData {
  upcomingWindowDays: number;
  totalReceivableNext10DaysOrOverdue: number;
  overdueCount: number;
  overdueAmount: number;
  dueWithin10DaysCount: number;
  pendingConfirmationCount: number;
  pendingConfirmationAmount: number;
  tenantGroups: MobileLandlordTenantReceivableGroup[];
}

/**
 * Reusable Animated Blinking Pulse Container (60fps native driver opacity pulse)
 */
const BlinkingPulseContainer: React.FC<{
  active: boolean;
  style?: any;
  children: React.ReactNode;
}> = ({ active, style, children }) => {
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!active) {
      pulseAnim.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 0.56,
          duration: 540,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 540,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [active, pulseAnim]);

  return <Animated.View style={[style, { opacity: pulseAnim }]}>{children}</Animated.View>;
};

/**
 * Compact Blinking Banner for Tenant Home Dashboard (Strictly shown when shouldBlink === true)
 */
export const BlinkingUpcomingBillsBanner: React.FC<{
  data: MobileTenantUpcomingBillsData | null;
  onPressOpen: () => void;
}> = ({ data, onPressOpen }) => {
  const { fs } = usePreferences();
  if (!data?.hasRunningTenancy || !data?.shouldBlink || !(data?.upcomingBills?.length > 0)) {
    return null;
  }

  const hasOverdueOrDisputed = (data.upcomingBills || []).some(
    (b) => b.isOverdue || b.status === 'Disputed'
  );

  return (
    <BlinkingPulseContainer active={true}>
      <TouchableOpacity
        accessible
        accessibilityRole="button"
        accessibilityLabel={`Upcoming bills alert: ${data.actionRequiredCount} service bills due within 10 days. Tap to mark as paid.`}
        onPress={onPressOpen}
        activeOpacity={0.88}
        style={[
          styles.homeBlinkBanner,
          hasOverdueOrDisputed ? styles.homeBlinkRed : styles.homeBlinkAmber,
        ]}
      >
        <View style={styles.rowBetween}>
          <View style={styles.liveDotRow}>
            <View
              style={[
                styles.liveDot,
                { backgroundColor: hasOverdueOrDisputed ? COLORS.error : '#D97706' },
              ]}
            />
            <Text
              style={[
                styles.blinkTagText,
                {
                  fontSize: fs(10.5),
                  color: hasOverdueOrDisputed ? COLORS.error : '#92400E',
                },
              ]}
              numberOfLines={1}
            >
              ACTION NEEDED · BLINKING UNTIL PAID
            </Text>
          </View>
          <Text style={{ fontSize: fs(12.5), fontWeight: '900', color: COLORS.forest }}>
            Open ›
          </Text>
        </View>

        <Text
          style={{ fontSize: fs(15), fontWeight: '900', color: COLORS.charcoal }}
          numberOfLines={2}
        >
          🔔 {data.actionRequiredCount} Upcoming Bill{data.actionRequiredCount === 1 ? '' : 's'} (
          {formatNaira(data.actionRequiredTotalAmount)})
        </Text>
        <Text style={{ fontSize: fs(12), color: COLORS.slate, lineHeight: fs(17) }}>
          Service charge due within 10 days. Tap here to select paid bill(s), upload your receipt &amp; mark as paid.
        </Text>
      </TouchableOpacity>
    </BlinkingPulseContainer>
  );
};

// ============================================================================
// 1. TENANT MOBILE: UPCOMING BILLS VIEW (RUNNING TENANCY ONLY)
// ============================================================================

export const TenantUpcomingBillsMobileView: React.FC<{
  activeTenancyId?: string | null;
  initialData?: MobileTenantUpcomingBillsData | null;
  onDataUpdated?: (next: MobileTenantUpcomingBillsData) => void;
  onOpenLandlordChat: () => void;
}> = ({ activeTenancyId, initialData, onDataUpdated, onOpenLandlordChat }) => {
  const { fs } = usePreferences();
  const [data, setData] = useState<MobileTenantUpcomingBillsData | null>(initialData || null);
  const [loading, setLoading] = useState(!initialData);
  const [tab, setTab] = useState<'upcoming' | 'history'>('upcoming');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [uploadedReceipt, setUploadedReceipt] = useState<{
    storageFileId: string;
    objectKey: string;
    fileName: string;
    contentType: string;
    previewUrl?: string;
  } | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [paymentNote, setPaymentNote] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const loadBills = async () => {
    setLoading(true);
    try {
      const qs = activeTenancyId ? `?tenancyId=${encodeURIComponent(activeTenancyId)}` : '';
      const res = await mobileApiFetch<MobileTenantUpcomingBillsData>(
        `/tenant-portal/upcoming-bills${qs}`
      );
      setData(res);
      onDataUpdated?.(res);
    } catch (err: any) {
      setFeedback({
        tone: 'err',
        text: err.message || 'Unable to load upcoming service bills right now.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBills();
  }, [activeTenancyId]);

  const upcomingBills = useMemo(
    () => (data?.upcomingBills || []).filter((b) => b.isWithin10Days || b.isOverdue),
    [data?.upcomingBills]
  );
  const paidHistory = data?.paidHistory || [];

  if (!loading && upcomingBills.length === 0 && !feedback) {
    return null;
  }

  const selectableBills = useMemo(
    () => upcomingBills.filter((b) => b.status === 'Unpaid' || b.status === 'Disputed'),
    [upcomingBills]
  );

  useEffect(() => {
    const valid = new Set(selectableBills.map((b) => b.id));
    setSelectedIds((prev) => prev.filter((id) => valid.has(id)));
  }, [selectableBills]);

  const selectedBills = useMemo(
    () => selectableBills.filter((b) => selectedIds.includes(b.id)),
    [selectableBills, selectedIds]
  );

  const selectedTotal = useMemo(
    () => selectedBills.reduce((s, b) => s + Number(b.amount || 0), 0),
    [selectedBills]
  );

  const toggleSelect = (id: string) => {
    setFeedback(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const uploadReceiptAsset = async (asset: {
    uri: string;
    name: string;
    mimeType: string;
  }) => {
    setFeedback(null);
    setUploadingReceipt(true);
    try {
      const fd = new FormData();
      await appendMobileFileToFormData(fd, 'file', asset);
      const qs = activeTenancyId ? `?tenancyId=${encodeURIComponent(activeTenancyId)}` : '';
      const res = await mobileMultipartUpload<any>(
        `/tenant-portal/upcoming-bills/upload-receipt${qs}`,
        fd
      );
      setUploadedReceipt({
        storageFileId: res.storageFileId,
        objectKey: res.objectKey,
        fileName: res.fileName || asset.name,
        contentType: res.contentType || asset.mimeType,
        previewUrl: res.previewUrl,
      });
    } catch (err: any) {
      setFeedback({
        tone: 'err',
        text: err.message || 'Could not upload receipt. Please try again.',
      });
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handlePickPhotoReceipt = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const a = res.assets[0];
      await uploadReceiptAsset({
        uri: a.uri,
        name: a.fileName || `bill-receipt-${Date.now()}.jpg`,
        mimeType: a.mimeType || 'image/jpeg',
      });
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err.message || 'Unable to pick photo receipt.' });
    }
  };

  const handlePickDocumentReceipt = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const a = res.assets[0];
      await uploadReceiptAsset({
        uri: a.uri,
        name: a.name || `bill-receipt-${Date.now()}.pdf`,
        mimeType: a.mimeType || 'application/pdf',
      });
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err.message || 'Unable to pick receipt document.' });
    }
  };

  const handleMarkAsPaid = async () => {
    setFeedback(null);
    if (selectedBills.length === 0) {
      setFeedback({
        tone: 'err',
        text: 'Step 1: Please tap the checkbox on at least one bill you have paid.',
      });
      return;
    }
    if (!uploadedReceipt?.objectKey) {
      setFeedback({
        tone: 'err',
        text: 'Step 2: Please upload your payment receipt photo or PDF first.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await mobileApiFetch('/tenant-portal/upcoming-bills/mark-paid', {
        method: 'POST',
        body: {
          billIds: selectedBills.map((b) => b.id),
          receiptStoredFileId: uploadedReceipt.storageFileId,
          receiptObjectKey: uploadedReceipt.objectKey,
          receiptFileName: uploadedReceipt.fileName,
          receiptContentType: uploadedReceipt.contentType,
          paymentNote: paymentNote.trim() || null,
        },
      });

      const count = selectedBills.length;
      const total = selectedTotal;
      setSelectedIds([]);
      setUploadedReceipt(null);
      setPaymentNote('');
      await loadBills();
      setFeedback({
        tone: 'ok',
        text: `Marked ${count} bill(s) (${formatNaira(
          total
        )}) as paid! Blinking has stopped and your landlord has been notified via email and app.`,
      });
    } catch (err: any) {
      setFeedback({
        tone: 'err',
        text: err.message || 'Unable to mark selected bill(s) as paid.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenReceipt = async (bill: MobileBillDto) => {
    try {
      if (bill.receiptUrl) {
        const full = resolveBackendUrl(bill.receiptUrl) || bill.receiptUrl;
        await openExternalUrlSafely(full);
        return;
      }
      const res = await mobileApiFetch<any>(`/tenancy-bills/${bill.id}/receipt-url`);
      if (res?.url) {
        await openExternalUrlSafely(resolveBackendUrl(res.url) || res.url);
      }
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err.message || 'Unable to open receipt.' });
    }
  };

  return (
    <View style={{ gap: 14 }}>
      {/* Header + Read Aloud for Senior Accessibility */}
      <View style={styles.rowBetween}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={[styles.screenTitle, { fontSize: fs(17.5) }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            Upcoming Service Bills
          </Text>
          <Text style={{ fontSize: fs(12), color: COLORS.slate }} numberOfLines={2}>
            Service charges due in ≤ 10 days blink until marked as paid
          </Text>
        </View>
        <ReadAloudButton
          speechText={
            data?.shouldBlink
              ? `You have ${data.actionRequiredCount} service bills totalling ${formatNaira(
                  data.actionRequiredTotalAmount
                )} due within 10 days. Tick the bills you paid, attach your receipt, and tap Mark as Paid.`
              : 'You have no unpaid service bills due in the next 10 days.'
          }
        />
      </View>

      {/* Styled Feedback Banner */}
      {feedback ? (
        <View
          style={[
            styles.noticeBanner,
            feedback.tone === 'ok' ? styles.noticeOk : styles.noticeErr,
          ]}
        >
          <Text
            style={{
              flex: 1,
              fontSize: fs(12.5),
              fontWeight: '700',
              color: feedback.tone === 'ok' ? COLORS.deepGreen : COLORS.error,
            }}
          >
            {feedback.text}
          </Text>
          <TouchableOpacity onPress={() => setFeedback(null)} style={{ padding: 4 }}>
            <Text style={{ fontWeight: '900', color: COLORS.charcoal }}>✕</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Simple 3-Step Strip */}
      <View style={styles.stepStrip}>
        {[
          ['1', 'Tick Bill'],
          ['2', 'Upload Receipt'],
          ['3', 'Mark Paid'],
        ].map(([num, lbl]) => (
          <View key={num} style={styles.stepChip}>
            <View style={styles.stepCircle}>
              <Text style={styles.stepCircleText}>{num}</Text>
            </View>
            <Text
              style={{ fontSize: fs(11.5), fontWeight: '800', color: COLORS.charcoal, flexShrink: 1 }}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {lbl}
            </Text>
          </View>
        ))}
      </View>

      {/* Segmented Switcher */}
      <View style={styles.segmentWrap}>
        <TouchableOpacity
          onPress={() => setTab('upcoming')}
          style={[styles.segmentBtn, tab === 'upcoming' && styles.segmentBtnActive]}
        >
          <Text
            style={[
              styles.segmentText,
              { fontSize: fs(12.5) },
              tab === 'upcoming' && styles.segmentTextActive,
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            Upcoming ({upcomingBills.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab('history')}
          style={[styles.segmentBtn, tab === 'history' && styles.segmentBtnActive]}
        >
          <Text
            style={[
              styles.segmentText,
              { fontSize: fs(12.5) },
              tab === 'history' && styles.segmentTextActive,
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            Confirmed Paid ({paidHistory.length})
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={COLORS.emerald} style={{ marginVertical: 18 }} />
      ) : tab === 'upcoming' ? (
        <>
          {selectableBills.length > 1 ? (
            <TouchableOpacity
              onPress={() =>
                setSelectedIds(
                  selectedIds.length === selectableBills.length
                    ? []
                    : selectableBills.map((b) => b.id)
                )
              }
              style={styles.selectAllBtn}
            >
              <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: COLORS.forest }}>
                {selectedIds.length === selectableBills.length
                  ? 'Clear All Selections'
                  : `✓ Select All Unpaid Bills (${selectableBills.length})`}
              </Text>
            </TouchableOpacity>
          ) : null}

          {upcomingBills.length === 0 ? null : (
            upcomingBills.map((bill) => {
              const isSelectable = bill.status === 'Unpaid' || bill.status === 'Disputed';
              const isSelected = selectedIds.includes(bill.id);
              const isDisputed = bill.status === 'Disputed';
              const isPending = bill.status === 'PendingConfirmation';

              return (
                <BlinkingPulseContainer
                  key={bill.id}
                  active={Boolean(bill.isBlinking && !isSelected)}
                >
                  <TouchableOpacity
                    disabled={!isSelectable}
                    onPress={() => toggleSelect(bill.id)}
                    activeOpacity={0.86}
                    style={[
                      styles.billCard,
                      isSelected && styles.billCardSelected,
                      !isSelected && (isDisputed || bill.isOverdue) && styles.billCardOverdue,
                      !isSelected &&
                        !isDisputed &&
                        !bill.isOverdue &&
                        bill.isBlinking &&
                        styles.billCardDueSoon,
                    ]}
                  >
                    <View style={styles.rowBetweenStart}>
                      {/* Big 32dp Checkbox */}
                      {isSelectable ? (
                        <View
                          style={[
                            styles.checkbox,
                            isSelected && styles.checkboxChecked,
                          ]}
                        >
                          {isSelected ? (
                            <Text style={{ color: COLORS.white, fontWeight: '900', fontSize: 16 }}>
                              ✓
                            </Text>
                          ) : null}
                        </View>
                      ) : (
                        <View style={[styles.checkbox, { backgroundColor: COLORS.softMint, borderColor: COLORS.emerald }]}>
                          <Text style={{ fontSize: 14 }}>⏳</Text>
                        </View>
                      )}

                      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          {isDisputed ? (
                            <StatusBadge label="❗ Disputed — Check Comment" tone="danger" />
                          ) : isPending ? (
                            <StatusBadge label="⏳ Receipt Sent — Awaiting Review" tone="info" />
                          ) : bill.isOverdue ? (
                            <StatusBadge
                              label={`⚠ Overdue (${bill.daysOverdue}d)`}
                              tone="danger"
                            />
                          ) : (
                            <StatusBadge
                              label={
                                bill.daysUntilDue <= 0
                                  ? '⏰ Due Today'
                                  : `⏰ Due in ${bill.daysUntilDue}d`
                              }
                              tone="warning"
                            />
                          )}
                        </View>

                        <Text
                          style={{ fontSize: fs(15), fontWeight: '900', color: COLORS.charcoal }}
                        >
                          {bill.title}
                        </Text>

                        <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                          {bill.propertyName} ({bill.unitNumber}) · Due{' '}
                          {formatShortDate(bill.dueDateUtc)}
                        </Text>
                      </View>

                      <View style={{ alignItems: 'flex-end', minWidth: 82 }}>
                        <Text
                          style={{ fontSize: fs(15.5), fontWeight: '900', color: COLORS.forest }}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {formatNaira(bill.amount)}
                        </Text>
                        {isSelectable ? (
                          <Text
                            style={{ fontSize: fs(11), fontWeight: '800', color: COLORS.emerald }}
                            numberOfLines={1}
                          >
                            {isSelected ? 'Selected' : 'Tap to tick'}
                          </Text>
                        ) : null}
                      </View>
                    </View>

                    {/* Dispute Comment Box with Open Chat Button */}
                    {isDisputed && bill.disputeComment ? (
                      <View style={styles.disputeBox}>
                        <Text style={{ fontSize: fs(12), fontWeight: '900', color: COLORS.error }}>
                          Landlord Dispute Comment:
                        </Text>
                        <Text style={{ fontSize: fs(12.5), color: COLORS.charcoal }}>
                          “{bill.disputeComment}”
                        </Text>
                        <SecondaryButton
                          icon="💬"
                          label="Open Landlord Chat"
                          onPress={onOpenLandlordChat}
                        />
                      </View>
                    ) : null}

                    {isPending && bill.receiptFileName ? (
                      <View style={styles.pendingFooter}>
                        <Text
                          style={{ flex: 1, fontSize: fs(11.5), color: COLORS.slate }}
                          numberOfLines={1}
                        >
                          Receipt: {bill.receiptFileName}
                        </Text>
                        <TouchableOpacity
                          onPress={() => handleOpenReceipt(bill)}
                          style={styles.miniActionPill}
                        >
                          <Text style={{ fontSize: fs(11.5), fontWeight: '800', color: COLORS.forest }}>
                            View Receipt
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </TouchableOpacity>
                </BlinkingPulseContainer>
              );
            })
          )}

          {/* Step 2 & 3 Submission Card */}
          {selectableBills.length > 0 ? (
            <View style={styles.submitCard}>
              <Text style={{ fontSize: fs(15.5), fontWeight: '900', color: COLORS.forest }}>
                Upload Receipt &amp; Mark Paid
              </Text>

              <View style={styles.summaryRowBox}>
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: fs(12.5), fontWeight: '700', color: COLORS.slate }}>
                    Selected Bills ({selectedBills.length}):
                  </Text>
                  <Text
                    style={{ fontSize: fs(16.5), fontWeight: '900', color: COLORS.emerald }}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {formatNaira(selectedTotal)}
                  </Text>
                </View>
              </View>

              {uploadedReceipt ? (
                <View style={styles.attachedReceiptCard}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: fs(11), fontWeight: '900', color: COLORS.emerald }}>
                      ✓ RECEIPT ATTACHED
                    </Text>
                    <Text
                      style={{ fontSize: fs(13), fontWeight: '800', color: COLORS.charcoal }}
                      numberOfLines={1}
                    >
                      {uploadedReceipt.fileName}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setUploadedReceipt(null)}
                    style={styles.removeReceiptBtn}
                  >
                    <Text style={{ color: COLORS.error, fontWeight: '900' }}>Remove</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <SecondaryButton
                    icon="📷"
                    label={uploadingReceipt ? 'Uploading…' : 'Photo Receipt'}
                    disabled={uploadingReceipt}
                    onPress={handlePickPhotoReceipt}
                    style={{ flex: 1 }}
                  />
                  <SecondaryButton
                    icon="📄"
                    label={uploadingReceipt ? 'Uploading…' : 'PDF Receipt'}
                    disabled={uploadingReceipt}
                    onPress={handlePickDocumentReceipt}
                    style={{ flex: 1 }}
                  />
                </View>
              )}

              <TextInput
                value={paymentNote}
                onChangeText={setPaymentNote}
                placeholder="Optional bank transfer note / reference"
                placeholderTextColor={COLORS.slate}
                style={[styles.textInput, { fontSize: fs(13) }]}
              />

              <PrimaryButton
                icon="✓"
                label={
                  selectedBills.length > 0
                    ? `Mark ${selectedBills.length} Paid (${formatNaira(selectedTotal)})`
                    : 'Tick Paid Bill(s) Above First'
                }
                loading={submitting}
                disabled={selectedBills.length === 0 || uploadingReceipt}
                onPress={handleMarkAsPaid}
              />
            </View>
          ) : null}
        </>
      ) : paidHistory.length === 0 ? (
        <EmptyStateCard
          icon="🧾"
          title="No Confirmed Service Bills Yet"
          message="Confirmed service charge payments appear here once approved by your landlord."
        />
      ) : (
        paidHistory.map((bill) => (
          <View key={bill.id} style={styles.billCard}>
            <View style={styles.rowBetween}>
              <StatusBadge
                label={bill.paidInitiatedByLandlord ? '✓ Paid (By Landlord)' : '✓ Confirmed Paid'}
                tone="success"
              />
              <Text
                style={{ fontSize: fs(15), fontWeight: '900', color: COLORS.forest }}
                numberOfLines={1}
              >
                {formatNaira(bill.amount)}
              </Text>
            </View>
            <Text style={{ fontSize: fs(14.5), fontWeight: '800', color: COLORS.charcoal }}>
              {bill.title}
            </Text>
            <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
              {bill.propertyName} ({bill.unitNumber}) · Confirmed{' '}
              {formatShortDate(bill.confirmedAtUtc || bill.dueDateUtc)}
            </Text>
            {bill.receiptFileName ? (
              <TouchableOpacity
                onPress={() => handleOpenReceipt(bill)}
                style={[styles.miniActionPill, { alignSelf: 'flex-start', marginTop: 4 }]}
              >
                <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.forest }}>
                  📄 View Receipt
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ))
      )}
    </View>
  );
};

// ============================================================================
// 2. LANDLORD MOBILE: RECEIVABLES MODULE (GROUPED PER TENANT)
// ============================================================================

const MOBILE_BILL_PRESETS = [
  { title: 'Estate Security & Gate Levy', category: 'Security' },
  { title: 'Generator & Diesel Contribution', category: 'PowerDiesel' },
  { title: 'Waste Management (LAWMA)', category: 'WasteDisposal' },
  { title: 'Water Treatment Charge', category: 'Water' },
];

export const LandlordReceivablesMobileView: React.FC<{
  organisationId: string | null;
  onOpenChatWithTenant: (tenancyId: string) => void;
}> = ({ organisationId, onOpenChatWithTenant }) => {
  const { fs } = usePreferences();
  const [data, setData] = useState<MobileLandlordReceivablesData | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'actionable' | 'overdue' | 'pending' | 'all'>('actionable');
  const [search, setSearch] = useState('');
  const [showAllByTenancy, setShowAllByTenancy] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Confirm / Initiate Paid Modal
  const [confirmTarget, setConfirmTarget] = useState<MobileBillDto | null>(null);
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Dispute Modal
  const [disputeTarget, setDisputeTarget] = useState<MobileBillDto | null>(null);
  const [disputeComment, setDisputeComment] = useState('');
  const [disputeBusy, setDisputeBusy] = useState(false);

  // Schedule Bill Modal
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [schedTenancyId, setSchedTenancyId] = useState('');
  const [schedTitle, setSchedTitle] = useState('Estate Security & Gate Levy');
  const [schedCategory, setSchedCategory] = useState('Security');
  const [schedAmount, setSchedAmount] = useState('45000');
  const [schedCycle, setSchedCycle] = useState('Monthly');
  const [schedDueDate, setSchedDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return d.toISOString().split('T')[0];
  });
  const [schedBusy, setSchedBusy] = useState(false);

  const loadReceivables = async () => {
    if (!organisationId) return;
    setLoading(true);
    try {
      const res = await mobileApiFetch<MobileLandlordReceivablesData>('/landlord/receivables', {
        organisationId,
      });
      setData(res);
    } catch (err: any) {
      setFeedback({
        tone: 'err',
        text: err.message || 'Unable to load tenant receivables right now.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReceivables();
  }, [organisationId]);

  const groups = data?.tenantGroups || [];

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter((g) => {
      if (q) {
        const hay = `${g.tenantName} ${g.propertyName} ${g.unitNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filter === 'overdue') return g.overdueCount > 0;
      if (filter === 'pending') return g.pendingConfirmationCount > 0;
      if (filter === 'actionable') {
        return g.actionableBills.length > 0 || Boolean(showAllByTenancy[g.tenancyId]);
      }
      return true;
    });
  }, [groups, search, filter, showAllByTenancy]);

  const handleConfirmOrInitiatePaid = async () => {
    if (!confirmTarget) return;
    setConfirmBusy(true);
    try {
      await mobileApiFetch('/landlord/receivables/confirm-paid', {
        method: 'POST',
        organisationId,
        body: {
          billIds: [confirmTarget.id],
          confirmationNote: confirmNote.trim() || null,
        },
      });
      const title = confirmTarget.title;
      setConfirmTarget(null);
      setConfirmNote('');
      await loadReceivables();
      setFeedback({
        tone: 'ok',
        text: `Marked "${title}" as Paid and notified the tenant.`,
      });
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err.message || 'Could not confirm payment.' });
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleSendDispute = async () => {
    if (!disputeTarget || !disputeComment.trim()) return;
    setDisputeBusy(true);
    try {
      await mobileApiFetch('/landlord/receivables/dispute', {
        method: 'POST',
        organisationId,
        body: {
          billIds: [disputeTarget.id],
          comment: disputeComment.trim(),
        },
      });
      const tName = disputeTarget.tenantName;
      setDisputeTarget(null);
      setDisputeComment('');
      await loadReceivables();
      setFeedback({
        tone: 'ok',
        text: `Dispute comment sent to ${tName} via Direct Chat and Email.`,
      });
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err.message || 'Unable to send dispute comment.' });
    } finally {
      setDisputeBusy(false);
    }
  };

  const handleCreateServiceBill = async () => {
    const amt = Number(schedAmount);
    if (!schedTenancyId || !schedTitle.trim() || !(amt > 0)) return;
    setSchedBusy(true);
    try {
      await mobileApiFetch('/landlord/receivables/bills', {
        method: 'POST',
        organisationId,
        body: {
          tenancyId: schedTenancyId,
          title: schedTitle.trim(),
          category: schedCategory,
          amount: amt,
          billingCycle: schedCycle,
          dueDateUtc: new Date(`${schedDueDate}T12:00:00Z`).toISOString(),
        },
      });
      setScheduleOpen(false);
      await loadReceivables();
      setFeedback({
        tone: 'ok',
        text: `Scheduled "${schedTitle.trim()}" (${formatNaira(amt)}) for tenant.`,
      });
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err.message || 'Unable to schedule service bill.' });
    } finally {
      setSchedBusy(false);
    }
  };

  const handleViewReceipt = async (bill: MobileBillDto) => {
    try {
      if (bill.receiptUrl) {
        await openExternalUrlSafely(resolveBackendUrl(bill.receiptUrl) || bill.receiptUrl);
        return;
      }
      const res = await mobileApiFetch<any>(`/tenancy-bills/${bill.id}/receipt-url`, {
        organisationId,
      });
      if (res?.url) {
        await openExternalUrlSafely(resolveBackendUrl(res.url) || res.url);
      }
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err.message || 'Unable to open receipt.' });
    }
  };

  return (
    <View style={{ gap: 14 }}>
      {/* Header Row */}
      <View style={styles.rowBetween}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={[styles.screenTitle, { fontSize: fs(17.5) }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            Receivables (≤ 10 Days)
          </Text>
          <Text style={{ fontSize: fs(12), color: COLORS.slate }} numberOfLines={2}>
            Service bills grouped per tenant · Confirm receipts or mark Paid
          </Text>
        </View>
        {groups.length > 0 ? (
          <SecondaryButton
            icon="＋"
            label="Add Bill"
            onPress={() => {
              setSchedTenancyId(groups[0]?.tenancyId || '');
              setScheduleOpen(true);
            }}
          />
        ) : null}
      </View>

      {feedback ? (
        <View
          style={[
            styles.noticeBanner,
            feedback.tone === 'ok' ? styles.noticeOk : styles.noticeErr,
          ]}
        >
          <Text
            style={{
              flex: 1,
              fontSize: fs(12.5),
              fontWeight: '700',
              color: feedback.tone === 'ok' ? COLORS.deepGreen : COLORS.error,
            }}
          >
            {feedback.text}
          </Text>
          <TouchableOpacity onPress={() => setFeedback(null)} style={{ padding: 4 }}>
            <Text style={{ fontWeight: '900', color: COLORS.charcoal }}>✕</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* 2x2 Summary KPI Grid */}
      <View style={styles.kpiGrid2x2}>
        <View style={styles.kpiBox}>
          <Text style={styles.kpiMicroLabel} numberOfLines={1}>
            DUE ≤ 10D &amp; OVERDUE
          </Text>
          <Text
            style={[styles.kpiBigVal, { fontSize: fs(16), color: COLORS.forest }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatNaira(data?.totalReceivableNext10DaysOrOverdue ?? 0)}
          </Text>
        </View>

        <View
          style={[
            styles.kpiBox,
            (data?.overdueCount ?? 0) > 0 && {
              backgroundColor: '#FFF5F5',
              borderColor: '#FECACA',
            },
          ]}
        >
          <Text style={[styles.kpiMicroLabel, { color: COLORS.error }]} numberOfLines={1}>
            OVERDUE BILLS
          </Text>
          <Text
            style={[styles.kpiBigVal, { fontSize: fs(16), color: COLORS.error }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {data?.overdueCount ?? 0} ({formatNaira(data?.overdueAmount ?? 0)})
          </Text>
        </View>

        <View
          style={[
            styles.kpiBox,
            (data?.pendingConfirmationCount ?? 0) > 0 && {
              backgroundColor: COLORS.softMint,
              borderColor: COLORS.emerald,
            },
          ]}
        >
          <Text style={[styles.kpiMicroLabel, { color: COLORS.deepGreen }]} numberOfLines={1}>
            RECEIPTS TO CONFIRM
          </Text>
          <Text
            style={[styles.kpiBigVal, { fontSize: fs(16), color: COLORS.deepGreen }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {data?.pendingConfirmationCount ?? 0} Pending
          </Text>
        </View>

        <View style={styles.kpiBox}>
          <Text style={styles.kpiMicroLabel} numberOfLines={1}>
            DUE IN 10 DAYS
          </Text>
          <Text
            style={[styles.kpiBigVal, { fontSize: fs(16), color: COLORS.charcoal }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {data?.dueWithin10DaysCount ?? 0} Upcoming
          </Text>
        </View>
      </View>

      {/* Filter Pills */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {[
          ['actionable', 'Due ≤ 10d & Review'],
          ['overdue', `Overdue (${data?.overdueCount ?? 0})`],
          ['pending', `To Confirm (${data?.pendingConfirmationCount ?? 0})`],
          ['all', `All Tenants (${groups.length})`],
        ].map(([k, lbl]) => {
          const active = filter === k;
          return (
            <TouchableOpacity
              key={k}
              onPress={() => setFilter(k as any)}
              style={[styles.filterPill, active && styles.filterPillActive]}
            >
              <Text
                style={[
                  styles.filterPillText,
                  { fontSize: fs(12) },
                  active && { color: COLORS.white, fontWeight: '900' },
                ]}
                numberOfLines={1}
              >
                {lbl}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search tenant name or apartment…"
        placeholderTextColor={COLORS.slate}
        style={[styles.textInput, { fontSize: fs(13) }]}
      />

      {loading ? (
        <ActivityIndicator size="large" color={COLORS.emerald} style={{ marginVertical: 16 }} />
      ) : filteredGroups.length === 0 ? (
        <EmptyStateCard
          icon="✓"
          title="No Tenant Bills in This Filter"
          message='Tap "All Tenants" above to view every running tenant’s complete bill history or schedule a new bill.'
        />
      ) : (
        filteredGroups.map((group) => {
          const showAll = Boolean(showAllByTenancy[group.tenancyId]);
          const bills = showAll ? group.allTenantBills : group.actionableBills;

          return (
            <View
              key={group.tenancyId}
              style={[
                styles.tenantGroupCard,
                group.overdueCount > 0 && { borderColor: '#FCA5A5', borderWidth: 2 },
                group.overdueCount === 0 &&
                  group.pendingConfirmationCount > 0 && {
                    borderColor: COLORS.emerald,
                    borderWidth: 2,
                  },
              ]}
            >
              {/* Tenant Group Header */}
              <View style={styles.tenantGroupHeader}>
                <View style={styles.rowBetweenStart}>
                  <View style={styles.avatarCircle}>
                    <Text style={styles.avatarText}>
                      {(group.tenantName || 'T')
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((w) => w[0]?.toUpperCase() || '')
                        .join('')}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={{ fontSize: fs(15.5), fontWeight: '900', color: COLORS.charcoal }}
                      numberOfLines={1}
                    >
                      {group.tenantName}
                    </Text>
                    <Text
                      style={{ fontSize: fs(12), fontWeight: '700', color: COLORS.deepGreen }}
                      numberOfLines={1}
                    >
                      {group.propertyName} — {group.unitNumber}
                    </Text>
                    <Text style={{ fontSize: fs(11.5), color: COLORS.slate }} numberOfLines={1}>
                      Due ≤ 10d / Overdue: {formatNaira(group.dueIn10DaysOrOverdueTotal)}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {group.overdueCount > 0 ? (
                    <StatusBadge label={`⚠ ${group.overdueCount} Overdue`} tone="danger" />
                  ) : null}
                  {group.pendingConfirmationCount > 0 ? (
                    <StatusBadge
                      label={`📄 ${group.pendingConfirmationCount} Receipt(s)`}
                      tone="success"
                    />
                  ) : null}

                  <TouchableOpacity
                    onPress={() =>
                      setShowAllByTenancy((prev) => ({
                        ...prev,
                        [group.tenancyId]: !prev[group.tenancyId],
                      }))
                    }
                    style={styles.miniActionPill}
                  >
                    <Text style={{ fontSize: fs(11.5), fontWeight: '800', color: COLORS.forest }}>
                      {showAll
                        ? `Showing All (${group.totalBillsCount})`
                        : `View All Bills (${group.totalBillsCount})`}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => onOpenChatWithTenant(group.tenancyId)}
                    style={styles.miniActionPill}
                  >
                    <Text style={{ fontSize: fs(11.5), fontWeight: '800', color: COLORS.forest }}>
                      💬 Chat
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Bills inside Tenant Group */}
              <View style={{ padding: 12, gap: 10 }}>
                {bills.length === 0 ? (
                  <Text style={{ fontSize: fs(12.5), color: COLORS.slate, textAlign: 'center' }}>
                    No bills due in ≤ 10 days for {group.tenantName}. Tap “View All Bills” to inspect paid or future bills.
                  </Text>
                ) : (
                  bills.map((bill) => {
                    const isPaid = bill.status === 'Paid';
                    const isPending = bill.status === 'PendingConfirmation';
                    const isDisputed = bill.status === 'Disputed';

                    return (
                      <View
                        key={bill.id}
                        style={[
                          styles.innerBillItem,
                          isPending && { backgroundColor: '#F2FBF6', borderColor: COLORS.emerald },
                          bill.isOverdue && !isPaid && { backgroundColor: '#FFF8F8', borderColor: '#FCA5A5' },
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <View style={{ flex: 1, minWidth: 0, paddingRight: 6 }}>
                            {isPaid ? (
                              <StatusBadge
                                label={
                                  bill.paidInitiatedByLandlord
                                    ? '✓ Paid (By Landlord)'
                                    : '✓ Confirmed Paid'
                                }
                                tone="success"
                              />
                            ) : isPending ? (
                              <StatusBadge label="📄 Receipt Uploaded — Review" tone="info" />
                            ) : isDisputed ? (
                              <StatusBadge label="❗ Disputed" tone="danger" />
                            ) : bill.isOverdue ? (
                              <StatusBadge
                                label={`⚠ OVERDUE (${bill.daysOverdue}d late)`}
                                tone="danger"
                              />
                            ) : (
                              <StatusBadge
                                label={
                                  bill.daysUntilDue <= 0
                                    ? '⏰ Due Today'
                                    : `⏰ Due in ${bill.daysUntilDue}d`
                                }
                                tone="warning"
                              />
                            )}
                          </View>

                          <Text
                            style={{ fontSize: fs(15.5), fontWeight: '900', color: COLORS.forest }}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                          >
                            {formatNaira(bill.amount)}
                          </Text>
                        </View>

                        <Text style={{ fontSize: fs(14), fontWeight: '900', color: COLORS.charcoal }}>
                          {bill.title}
                        </Text>
                        <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                          Due {formatShortDate(bill.dueDateUtc)} · {bill.billingCycle}
                          {bill.tenantPaymentNote ? ` · Note: "${bill.tenantPaymentNote}"` : ''}
                        </Text>

                        {bill.disputeComment ? (
                          <Text style={{ fontSize: fs(12), color: COLORS.error, fontWeight: '700' }}>
                            Dispute sent: “{bill.disputeComment}”
                          </Text>
                        ) : null}

                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                          {bill.receiptFileName ? (
                            <TouchableOpacity
                              onPress={() => handleViewReceipt(bill)}
                              style={styles.actionChipOutline}
                            >
                              <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.forest }}>
                                📄 Receipt
                              </Text>
                            </TouchableOpacity>
                          ) : null}

                          {!isPaid ? (
                            <>
                              <TouchableOpacity
                                onPress={() => {
                                  setConfirmNote('');
                                  setConfirmTarget(bill);
                                }}
                                style={styles.actionChipPrimary}
                              >
                                <Text style={{ fontSize: fs(12), fontWeight: '900', color: COLORS.white }}>
                                  {isPending ? '✓ Confirm Paid' : '✓ Mark as Paid'}
                                </Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                onPress={() => {
                                  setDisputeComment(bill.disputeComment || '');
                                  setDisputeTarget(bill);
                                }}
                                style={styles.actionChipDanger}
                              >
                                <Text style={{ fontSize: fs(12), fontWeight: '900', color: COLORS.error }}>
                                  ⚠ Dispute
                                </Text>
                              </TouchableOpacity>
                            </>
                          ) : null}
                        </View>
                      </View>
                    );
                  })
                )}
              </View>
            </View>
          );
        })
      )}

      {/* MODAL 1: CONFIRM OR MARK AS PAID */}
      <Modal
        visible={Boolean(confirmTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setConfirmTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={{ fontSize: fs(16.5), fontWeight: '900', color: COLORS.forest }}>
              {confirmTarget?.status === 'PendingConfirmation'
                ? 'Confirm Tenant Payment'
                : 'Mark Bill as Paid'}
            </Text>
            <Text style={{ fontSize: fs(13), color: COLORS.charcoal }}>
              {confirmTarget?.tenantName} ({confirmTarget?.unitNumber}) —{' '}
              {confirmTarget?.title} ({formatNaira(confirmTarget?.amount || 0)})
            </Text>
            <TextInput
              value={confirmNote}
              onChangeText={setConfirmNote}
              placeholder="Optional confirmation note for tenant"
              placeholderTextColor={COLORS.slate}
              style={[styles.textInput, { fontSize: fs(13) }]}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <SecondaryButton
                label="Cancel"
                onPress={() => setConfirmTarget(null)}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                icon="✓"
                label="Confirm Paid"
                loading={confirmBusy}
                onPress={handleConfirmOrInitiatePaid}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: DISPUTE & NOTIFY TENANT VIA CHAT + EMAIL */}
      <Modal
        visible={Boolean(disputeTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setDisputeTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={{ fontSize: fs(16.5), fontWeight: '900', color: COLORS.error }}>
              Dispute Payment &amp; Send Comment
            </Text>
            <Text style={{ fontSize: fs(12.5), color: COLORS.slate, lineHeight: fs(18) }}>
              Your comment will be sent to {disputeTarget?.tenantName} via Direct Chat and Email, and the bill will blink again until resolved.
            </Text>
            <TextInput
              multiline
              value={disputeComment}
              onChangeText={setDisputeComment}
              placeholder="Write clear dispute reason (e.g. unclear receipt or short transfer amount)…"
              placeholderTextColor={COLORS.slate}
              style={[styles.textInput, { minHeight: 92, textAlignVertical: 'top', fontSize: fs(13) }]}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <SecondaryButton
                label="Cancel"
                onPress={() => setDisputeTarget(null)}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                icon="💬"
                label="Send Dispute"
                loading={disputeBusy}
                disabled={!disputeComment.trim()}
                onPress={handleSendDispute}
                style={{ flex: 1, backgroundColor: COLORS.error }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 3: SCHEDULE NEW SERVICE BILL */}
      <Modal
        visible={scheduleOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setScheduleOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end' }}>
            <View style={styles.modalCard}>
              <Text style={{ fontSize: fs(16.5), fontWeight: '900', color: COLORS.forest }}>
                Schedule Service Bill
              </Text>

              <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.charcoal }}>
                Select Tenant:
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {groups.map((g) => {
                  const active = schedTenancyId === g.tenancyId;
                  return (
                    <TouchableOpacity
                      key={g.tenancyId}
                      onPress={() => setSchedTenancyId(g.tenancyId)}
                      style={[styles.filterPill, active && styles.filterPillActive]}
                    >
                      <Text
                        style={[
                          styles.filterPillText,
                          { fontSize: fs(12) },
                          active && { color: COLORS.white, fontWeight: '800' },
                        ]}
                      >
                        {g.tenantName} ({g.unitNumber})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.charcoal }}>
                Quick Presets:
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {MOBILE_BILL_PRESETS.map((p) => (
                  <TouchableOpacity
                    key={p.title}
                    onPress={() => {
                      setSchedTitle(p.title);
                      setSchedCategory(p.category);
                    }}
                    style={[
                      styles.miniActionPill,
                      schedTitle === p.title && {
                        backgroundColor: COLORS.softMint,
                        borderColor: COLORS.emerald,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: COLORS.forest }}>
                      {p.title}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TextInput
                value={schedTitle}
                onChangeText={setSchedTitle}
                placeholder="Bill Title"
                placeholderTextColor={COLORS.slate}
                style={[styles.textInput, { fontSize: fs(13) }]}
              />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  value={schedAmount}
                  onChangeText={setSchedAmount}
                  keyboardType="numeric"
                  placeholder="Amount (₦)"
                  placeholderTextColor={COLORS.slate}
                  style={[styles.textInput, { flex: 1, fontSize: fs(13) }]}
                />
                <TextInput
                  value={schedDueDate}
                  onChangeText={setSchedDueDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={COLORS.slate}
                  style={[styles.textInput, { flex: 1, fontSize: fs(13) }]}
                />
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                {['Monthly', 'Quarterly', 'Annual', 'OneOff'].map((cy) => (
                  <TouchableOpacity
                    key={cy}
                    onPress={() => setSchedCycle(cy)}
                    style={[
                      styles.miniActionPill,
                      { flex: 1, alignItems: 'center' },
                      schedCycle === cy && {
                        backgroundColor: COLORS.forest,
                        borderColor: COLORS.forest,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: fs(11),
                        fontWeight: '800',
                        color: schedCycle === cy ? COLORS.white : COLORS.charcoal,
                      }}
                      numberOfLines={1}
                    >
                      {cy}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <SecondaryButton
                  label="Cancel"
                  onPress={() => setScheduleOpen(false)}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  icon="＋"
                  label="Save Bill"
                  loading={schedBusy}
                  onPress={handleCreateServiceBill}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rowBetweenStart: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  screenTitle: {
    fontWeight: '900',
    color: COLORS.forest,
  },
  homeBlinkBanner: {
    borderRadius: 20,
    padding: 15,
    borderWidth: 2,
    gap: 6,
  },
  homeBlinkAmber: {
    backgroundColor: '#FFFBEB',
    borderColor: '#D97706',
  },
  homeBlinkRed: {
    backgroundColor: '#FFF5F5',
    borderColor: COLORS.error,
  },
  liveDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  blinkTagText: {
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  noticeBanner: {
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  noticeOk: {
    backgroundColor: COLORS.softMint,
    borderColor: COLORS.emerald,
  },
  noticeErr: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.error,
  },
  stepStrip: {
    flexDirection: 'row',
    gap: 8,
  },
  stepChip: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: '#E2E7E4',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleText: {
    color: COLORS.mintAccent,
    fontWeight: '900',
    fontSize: 11.5,
  },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: '#EAEFEA',
    borderRadius: 15,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  segmentBtnActive: {
    backgroundColor: COLORS.forest,
  },
  segmentText: {
    fontWeight: '800',
    color: COLORS.slate,
  },
  segmentTextActive: {
    color: COLORS.white,
  },
  selectAllBtn: {
    minHeight: 44,
    borderRadius: 14,
    backgroundColor: COLORS.softMint,
    borderWidth: 1,
    borderColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  billCard: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 15,
    borderWidth: 1.5,
    borderColor: '#E2E7E4',
    gap: 10,
  },
  billCardSelected: {
    borderColor: COLORS.emerald,
    backgroundColor: '#F2FBF6',
    borderWidth: 2,
  },
  billCardOverdue: {
    borderColor: COLORS.error,
    borderWidth: 2,
  },
  billCardDueSoon: {
    borderColor: '#D97706',
    borderWidth: 2,
  },
  checkbox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#8C9A93',
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxChecked: {
    backgroundColor: COLORS.emerald,
    borderColor: COLORS.emerald,
  },
  disputeBox: {
    backgroundColor: '#FFF5F5',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 8,
  },
  pendingFooter: {
    borderTopWidth: 1,
    borderTopColor: '#EEF2EF',
    paddingTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  miniActionPill: {
    minHeight: 36,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 11,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#D4DDD8',
    justifyContent: 'center',
  },
  submitCard: {
    backgroundColor: COLORS.white,
    borderRadius: 22,
    padding: 16,
    borderWidth: 2,
    borderColor: COLORS.forest,
    gap: 12,
  },
  summaryRowBox: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E7E4',
  },
  attachedReceiptCard: {
    backgroundColor: COLORS.softMint,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    borderColor: COLORS.emerald,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  removeReceiptBtn: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#D4DDD8',
    paddingHorizontal: 13,
    paddingVertical: 10,
    color: COLORS.charcoal,
  },
  kpiGrid2x2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiBox: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 13,
    borderWidth: 1,
    borderColor: '#E2E7E4',
    gap: 4,
  },
  kpiMicroLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.slate,
    letterSpacing: 0.4,
  },
  kpiBigVal: {
    fontWeight: '900',
  },
  filterPill: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 13,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#D8DFDC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPillActive: {
    backgroundColor: COLORS.forest,
    borderColor: COLORS.forest,
  },
  filterPillText: {
    fontWeight: '700',
    color: COLORS.charcoal,
  },
  tenantGroupCard: {
    backgroundColor: COLORS.white,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E2E7E4',
    overflow: 'hidden',
  },
  tenantGroupHeader: {
    backgroundColor: '#FAFBF9',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E7E4',
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: COLORS.mintAccent,
    fontWeight: '900',
    fontSize: 15,
  },
  innerBillItem: {
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: '#E8ECEA',
    backgroundColor: COLORS.white,
    gap: 6,
  },
  actionChipPrimary: {
    minHeight: 40,
    paddingHorizontal: 13,
    borderRadius: 12,
    backgroundColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionChipOutline: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionChipDanger: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(12, 25, 20, 0.56)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 20,
    gap: 12,
  },
});
