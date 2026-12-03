import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import { COLORS, FLAT_GLOSS, formatNaira, formatShortDate } from '../../theme/colors';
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
  AppIcon,
  ConfirmActionModal,
  DangerButton,
  EmptyStateCard,
  FormField,
  MobileSubScreenHeader,
  PickerModalField,
  PrimaryButton,
  SecondaryButton,
  SegmentedTabBar,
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

  // Edit Tenant Information & Resend Invitation Code State
  const [editTenantTarget, setEditTenantTarget] = useState<{
    tenantId: string;
    tenancyId?: string | null;
    portalConsentAccepted?: boolean;
    propertyUnitLabel?: string;
  } | null>(null);
  const [etFullName, setEtFullName] = useState('');
  const [etEmail, setEtEmail] = useState('');
  const [etPhone, setEtPhone] = useState('');
  const [etOccupation, setEtOccupation] = useState('');
  const [etEmergencyName, setEtEmergencyName] = useState('');
  const [etEmergencyPhone, setEtEmergencyPhone] = useState('');
  const [etResendAfterSave, setEtResendAfterSave] = useState(false);
  const [savingEditTenant, setSavingEditTenant] = useState(false);
  const [resendingTenancyId, setResendingTenancyId] = useState<string | null>(null);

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

  const handleResendInvite = async (tenancyId: string, fallbackEmail?: string) => {
    setResendingTenancyId(tenancyId);
    setFeedback(null);
    try {
      const res = await mobileApiFetch<any>(`/tenancies/${tenancyId}/invitation/resend`, {
        method: 'POST',
        organisationId,
        body: { reason: 'Resent from Landlord Mobile App' },
      });
      setFeedback({
        type: 'ok',
        text: `Invitation code (${res?.invitationCode || 'sent'}) resent to ${res?.tenantEmail || fallbackEmail || 'tenant'}.`,
      });
      if (overviewOpen && overviewData?.tenancy?.id === tenancyId) {
        await openTenancyOverview(tenancyId);
      }
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not resend invitation code.' });
    } finally {
      setResendingTenancyId(null);
    }
  };

  const openEditTenant = (input: {
    tenantId: string;
    tenancyId?: string | null;
    fullName?: string;
    email?: string;
    phoneNumber?: string;
    employerOrOccupation?: string | null;
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    portalConsentAccepted?: boolean;
    propertyUnitLabel?: string;
  }) => {
    setFeedback(null);
    setEditTenantTarget({
      tenantId: input.tenantId,
      tenancyId: input.tenancyId ?? null,
      portalConsentAccepted: Boolean(input.portalConsentAccepted),
      propertyUnitLabel: input.propertyUnitLabel,
    });
    setEtFullName(input.fullName || '');
    setEtEmail(input.email || '');
    setEtPhone(input.phoneNumber || '');
    setEtOccupation(input.employerOrOccupation || '');
    setEtEmergencyName(input.emergencyContactName || '');
    setEtEmergencyPhone(input.emergencyContactPhone || '');
    setEtResendAfterSave(false);
  };

  const handleSaveEditTenant = async () => {
    if (!editTenantTarget) return;
    if (!etFullName.trim() || !etEmail.trim() || !etPhone.trim()) {
      setFeedback({ type: 'err', text: 'Full name, email, and phone number are required.' });
      return;
    }
    setSavingEditTenant(true);
    setFeedback(null);
    try {
      const updated = await mobileApiFetch<any>(`/tenants/${editTenantTarget.tenantId}`, {
        method: 'PUT',
        organisationId,
        body: {
          fullName: etFullName.trim(),
          email: etEmail.trim().toLowerCase(),
          phoneNumber: etPhone.trim(),
          employerOrOccupation: etOccupation.trim() || null,
          emergencyContactName: etEmergencyName.trim() || null,
          emergencyContactPhone: etEmergencyPhone.trim() || null,
        },
      });

      let msg = `Tenant information updated for ${updated?.fullName || etFullName.trim()}.`;

      if (
        etResendAfterSave &&
        !editTenantTarget.portalConsentAccepted &&
        editTenantTarget.tenancyId
      ) {
        const resendRes = await mobileApiFetch<any>(
          `/tenancies/${editTenantTarget.tenancyId}/invitation/resend`,
          {
            method: 'POST',
            organisationId,
            body: { reason: 'Resent after updating tenant information on mobile' },
          }
        );
        msg = `Tenant info updated and invitation code (${resendRes?.invitationCode || 'sent'}) resent to ${resendRes?.tenantEmail || etEmail.trim()}.`;
      }

      const ovId = overviewOpen ? overviewData?.tenancy?.id : null;
      setEditTenantTarget(null);
      setFeedback({ type: 'ok', text: msg });
      if (ovId) {
        await openTenancyOverview(ovId);
      }
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not update tenant information.' });
    } finally {
      setSavingEditTenant(false);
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
          notes: rnNotes.trim() || 'Renewed via Oga-Landlord Mobile',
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

  if (rentOutOpen) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title="Rent Out Apartment"
          subtitle="Allocate a vacant apartment, upload signed agreement & send invite code"
          backLabel="Back to Tenancies"
          onBack={() => setRentOutOpen(false)}
        />
        <View style={{ padding: 14, gap: 13, ...FLAT_GLOSS.card }}>
          {eligibleUnits.length === 0 ? (
            <EmptyStateCard
              icon="home"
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
                icon="arrow-right"
                label="Next: Tenant Information"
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
                <SecondaryButton icon="arrow-left" label="Back" onPress={() => setRoStep(1)} style={{ flex: 1 }} />
                <PrimaryButton
                  icon="arrow-right"
                  label="Next: Lease & Rent"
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
                <SecondaryButton icon="arrow-left" label="Back" onPress={() => setRoStep(2)} style={{ flex: 1 }} />
                <PrimaryButton
                  icon="arrow-right"
                  label="Next: Agreement"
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

              <View style={styles.agreementUploadCard}>
                <Text style={{ fontSize: fs(13.5), fontWeight: '800', color: COLORS.charcoal }}>
                  1. Upload Signed Tenancy Agreement (Mandatory)
                </Text>
                {roAgreementFile ? (
                  <View style={styles.attachedFilePill}>
                    <Text style={{ flex: 1, fontSize: fs(12.5), fontWeight: '700', color: COLORS.deepGreen }}>
                      {roAgreementFile.name}
                    </Text>
                    <TouchableOpacity onPress={() => setRoAgreementFile(null)}>
                      <Text style={{ color: COLORS.error, fontWeight: '800' }}>Change</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                    <PrimaryButton
                      icon="paperclip"
                      label="Pick PDF / File"
                      onPress={() => pickAgreementDocument(false)}
                      style={{ flex: 1 }}
                    />
                    <SecondaryButton
                      icon="camera"
                      label="Snap Photo"
                      onPress={() => pickAgreementDocument(true)}
                      style={{ flex: 1 }}
                    />
                  </View>
                )}
              </View>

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
                <SecondaryButton icon="arrow-left" label="Back" onPress={() => setRoStep(3)} style={{ flex: 1 }} />
                <PrimaryButton
                  icon="check"
                  label="Submit Tenancy"
                  loading={submittingRentOut}
                  disabled={!roAgreementFile || !roConfirmedPaid}
                  onPress={handleSubmitRentOut}
                  style={{ flex: 1.5 }}
                />
              </View>
            </>
          )}
        </View>
      </View>
    );
  }

  if (editTenantTarget) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title="Edit Tenant Information"
          subtitle={
            editTenantTarget.propertyUnitLabel ||
            'Update tenant contact details and optional emergency / occupation info'
          }
          backLabel={overviewOpen ? 'Back to Overview' : 'Back to Tenancies'}
          onBack={() => setEditTenantTarget(null)}
        />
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
          </View>
        ) : null}
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
          <FormField
            label="Full Name *"
            value={etFullName}
            onChangeText={setEtFullName}
            placeholder="e.g. Chinedu Okafor"
          />
          <FormField
            label="Email Address *"
            value={etEmail}
            onChangeText={setEtEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="tenant@example.com"
          />
          <FormField
            label="Phone Number *"
            value={etPhone}
            onChangeText={setEtPhone}
            keyboardType="phone-pad"
            placeholder="+2348012345678"
          />
          <FormField
            label="Occupation / Employer (Optional)"
            value={etOccupation}
            onChangeText={setEtOccupation}
            placeholder="e.g. Engineer, Acme Nigeria Ltd"
          />
          <FormField
            label="Emergency Contact Name (Optional)"
            value={etEmergencyName}
            onChangeText={setEtEmergencyName}
            placeholder="e.g. Ada Okafor"
          />
          <FormField
            label="Emergency Contact Phone (Optional)"
            value={etEmergencyPhone}
            onChangeText={setEtEmergencyPhone}
            keyboardType="phone-pad"
            placeholder="+2348098765432"
          />

          {!editTenantTarget.portalConsentAccepted && editTenantTarget.tenancyId ? (
            <View
              style={[
                styles.headerBetween,
                {
                  backgroundColor: '#FFFBEB',
                  borderColor: '#FDE68A',
                  borderWidth: 1,
                  borderRadius: 12,
                  padding: 12,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: '#92400E' }}>
                  Resend Invitation Code After Saving
                </Text>
                <Text style={{ fontSize: fs(11.5), color: '#78350F', marginTop: 2 }}>
                  Tenancy is not yet linked. Email the code to{' '}
                  {etEmail.trim() || 'the updated email'}.
                </Text>
              </View>
              <Switch
                value={etResendAfterSave}
                onValueChange={setEtResendAfterSave}
                trackColor={{ false: '#CBD5D0', true: COLORS.emerald }}
              />
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SecondaryButton
              label="Cancel"
              onPress={() => setEditTenantTarget(null)}
              disabled={savingEditTenant}
              style={{ flex: 1 }}
            />
            <PrimaryButton
              icon="check"
              label={
                etResendAfterSave && !editTenantTarget.portalConsentAccepted
                  ? 'Save & Resend Code'
                  : 'Save Changes'
              }
              loading={savingEditTenant}
              onPress={handleSaveEditTenant}
              style={{ flex: 1.5 }}
            />
          </View>
        </View>
      </View>
    );
  }

  if (overviewOpen) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title="Tenancy Overview & Document Vault"
          subtitle="Signed agreements, supporting inspection documents & historical lease terms"
          backLabel="Back to Tenancies"
          onBack={() => setOverviewOpen(false)}
        />

        {loadingOverview || !overviewData ? (
          <View style={{ padding: 30, alignItems: 'center', ...FLAT_GLOSS.card }}>
            <ActivityIndicator size="large" color={COLORS.emerald} />
          </View>
        ) : (
          <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
            <View style={styles.reviewSummaryBox}>
              <Text style={{ fontSize: fs(16), fontWeight: '800', color: COLORS.forest }}>
                {overviewData.tenant?.fullName}
              </Text>
              <Text style={{ fontSize: fs(12.5), color: COLORS.charcoal }}>
                {overviewData.propertyAndApartment?.propertyName} —{' '}
                {overviewData.propertyAndApartment?.unitNumber}
              </Text>
              <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                {overviewData.tenant?.email} · {overviewData.tenant?.phoneNumber}
              </Text>
              <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: COLORS.charcoal, marginTop: 4 }}>
                Term v{overviewData.tenancy?.currentTermVersion} · Rent:{' '}
                {formatNaira(overviewData.tenancy?.rentAmount)} · Service:{' '}
                {formatNaira(overviewData.tenancy?.serviceChargeAmount)}
              </Text>
              {overviewData.tenant?.employerOrOccupation ? (
                <Text style={{ fontSize: fs(11.5), color: COLORS.slate, marginTop: 2 }}>
                  Occupation: {overviewData.tenant.employerOrOccupation}
                </Text>
              ) : null}
              {overviewData.tenant?.emergencyContactName ? (
                <Text style={{ fontSize: fs(11.5), color: COLORS.slate, marginTop: 2 }}>
                  Emergency Contact: {overviewData.tenant.emergencyContactName}
                  {overviewData.tenant.emergencyContactPhone
                    ? ` (${overviewData.tenant.emergencyContactPhone})`
                    : ''}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                <SecondaryButton
                  icon="edit"
                  label="Edit Tenant Info"
                  onPress={() =>
                    openEditTenant({
                      tenantId: overviewData.tenant?.id,
                      tenancyId: overviewData.tenancy?.id,
                      fullName: overviewData.tenant?.fullName,
                      email: overviewData.tenant?.email,
                      phoneNumber: overviewData.tenant?.phoneNumber,
                      employerOrOccupation: overviewData.tenant?.employerOrOccupation,
                      emergencyContactName: overviewData.tenant?.emergencyContactName,
                      emergencyContactPhone: overviewData.tenant?.emergencyContactPhone,
                      portalConsentAccepted: overviewData.tenant?.portalConsentAccepted,
                      propertyUnitLabel: `${overviewData.propertyAndApartment?.propertyName} — ${overviewData.propertyAndApartment?.unitNumber}`,
                    })
                  }
                  style={{ flex: 1 }}
                />
                {!overviewData.tenant?.portalConsentAccepted && overviewData.tenancy?.id ? (
                  <PrimaryButton
                    icon="send"
                    label="Resend Code"
                    loading={resendingTenancyId === overviewData.tenancy.id}
                    onPress={() =>
                      handleResendInvite(overviewData.tenancy.id, overviewData.tenant?.email)
                    }
                    style={{ flex: 1 }}
                  />
                ) : null}
              </View>
            </View>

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
                      {agr.title} (v{agr.currentVersion})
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
                        {doc.title}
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
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    <TouchableOpacity
                      onPress={() =>
                        handleOpenAgreementOrDocUrl('doc', overviewData.tenancy.id, doc.id)
                      }
                      style={styles.smallVaultBtn}
                    >
                      <Text style={styles.smallVaultBtnText}>Preview / Download</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleToggleShareWithTenant(overviewData.tenancy.id, doc)}
                      style={styles.smallVaultBtn}
                    >
                      <Text style={styles.smallVaultBtnText}>
                        {doc.isSharedWithTenant ? 'Unshare' : 'Share w/ Tenant'}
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
                        Delete
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}

            <View style={styles.agreementUploadCard}>
              <Text style={{ fontSize: fs(13.5), fontWeight: '800', color: COLORS.charcoal }}>
                Upload to Document Vault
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
                icon="upload"
                label="Select PDF / Image & Upload"
                loading={uploadingVaultDoc}
                onPress={handleUploadVaultDocument}
              />
            </View>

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
          </View>
        )}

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
  }

  if (renewTarget) {
    return (
      <View style={{ gap: 12 }}>
        <MobileSubScreenHeader
          title={`Renew Lease — ${renewTarget.tenantName}`}
          subtitle="Creates a new lease term version while keeping historical lease dates and rent records intact."
          backLabel="Back to Tenancies"
          onBack={() => setRenewTarget(null)}
        />
        <View style={{ padding: 14, gap: 12, ...FLAT_GLOSS.card }}>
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
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SecondaryButton label="Cancel" onPress={() => setRenewTarget(null)} style={{ flex: 1 }} />
            <PrimaryButton
              label="Confirm Renewal"
              loading={savingRenew}
              onPress={handleSaveRenewal}
              style={{ flex: 1.4 }}
            />
          </View>
        </View>
      </View>
    );
  }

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

      <View style={[styles.headerBetween, { flexWrap: 'wrap' }]}>
        <View style={{ flex: 1, minWidth: 180 }}>
          <Text style={[styles.heading, { fontSize: fs(17.5) }]}>
            Tenants &amp; Leases
          </Text>
          <Text style={[styles.subText, { fontSize: fs(12) }]}>
            Manage leases, invitations, renewals &amp; document vault
          </Text>
        </View>
        <PrimaryButton
          icon="key"
          label="Rent Out Apartment"
          onPress={() => openRentOutWizard()}
        />
      </View>

      {/* Structured 2x2 Fixed-Width Segmented Sub-Tab Navigation */}
      <SegmentedTabBar
        activeKey={subTab}
        onSelect={(next) => setSubTab(next)}
        columns={2}
        items={[
          { key: 'ongoing', label: 'Ongoing', count: ongoingTenancies.length },
          { key: 'tenants', label: 'Tenants', count: registeredTenants.length },
          { key: 'invitations', label: 'Invites', count: pendingTenanciesWithCode.length },
          { key: 'past', label: 'Past / Expired', count: pastTenancies.length },
        ]}
      />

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
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <SecondaryButton
                    icon="edit"
                    label="Edit Tenant"
                    onPress={() =>
                      openEditTenant({
                        tenantId: t.tenantId,
                        tenancyId: t.id,
                        fullName: t.tenantName,
                        email: t.tenantEmail,
                        phoneNumber: t.tenantPhone,
                        employerOrOccupation: t.tenantEmployerOrOccupation,
                        emergencyContactName: t.tenantEmergencyContactName,
                        emergencyContactPhone: t.tenantEmergencyContactPhone,
                        portalConsentAccepted: t.portalConsentAccepted,
                        propertyUnitLabel: `${t.propertyName} — ${t.unitNumber}`,
                      })
                    }
                    style={{ flex: 1 }}
                  />
                  {!t.portalConsentAccepted ? (
                    <PrimaryButton
                      icon="send"
                      label="Resend Code"
                      loading={resendingTenancyId === t.id}
                      onPress={() => handleResendInvite(t.id, t.tenantEmail)}
                      style={{ flex: 1 }}
                    />
                  ) : null}
                </View>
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
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                <SecondaryButton
                  icon="edit"
                  label="Edit Tenant"
                  onPress={() =>
                    openEditTenant({
                      tenantId: tn.id,
                      tenancyId: tn.currentTenancy?.tenancyId ?? null,
                      fullName: tn.fullName,
                      email: tn.email,
                      phoneNumber: tn.phoneNumber,
                      employerOrOccupation: tn.employerOrOccupation,
                      emergencyContactName: tn.emergencyContactName,
                      emergencyContactPhone: tn.emergencyContactPhone,
                      portalConsentAccepted: tn.portalConsentAccepted,
                      propertyUnitLabel: tn.currentTenancy
                        ? `${tn.currentTenancy.propertyName} — ${tn.currentTenancy.unitNumber}`
                        : undefined,
                    })
                  }
                  style={{ flex: 1 }}
                />
                {!tn.portalConsentAccepted && tn.currentTenancy?.tenancyId ? (
                  <PrimaryButton
                    icon="send"
                    label="Resend Code"
                    loading={resendingTenancyId === tn.currentTenancy.tenancyId}
                    onPress={() => handleResendInvite(tn.currentTenancy.tenancyId, tn.email)}
                    style={{ flex: 1 }}
                  />
                ) : null}
              </View>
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
                {!t.portalConsentAccepted ? (
                  <PrimaryButton
                    icon="send"
                    label="Resend Code"
                    loading={resendingTenancyId === t.id}
                    onPress={() => handleResendInvite(t.id, t.tenantEmail)}
                    style={{ flex: 1 }}
                  />
                ) : null}
                <SecondaryButton
                  icon="edit"
                  label="Edit Tenant"
                  onPress={() =>
                    openEditTenant({
                      tenantId: t.tenantId,
                      tenancyId: t.id,
                      fullName: t.tenantName,
                      email: t.tenantEmail,
                      phoneNumber: t.tenantPhone,
                      employerOrOccupation: t.tenantEmployerOrOccupation,
                      emergencyContactName: t.tenantEmergencyContactName,
                      emergencyContactPhone: t.tenantEmergencyContactPhone,
                      portalConsentAccepted: t.portalConsentAccepted,
                      propertyUnitLabel: `${t.propertyName} — ${t.unitNumber}`,
                    })
                  }
                  style={{ flex: 1 }}
                />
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
    minHeight: 42,
    paddingHorizontal: 14,
    paddingVertical: 9,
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
  card: {
    padding: 15,
    gap: 10,
    ...FLAT_GLOSS.card,
  },
  cardTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  summaryStrip: {
    padding: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    ...FLAT_GLOSS.subCard,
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
    padding: 12,
    ...FLAT_GLOSS.subCard,
  },
  smallVaultBtn: {
    minHeight: 38,
    paddingHorizontal: 10,
    paddingVertical: 7,
    justifyContent: 'center',
    ...FLAT_GLOSS.secondaryButton,
    borderRadius: 10,
  },
  smallVaultBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.forest,
  },
});
