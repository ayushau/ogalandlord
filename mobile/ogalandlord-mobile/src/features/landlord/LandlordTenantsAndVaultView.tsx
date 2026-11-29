import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { COLORS, formatNaira, formatShortDate } from '../../theme/colors';
import {
  RENT_CYCLE_OPTIONS,
  TENANCY_DOCUMENT_CATEGORIES,
} from '../../constants/domainCatalogs';
import {
  appendMobileFileToFormData,
  mobileApiFetch,
  mobileMultipartUpload,
  resolveBackendUrl,
} from '../../lib/api';
import { openExternalUrlSafely } from '../../components/CommonUI';
import { usePreferences } from '../../i18n/translations';
import {
  ConfirmActionModal,
  DangerButton,
  EmptyStateCard,
  FormField,
  PickerModalField,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
  StepProgressHeader,
} from '../../design-system/DesignSystem';

type SubTab = 'ongoing' | 'tenants' | 'invitations' | 'past';

export const LandlordTenantsAndVaultView: React.FC<{
  organisationId: string | null;
  properties: any[];
  tenancies: any[];
  tenantsData: { tenants?: any[]; pendingInvitations?: any[] };
  onRefreshPortfolio: () => Promise<void>;
  onOpenDirectChatForTenancy: (tenancyId: string) => Promise<void>;
  preselectedRentOut?: { propertyId: string; unitId: string; stamp: number } | null;
}> = ({
  organisationId,
  properties,
  tenancies,
  tenantsData,
  onRefreshPortfolio,
  onOpenDirectChatForTenancy,
  preselectedRentOut,
}) => {
  const { fs } = usePreferences();
  const [subTab, setSubTab] = useState<SubTab>('ongoing');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Guided 4-Step Rent Out Apartment Wizard (12 BRS Preconditions — BR-LLD-004)
  const [rentOutOpen, setRentOutOpen] = useState(false);
  const [roStep, setRoStep] = useState(1);
  const [roPropertyId, setRoPropertyId] = useState('');
  const [roUnitId, setRoUnitId] = useState('');
  const [roFullName, setRoFullName] = useState('');
  const [roEmail, setRoEmail] = useState('');
  const [roPhone, setRoPhone] = useState('+234');
  const [roStartDate, setRoStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [roEndDate, setRoEndDate] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    d.setDate(d.getDate() - 1);
    return d.toISOString().slice(0, 10);
  });
  const [roRent, setRoRent] = useState('');
  const [roFrequency, setRoFrequency] = useState('Annual');
  const [roService, setRoService] = useState('0');
  const [roDeposit, setRoDeposit] = useState('0');
  const [roConditions, setRoConditions] = useState('');
  const [roAgreementFile, setRoAgreementFile] = useState<{
    uri: string;
    name: string;
    mimeType: string;
  } | null>(null);
  const [roConfirmedPaid, setRoConfirmedPaid] = useState(false);
  const [submittingRentOut, setSubmittingRentOut] = useState(false);

  // Tenancy Overview & Document Vault Modal (BR-LLD-005)
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewData, setOverviewData] = useState<any | null>(null);
  const [vaultDocCategory, setVaultDocCategory] = useState('MoveInInspection');
  const [vaultDocTitle, setVaultDocTitle] = useState('');
  const [vaultDocNotes, setVaultDocNotes] = useState('');
  const [vaultShareWithTenant, setVaultShareWithTenant] = useState(true);
  const [uploadingVaultDoc, setUploadingVaultDoc] = useState(false);
  const [deleteDocTarget, setDeleteDocTarget] = useState<{ tenancyId: string; docId: string; title: string } | null>(null);

  // Renewal Modal (BR-LLD-005)
  const [renewTarget, setRenewTarget] = useState<any | null>(null);
  const [rnStartDate, setRnStartDate] = useState('');
  const [rnEndDate, setRnEndDate] = useState('');
  const [rnRent, setRnRent] = useState('');
  const [rnService, setRnService] = useState('0');
  const [rnNotes, setRnNotes] = useState('');
  const [savingRenew, setSavingRenew] = useState(false);

  // Eligible vacant enabled apartments ONLY (prevents double allocation of occupied units!)
  const eligibleUnits = useMemo(() => {
    const list: Array<{
      unitId: string;
      propertyId: string;
      label: string;
      subtitle: string;
      unit: any;
    }> = [];
    for (const p of properties) {
      for (const u of p.units || []) {
        if (u.isEnabled !== false && !u.derivedOccupied) {
          list.push({
            unitId: u.id,
            propertyId: p.id,
            label: `${p.name} — ${u.unitNumber}`,
            subtitle: `${u.bedrooms} Bed · ${formatNaira(u.standardRentAmount)} (${u.rentFrequency})`,
            unit: u,
          });
        }
      }
    }
    return list;
  }, [properties]);

  useEffect(() => {
    if (preselectedRentOut && preselectedRentOut.stamp > 0) {
      openRentOutWizard(preselectedRentOut.propertyId, preselectedRentOut.unitId);
    }
  }, [preselectedRentOut?.stamp]);

  const openRentOutWizard = (propId?: string, unitId?: string) => {
    const match = unitId
      ? eligibleUnits.find((x) => x.unitId === unitId)
      : eligibleUnits[0];
    setRoStep(1);
    setRoPropertyId(match?.propertyId || propId || '');
    setRoUnitId(match?.unitId || unitId || '');
    setRoFullName('');
    setRoEmail('');
    setRoPhone('+234');
    setRoRent(match ? String(match.unit.standardRentAmount ?? '') : '');
    setRoFrequency(match?.unit?.rentFrequency || 'Annual');
    setRoService(match ? String(match.unit.annualServiceCharge ?? 0) : '0');
    setRoDeposit(match ? String(match.unit.cautionDepositAmount ?? 0) : '0');
    setRoConditions('');
    setRoAgreementFile(null);
    setRoConfirmedPaid(false);
    setRentOutOpen(true);
  };

  const pickAgreementDocument = async (fromCamera: boolean) => {
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setFeedback({ type: 'err', text: 'Camera permission was declined.' });
          return;
        }
        const img = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
        if (!img.canceled && img.assets?.length) {
          const a = img.assets[0];
          setRoAgreementFile({
            uri: a.uri,
            name: a.fileName || `signed-agreement-${Date.now()}.jpg`,
            mimeType: a.mimeType || 'image/jpeg',
          });
        }
        return;
      }

      const doc = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        copyToCacheDirectory: true,
      });
      if (!doc.canceled && doc.assets?.length) {
        const a = doc.assets[0];
        setRoAgreementFile({
          uri: a.uri,
          name: a.name || `signed-agreement-${Date.now()}.pdf`,
          mimeType: a.mimeType || 'application/pdf',
        });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Unable to select agreement file.' });
    }
  };

  const handleSubmitRentOut = async () => {
    if (!roUnitId || !roPropertyId) {
      setFeedback({ type: 'err', text: 'Please select an eligible vacant apartment.' });
      return;
    }
    if (!roFullName.trim() || !roEmail.trim() || !roPhone.trim()) {
      setFeedback({ type: 'err', text: 'Please enter tenant full name, email, and phone number.' });
      return;
    }
    if (!roAgreementFile) {
      setFeedback({
        type: 'err',
        text: 'Mandatory precondition: Please upload the signed Tenancy Agreement before creating this tenancy.',
      });
      return;
    }
    if (!roConfirmedPaid) {
      setFeedback({
        type: 'err',
        text: 'Mandatory precondition: Please confirm that rent and charges have already been paid directly to you.',
      });
      return;
    }

    setSubmittingRentOut(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('propertyId', roPropertyId);
      fd.append('unitId', roUnitId);
      fd.append('tenantFullName', roFullName.trim());
      fd.append('tenantEmail', roEmail.trim().toLowerCase());
      fd.append('tenantPhone', roPhone.trim());
      fd.append('startDateUtc', new Date(`${roStartDate}T00:00:00Z`).toISOString());
      fd.append('endDateUtc', new Date(`${roEndDate}T23:59:59Z`).toISOString());
      fd.append('rentAmount', String(Number(roRent) || 0));
      fd.append('rentFrequency', roFrequency);
      fd.append('serviceChargeAmount', String(Number(roService) || 0));
      fd.append('securityDepositAmount', String(Number(roDeposit) || 0));
      fd.append('confirmChargesPaid', 'true');
      if (roConditions.trim()) fd.append('specialConditions', roConditions.trim());
      await appendMobileFileToFormData(fd, 'agreementFile', roAgreementFile);

      const res = await mobileMultipartUpload<any>(
        '/tenancies/rent-out-with-agreement',
        fd,
        organisationId
      );

      setRentOutOpen(false);
      setFeedback({
        type: 'ok',
        text: `Tenancy created! Invitation code (${res?.invitationCode || 'sent'}) and signed agreement emailed to ${roEmail.trim()}.`,
      });
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not create tenancy.' });
    } finally {
      setSubmittingRentOut(false);
    }
  };

  const openTenancyOverview = async (tenancyId: string) => {
    setOverviewOpen(true);
    setLoadingOverview(true);
    try {
      const data = await mobileApiFetch<any>(`/tenancies/${tenancyId}/overview`, {
        organisationId,
      });
      setOverviewData(data);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Unable to load tenancy overview.' });
      setOverviewOpen(false);
    } finally {
      setLoadingOverview(false);
    }
  };

  const handleUploadVaultDocument = async () => {
    const tenancyId = overviewData?.tenancy?.id;
    if (!tenancyId) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.length) return;
      const asset = picked.assets[0];
      setUploadingVaultDoc(true);

      if (vaultDocCategory === 'SignedTenancyAgreement') {
        const fd = new FormData();
        fd.append('tenancyId', tenancyId);
        if (vaultDocTitle.trim()) fd.append('title', vaultDocTitle.trim());
        if (vaultDocNotes.trim()) fd.append('notes', vaultDocNotes.trim());
        await appendMobileFileToFormData(fd, 'file', {
          uri: asset.uri,
          name: asset.name || 'signed-agreement.pdf',
          mimeType: asset.mimeType || 'application/pdf',
        });
        await mobileMultipartUpload('/agreements/upload', fd, organisationId);
      } else {
        const fd = new FormData();
        fd.append(
          'title',
          vaultDocTitle.trim() ||
            TENANCY_DOCUMENT_CATEGORIES.find((c) => c.value === vaultDocCategory)?.label.replace(/^[^\s]+\s/, '') ||
            asset.name
        );
        fd.append('documentCategory', vaultDocCategory);
        if (vaultDocNotes.trim()) fd.append('notes', vaultDocNotes.trim());
        fd.append('isSharedWithTenant', vaultShareWithTenant ? 'true' : 'false');
        await appendMobileFileToFormData(fd, 'file', {
          uri: asset.uri,
          name: asset.name || 'document.pdf',
          mimeType: asset.mimeType || 'application/pdf',
        });
        await mobileMultipartUpload(`/tenancies/${tenancyId}/documents`, fd, organisationId);
      }

      setVaultDocTitle('');
      setVaultDocNotes('');
      await openTenancyOverview(tenancyId);
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not upload document.' });
    } finally {
      setUploadingVaultDoc(false);
    }
  };

  const handleOpenAgreementOrDocUrl = async (kind: 'agreement' | 'doc', tenancyId: string, itemId: string) => {
    try {
      const path =
        kind === 'agreement'
          ? `/agreements/${itemId}/file-url`
          : `/tenancies/${tenancyId}/documents/${itemId}/file-url`;
      const res = await mobileApiFetch<any>(path, { organisationId });
      const resolved = resolveBackendUrl(res?.url);
      if (resolved) await openExternalUrlSafely(resolved);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Unable to open document.' });
    }
  };

  const handleToggleShareWithTenant = async (tenancyId: string, doc: any) => {
    try {
      await mobileApiFetch(`/tenancies/${tenancyId}/documents/${doc.id}/share`, {
        method: 'PATCH',
        organisationId,
        body: { isSharedWithTenant: !doc.isSharedWithTenant },
      });
      await openTenancyOverview(tenancyId);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not update document sharing.' });
    }
  };

  const handleConfirmDeleteDoc = async () => {
    if (!deleteDocTarget) return;
    try {
      await mobileApiFetch(
        `/tenancies/${deleteDocTarget.tenancyId}/documents/${deleteDocTarget.docId}`,
        {
          method: 'DELETE',
          organisationId,
        }
      );
      const tId = deleteDocTarget.tenancyId;
      setDeleteDocTarget(null);
      await openTenancyOverview(tId);
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not delete document.' });
    }
  };

  const handleRegenerateInvite = async (tenancyId: string) => {
    try {
      const res = await mobileApiFetch<any>(`/tenancies/${tenancyId}/invitation/regenerate`, {
        method: 'POST',
        organisationId,
        body: { reason: 'Regenerated from Landlord Mobile App' },
      });
      setFeedback({
        type: 'ok',
        text: `New invitation code (${res?.invitationCode || 'sent'}) generated and emailed to tenant.`,
      });
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not regenerate code.' });
    }
  };

  const handleDeactivateInvite = async (tenancyId: string) => {
    try {
      await mobileApiFetch(`/tenancies/${tenancyId}/invitation/deactivate`, {
        method: 'POST',
        organisationId,
        body: { reason: 'Deactivated from Landlord Mobile App' },
      });
      setFeedback({ type: 'ok', text: 'Invitation code deactivated.' });
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not deactivate code.' });
    }
  };

  const openRenewModal = (tenancy: any) => {
    const oldEnd = tenancy.endDateUtc ? new Date(tenancy.endDateUtc) : new Date();
    const nextStart = new Date(oldEnd.getTime() + 86400000);
    const nextEnd = new Date(nextStart);
    nextEnd.setFullYear(nextEnd.getFullYear() + 1);
    nextEnd.setDate(nextEnd.getDate() - 1);

    setRenewTarget(tenancy);
    setRnStartDate(nextStart.toISOString().slice(0, 10));
    setRnEndDate(nextEnd.toISOString().slice(0, 10));
    setRnRent(String(tenancy.rentAmount ?? 0));
    setRnService(String(tenancy.serviceChargeAmount ?? 0));
    setRnNotes('');
  };

  const handleSaveRenewal = async () => {
    if (!renewTarget?.id) return;
    setSavingRenew(true);
    try {
      await mobileApiFetch(`/tenancies/${renewTarget.id}/renew`, {
        method: 'POST',
        organisationId,
        body: {
          newStartDateUtc: new Date(`${rnStartDate}T00:00:00Z`).toISOString(),
          newEndDateUtc: new Date(`${rnEndDate}T23:59:59Z`).toISOString(),
          newRentAmount: Number(rnRent) || 0,
          newServiceChargeAmount: Number(rnService) || 0,
          notes: rnNotes.trim() || 'Renewed via OgaLandLord Mobile',
        },
      });
      setRenewTarget(null);
      setFeedback({
        type: 'ok',
        text: 'Tenancy renewed with a new term version! Historical lease terms remain preserved.',
      });
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not renew tenancy.' });
    } finally {
      setSavingRenew(false);
    }
  };

  const ongoingTenancies = tenancies.filter((t) => t.isOngoing);
  const pastTenancies = tenancies.filter((t) => !t.isOngoing);
  const registeredTenants = Array.isArray(tenantsData?.tenants) ? tenantsData.tenants : [];
  const pendingTenanciesWithCode = tenancies.filter(
    (t) => !t.portalConsentAccepted || t.invitationCode
  );

  const selectedEligibleUnit = eligibleUnits.find((u) => u.unitId === roUnitId);

  return (
    <View style={{ gap: 14 }}>
      {feedback ? (
        <View
          style={[
            styles.feedbackBox,
            feedback.type === 'ok' ? styles.feedbackOk : styles.feedbackErr,
          ]}
        >
          <Text
            style={{
              flex: 1,
              fontSize: fs(12.5),
              fontWeight: '700',
              color: feedback.type === 'ok' ? COLORS.deepGreen : '#9F2D2D',
            }}
          >
            {feedback.type === 'ok' ? '✓ ' : '⚠ '}
            {feedback.text}
          </Text>
          <TouchableOpacity onPress={() => setFeedback(null)}>
            <Text style={{ fontWeight: '800', color: COLORS.slate }}>✕</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.headerBetween}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={[styles.heading, { fontSize: fs(17) }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            Tenants &amp; Leases
          </Text>
          <Text style={[styles.subText, { fontSize: fs(12) }]} numberOfLines={2}>
            Manage leases, invitations, renewals &amp; document vault
          </Text>
        </View>
        <PrimaryButton
          icon="🔑"
          label="Rent Out"
          onPress={() => openRentOutWizard()}
        />
      </View>

      {/* 4 Clear Filter Pills */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {[
          ['ongoing', `Ongoing (${ongoingTenancies.length})`],
          ['tenants', `Tenants (${registeredTenants.length})`],
          ['invitations', `Invites (${pendingTenanciesWithCode.length})`],
          ['past', `Past / Expired (${pastTenancies.length})`],
        ].map(([k, lbl]) => {
          const active = subTab === k;
          return (
            <TouchableOpacity
              key={k}
              onPress={() => setSubTab(k as SubTab)}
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

      {/* TAB 1 & 4: ONGOING OR PAST TENANCIES */}
      {subTab === 'ongoing' || subTab === 'past' ? (
        (subTab === 'ongoing' ? ongoingTenancies : pastTenancies).length === 0 ? (
          <EmptyStateCard
            icon="🔑"
            title={subTab === 'ongoing' ? 'No Active Tenancies Yet' : 'No Past Tenancies'}
            message={
              subTab === 'ongoing'
                ? 'Tap "Rent Out Flat" to allocate a vacant apartment, upload the signed agreement, and send your tenant an activation code.'
                : 'Completed or expired leases will appear here with their full historical terms preserved.'
            }
            actionLabel={subTab === 'ongoing' ? '🔑 Rent Out Apartment' : undefined}
            onAction={subTab === 'ongoing' ? () => openRentOutWizard() : undefined}
          />
        ) : (
          (subTab === 'ongoing' ? ongoingTenancies : pastTenancies).map((t) => (
            <View key={t.id} style={styles.card}>
              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { fontSize: fs(16) }]}>{t.tenantName}</Text>
                  <Text style={[styles.subText, { fontSize: fs(12.5) }]}>
                    🏠 {t.propertyName} — {t.unitNumber}
                  </Text>
                </View>
                <StatusBadge
                  label={t.displayStatus || t.status}
                  tone={
                    !t.isOngoing
                      ? 'neutral'
                      : (t.daysRemaining ?? 999) <= 60
                        ? 'warning'
                        : 'success'
                  }
                />
              </View>

              <View style={styles.summaryStrip}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.microLabel}>CONTRACTED RENT</Text>
                  <Text style={[styles.moneyText, { fontSize: fs(15.5) }]}>
                    {formatNaira(t.rentAmount)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.microLabel}>LEASE PERIOD</Text>
                  <Text style={{ fontSize: fs(12), fontWeight: '700', color: COLORS.charcoal }}>
                    {formatShortDate(t.startDateUtc)} – {formatShortDate(t.endDateUtc)}
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <StatusBadge
                  label={
                    t.portalConsentAccepted
                      ? 'Portal Activated'
                      : t.invitationCode
                        ? `Invite: ${t.invitationCode}`
                        : 'Awaiting Consent'
                  }
                  tone={t.portalConsentAccepted ? 'success' : 'warning'}
                  icon="🔑"
                />
                <StatusBadge
                  label={
                    t.hasAgreement
                      ? t.agreementConfirmedByTenant
                        ? 'Agreement Confirmed'
                        : 'Agreement Uploaded'
                      : 'No Agreement'
                  }
                  tone={t.hasAgreement ? 'info' : 'danger'}
                  icon="📄"
                />
              </View>

              <View style={{ gap: 8, marginTop: 4 }}>
                <PrimaryButton
                  icon="📂"
                  label="Tenancy Overview & Document Vault"
                  onPress={() => openTenancyOverview(t.id)}
                />
                {t.isOngoing || t.portalConsentAccepted ? (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {t.isOngoing ? (
                      <SecondaryButton
                        icon="🔄"
                        label="Renew Lease"
                        onPress={() => openRenewModal(t)}
                        style={{ flex: 1 }}
                      />
                    ) : null}
                    {t.portalConsentAccepted ? (
                      <SecondaryButton
                        icon="💬"
                        label="Message Tenant"
                        onPress={() => onOpenDirectChatForTenancy(t.id)}
                        style={{ flex: 1 }}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          ))
        )
      ) : null}

      {/* TAB 2: REGISTERED TENANT DIRECTORY */}
      {subTab === 'tenants' ? (
        registeredTenants.length === 0 ? (
          <EmptyStateCard
            icon="👥"
            title="No Tenants Registered Yet"
            message="Tenants appear here as soon as you allocate an apartment."
          />
        ) : (
          registeredTenants.map((tn: any) => (
            <View key={tn.id} style={styles.card}>
              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>{tn.fullName}</Text>
                  <Text style={[styles.subText, { fontSize: fs(12.5) }]}>
                    📧 {tn.email} · 📞 {tn.phoneNumber}
                  </Text>
                </View>
                <StatusBadge
                  label={tn.portalConsentAccepted ? 'Portal Linked' : 'Invite Pending'}
                  tone={tn.portalConsentAccepted ? 'success' : 'warning'}
                />
              </View>
              {tn.currentTenancy ? (
                <TouchableOpacity
                  onPress={() => openTenancyOverview(tn.currentTenancy.tenancyId)}
                  style={styles.summaryStrip}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: fs(13), fontWeight: '800', color: COLORS.forest }}>
                      {tn.currentTenancy.propertyName} — {tn.currentTenancy.unitNumber}
                    </Text>
                    <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                      {formatNaira(tn.currentTenancy.rentAmount)} · {tn.currentTenancy.displayStatus}
                    </Text>
                  </View>
                  <Text style={{ color: COLORS.emerald, fontWeight: '800' }}>Open ›</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ))
        )
      ) : null}

      {/* TAB 3: INVITATIONS MANAGEMENT */}
      {subTab === 'invitations' ? (
        pendingTenanciesWithCode.length === 0 ? (
          <EmptyStateCard
            icon="📩"
            title="No Pending Invitations"
            message="All active tenants have already accepted their portal invitations."
          />
        ) : (
          pendingTenanciesWithCode.map((t) => (
            <View key={t.id} style={styles.card}>
              <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>
                {t.tenantName} ({t.propertyName} — {t.unitNumber})
              </Text>
              <Text style={[styles.subText, { fontSize: fs(12.5) }]}>Sent to {t.tenantEmail}</Text>
              <View style={styles.codeDisplayBox}>
                <Text style={styles.microLabel}>ACTIVATION CODE</Text>
                <Text style={{ fontSize: fs(16), fontWeight: '900', color: COLORS.forest }}>
                  {t.invitationCode || (t.invitationDeactivated ? 'DEACTIVATED' : 'SENT VIA EMAIL')}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <SecondaryButton
                  label="↻ Regenerate Code"
                  onPress={() => handleRegenerateInvite(t.id)}
                  style={{ flex: 1 }}
                />
                {!t.invitationDeactivated ? (
                  <DangerButton
                    label="Deactivate"
                    onPress={() => handleDeactivateInvite(t.id)}
                  />
                ) : null}
              </View>
            </View>
          ))
        )
      ) : null}

      {/* MODAL A: GUIDED 4-STEP RENT OUT APARTMENT WIZARD (BR-LLD-004 — 12 Mandatory Steps) */}
      <Modal
        visible={rentOutOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setRentOutOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.headerBetween}>
              <Text style={[styles.heading, { fontSize: fs(17) }]}>🔑 Rent Out Apartment</Text>
              <TouchableOpacity onPress={() => setRentOutOpen(false)} style={styles.closeBtn}>
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 13, paddingVertical: 8 }}>
              {eligibleUnits.length === 0 ? (
                <EmptyStateCard
                  icon="🚪"
                  title="No Vacant Enabled Apartments"
                  message="All enabled apartments are currently occupied, or disabled. Add a new apartment or mark an existing one vacant first."
                />
              ) : roStep === 1 ? (
                <>
                  <StepProgressHeader
                    currentStep={1}
                    totalSteps={4}
                    stepTitle="Select Vacant Enabled Apartment"
                  />
                  <PickerModalField
                    label="Choose Vacant Apartment"
                    value={roUnitId}
                    options={eligibleUnits.map((u) => ({
                      value: u.unitId,
                      label: u.label,
                      subtitle: u.subtitle,
                    }))}
                    searchable
                    onSelect={(uId) => {
                      const found = eligibleUnits.find((x) => x.unitId === uId);
                      setRoUnitId(uId);
                      if (found) {
                        setRoPropertyId(found.propertyId);
                        setRoRent(String(found.unit.standardRentAmount ?? 0));
                        setRoService(String(found.unit.annualServiceCharge ?? 0));
                        setRoDeposit(String(found.unit.cautionDepositAmount ?? 0));
                        setRoFrequency(found.unit.rentFrequency || 'Annual');
                      }
                    }}
                  />
                  <PrimaryButton
                    label="Next: Tenant Information →"
                    disabled={!roUnitId}
                    onPress={() => setRoStep(2)}
                  />
                </>
              ) : roStep === 2 ? (
                <>
                  <StepProgressHeader
                    currentStep={2}
                    totalSteps={4}
                    stepTitle="Enter Tenant Details"
                  />
                  <FormField
                    label="Tenant Full Name"
                    value={roFullName}
                    onChangeText={setRoFullName}
                    placeholder="e.g. Amina Bello"
                    autoCapitalize="words"
                  />
                  <FormField
                    label="Tenant Email Address (Receives Invite Code)"
                    value={roEmail}
                    onChangeText={setRoEmail}
                    placeholder="amina.bello@email.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />
                  <FormField
                    label="Tenant Phone Number"
                    value={roPhone}
                    onChangeText={setRoPhone}
                    placeholder="+2348030000000"
                    keyboardType="phone-pad"
                  />
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <SecondaryButton label="← Back" onPress={() => setRoStep(1)} style={{ flex: 1 }} />
                    <PrimaryButton
                      label="Next: Lease & Rent →"
                      disabled={!roFullName.trim() || !roEmail.trim() || !roPhone.trim()}
                      onPress={() => setRoStep(3)}
                      style={{ flex: 1.5 }}
                    />
                  </View>
                </>
              ) : roStep === 3 ? (
                <>
                  <StepProgressHeader
                    currentStep={3}
                    totalSteps={4}
                    stepTitle="Lease Dates & Contracted Charges"
                  />
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <FormField
                        label="Start Date (YYYY-MM-DD)"
                        value={roStartDate}
                        onChangeText={setRoStartDate}
                        autoCapitalize="none"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <FormField
                        label="End Date (YYYY-MM-DD)"
                        value={roEndDate}
                        onChangeText={setRoEndDate}
                        autoCapitalize="none"
                      />
                    </View>
                  </View>

                  <PickerModalField
                    label="Rent Cycle"
                    value={roFrequency}
                    options={RENT_CYCLE_OPTIONS}
                    onSelect={setRoFrequency}
                  />

                  <FormField
                    label="Contracted Rent (₦)"
                    value={roRent}
                    onChangeText={setRoRent}
                    keyboardType="numeric"
                  />

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <FormField
                        label="Service Charge (₦)"
                        value={roService}
                        onChangeText={setRoService}
                        keyboardType="numeric"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <FormField
                        label="Caution Deposit (₦)"
                        value={roDeposit}
                        onChangeText={setRoDeposit}
                        keyboardType="numeric"
                      />
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <SecondaryButton label="← Back" onPress={() => setRoStep(2)} style={{ flex: 1 }} />
                    <PrimaryButton
                      label="Next: Agreement & Confirm →"
                      disabled={!(Number(roRent) > 0)}
                      onPress={() => setRoStep(4)}
                      style={{ flex: 1.5 }}
                    />
                  </View>
                </>
              ) : (
                <>
                  <StepProgressHeader
                    currentStep={4}
                    totalSteps={4}
                    stepTitle="Upload Agreement, Confirm Direct Payment & Submit"
                  />

                  {/* Mandatory Signed Agreement Upload */}
                  <View style={styles.agreementUploadCard}>
                    <Text style={{ fontSize: fs(13.5), fontWeight: '800', color: COLORS.charcoal }}>
                      1. Upload Signed Tenancy Agreement (Mandatory)
                    </Text>
                    {roAgreementFile ? (
                      <View style={styles.attachedFilePill}>
                        <Text style={{ flex: 1, fontSize: fs(12.5), fontWeight: '700', color: COLORS.deepGreen }}>
                          📄 {roAgreementFile.name}
                        </Text>
                        <TouchableOpacity onPress={() => setRoAgreementFile(null)}>
                          <Text style={{ color: COLORS.error, fontWeight: '800' }}>Change</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                        <PrimaryButton
                          icon="📎"
                          label="Pick PDF / File"
                          onPress={() => pickAgreementDocument(false)}
                          style={{ flex: 1 }}
                        />
                        <SecondaryButton
                          icon="📸"
                          label="Snap Photo"
                          onPress={() => pickAgreementDocument(true)}
                          style={{ flex: 1 }}
                        />
                      </View>
                    )}
                  </View>

                  {/* Mandatory Off-Platform Direct Payment Confirmation */}
                  <TouchableOpacity
                    accessible
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: roConfirmedPaid }}
                    onPress={() => setRoConfirmedPaid((v) => !v)}
                    activeOpacity={0.85}
                    style={[
                      styles.confirmCheckCard,
                      roConfirmedPaid && { borderColor: COLORS.emerald, backgroundColor: COLORS.softMint },
                    ]}
                  >
                    <View
                      style={[
                        styles.checkBoxSquare,
                        roConfirmedPaid && { backgroundColor: COLORS.emerald },
                      ]}
                    >
                      {roConfirmedPaid ? (
                        <Text style={{ color: COLORS.white, fontWeight: '900' }}>✓</Text>
                      ) : null}
                    </View>
                    <Text style={{ flex: 1, fontSize: fs(12.5), fontWeight: '700', color: COLORS.charcoal }}>
                      2. I confirm that {formatNaira(roRent)} rent and applicable charges have already been paid directly to me outside OgaLandLord.
                    </Text>
                  </TouchableOpacity>

                  {/* Review Summary */}
                  <View style={styles.reviewSummaryBox}>
                    <Text style={styles.microLabel}>REVIEW BEFORE CREATING TENANCY</Text>
                    <Text style={{ fontSize: fs(13), fontWeight: '800', color: COLORS.forest }}>
                      {selectedEligibleUnit?.label}
                    </Text>
                    <Text style={{ fontSize: fs(12.5), color: COLORS.charcoal }}>
                      Tenant: {roFullName} ({roEmail} · {roPhone})
                    </Text>
                    <Text style={{ fontSize: fs(12.5), color: COLORS.charcoal }}>
                      Dates: {roStartDate} to {roEndDate}
                    </Text>
                    <Text style={{ fontSize: fs(12.5), fontWeight: '700', color: COLORS.charcoal }}>
                      Rent: {formatNaira(roRent)} · Service: {formatNaira(roService)} · Deposit:{' '}
                      {formatNaira(roDeposit)}
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <SecondaryButton label="← Back" onPress={() => setRoStep(3)} style={{ flex: 1 }} />
                    <PrimaryButton
                      label="Submit Tenancy →"
                      loading={submittingRentOut}
                      disabled={!roAgreementFile || !roConfirmedPaid}
                      onPress={handleSubmitRentOut}
                      style={{ flex: 1.5 }}
                    />
                  </View>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL B: TENANCY OVERVIEW & 5-CATEGORY DOCUMENT VAULT (BR-LLD-005) */}
      <Modal
        visible={overviewOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setOverviewOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.headerBetween}>
              <Text style={[styles.heading, { fontSize: fs(17) }]}>
                📂 Tenancy Overview &amp; Vault
              </Text>
              <TouchableOpacity onPress={() => setOverviewOpen(false)} style={styles.closeBtn}>
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>

            {loadingOverview || !overviewData ? (
              <View style={{ padding: 30, alignItems: 'center' }}>
                <ActivityIndicator size="large" color={COLORS.emerald} />
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ gap: 12, paddingVertical: 8 }}>
                <View style={styles.reviewSummaryBox}>
                  <Text style={{ fontSize: fs(16), fontWeight: '800', color: COLORS.forest }}>
                    {overviewData.tenant?.fullName}
                  </Text>
                  <Text style={{ fontSize: fs(12.5), color: COLORS.charcoal }}>
                    {overviewData.propertyAndApartment?.propertyName} —{' '}
                    {overviewData.propertyAndApartment?.unitNumber}
                  </Text>
                  <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                    📧 {overviewData.tenant?.email} · 📞 {overviewData.tenant?.phoneNumber}
                  </Text>
                  <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: COLORS.charcoal, marginTop: 4 }}>
                    Term v{overviewData.tenancy?.currentTermVersion} · Rent:{' '}
                    {formatNaira(overviewData.tenancy?.rentAmount)} · Service:{' '}
                    {formatNaira(overviewData.tenancy?.serviceChargeAmount)}
                  </Text>
                </View>

                {/* Primary Signed Tenancy Agreement */}
                <Text style={styles.microLabel}>SIGNED TENANCY AGREEMENT</Text>
                {(overviewData.agreements || []).length === 0 ? (
                  <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
                    No agreement uploaded yet. Upload below under Signed Tenancy Agreement.
                  </Text>
                ) : (
                  (overviewData.agreements || []).map((agr: any) => (
                    <View key={agr.id} style={styles.vaultRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: fs(13.5), fontWeight: '800' }}>
                          📄 {agr.title} (v{agr.currentVersion})
                        </Text>
                        <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                          {agr.fileName || 'Agreement Document'} · {agr.status}
                        </Text>
                      </View>
                      <SecondaryButton
                        label="Open"
                        onPress={() =>
                          handleOpenAgreementOrDocUrl('agreement', overviewData.tenancy.id, agr.id)
                        }
                      />
                    </View>
                  ))
                )}

                {/* Supporting Vault Documents (Move-In Inspection, House Rules, Receipts, Addenda) */}
                <Text style={styles.microLabel}>SUPPORTING VAULT DOCUMENTS</Text>
                {(overviewData.documents || []).length === 0 ? (
                  <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
                    No supporting inspection, house rules, receipt, or addendum documents uploaded yet.
                  </Text>
                ) : (
                  (overviewData.documents || []).map((doc: any) => (
                    <View key={doc.id} style={styles.vaultDocCard}>
                      <View style={styles.headerBetween}>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: fs(13.5), fontWeight: '800' }}>
                            📎 {doc.title}
                          </Text>
                          <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                            {doc.documentCategory} · {doc.originalFileName}
                          </Text>
                        </View>
                        <StatusBadge
                          label={doc.isSharedWithTenant ? 'Shared w/ Tenant' : 'Private'}
                          tone={doc.isSharedWithTenant ? 'success' : 'neutral'}
                        />
                      </View>
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                        <TouchableOpacity
                          onPress={() =>
                            handleOpenAgreementOrDocUrl('doc', overviewData.tenancy.id, doc.id)
                          }
                          style={styles.smallVaultBtn}
                        >
                          <Text style={styles.smallVaultBtnText}>👁 Preview / Download</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleToggleShareWithTenant(overviewData.tenancy.id, doc)}
                          style={styles.smallVaultBtn}
                        >
                          <Text style={styles.smallVaultBtnText}>
                            {doc.isSharedWithTenant ? '🔒 Unshare' : '🔓 Share w/ Tenant'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() =>
                            setDeleteDocTarget({
                              tenancyId: overviewData.tenancy.id,
                              docId: doc.id,
                              title: doc.title,
                            })
                          }
                          style={[styles.smallVaultBtn, { backgroundColor: COLORS.errorBg }]}
                        >
                          <Text style={[styles.smallVaultBtnText, { color: COLORS.error }]}>
                            🗑️ Delete
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))
                )}

                {/* Upload New Document to Vault */}
                <View style={styles.agreementUploadCard}>
                  <Text style={{ fontSize: fs(13.5), fontWeight: '800', color: COLORS.charcoal }}>
                    ＋ Upload to Document Vault
                  </Text>
                  <PickerModalField
                    label="Document Category"
                    value={vaultDocCategory}
                    options={TENANCY_DOCUMENT_CATEGORIES}
                    onSelect={setVaultDocCategory}
                  />
                  <FormField
                    label="Document Title (Optional)"
                    value={vaultDocTitle}
                    onChangeText={setVaultDocTitle}
                    placeholder="e.g. Move-In Checklist — Jan 2026"
                  />
                  {vaultDocCategory !== 'SignedTenancyAgreement' ? (
                    <View style={styles.headerBetween}>
                      <Text style={{ fontSize: fs(13), fontWeight: '700' }}>
                        Share immediately with tenant?
                      </Text>
                      <Switch
                        value={vaultShareWithTenant}
                        onValueChange={setVaultShareWithTenant}
                        trackColor={{ false: '#CBD5D0', true: COLORS.emerald }}
                      />
                    </View>
                  ) : null}
                  <PrimaryButton
                    icon="📤"
                    label="Select PDF / Image & Upload"
                    loading={uploadingVaultDoc}
                    onPress={handleUploadVaultDocument}
                  />
                </View>

                {/* Historical Terms & Renewals (Preserved — Never Overwritten!) */}
                {(overviewData.tenancy?.terms || []).length > 1 ? (
                  <View style={{ gap: 6 }}>
                    <Text style={styles.microLabel}>HISTORICAL LEASE TERMS (PRESERVED)</Text>
                    {(overviewData.tenancy.terms || []).map((tm: any) => (
                      <View key={tm.id} style={styles.vaultRow}>
                        <Text style={{ fontSize: fs(12.5), fontWeight: '700' }}>
                          Version {tm.versionNumber}: {formatShortDate(tm.startDateUtc)} –{' '}
                          {formatShortDate(tm.endDateUtc)} · {formatNaira(tm.rentAmount)}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* MODAL C: RENEW TENANCY (PRESERVING HISTORICAL TERMS) */}
      <Modal
        visible={Boolean(renewTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setRenewTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.headerBetween}>
              <Text style={[styles.heading, { fontSize: fs(17) }]}>
                🔄 Renew Lease — {renewTarget?.tenantName}
              </Text>
              <TouchableOpacity onPress={() => setRenewTarget(null)} style={styles.closeBtn}>
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12, paddingVertical: 8 }}>
              <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
                Creates a new lease term version while keeping previous lease dates and rent records intact.
              </Text>
              <FormField
                label="New Start Date (YYYY-MM-DD)"
                value={rnStartDate}
                onChangeText={setRnStartDate}
                autoCapitalize="none"
              />
              <FormField
                label="New End Date (YYYY-MM-DD)"
                value={rnEndDate}
                onChangeText={setRnEndDate}
                autoCapitalize="none"
              />
              <FormField
                label="Renewed Rent Amount (₦)"
                value={rnRent}
                onChangeText={setRnRent}
                keyboardType="numeric"
              />
              <FormField
                label="Renewed Service Charge (₦)"
                value={rnService}
                onChangeText={setRnService}
                keyboardType="numeric"
              />
              <FormField
                label="Renewal Notes (Optional)"
                value={rnNotes}
                onChangeText={setRnNotes}
                placeholder="e.g. Mutual 12-month renewal"
              />
              <PrimaryButton
                label="Confirm Lease Renewal"
                loading={savingRenew}
                onPress={handleSaveRenewal}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>

      <ConfirmActionModal
        visible={Boolean(deleteDocTarget)}
        title="Delete Vault Document?"
        message={`Remove "${deleteDocTarget?.title}" from this tenancy's document vault?`}
        confirmLabel="Delete Document"
        destructive
        onConfirm={handleConfirmDeleteDoc}
        onCancel={() => setDeleteDocTarget(null)}
      />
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
  feedbackBox: {
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  feedbackOk: {
    backgroundColor: COLORS.softMint,
    borderColor: COLORS.emerald,
  },
  feedbackErr: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.error,
  },
  filterPill: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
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
  summaryStrip: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 14,
    padding: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  microLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.slate,
    letterSpacing: 0.4,
  },
  moneyText: {
    fontWeight: '900',
    color: COLORS.forest,
    marginTop: 2,
  },
  codeDisplayBox: {
    backgroundColor: COLORS.softMint,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.emerald,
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
  agreementUploadCard: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 13,
    gap: 8,
  },
  attachedFilePill: {
    backgroundColor: COLORS.softMint,
    borderRadius: 12,
    padding: 11,
    borderWidth: 1,
    borderColor: COLORS.emerald,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  confirmCheckCard: {
    minHeight: 58,
    backgroundColor: COLORS.white,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.inputBorder,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  checkBoxSquare: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewSummaryBox: {
    backgroundColor: COLORS.softMint,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.lightMint,
    gap: 3,
  },
  vaultRow: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 14,
    padding: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  vaultDocCard: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallVaultBtn: {
    minHeight: 38,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
  },
  smallVaultBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.forest,
  },
});
