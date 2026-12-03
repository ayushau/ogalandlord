import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { COLORS, FLAT_GLOSS, formatNaira, formatShortDate, useResponsiveLayout } from '../../theme/colors';
import {
  appendMobileFileToFormData,
  mobileApiFetch,
  mobileMultipartUpload,
  resolveBackendUrl,
} from '../../lib/api';
import { openExternalUrlSafely } from '../../components/CommonUI';
import { usePreferences } from '../../i18n/translations';
import {
  AppIcon,
  DangerButton,
  EmptyStateCard,
  FormField,
  MobileSubScreenHeader,
  PickerModalField,
  PrimaryButton,
  ReadAloudButton,
  SearchInputField,
  SecondaryButton,
  SegmentedTabBar,
  StatusBadge,
  TertiaryButton,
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
  tenancies?: any[];
  embeddedInPaymentsView?: boolean;
  openScheduleSignal?: number;
  onOpenChatWithTenant: (tenancyId: string) => void;
}> = ({
  organisationId,
  tenancies = [],
  embeddedInPaymentsView = false,
  openScheduleSignal = 0,
  onOpenChatWithTenant,
}) => {
  const { fs } = usePreferences();
  const { isUltraNarrow } = useResponsiveLayout();
  const [data, setData] = useState<MobileLandlordReceivablesData | null>(null);
  const [fallbackTenancies, setFallbackTenancies] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'actionable' | 'overdue' | 'pending' | 'all'>('actionable');
  const [search, setSearch] = useState('');
  const [showAllByTenancy, setShowAllByTenancy] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Confirm / Initiate Paid Modal (supports both Individual and Bulk approval!)
  const [selectedBillIds, setSelectedBillIds] = useState<string[]>([]);
  const [confirmTargets, setConfirmTargets] = useState<MobileBillDto[] | null>(null);
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);
  const confirmLockRef = useRef(false);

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
    if (organisationId && tenancies.length === 0) {
      mobileApiFetch<any[]>('/tenancies', { organisationId })
        .then((list) => setFallbackTenancies(Array.isArray(list) ? list : []))
        .catch(() => {});
    }
  }, [organisationId]);

  const groups = data?.tenantGroups || [];

  const availableTenancyOptions = useMemo(() => {
    if (groups.length > 0) {
      return groups.map((g) => ({
        value: g.tenancyId,
        label: `${g.tenantName} — ${g.propertyName} (${g.unitNumber})`,
      }));
    }
    const source = tenancies.length > 0 ? tenancies : fallbackTenancies;
    return source
      .filter((t: any) => t.isOngoing !== false)
      .map((t: any) => ({
        value: t.id,
        label: `${t.tenantName || 'Tenant'} — ${t.propertyName || 'Property'} (${t.unitNumber || 'Unit'})`,
      }));
  }, [groups, tenancies, fallbackTenancies]);

  useEffect(() => {
    if (openScheduleSignal > 0) {
      if (!schedTenancyId && availableTenancyOptions[0]) {
        setSchedTenancyId(availableTenancyOptions[0].value);
      }
      setScheduleOpen(true);
    }
  }, [openScheduleSignal]);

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

  const toggleSelectBill = (billId: string) => {
    setSelectedBillIds((prev) =>
      prev.includes(billId) ? prev.filter((id) => id !== billId) : [...prev, billId]
    );
  };

  const handleConfirmOrInitiatePaid = async () => {
    if (confirmLockRef.current) return;
    if (!confirmTargets || confirmTargets.length === 0) return;
    confirmLockRef.current = true;
    const targets = [...confirmTargets];
    const targetIds = targets.map((b) => b.id);
    const note = confirmNote.trim() || null;
    setConfirmBusy(true);
    try {
      await mobileApiFetch('/landlord/receivables/confirm-paid', {
        method: 'POST',
        organisationId,
        body: {
          billIds: targetIds,
          confirmationNote: note,
        },
      });
      const count = targets.length;
      const label = count === 1 ? `"${targets[0].title}"` : `${count} bill(s)`;
      setSelectedBillIds((prev) => prev.filter((id) => !targetIds.includes(id)));
      setConfirmTargets(null);
      setConfirmNote('');
      setFeedback({
        tone: 'ok',
        text: `Approved ${label} as Paid. Tenant push notification queued in background.`,
      });
      // Refresh receivables in background so UI responds immediately
      void loadReceivables();
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err.message || 'Could not confirm payment.' });
    } finally {
      confirmLockRef.current = false;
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

  if (confirmTargets && confirmTargets.length > 0) {
    const isBulk = confirmTargets.length > 1;
    const totalSum = confirmTargets.reduce((s, b) => s + Number(b.amount || 0), 0);
    const first = confirmTargets[0];
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title={
            isBulk
              ? `Approve ${confirmTargets.length} Selected Bills`
              : first.status === 'PendingConfirmation'
                ? 'Confirm Tenant Payment'
                : 'Mark Bill as Paid'
          }
          subtitle={
            isBulk
              ? `Total: ${formatNaira(totalSum)} across ${confirmTargets.length} selected bill(s)`
              : `${first.tenantName} (${first.unitNumber}) — ${first.title} (${formatNaira(first.amount || 0)})`
          }
          backLabel="Back to Receivables"
          onBack={() => setConfirmTargets(null)}
        />
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
          <FormField
            label="Confirmation Note (Optional)"
            value={confirmNote}
            onChangeText={setConfirmNote}
            placeholder="Optional confirmation note for tenant"
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SecondaryButton
              label="Cancel"
              onPress={() => setConfirmTargets(null)}
              disabled={confirmBusy}
              style={{ flex: 1 }}
            />
            <PrimaryButton
              icon="check"
              label={isBulk ? `Approve ${confirmTargets.length} Paid` : 'Confirm Paid'}
              loading={confirmBusy}
              onPress={handleConfirmOrInitiatePaid}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </View>
    );
  }

  if (disputeTarget) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title="Dispute Payment & Send Comment"
          subtitle={`Comment will be sent to ${disputeTarget.tenantName} via Direct Chat and Email.`}
          backLabel="Back to Receivables"
          onBack={() => setDisputeTarget(null)}
        />
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
          <FormField
            label="Dispute Reason"
            value={disputeComment}
            onChangeText={setDisputeComment}
            placeholder="Write clear dispute reason (e.g. unclear receipt or short transfer amount)…"
            multiline
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SecondaryButton
              label="Cancel"
              onPress={() => setDisputeTarget(null)}
              style={{ flex: 1 }}
            />
            <DangerButton
              solid
              icon="message-square"
              label="Send Dispute"
              loading={disputeBusy}
              disabled={!disputeComment.trim()}
              onPress={handleSendDispute}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </View>
    );
  }

  if (scheduleOpen) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title="Add / Schedule Service Bill"
          subtitle="Schedule a recurring or one-off service bill for a running tenant"
          backLabel="Back to Receivables"
          onBack={() => setScheduleOpen(false)}
        />
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
          {availableTenancyOptions.length === 0 ? (
            <View style={{ gap: 12 }}>
              <Text style={{ fontSize: fs(13), color: COLORS.slate, lineHeight: 19 }}>
                No active ongoing tenancies were found in this portfolio yet. Allocate a tenant to an apartment first, then schedule recurring or one-off service bills here.
              </Text>
              <SecondaryButton label="Back" onPress={() => setScheduleOpen(false)} />
            </View>
          ) : (
            <>
              <PickerModalField
                label="Tenant & Apartment"
                value={schedTenancyId}
                options={availableTenancyOptions}
                searchable
                onSelect={setSchedTenancyId}
              />

              <View style={{ gap: 5 }}>
                <Text style={{ fontSize: fs(12), fontWeight: '600', color: COLORS.charcoal }}>
                  Common Presets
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
                      <Text style={{ fontSize: fs(11.5), fontWeight: '600', color: COLORS.forest }}>
                        {p.title}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <FormField
                label="Service Bill Title"
                value={schedTitle}
                onChangeText={setSchedTitle}
                placeholder="e.g. Estate Security & Gate Levy"
              />

              <View style={{ flexDirection: isUltraNarrow ? 'column' : 'row', gap: 8 }}>
                <View style={{ flex: isUltraNarrow ? undefined : 1 }}>
                  <FormField
                    label="Amount (₦)"
                    value={schedAmount}
                    onChangeText={setSchedAmount}
                    keyboardType="numeric"
                    placeholder="45000"
                  />
                </View>
                <View style={{ flex: isUltraNarrow ? undefined : 1 }}>
                  <FormField
                    label="Due Date (YYYY-MM-DD)"
                    value={schedDueDate}
                    onChangeText={setSchedDueDate}
                    placeholder="2026-12-05"
                  />
                </View>
              </View>

              <View style={{ gap: 5 }}>
                <Text style={{ fontSize: fs(12), fontWeight: '600', color: COLORS.charcoal }}>
                  Billing Cycle
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {['Monthly', 'Quarterly', 'Annual', 'OneOff'].map((cy) => (
                    <TouchableOpacity
                      key={cy}
                      onPress={() => setSchedCycle(cy)}
                      style={[
                        styles.miniActionPill,
                        { minWidth: isUltraNarrow ? '46%' : 74, alignItems: 'center', flexGrow: 1 },
                        schedCycle === cy && {
                          backgroundColor: COLORS.forest,
                          borderColor: COLORS.forest,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: fs(11.5),
                          fontWeight: '700',
                          color: schedCycle === cy ? COLORS.white : COLORS.charcoal,
                        }}
                      >
                        {cy}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                <SecondaryButton
                  label="Cancel"
                  onPress={() => setScheduleOpen(false)}
                  style={{ flex: 1, minWidth: 110 }}
                />
                <PrimaryButton
                  icon="plus"
                  label="Save Bill"
                  loading={schedBusy}
                  onPress={handleCreateServiceBill}
                  style={{ flex: 1, minWidth: 120 }}
                />
              </View>
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      {/* Standalone Header Row (shown when opened directly from More -> Receivables) */}
      {!embeddedInPaymentsView ? (
        <View style={{ gap: 10 }}>
          <View style={{ minWidth: 0 }}>
            <Text style={[styles.screenTitle, { fontSize: fs(17.5) }]}>
              Upcoming Receivables
            </Text>
            <Text style={{ fontSize: fs(12), color: COLORS.slate, marginTop: 2 }}>
              Service bills grouped per tenant · Confirm receipts or mark Paid.
            </Text>
          </View>
          <PrimaryButton
            icon="plus"
            label="Add Bill"
            onPress={() => {
              if (!schedTenancyId && availableTenancyOptions[0]) {
                setSchedTenancyId(availableTenancyOptions[0].value);
              }
              setScheduleOpen(true);
            }}
            style={{ alignSelf: isUltraNarrow ? 'stretch' : 'flex-start' }}
          />
        </View>
      ) : null}

      {selectedBillIds.length > 0 ? (
        <View
          style={[
            styles.noticeBanner,
            { backgroundColor: '#ECFDF5', borderColor: COLORS.emerald, flexWrap: 'wrap', gap: 8 },
          ]}
        >
          <Text style={{ flex: 1, fontSize: fs(12.5), fontWeight: '800', color: COLORS.deepGreen }}>
            {selectedBillIds.length} bill(s) selected for bulk approval
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <SecondaryButton
              label="Clear"
              onPress={() => setSelectedBillIds([])}
              style={{ minHeight: 34, paddingVertical: 5 }}
            />
            <PrimaryButton
              icon="check"
              label={`Approve (${selectedBillIds.length})`}
              onPress={() => {
                const allBills = groups.flatMap((g) => g.allTenantBills || []);
                const chosen = allBills.filter((b) => selectedBillIds.includes(b.id) && b.status !== 'Paid');
                if (chosen.length > 0) {
                  setConfirmNote('');
                  setConfirmTargets(chosen);
                }
              }}
              style={{ minHeight: 34, paddingVertical: 5 }}
            />
          </View>
        </View>
      ) : null}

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
            <AppIcon name="x" size={15} color={COLORS.charcoal} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* E. Receivables Section & Unified Hairline Financial Summary Panel */}
      <View style={styles.ledgerPanel}>
        <View style={styles.ledgerPanelHeader}>
          <Text style={{ fontSize: fs(14), fontWeight: '700', color: COLORS.charcoal }}>
            Receivables (≤ 10 Days)
          </Text>
          <Text style={{ fontSize: fs(11.5), color: COLORS.slate, marginTop: 2 }}>
            Service bills grouped per tenant · Confirm receipts or mark Paid.
          </Text>
        </View>

        <View style={styles.ledgerMetricsGrid}>
          <View
            style={[
              styles.ledgerMetricCell,
              isUltraNarrow ? styles.ledgerMetricFull : styles.ledgerMetricHalf,
              !isUltraNarrow && styles.ledgerBorderRight,
              styles.ledgerBorderBottom,
            ]}
          >
            <Text style={styles.kpiMicroLabel}>DUE ≤ 10D &amp; OVERDUE</Text>
            <Text style={[styles.kpiBigVal, { fontSize: fs(16), color: COLORS.forest }]}>
              {formatNaira(data?.totalReceivableNext10DaysOrOverdue ?? 0)}
            </Text>
          </View>

          <View
            style={[
              styles.ledgerMetricCell,
              isUltraNarrow ? styles.ledgerMetricFull : styles.ledgerMetricHalf,
              styles.ledgerBorderBottom,
              (data?.overdueCount ?? 0) > 0 && { backgroundColor: '#FFF9F9' },
            ]}
          >
            <Text style={[styles.kpiMicroLabel, { color: COLORS.error }]}>OVERDUE BILLS</Text>
            <Text style={[styles.kpiBigVal, { fontSize: fs(15), color: COLORS.error }]}>
              {data?.overdueCount ?? 0} · {formatNaira(data?.overdueAmount ?? 0)}
            </Text>
          </View>

          <View
            style={[
              styles.ledgerMetricCell,
              isUltraNarrow ? styles.ledgerMetricFull : styles.ledgerMetricHalf,
              !isUltraNarrow && styles.ledgerBorderRight,
              isUltraNarrow && styles.ledgerBorderBottom,
              (data?.pendingConfirmationCount ?? 0) > 0 && { backgroundColor: '#F3FAF6' },
            ]}
          >
            <Text style={[styles.kpiMicroLabel, { color: COLORS.deepGreen }]}>
              RECEIPTS TO CONFIRM
            </Text>
            <Text style={[styles.kpiBigVal, { fontSize: fs(15), color: COLORS.deepGreen }]}>
              {data?.pendingConfirmationCount ?? 0} Pending
            </Text>
          </View>

          <View
            style={[
              styles.ledgerMetricCell,
              isUltraNarrow ? styles.ledgerMetricFull : styles.ledgerMetricHalf,
            ]}
          >
            <Text style={styles.kpiMicroLabel}>DUE IN 10 DAYS</Text>
            <Text style={[styles.kpiBigVal, { fontSize: fs(15), color: COLORS.charcoal }]}>
              {data?.dueWithin10DaysCount ?? 0} Upcoming
            </Text>
          </View>
        </View>
      </View>

      {/* F. Receivables Filters (Multi-row Wrapping Rectangular Controls — "To Confirm" Never Clipped) */}
      <View style={{ gap: 5 }}>
        <Text style={{ fontSize: fs(11.5), fontWeight: '600', color: COLORS.slate }}>
          Filter Tenant Receivables
        </Text>
        <SegmentedTabBar
          variant="chips"
          activeKey={filter}
          onSelect={(next) => setFilter(next)}
          items={[
            { key: 'actionable', label: 'Due ≤ 10d & Review' },
            {
              key: 'overdue',
              label: 'Overdue',
              count: data?.overdueCount ?? 0,
              tone: (data?.overdueCount ?? 0) > 0 ? 'danger' : 'default',
            },
            {
              key: 'pending',
              label: 'To Confirm',
              count: data?.pendingConfirmationCount ?? 0,
            },
            { key: 'all', label: 'All Tenants', count: groups.length },
          ]}
        />
      </View>

      {/* G. Full-Width Labelled Search Input */}
      <SearchInputField
        label="Search Tenant or Apartment"
        value={search}
        onChangeText={setSearch}
        placeholder="Search by tenant name, property or unit…"
      />

      {/* H. Tenant Financial Records */}
      {loading ? (
        <ActivityIndicator size="large" color={COLORS.emerald} style={{ marginVertical: 16 }} />
      ) : filteredGroups.length === 0 ? (
        <EmptyStateCard
          icon="check"
          title="No Tenant Bills in This Filter"
          message='Select "All Tenants" above to inspect complete tenant bill histories, or tap "Add Bill" to schedule a service charge.'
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
                group.overdueCount > 0 && { borderColor: '#E5B8B8' },
                group.overdueCount === 0 &&
                  group.pendingConfirmationCount > 0 && {
                    borderColor: '#9ED7BA',
                  },
              ]}
            >
              {/* Tenant Group Header */}
              <View style={styles.tenantGroupHeader}>
                <View style={[styles.rowBetweenStart, { flexWrap: 'wrap' }]}>
                  <View style={styles.avatarCircle}>
                    <Text style={styles.avatarText}>
                      {(group.tenantName || 'T')
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((w) => w[0]?.toUpperCase() || '')
                        .join('')}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 160 }}>
                    <Text style={{ fontSize: fs(14.5), fontWeight: '700', color: COLORS.charcoal }}>
                      {group.tenantName}
                    </Text>
                    <Text style={{ fontSize: fs(12), fontWeight: '600', color: COLORS.deepGreen }}>
                      {group.propertyName} — {group.unitNumber}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {group.overdueCount > 0 ? (
                      <StatusBadge label={`${group.overdueCount} Overdue`} tone="danger" />
                    ) : null}
                    {group.pendingConfirmationCount > 0 ? (
                      <StatusBadge
                        label={`${group.pendingConfirmationCount} Receipt Ready`}
                        tone="success"
                      />
                    ) : null}
                  </View>
                </View>

                <View style={styles.tenantGroupMetaBar}>
                  <Text style={{ fontSize: fs(11.5), color: COLORS.slate, fontWeight: '600' }}>
                    Due ≤ 10d / Overdue:{' '}
                    <Text style={{ color: COLORS.charcoal, fontWeight: '700' }}>
                      {formatNaira(group.dueIn10DaysOrOverdueTotal)}
                    </Text>
                  </Text>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                    <TertiaryButton
                      label={
                        showAll
                          ? `Showing All (${group.totalBillsCount})`
                          : `View All Bills (${group.totalBillsCount})`
                      }
                      onPress={() =>
                        setShowAllByTenancy((prev) => ({
                          ...prev,
                          [group.tenancyId]: !prev[group.tenancyId],
                        }))
                      }
                    />
                    <TertiaryButton
                      icon="message-square"
                      label="Chat"
                      onPress={() => onOpenChatWithTenant(group.tenancyId)}
                    />
                  </View>
                </View>
              </View>

              {/* Bills inside Tenant Group (Hairline-Divided Rows, Zero Nested Bubble Clutter) */}
              <View>
                {bills.length === 0 ? (
                  <View style={{ padding: 14 }}>
                    <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
                      No bills due in ≤ 10 days for {group.tenantName}. Select “View All Bills” to inspect paid or future bills.
                    </Text>
                  </View>
                ) : (
                  bills.map((bill, bIdx) => {
                    const isPaid = bill.status === 'Paid';
                    const isPending = bill.status === 'PendingConfirmation';
                    const isDisputed = bill.status === 'Disputed';

                    return (
                      <View
                        key={bill.id}
                        style={[
                          styles.innerBillItem,
                          bIdx > 0 && { borderTopWidth: 1, borderTopColor: COLORS.divider },
                          isPending && { backgroundColor: '#F7FCF9' },
                          bill.isOverdue && !isPaid && { backgroundColor: '#FFFDFD' },
                        ]}
                      >
                        <View style={[styles.rowBetween, { alignItems: 'flex-start', flexWrap: 'wrap' }]}>
                          <View style={{ flex: 1, minWidth: 150, gap: 4 }}>
                            {isPaid ? (
                              <StatusBadge
                                label={
                                  bill.paidInitiatedByLandlord
                                    ? 'Paid (By Landlord)'
                                    : 'Confirmed Paid'
                                }
                                tone="success"
                              />
                            ) : isPending ? (
                              <StatusBadge label="Receipt Uploaded · Review" tone="info" />
                            ) : isDisputed ? (
                              <StatusBadge label="Disputed" tone="danger" />
                            ) : bill.isOverdue ? (
                              <StatusBadge
                                label={`Overdue · ${bill.daysOverdue}d Late`}
                                tone="danger"
                              />
                            ) : (
                              <StatusBadge
                                label={
                                  bill.daysUntilDue <= 0
                                    ? 'Due Today'
                                    : `Due in ${bill.daysUntilDue}d`
                                }
                                tone="warning"
                              />
                            )}
                            <Text style={{ fontSize: fs(13.5), fontWeight: '700', color: COLORS.charcoal }}>
                              {bill.title}
                            </Text>
                            <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                              Due {formatShortDate(bill.dueDateUtc)} · {bill.billingCycle}
                              {bill.tenantPaymentNote ? ` · Note: "${bill.tenantPaymentNote}"` : ''}
                            </Text>
                          </View>

                          <Text
                            style={{
                              fontSize: fs(15),
                              fontWeight: '800',
                              color: bill.isOverdue && !isPaid ? COLORS.error : COLORS.forest,
                            }}
                          >
                            {formatNaira(bill.amount)}
                          </Text>
                        </View>

                        {bill.disputeComment ? (
                          <Text style={{ fontSize: fs(12), color: COLORS.error, fontWeight: '600' }}>
                            Dispute sent: “{bill.disputeComment}”
                          </Text>
                        ) : null}

                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                          {!isPaid ? (
                            <>
                              <TouchableOpacity
                                onPress={() => toggleSelectBill(bill.id)}
                                style={{
                                  paddingHorizontal: 10,
                                  paddingVertical: 7,
                                  borderRadius: 8,
                                  borderWidth: 1,
                                  borderColor: selectedBillIds.includes(bill.id)
                                    ? COLORS.emerald
                                    : COLORS.border,
                                  backgroundColor: selectedBillIds.includes(bill.id)
                                    ? '#ECFDF5'
                                    : COLORS.white,
                                  justifyContent: 'center',
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: fs(11.5),
                                    fontWeight: '700',
                                    color: selectedBillIds.includes(bill.id)
                                      ? COLORS.deepGreen
                                      : COLORS.charcoal,
                                  }}
                                >
                                  {selectedBillIds.includes(bill.id) ? '☑ Selected' : '☐ Select'}
                                </Text>
                              </TouchableOpacity>
                              <PrimaryButton
                                icon="check"
                                label={isPending ? 'Confirm Paid' : 'Mark as Paid'}
                                onPress={() => {
                                  setConfirmNote('');
                                  setConfirmTargets([bill]);
                                }}
                                style={{ flexGrow: isUltraNarrow ? 1 : 0, minHeight: 36, paddingVertical: 7 }}
                              />
                            </>
                          ) : null}

                          {bill.receiptFileName ? (
                            <SecondaryButton
                              icon="file-text"
                              label="View Receipt"
                              onPress={() => handleViewReceipt(bill)}
                              style={{ minHeight: 36, paddingVertical: 7 }}
                            />
                          ) : null}

                          {!isPaid ? (
                            <DangerButton
                              label="Dispute"
                              onPress={() => {
                                setDisputeComment(bill.disputeComment || '');
                                setDisputeTarget(bill);
                              }}
                              style={{ minHeight: 36, paddingVertical: 7 }}
                            />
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
    </View>
  );
};

// ============================================================================
// 3. PAID PAYMENTS / PAYMENTS RECEIVED HISTORY VIEW (DATE RANGE FILTER)
// ============================================================================

export const PaidPaymentsHistoryMobileView: React.FC<{
  mode: 'tenant' | 'landlord';
  organisationId?: string | null;
  refreshSignal?: number;
}> = ({ mode, organisationId = null, refreshSignal = 0 }) => {
  const { fs } = usePreferences();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<any[]>([]);

  const endpoint =
    mode === 'tenant' ? '/tenant-portal/paid-payments' : '/landlord/payments-received';

  const loadHistory = async (f = fromDate, t = toDate) => {
    setLoading(true);
    setError(null);
    try {
      const params: string[] = [];
      if (f.trim()) params.push(`fromDate=${encodeURIComponent(f.trim())}`);
      if (t.trim()) params.push(`toDate=${encodeURIComponent(t.trim())}`);
      const qs = params.length > 0 ? `?${params.join('&')}` : '';
      const res = await mobileApiFetch<any>(`${endpoint}${qs}`, {
        organisationId: mode === 'landlord' ? organisationId : undefined,
      });
      setItems(Array.isArray(res?.items) ? res.items : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load payment history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory(fromDate, toDate);
  }, [endpoint, organisationId, refreshSignal]);

  const applyPreset = (preset: 'all' | 'month' | 'quarter' | 'year') => {
    const now = new Date();
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
      loadHistory('', '');
      return;
    }
    const end = now.toISOString().slice(0, 10);
    const start = new Date(now);
    if (preset === 'month') start.setDate(1);
    else if (preset === 'quarter') start.setMonth(start.getMonth() - 3);
    else start.setMonth(0, 1);
    const f = start.toISOString().slice(0, 10);
    setFromDate(f);
    setToDate(end);
    loadHistory(f, end);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((it) => {
      const hay = `${it.title || ''} ${it.category || ''} ${it.propertyName || ''} ${it.unitNumber || ''} ${it.tenantName || ''} ${it.landlordName || ''} ${it.reference || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, search]);

  const totalAmount = useMemo(
    () => filtered.reduce((sum, x) => sum + Number(x.amount || 0), 0),
    [filtered]
  );

  const openReceipt = async (it: any) => {
    try {
      if (it.receiptUrl) {
        await openExternalUrlSafely(resolveBackendUrl(it.receiptUrl) || it.receiptUrl);
        return;
      }
      if (it.billId) {
        const res = await mobileApiFetch<any>(`/tenancy-bills/${it.billId}/receipt-url`, {
          organisationId: mode === 'landlord' ? organisationId : undefined,
        });
        if (res?.url) {
          await openExternalUrlSafely(resolveBackendUrl(res.url) || res.url);
        }
      }
    } catch {
      // ignore
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={{ padding: 14, gap: 6, ...FLAT_GLOSS.card }}>
        <Text style={{ fontSize: fs(17), fontWeight: '800', color: COLORS.forest }}>
          {mode === 'tenant' ? 'Paid Rent & Bill Payments' : 'Payments Received'}
        </Text>
        <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
          {mode === 'tenant'
            ? 'All approved rent & service-charge bills appear here automatically once confirmed by your landlord.'
            : 'All confirmed tenant rent and bill payments received across your portfolio.'}
        </Text>
        <View
          style={{
            marginTop: 6,
            padding: 12,
            borderRadius: 12,
            backgroundColor: '#E9F6EE',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <View>
            <Text style={{ fontSize: fs(10.5), fontWeight: '800', color: COLORS.deepGreen }}>
              {mode === 'tenant' ? 'TOTAL PAID' : 'TOTAL RECEIVED'} ({filtered.length})
            </Text>
            <Text style={{ fontSize: fs(19), fontWeight: '900', color: COLORS.forest }}>
              {formatNaira(totalAmount)}
            </Text>
          </View>
          <SecondaryButton
            icon="refresh-cw"
            label={loading ? 'Refreshing…' : 'Refresh'}
            disabled={loading}
            onPress={() => loadHistory(fromDate, toDate)}
          />
        </View>
      </View>

      {/* Date Range Filter */}
      <View style={{ padding: 14, gap: 10, ...FLAT_GLOSS.card }}>
        <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: COLORS.charcoal }}>
          Filter by Date Range
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <FormField
              label="From (YYYY-MM-DD)"
              value={fromDate}
              onChangeText={setFromDate}
              placeholder="2026-01-01"
              autoCapitalize="none"
            />
          </View>
          <View style={{ flex: 1 }}>
            <FormField
              label="To (YYYY-MM-DD)"
              value={toDate}
              onChangeText={setToDate}
              placeholder="2026-12-31"
              autoCapitalize="none"
            />
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <PrimaryButton
            icon="calendar"
            label="Apply Filter"
            loading={loading}
            onPress={() => loadHistory(fromDate, toDate)}
            style={{ flex: 1 }}
          />
          {fromDate || toDate ? (
            <SecondaryButton
              label="Clear"
              onPress={() => applyPreset('all')}
              style={{ flex: 0.7 }}
            />
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {(
            [
              ['all', 'All Time'],
              ['month', 'This Month'],
              ['quarter', 'Last 3M'],
              ['year', 'This Year'],
            ] as const
          ).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              onPress={() => applyPreset(key)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 999,
                backgroundColor: '#F3F6F4',
                borderWidth: 1,
                borderColor: COLORS.border,
              }}
            >
              <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: COLORS.forest }}>
                {label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <SearchInputField
          value={search}
          onChangeText={setSearch}
          placeholder={
            mode === 'tenant'
              ? 'Search by bill, category, or unit…'
              : 'Search by tenant, property, or bill…'
          }
        />
      </View>

      {error ? (
        <View style={[styles.noticeBanner, styles.noticeErr]}>
          <Text style={{ color: COLORS.error, fontSize: fs(12.5), fontWeight: '700' }}>
            {error}
          </Text>
        </View>
      ) : null}

      {loading && filtered.length === 0 ? (
        <View style={{ padding: 28, alignItems: 'center', ...FLAT_GLOSS.card }}>
          <ActivityIndicator size="large" color={COLORS.emerald} />
        </View>
      ) : filtered.length === 0 ? (
        <EmptyStateCard
          icon="💳"
          title="No Paid Payments Found"
          message={
            fromDate || toDate
              ? 'No payments matched the selected date range.'
              : mode === 'tenant'
                ? 'Approved rent and service-charge bills will appear here automatically.'
                : 'Confirmed tenant rent and bill payments will appear here.'
          }
        />
      ) : (
        filtered.map((it) => (
          <View key={`${it.source}-${it.id}`} style={{ padding: 14, gap: 6, ...FLAT_GLOSS.card }}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: fs(14), fontWeight: '800', color: COLORS.charcoal }}>
                  {it.title}
                </Text>
                <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                  {mode === 'landlord' && it.tenantName ? `${it.tenantName} · ` : ''}
                  {it.propertyName} — {it.unitNumber}
                </Text>
              </View>
              <Text style={{ fontSize: fs(15), fontWeight: '900', color: COLORS.forest }}>
                {formatNaira(it.amount)}
              </Text>
            </View>
            <View style={[styles.rowBetween, { marginTop: 4 }]}>
              <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                Paid {formatShortDate(it.paidAtUtc)} · {it.category}
              </Text>
              {it.receiptUrl || it.billId ? (
                <TouchableOpacity onPress={() => openReceipt(it)}>
                  <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.emerald }}>
                    View Receipt ›
                  </Text>
                </TouchableOpacity>
              ) : (
                <StatusBadge label="Paid" tone="success" />
              )}
            </View>
          </View>
        ))
      )}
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
    paddingVertical: 9,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    ...FLAT_GLOSS.card,
    borderRadius: 12,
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
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#D6E2DC',
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  segmentBtnActive: {
    ...FLAT_GLOSS.darkHero,
    borderRadius: 10,
  },
  segmentText: {
    fontWeight: '800',
    color: COLORS.slate,
  },
  segmentTextActive: {
    color: COLORS.white,
  },
  selectAllBtn: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    ...FLAT_GLOSS.pillActive,
    borderRadius: 12,
  },
  billCard: {
    padding: 15,
    gap: 10,
    ...FLAT_GLOSS.card,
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
    justifyContent: 'center',
    ...FLAT_GLOSS.secondaryButton,
    borderRadius: 10,
  },
  submitCard: {
    padding: 16,
    gap: 12,
    ...FLAT_GLOSS.card,
    borderWidth: 1.5,
    borderColor: COLORS.forest,
  },
  summaryRowBox: {
    padding: 12,
    ...FLAT_GLOSS.subCard,
  },
  attachedReceiptCard: {
    backgroundColor: COLORS.softMint,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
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
    paddingHorizontal: 13,
    paddingVertical: 10,
    color: COLORS.charcoal,
    ...FLAT_GLOSS.input,
  },
  ledgerPanel: {
    ...FLAT_GLOSS.card,
    overflow: 'hidden',
  },
  ledgerPanelHeader: {
    backgroundColor: '#FAFBF9',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  ledgerMetricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: COLORS.white,
  },
  ledgerMetricCell: {
    paddingHorizontal: 13,
    paddingVertical: 12,
    gap: 3,
  },
  ledgerMetricHalf: {
    width: '50%',
  },
  ledgerMetricFull: {
    width: '100%',
  },
  ledgerBorderRight: {
    borderRightWidth: 1,
    borderRightColor: COLORS.divider,
  },
  ledgerBorderBottom: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  kpiGrid2x2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpiBox: {
    width: '48%',
    flexGrow: 1,
    padding: 12,
    gap: 4,
    ...FLAT_GLOSS.card,
  },
  kpiMicroLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.slate,
    letterSpacing: 0.4,
  },
  kpiBigVal: {
    fontWeight: '800',
  },
  filterPill: {
    minHeight: 36,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...FLAT_GLOSS.pill,
  },
  filterPillActive: {
    ...FLAT_GLOSS.segmentSolidActive,
  },
  filterPillText: {
    fontWeight: '600',
    color: COLORS.charcoal,
  },
  tenantGroupCard: {
    ...FLAT_GLOSS.card,
    overflow: 'hidden',
  },
  tenantGroupHeader: {
    backgroundColor: '#FAFBF9',
    padding: 13,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
    gap: 8,
  },
  tenantGroupMetaBar: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#EDF1EE',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 6,
    backgroundColor: COLORS.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: COLORS.lightMint,
    fontWeight: '700',
    fontSize: 13,
  },
  innerBillItem: {
    padding: 13,
    backgroundColor: COLORS.white,
    gap: 6,
  },
  actionChipPrimary: {
    minHeight: 38,
    paddingHorizontal: 13,
    alignItems: 'center',
    justifyContent: 'center',
    ...FLAT_GLOSS.primaryButton,
    borderRadius: 10,
  },
  actionChipOutline: {
    minHeight: 38,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...FLAT_GLOSS.secondaryButton,
    borderRadius: 10,
  },
  actionChipDanger: {
    minHeight: 38,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...FLAT_GLOSS.dangerButton,
    borderRadius: 10,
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
