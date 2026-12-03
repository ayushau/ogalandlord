import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { COLORS, FLAT_GLOSS, formatNaira, formatShortDate } from '../../theme/colors';
import { MAINTENANCE_CATEGORY_CARDS } from '../../constants/domainCatalogs';
import {
  appendMobileFileToFormData,
  mobileApiFetch,
  mobileMultipartUpload,
  resolveBackendUrl,
} from '../../lib/api';
import { openExternalUrlSafely } from '../../components/CommonUI';
import { usePreferences } from '../../i18n/translations';
import {
  isLiveSpeechRecognitionSupported,
  startSpeechRecognitionCapture,
} from '../../voice/voiceService';
import {
  DangerButton,
  EmptyStateCard,
  FormField,
  ImageLightboxModal,
  PrimaryButton,
  ReadAloudButton,
  SecondaryButton,
  StatusBadge,
  StepProgressHeader,
} from '../../design-system/DesignSystem';
import { hideRepairCost, isRepairCostOnlyUpdate } from '../../lib/tenantPrivacy';

/**
 * 1. GUIDED INVITATION ACTIVATION VIEW (BR-TNT-002)
 * Step 1: Enter invitation code & validate via backend preview
 * Step 2: Review Property, Apartment, Landlord, Lease Dates & Rent + Explicit Consent → Accept
 */
export const TenantInvitationActivationView: React.FC<{
  pendingInvitations?: any[];
  onActivated: () => Promise<void>;
}> = ({ pendingInvitations = [], onActivated }) => {
  const { fs } = usePreferences();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<any | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleValidateCode = async () => {
    if (!code.trim()) {
      setError('Please enter the invitation code sent to you by your landlord.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const data = await mobileApiFetch<any>('/tenant-invitations/preview', {
        method: 'POST',
        body: { invitationToken: code.trim() },
      });
      setPreview(data);
      setConsentChecked(false);
    } catch (err: any) {
      setError(err.message || 'Invalid or expired invitation code.');
    } finally {
      setLoading(false);
    }
  };

  const handleAcceptWithExplicitConsent = async () => {
    if (!consentChecked) {
      setError('Please tick the confirmation box to give explicit consent before activating.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await mobileApiFetch('/tenant-invitations/accept', {
        method: 'POST',
        body: { invitationToken: code.trim() },
      });
      setPreview(null);
      setCode('');
      await onActivated();
    } catch (err: any) {
      setError(err.message || 'Unable to activate invitation code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      <Text style={[styles.heading, { fontSize: fs(19) }]}>🔑 Activate Landlord Invite Code</Text>

      {pendingInvitations.length > 0 ? (
        <View style={styles.noticeCard}>
          <Text style={{ fontSize: fs(13), fontWeight: '800', color: COLORS.deepGreen }}>
            📩 Pending Invitation Found for Your Email
          </Text>
          {pendingInvitations.map((inv: any) => (
            <Text key={inv.id} style={{ fontSize: fs(12.5), color: COLORS.charcoal, marginTop: 2 }}>
              • {inv.propertyName} ({inv.unitNumber}) from {inv.landlordName} — check your email for the code.
            </Text>
          ))}
        </View>
      ) : null}

      {error ? (
        <View style={styles.errCard}>
          <Text style={{ fontSize: fs(12.5), fontWeight: '700', color: '#9F2D2D' }}>⚠ {error}</Text>
        </View>
      ) : null}

      {!preview ? (
        <View style={styles.card}>
          <StepProgressHeader
            currentStep={1}
            totalSteps={2}
            stepTitle="Enter Your Invitation Code"
          />
          <Text style={{ fontSize: fs(13), color: COLORS.slate }}>
            Type or paste the invitation code your landlord emailed or shared with you (e.g. OGL-INV-...).
          </Text>
          <FormField
            label="Invitation Code"
            value={code}
            onChangeText={setCode}
            placeholder="OGL-INV-..."
            autoCapitalize="none"
          />
          <PrimaryButton
            label="Verify Invitation Code →"
            loading={loading}
            onPress={handleValidateCode}
          />
        </View>
      ) : (
        <View style={styles.card}>
          <StepProgressHeader
            currentStep={2}
            totalSteps={2}
            stepTitle="Confirm Tenancy Details & Portal Consent"
          />

          <View style={styles.previewBox}>
            <Text style={styles.microLabel}>VERIFIED TENANCY DETAILS</Text>
            <Text style={{ fontSize: fs(16), fontWeight: '900', color: COLORS.forest }}>
              {preview.propertyName} — {preview.unitNumber}
            </Text>
            {preview.propertyAddress ? (
              <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
                📍 {preview.propertyAddress}
              </Text>
            ) : null}
            <Text style={{ fontSize: fs(13), fontWeight: '700', color: COLORS.charcoal, marginTop: 4 }}>
              🏢 Landlord / Management: {preview.landlordName}
            </Text>
            <Text style={{ fontSize: fs(13), color: COLORS.charcoal }}>
              📅 Lease: {formatShortDate(preview.startDateUtc)} – {formatShortDate(preview.endDateUtc)}
            </Text>
            <Text style={{ fontSize: fs(14), fontWeight: '800', color: COLORS.forest, marginTop: 4 }}>
              Contracted Rent: {formatNaira(preview.rentAmount)} ({preview.rentFrequency})
            </Text>
            <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
              Service Charge: {formatNaira(preview.serviceChargeAmount)} · Caution Deposit:{' '}
              {formatNaira(preview.securityDepositAmount)}
            </Text>
          </View>

          <TouchableOpacity
            accessible
            accessibilityRole="checkbox"
            accessibilityState={{ checked: consentChecked }}
            onPress={() => setConsentChecked((v) => !v)}
            activeOpacity={0.85}
            style={[
              styles.consentCheckRow,
              consentChecked && { backgroundColor: COLORS.softMint, borderColor: COLORS.emerald },
            ]}
          >
            <View
              style={[
                styles.checkSquare,
                consentChecked && { backgroundColor: COLORS.emerald },
              ]}
            >
              {consentChecked ? (
                <Text style={{ color: COLORS.white, fontWeight: '900' }}>✓</Text>
              ) : null}
            </View>
            <Text style={{ flex: 1, fontSize: fs(12.5), fontWeight: '700', color: COLORS.charcoal }}>
              I confirm this is my apartment and give explicit consent to link my free Oga-Landlord Tenant Portal to this tenancy.
            </Text>
          </TouchableOpacity>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <SecondaryButton
              label="← Back"
              onPress={() => setPreview(null)}
              style={{ flex: 1 }}
            />
            <PrimaryButton
              label="Accept & Unlock →"
              loading={loading}
              disabled={!consentChecked}
              onPress={handleAcceptWithExplicitConsent}
              style={{ flex: 1.6 }}
            />
          </View>
        </View>
      )}
    </View>
  );
};

/**
 * 2. TENANT RENT, PAYMENTS & RECEIPTS VIEW (BR-TNT-005)
 * Strictly enforces Commercial Rule §10: ZERO rent checkout, wallet, or commission!
 */
export const TenantMyRentView: React.FC<{
  activeTenancy: any;
  obligations: any[];
  payments: any[];
  receipts: any[];
}> = ({ activeTenancy, obligations, payments, receipts }) => {
  const { fs, t } = usePreferences();

  const scopedObligations = obligations.filter(
    (o) => !activeTenancy || o.tenancyId === activeTenancy.id
  );
  const scopedPayments = payments.filter(
    (p) => !activeTenancy || p.tenancyId === activeTenancy.id
  );
  const scopedReceipts = receipts.filter(
    (r) => !activeTenancy || !r.unitId || r.unitId === activeTenancy.unitId
  );

  const openBalance = scopedObligations.reduce(
    (sum, o) => sum + Math.max(0, Number(o.balanceAmount || 0)),
    0
  );

  return (
    <View style={{ gap: 14 }}>
      <View style={styles.headerBetween}>
        <Text
          style={[styles.heading, { fontSize: fs(17), flex: 1 }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          🧾 My Rent &amp; Receipts
        </Text>
        <ReadAloudButton
          speechText={`Your annual rent is ${formatNaira(activeTenancy?.rentAmount)}. Your open balance is ${formatNaira(openBalance)}.`}
        />
      </View>

      {/* Critical Commercial Rule Clarity Banner */}
      <View style={styles.directPayNotice}>
        <Text style={{ fontSize: 18 }}>🤝</Text>
        <Text style={{ flex: 1, fontSize: fs(12), fontWeight: '700', color: '#784F00' }}>
          {t('directSettlementRule')}
        </Text>
      </View>

      {/* Rent Obligation Schedules */}
      <Text style={[styles.subHeading, { fontSize: fs(15.5) }]}>Rent Schedule &amp; Balances</Text>
      {scopedObligations.length === 0 ? (
        <EmptyStateCard
          icon="📅"
          title="No Open Rent Schedules"
          message="Your contracted rent is settled directly with your landlord."
        />
      ) : (
        scopedObligations.map((ob) => {
          const bal = Number(ob.balanceAmount || 0);
          return (
            <View key={ob.id} style={styles.card}>
              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { fontSize: fs(15) }]}>
                    {ob.title || 'Rent Obligation'}
                  </Text>
                  <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                    Due {formatShortDate(ob.dueDateUtc)}
                  </Text>
                </View>
                <StatusBadge
                  label={bal <= 0 ? 'Paid & Verified' : `${formatNaira(bal)} Due Direct`}
                  tone={bal <= 0 ? 'success' : 'warning'}
                />
              </View>
              <View style={[styles.threeColBox, { flexWrap: 'wrap' }]}>
                <View style={{ flex: 1, minWidth: '45%' }}>
                  <Text style={styles.microLabel} numberOfLines={1}>
                    TOTAL
                  </Text>
                  <Text
                    style={[styles.moneyText, { fontSize: fs(13.5) }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {formatNaira(ob.totalAmount)}
                  </Text>
                </View>
                <View style={{ flex: 1, minWidth: '45%' }}>
                  <Text style={styles.microLabel} numberOfLines={1}>
                    PAID
                  </Text>
                  <Text
                    style={[styles.moneyText, { fontSize: fs(13.5), color: COLORS.emerald }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {formatNaira(ob.amountPaid)}
                  </Text>
                </View>
                <View style={{ minWidth: '100%', marginTop: 2 }}>
                  <Text style={styles.microLabel} numberOfLines={1}>
                    OPEN BALANCE
                  </Text>
                  <Text
                    style={[styles.moneyText, { fontSize: fs(14) }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {formatNaira(bal)}
                  </Text>
                </View>
              </View>
            </View>
          );
        })
      )}

      {/* Official Downloadable Receipts */}
      <Text style={[styles.subHeading, { fontSize: fs(15.5) }]}>Official Receipts</Text>
      {scopedReceipts.length === 0 ? (
        <EmptyStateCard
          icon="🧾"
          title="No Receipts Yet"
          message="Official downloadable receipts for verified off-platform payments appear here."
        />
      ) : (
        scopedReceipts.map((rc) => (
          <View key={rc.id} style={styles.card}>
            <View style={styles.headerBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { fontSize: fs(15) }]}>
                  Receipt #{rc.receiptNumber}
                </Text>
                <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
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
                const url = resolveBackendUrl(`/api/v1/receipts/${rc.id}/download`);
                if (url) openExternalUrlSafely(url);
              }}
            />
          </View>
        ))
      )}

      {/* Recorded Direct Payment History */}
      {scopedPayments.length > 0 ? (
        <>
          <Text style={[styles.subHeading, { fontSize: fs(15.5) }]}>Recorded Payment History</Text>
          {scopedPayments.map((pay) => (
            <View key={pay.id} style={styles.card}>
              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { fontSize: fs(14.5) }]}>
                    {pay.paymentMethod || 'Direct Landlord Payment'}
                  </Text>
                  <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                    Ref: {pay.paymentReference} · {formatShortDate(pay.paidAtUtc)}
                  </Text>
                </View>
                <StatusBadge
                  label={pay.status === 'Verified' ? 'Verified' : pay.status}
                  tone={pay.status === 'Verified' ? 'success' : 'warning'}
                />
              </View>
              <Text style={[styles.moneyText, { fontSize: fs(15) }]}>
                {formatNaira(pay.amount)}
              </Text>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
};

/**
 * 3. MY TENANCY, PROPERTY, AGREEMENTS & SHARED DOCUMENTS VIEW (BR-TNT-003 & BR-TNT-004)
 * CRITICAL RULE: ZERO "Explain Agreement" AI feature! Only View, Download & Acknowledge!
 */
export const TenantMyHomeAndDocsView: React.FC<{
  activeTenancy: any;
  unitBills: any[];
  agreements: any[];
  sharedDocuments: any[];
  userFullName: string;
  onRefresh: () => Promise<void>;
}> = ({
  activeTenancy,
  unitBills,
  agreements,
  sharedDocuments,
  userFullName,
  onRefresh,
}) => {
  const { fs } = usePreferences();
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  if (!activeTenancy) return null;

  const scopedBills = unitBills.filter((b) => b.unitId === activeTenancy.unitId);
  const scopedAgreements = agreements.filter((a) => a.tenancyId === activeTenancy.id);
  const scopedDocs = sharedDocuments.filter((d) => d.tenancyId === activeTenancy.id);

  const handleOpenAgreement = async (agrId: string) => {
    try {
      const res = await mobileApiFetch<any>(`/agreements/${agrId}/file-url`);
      const u = resolveBackendUrl(res?.url);
      if (u) await openExternalUrlSafely(u);
    } catch {}
  };

  const handleAcknowledgeAgreement = async (agrId: string) => {
    setAcknowledgingId(agrId);
    try {
      await mobileApiFetch(`/agreements/${agrId}/acknowledge`, {
        method: 'POST',
        body: { signerFullName: userFullName || 'Tenant' },
      });
      setMsg('Tenancy agreement acknowledged!');
      await onRefresh();
    } finally {
      setAcknowledgingId(null);
    }
  };

  const handleOpenSharedDoc = async (docId: string) => {
    try {
      const res = await mobileApiFetch<any>(
        `/tenancies/${activeTenancy.id}/documents/${docId}/file-url`
      );
      const u = resolveBackendUrl(res?.url);
      if (u) await openExternalUrlSafely(u);
    } catch {}
  };

  return (
    <View style={{ gap: 14 }}>
      <Text style={[styles.heading, { fontSize: fs(19) }]}>🔑 My Home &amp; Agreements</Text>

      {msg ? (
        <View style={styles.noticeCard}>
          <Text style={{ fontWeight: '700', color: COLORS.deepGreen, fontSize: fs(13) }}>
            ✓ {msg}
          </Text>
        </View>
      ) : null}

      {/* Property & Apartment Specifications */}
      <View style={styles.card}>
        <Text style={styles.microLabel}>PROPERTY &amp; APARTMENT</Text>
        <Text style={[styles.cardTitle, { fontSize: fs(17) }]}>
          {activeTenancy.propertyName} — {activeTenancy.unitNumber}
        </Text>
        <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
          📍 {activeTenancy.propertyAddress}
        </Text>

        <View style={styles.badgeRow}>
          <StatusBadge label={`${activeTenancy.bedrooms} Bedrooms`} tone="info" icon="🛏️" />
          <StatusBadge label={`${activeTenancy.bathrooms} Bathrooms`} tone="neutral" icon="🚿" />
          <StatusBadge label={`${activeTenancy.toilets} Toilets`} tone="neutral" icon="🚽" />
          <StatusBadge label={activeTenancy.furnishing || 'Standard'} tone="neutral" icon="🛋️" />
        </View>

        <View style={[styles.threeColBox, { flexWrap: 'wrap' }]}>
          <View style={{ flex: 1, minWidth: '45%' }}>
            <Text style={styles.microLabel} numberOfLines={1}>
              CONTRACTED RENT
            </Text>
            <Text
              style={[styles.moneyText, { fontSize: fs(13.5) }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatNaira(activeTenancy.rentAmount)}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: '45%' }}>
            <Text style={styles.microLabel} numberOfLines={1}>
              SERVICE CHARGE
            </Text>
            <Text
              style={[styles.moneyText, { fontSize: fs(13.5) }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatNaira(activeTenancy.serviceChargeAmount)}
            </Text>
          </View>
          <View style={{ minWidth: '100%', marginTop: 2 }}>
            <Text style={styles.microLabel} numberOfLines={1}>
              CAUTION DEPOSIT
            </Text>
            <Text
              style={[styles.moneyText, { fontSize: fs(13.5) }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatNaira(activeTenancy.securityDepositAmount)}
            </Text>
          </View>
        </View>

        <Text style={{ fontSize: fs(12.5), fontWeight: '700', color: COLORS.charcoal }}>
          📅 Lease: {formatShortDate(activeTenancy.startDateUtc)} –{' '}
          {formatShortDate(activeTenancy.endDateUtc)}
        </Text>
        <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
          🏢 Landlord / Management: {activeTenancy.landlordName} ({activeTenancy.landlordPhone || activeTenancy.landlordEmail})
        </Text>
      </View>

      {/* Recurring Utility Bill Schedules */}
      <Text style={[styles.subHeading, { fontSize: fs(15.5) }]}>Utility Bill Schedules</Text>
      {scopedBills.length === 0 ? (
        <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
          No separate recurring utility bills listed on this apartment.
        </Text>
      ) : (
        scopedBills.map((b) => (
          <View key={b.id} style={styles.card}>
            <View style={styles.headerBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { fontSize: fs(14.5) }]}>
                  {b.name} ({b.category})
                </Text>
                <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                  Cycle: {b.billingCycle} · Settled directly with landlord/estate
                </Text>
              </View>
              <Text style={[styles.moneyText, { fontSize: fs(15) }]}>
                {formatNaira(b.amount)}
              </Text>
            </View>
          </View>
        ))
      )}

      {/* Tenancy Agreements (View, Download & Acknowledge ONLY — NO Explain Agreement AI!) */}
      <Text style={[styles.subHeading, { fontSize: fs(15.5) }]}>Tenancy Agreement</Text>
      {scopedAgreements.length === 0 ? (
        <EmptyStateCard
          icon="📄"
          title="No Tenancy Agreement Uploaded Yet"
          message="Once your landlord uploads your signed agreement, you can view, download, and confirm it here."
        />
      ) : (
        scopedAgreements.map((agr) => (
          <View key={agr.id} style={styles.card}>
            <View style={styles.headerBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { fontSize: fs(15) }]}>
                  📄 {agr.title} (v{agr.currentVersion})
                </Text>
                <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                  {agr.fileName || 'Official Agreement Document'}
                </Text>
              </View>
              <StatusBadge
                label={agr.isConfirmedByMe ? 'Acknowledged' : 'Please Confirm'}
                tone={agr.isConfirmedByMe ? 'success' : 'warning'}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <SecondaryButton
                icon="📥"
                label="View / Download"
                onPress={() => handleOpenAgreement(agr.id)}
                style={{ flex: 1 }}
              />
              {!agr.isConfirmedByMe ? (
                <PrimaryButton
                  label="✓ Acknowledge"
                  loading={acknowledgingId === agr.id}
                  onPress={() => handleAcknowledgeAgreement(agr.id)}
                  style={{ flex: 1 }}
                />
              ) : null}
            </View>
          </View>
        ))
      )}

      {/* Shared Supporting Documents */}
      {scopedDocs.length > 0 ? (
        <>
          <Text style={[styles.subHeading, { fontSize: fs(15.5) }]}>
            Supporting Documents (Inspection, Rules &amp; Addenda)
          </Text>
          {scopedDocs.map((doc) => (
            <View key={doc.id} style={styles.card}>
              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { fontSize: fs(14.5) }]}>📎 {doc.title}</Text>
                  <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                    {doc.documentCategory} · {doc.originalFileName}
                  </Text>
                </View>
                <SecondaryButton
                  label="Download"
                  onPress={() => handleOpenSharedDoc(doc.id)}
                />
              </View>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
};

/**
 * 4. VISUAL MAINTENANCE REPORTING & ANNOUNCEMENTS VIEW (BR-TNT-006 & BR-TNT-007)
 * Large illustrated defect category buttons + Camera/Gallery photos + Voice/Text description + Resolution confirmation!
 */
export const TenantHelpAndRepairsView: React.FC<{
  activeTenancy: any;
  maintenanceRequests: any[];
  announcements: any[];
  prefilledDefect?: { category: string; description: string; stamp: number } | null;
  onRefresh: () => Promise<void>;
  onMessageLandlord: () => void;
}> = ({
  activeTenancy,
  maintenanceRequests,
  announcements,
  prefilledDefect,
  onRefresh,
  onMessageLandlord,
}) => {
  const { fs } = usePreferences();
  const [subTab, setSubTab] = useState<'repairs' | 'notices'>('repairs');
  const [creatingNew, setCreatingNew] = useState(false);
  const [category, setCategory] = useState('Plumbing');
  const [priority, setPriority] = useState<'Low' | 'Medium' | 'High'>('Medium');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [photoKeys, setPhotoKeys] = useState<Array<{ objectKey: string; previewUrl: string }>>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<Record<string, boolean>>({});
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxImgs, setLightboxImgs] = useState<Array<{ url: string }>>([]);

  useEffect(() => {
    AsyncStorage.getItem('ogl_read_announcements_v2')
      .then((raw) => {
        if (raw) setReadAnnouncementIds(JSON.parse(raw));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (prefilledDefect && prefilledDefect.stamp > 0) {
      setSubTab('repairs');
      setCreatingNew(true);
      setCategory(prefilledDefect.category || 'General');
      setTitle(`${prefilledDefect.category || 'Repair'} Issue`);
      setDescription(prefilledDefect.description || '');
    }
  }, [prefilledDefect?.stamp]);

  const markNoticeRead = async (annId: string) => {
    const next = { ...readAnnouncementIds, [annId]: true };
    setReadAnnouncementIds(next);
    try {
      await AsyncStorage.setItem('ogl_read_announcements_v2', JSON.stringify(next));
    } catch {}
  };

  const handlePickDefectPhoto = async (useCamera: boolean) => {
    if (!activeTenancy?.id) return;
    try {
      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return;
      }
      const res = useCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.75 })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: true,
            quality: 0.75,
          });
      if (res.canceled || !res.assets?.length) return;

      setUploadingPhoto(true);
      for (const a of res.assets.slice(0, 4)) {
        const fd = new FormData();
        await appendMobileFileToFormData(fd, 'file', {
          uri: a.uri,
          name: a.fileName || `defect-${Date.now()}.jpg`,
          mimeType: a.mimeType || 'image/jpeg',
        });
        const uploaded = await mobileMultipartUpload<any>(
          `/maintenance/upload-photo?tenancyId=${encodeURIComponent(activeTenancy.id)}`,
          fd
        );
        if (uploaded?.objectKey) {
          setPhotoKeys((prev) => [
            ...prev,
            { objectKey: uploaded.objectKey, previewUrl: uploaded.previewUrl || a.uri },
          ]);
        }
      }
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleVoiceDescribe = () => {
    setDictating(true);
    startSpeechRecognitionCapture({
      onTranscript: (txt) => {
        setDescription(txt);
        if (!title.trim()) setTitle(`${category} Issue`);
      },
      onError: () => setDictating(false),
      onEnd: () => setDictating(false),
    });
  };

  const submitRepairLockRef = React.useRef(false);

  const handleSubmitRepair = async () => {
    if (!activeTenancy?.id || !description.trim()) return;
    if (submitRepairLockRef.current || submitting) return;
    submitRepairLockRef.current = true;
    setSubmitting(true);
    try {
      const created = await mobileApiFetch<any>('/maintenance', {
        method: 'POST',
        body: {
          tenancyId: activeTenancy.id,
          category,
          priority,
          title: title.trim() || `${category} Repair Request`,
          description: description.trim(),
          photoUrls: photoKeys.map((p) => p.objectKey),
        },
      });
      setCreatingNew(false);
      setTitle('');
      setDescription('');
      setPhotoKeys([]);
      setFeedback(`Submitted! Your ticket number is #${created?.ticketNumber || 'Created'}.`);
      // Refresh in background so UI responds immediately
      Promise.resolve(onRefresh()).catch(() => {});
    } finally {
      submitRepairLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleConfirmOrReopen = async (ticketId: string, confirmed: boolean) => {
    await mobileApiFetch(`/maintenance/${ticketId}/tenant-feedback`, {
      method: 'POST',
      body: {
        confirmed,
        disputeOrReopenReason: confirmed ? null : 'Issue still needs follow-up attention.',
      },
    });
    await onRefresh();
  };

  const scopedTickets = maintenanceRequests.filter(
    (m) => !activeTenancy || m.tenancyId === activeTenancy.id
  );

  if (lightboxOpen) {
    return (
      <ImageLightboxModal
        visible
        images={lightboxImgs}
        onClose={() => setLightboxOpen(false)}
      />
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={styles.headerBetween}>
        <Text style={[styles.heading, { fontSize: fs(19) }]}>🛠️ Help, Repairs &amp; Notices</Text>
        <SecondaryButton icon="💬" label="Chat Landlord" onPress={onMessageLandlord} />
      </View>

      {/* Segmented Control */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity
          onPress={() => setSubTab('repairs')}
          style={[styles.segBtn, subTab === 'repairs' && styles.segBtnActive]}
        >
          <Text style={[styles.segText, subTab === 'repairs' && styles.segTextActive]}>
            🛠️ Repairs ({scopedTickets.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setSubTab('notices')}
          style={[styles.segBtn, subTab === 'notices' && styles.segBtnActive]}
        >
          <Text style={[styles.segText, subTab === 'notices' && styles.segTextActive]}>
            📢 Notices ({announcements.length})
          </Text>
        </TouchableOpacity>
      </View>

      {feedback ? (
        <View style={styles.noticeCard}>
          <Text style={{ fontWeight: '800', color: COLORS.deepGreen, fontSize: fs(13) }}>
            ✓ {feedback}
          </Text>
        </View>
      ) : null}

      {subTab === 'repairs' ? (
        <>
          {!creatingNew ? (
            <PrimaryButton
              icon="📸"
              label="＋ Report a Problem in My Apartment"
              onPress={() => setCreatingNew(true)}
            />
          ) : (
            <View style={styles.card}>
              <View style={styles.headerBetween}>
                <Text style={[styles.cardTitle, { fontSize: fs(16) }]}>
                  1. Tap What Needs Fixing
                </Text>
                <TouchableOpacity onPress={() => setCreatingNew(false)}>
                  <Text style={{ fontWeight: '800', color: COLORS.slate }}>Cancel</Text>
                </TouchableOpacity>
              </View>

              {/* 7 Large Illustrated Defect Category Cards */}
              <View style={styles.catGrid}>
                {MAINTENANCE_CATEGORY_CARDS.map((c) => {
                  const sel = category === c.value;
                  return (
                    <TouchableOpacity
                      key={c.value}
                      onPress={() => {
                        setCategory(c.value);
                        if (!title.trim()) setTitle(c.label);
                      }}
                      style={[styles.catCard, sel && styles.catCardActive]}
                    >
                      <Text style={{ fontSize: 24 }}>{c.icon}</Text>
                      <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: COLORS.charcoal }}>
                        {c.label}
                      </Text>
                      <Text style={{ fontSize: fs(10.5), color: COLORS.slate }}>{c.hint}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.cardTitle, { fontSize: fs(15), marginTop: 4 }]}>
                2. Add Defect Photos (Camera or Gallery)
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <SecondaryButton
                  icon="📸"
                  label="Snap Photo"
                  onPress={() => handlePickDefectPhoto(true)}
                  style={{ flex: 1 }}
                />
                <SecondaryButton
                  icon="🖼️"
                  label="Gallery"
                  onPress={() => handlePickDefectPhoto(false)}
                  style={{ flex: 1 }}
                />
              </View>
              {uploadingPhoto ? <ActivityIndicator size="small" color={COLORS.emerald} /> : null}
              {photoKeys.length > 0 ? (
                <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
                  {photoKeys.map((pk, idx) => (
                    <Image
                      key={idx}
                      source={{ uri: pk.previewUrl }}
                      style={{ width: 72, height: 72, borderRadius: 10 }}
                    />
                  ))}
                </ScrollView>
              ) : null}

              <View style={styles.headerBetween}>
                <Text style={[styles.cardTitle, { fontSize: fs(15) }]}>
                  3. Describe the Problem
                </Text>
                {isLiveSpeechRecognitionSupported() ? (
                  <TouchableOpacity onPress={handleVoiceDescribe} style={styles.voiceMiniBtn}>
                    <Text style={{ fontWeight: '800', color: COLORS.deepGreen, fontSize: fs(12) }}>
                      🎙️ {dictating ? 'Listening…' : 'Speak Description'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <FormField
                label="Short Title"
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. Kitchen sink pipe leaking"
              />
              <FormField
                label="What happened?"
                value={description}
                onChangeText={setDescription}
                placeholder="Explain in simple words where the problem is…"
                multiline
              />

              <PrimaryButton
                label="Submit Repair Report →"
                loading={submitting}
                disabled={!description.trim()}
                onPress={handleSubmitRepair}
              />
            </View>
          )}

          {scopedTickets.length === 0 ? (
            <EmptyStateCard
              icon="✨"
              title="No Repair Requests Yet"
              message="If anything spoils in your apartment, tap the button above to snap a photo and alert management."
            />
          ) : (
            scopedTickets.map((m) => {
              const photos: any[] = Array.isArray(m.photos) ? m.photos : [];
              const isDone = m.status === 'Resolved' || m.status === 'TenantConfirmation';
              const stepIdx = isDone
                ? 3
                : m.status === 'InProgress'
                ? 2
                : m.status === 'Assigned'
                ? 1
                : 0;
              const progressSteps = ['Logged', 'Assigned', 'In Progress', 'Completed'];

              return (
                <View key={m.id} style={styles.card}>
                  <View style={styles.headerBetween}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.microLabel}>
                        #{m.ticketNumber} · {m.category} ·{' '}
                        {m.initiatedBy === 'Landlord'
                          ? '🏢 Initiated by Landlord'
                          : '👤 Reported by You'}
                      </Text>
                      <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>{m.title}</Text>
                    </View>
                    <StatusBadge
                      label={
                        isDone
                          ? 'Completed'
                          : m.status === 'InProgress'
                          ? 'In Progress'
                          : m.status === 'Assigned'
                          ? 'Assigned'
                          : 'New'
                      }
                      tone={isDone ? 'success' : m.status === 'InProgress' ? 'info' : 'warning'}
                    />
                  </View>

                  {/* 4-Step Glossy Progress Bar */}
                  <View style={{ flexDirection: 'row', gap: 6, marginVertical: 2 }}>
                    {progressSteps.map((stepLbl, idx) => {
                      const reached = idx <= stepIdx;
                      return (
                        <View key={stepLbl} style={{ flex: 1, gap: 3 }}>
                          <View
                            style={{
                              height: 6,
                              borderRadius: 999,
                              backgroundColor: reached ? COLORS.emerald : '#D8DFDC',
                            }}
                          />
                          <Text
                            style={{
                              fontSize: fs(9.5),
                              fontWeight: '800',
                              color: reached ? COLORS.deepGreen : COLORS.slate,
                            }}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                          >
                            {stepLbl}
                          </Text>
                        </View>
                      );
                    })}
                  </View>

                  <Text style={{ fontSize: fs(13), color: COLORS.charcoal }}>{m.description}</Text>

                  {photos.length > 0 ? (
                    <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
                      {photos.map((ph, i) => (
                        <TouchableOpacity
                          key={i}
                          onPress={() => {
                            setLightboxImgs(photos.map((x) => ({ url: x.url })));
                            setLightboxOpen(true);
                          }}
                        >
                          <Image
                            source={{ uri: ph.url }}
                            style={{ width: 72, height: 72, borderRadius: 10 }}
                          />
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  ) : null}

                  {m.assignedContractorOrStaffName ? (
                    <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.deepGreen }}>
                      👷 Assigned Technician: {m.assignedContractorOrStaffName}
                      {m.assignedContractorPhone ? ` (${m.assignedContractorPhone})` : ''}
                    </Text>
                  ) : null}

                  {isDone && m.resolutionNotes ? (
                    <View
                      style={{
                        backgroundColor: '#ECFDF5',
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: '#6EE7B7',
                        padding: 10,
                      }}
                    >
                      <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.deepGreen }}>
                        ✓ Completed: {hideRepairCost(m.resolutionNotes)}
                      </Text>
                    </View>
                  ) : null}

                  {Array.isArray(m.updates) && m.updates.length > 0 ? (
                    <View style={{ borderTopWidth: 1, borderTopColor: '#EEF2EF', paddingTop: 8, gap: 4 }}>
                      {m.updates
                        .filter((up: any) => !isRepairCostOnlyUpdate(up.note))
                        .slice(-3)
                        .map((up: any) => (
                        <Text key={up.id} style={{ fontSize: fs(11), color: COLORS.slate }}>
                          • {hideRepairCost(up.note)}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </>
      ) : announcements.length === 0 ? (
        <EmptyStateCard
          icon="📢"
          title="No Building Announcements"
          message="Generator servicing, water maintenance, and security notices from your landlord appear here."
        />
      ) : (
        announcements.map((a) => {
          const isRead = Boolean(readAnnouncementIds[a.id]);
          return (
            <TouchableOpacity
              key={a.id}
              onPress={() => markNoticeRead(a.id)}
              activeOpacity={0.9}
              style={styles.card}
            >
              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>{a.title}</Text>
                  <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                    {formatShortDate(a.publishAtUtc || a.createdAtUtc)}
                  </Text>
                </View>
                <StatusBadge
                  label={isRead ? 'Read' : 'New Notice'}
                  tone={isRead ? 'neutral' : 'warning'}
                />
              </View>
              <Text style={{ fontSize: fs(13.5), color: COLORS.charcoal, lineHeight: 20 }}>
                {a.body}
              </Text>
              <ReadAloudButton speechText={`${a.title}. ${a.body}`} />
            </TouchableOpacity>
          );
        })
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
  subHeading: {
    fontWeight: '800',
    color: COLORS.forest,
    marginTop: 4,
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
  noticeCard: {
    backgroundColor: COLORS.softMint,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.emerald,
    padding: 13,
  },
  errCard: {
    backgroundColor: COLORS.errorBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.error,
    padding: 13,
  },
  previewBox: {
    padding: 14,
    gap: 3,
    ...FLAT_GLOSS.subCard,
  },
  consentCheckRow: {
    minHeight: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.inputBorder,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  checkSquare: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  directPayNotice: {
    backgroundColor: COLORS.warningBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.mutedGold,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  threeColBox: {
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
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  segBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBtnActive: {
    backgroundColor: COLORS.lightMint,
    borderColor: COLORS.emerald,
  },
  segText: {
    fontWeight: '700',
    color: COLORS.slate,
    fontSize: 13,
  },
  segTextActive: {
    fontWeight: '800',
    color: COLORS.deepGreen,
  },
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  catCard: {
    width: '48.2%',
    minHeight: 84,
    backgroundColor: COLORS.warmIvory,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 11,
    gap: 3,
  },
  catCardActive: {
    backgroundColor: COLORS.softMint,
    borderColor: COLORS.emerald,
    borderWidth: 2,
  },
  voiceMiniBtn: {
    minHeight: 38,
    paddingHorizontal: 11,
    borderRadius: 10,
    backgroundColor: COLORS.lightMint,
    justifyContent: 'center',
  },
});
