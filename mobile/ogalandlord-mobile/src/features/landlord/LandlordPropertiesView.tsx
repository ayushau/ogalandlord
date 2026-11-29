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
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { COLORS, formatNaira, formatShortDate } from '../../theme/colors';
import {
  FURNISHING_OPTIONS,
  PROPERTY_CONDITION_OPTIONS,
  PROPERTY_TYPE_OPTIONS,
  RENT_CYCLE_OPTIONS,
  UTILITY_BILL_CATEGORIES,
  formatConditionLabel,
  formatPropertyTypeLabel,
} from '../../constants/domainCatalogs';
import { NIGERIA_STATES } from '../../constants/nigeriaStates';
import {
  appendMobileFileToFormData,
  loadCachedRead,
  mobileApiFetch,
  mobileMultipartUpload,
} from '../../lib/api';
import { usePreferences } from '../../i18n/translations';
import {
  ConfirmActionModal,
  DangerButton,
  EmptyStateCard,
  FormField,
  ImageLightboxModal,
  PickerModalField,
  PickerOption,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
} from '../../design-system/DesignSystem';

export const LandlordPropertiesView: React.FC<{
  organisationId: string | null;
  properties: any[];
  onRefreshPortfolio: () => Promise<void>;
  onStartRentOutForUnit: (propertyId: string, unit: any) => void;
  openAddPropertySignal?: number;
}> = ({
  organisationId,
  properties,
  onRefreshPortfolio,
  onStartRentOutForUnit,
  openAddPropertySignal = 0,
}) => {
  const { fs } = usePreferences();
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Authoritative 36 States + FCT & 774 LGAs
  const [stateOptions, setStateOptions] = useState<PickerOption[]>(
    NIGERIA_STATES.map((s) => ({ value: s, label: s }))
  );
  const [lgasByState, setLgasByState] = useState<Record<string, PickerOption[]>>({});
  const [loadingLgas, setLoadingLgas] = useState(false);

  // Add / Edit Property Modal
  const [propModalOpen, setPropModalOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<any | null>(null);
  const [pName, setPName] = useState('');
  const [pType, setPType] = useState('FlatApartment');
  const [pCondition, setPCondition] = useState('Good');
  const [pState, setPState] = useState('Lagos');
  const [pLga, setPLga] = useState('Eti-Osa');
  const [pNeighbourhood, setPNeighbourhood] = useState('');
  const [pEstate, setPEstate] = useState('');
  const [pStreet, setPStreet] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pYearBuilt, setPYearBuilt] = useState('2024');
  const [pParking, setPParking] = useState('2');
  const [pBorehole, setPBorehole] = useState(true);
  const [pSecurity, setPSecurity] = useState(true);
  const [pGenerator, setPGenerator] = useState(false);
  const [savingProp, setSavingProp] = useState(false);

  // Delete Property Confirm
  const [deletePropTarget, setDeletePropTarget] = useState<any | null>(null);
  const [deletingProp, setDeletingProp] = useState(false);

  // Add / Edit Apartment Modal
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<any | null>(null);
  const [uPropId, setUPropId] = useState('');
  const [uNumber, setUNumber] = useState('');
  const [uType, setUType] = useState('FlatApartment');
  const [uCondition, setUCondition] = useState('Good');
  const [uFurnishing, setUFurnishing] = useState('SemiFurnished');
  const [uBeds, setUBeds] = useState('2');
  const [uBaths, setUBaths] = useState('2');
  const [uToilets, setUToilets] = useState('3');
  const [uFloorArea, setUFloorArea] = useState('110');
  const [uRent, setURent] = useState('3500000');
  const [uCycle, setUCycle] = useState('Annual');
  const [uService, setUService] = useState('400000');
  const [uDeposit, setUDeposit] = useState('350000');
  const [uLegal, setULegal] = useState('0');
  const [uPublishMkt, setUPublishMkt] = useState(false);
  const [savingUnit, setSavingUnit] = useState(false);

  // Clone Apartment Modal
  const [cloneTargetUnit, setCloneTargetUnit] = useState<any | null>(null);
  const [cloneCount, setCloneCount] = useState('1');
  const [cloneCustomNumber, setCloneCustomNumber] = useState('');
  const [cloningUnit, setCloningUnit] = useState(false);

  // Mark Vacant Modal (with explicit Vacant Date — BR-LLD-003)
  const [vacantTargetUnit, setVacantTargetUnit] = useState<any | null>(null);
  const [vacantDateStr, setVacantDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [endActiveTenancyNow, setEndActiveTenancyNow] = useState(false);
  const [savingVacant, setSavingVacant] = useState(false);

  // Bills & Custom Charges Modal
  const [billsUnit, setBillsUnit] = useState<any | null>(null);
  const [billCategory, setBillCategory] = useState('Water');
  const [billName, setBillName] = useState('Borehole Water');
  const [billAmount, setBillAmount] = useState('15000');
  const [billCycle, setBillCycle] = useState('Monthly');
  const [chargeName, setChargeName] = useState('');
  const [chargeAmount, setChargeAmount] = useState('');
  const [chargeRefundable, setChargeRefundable] = useState(false);
  const [savingBillOrCharge, setSavingBillOrCharge] = useState(false);

  // 5-Picture Studio Modal & Full-Screen Lightbox (BR-LLD-003)
  const [studioUnit, setStudioUnit] = useState<any | null>(null);
  const [studioPhotos, setStudioPhotos] = useState<any[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [stagedImage, setStagedImage] = useState<{
    uri: string;
    name: string;
    mimeType: string;
  } | null>(null);
  const [stagedCaption, setStagedCaption] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [editingCaptionPhotoId, setEditingCaptionPhotoId] = useState<string | null>(null);
  const [editingCaptionText, setEditingCaptionText] = useState('');
  const [lightboxImages, setLightboxImages] = useState<Array<{ url: string; caption?: string | null }>>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Load 36 States + FCT & 774 LGAs from authoritative `/lookups/bootstrap`
  useEffect(() => {
    (async () => {
      try {
        const boot = await mobileApiFetch<any>('/lookups/bootstrap', {
          skipAuth: true,
          cacheKey: 'lookups_bootstrap',
        });
        applyBootstrapGeography(boot);
      } catch {
        const cached = await loadCachedRead<any>('lookups_bootstrap');
        if (cached) applyBootstrapGeography(cached);
      }
    })();
  }, []);

  useEffect(() => {
    if (openAddPropertySignal > 0) {
      openCreatePropertyModal();
    }
  }, [openAddPropertySignal]);

  const applyBootstrapGeography = (boot: any) => {
    const statesArr = Array.isArray(boot?.states) ? boot.states : [];
    if (statesArr.length > 0) {
      setStateOptions(
        statesArr.map((s: any) => ({
          value: s.name,
          label: s.name,
          subtitle: `${s.capitalCity || ''} · ${s.lgaCount || (s.lgas?.length ?? 0)} LGAs`,
        }))
      );
      const map: Record<string, PickerOption[]> = {};
      for (const s of statesArr) {
        if (Array.isArray(s.lgas)) {
          map[s.name] = s.lgas.map((l: any) => ({
            value: typeof l === 'string' ? l : l.name,
            label: typeof l === 'string' ? l : l.name,
          }));
        }
      }
      setLgasByState(map);
    }
  };

  const ensureLgasForState = async (stateName: string) => {
    if (!stateName || lgasByState[stateName]?.length) return;
    setLoadingLgas(true);
    try {
      const data = await mobileApiFetch<any>(
        `/lookups/states/${encodeURIComponent(stateName)}/lgas`,
        { skipAuth: true }
      );
      const list = Array.isArray(data?.lgas) ? data.lgas : [];
      if (list.length > 0) {
        setLgasByState((prev) => ({
          ...prev,
          [stateName]: list.map((l: any) => ({ value: l.name, label: l.name })),
        }));
        if (!list.some((l: any) => l.name === pLga)) {
          setPLga(list[0].name);
        }
      }
    } catch {
      // fallback keeps typed LGA
    } finally {
      setLoadingLgas(false);
    }
  };

  const openCreatePropertyModal = () => {
    setEditingProperty(null);
    setPName('');
    setPType('FlatApartment');
    setPCondition('Good');
    setPState('Lagos');
    setPLga('Eti-Osa');
    setPNeighbourhood('');
    setPEstate('');
    setPStreet('');
    setPDesc('');
    setPYearBuilt('2024');
    setPParking('2');
    setPBorehole(true);
    setPSecurity(true);
    setPGenerator(false);
    ensureLgasForState('Lagos');
    setPropModalOpen(true);
  };

  const openEditPropertyModal = (prop: any) => {
    setEditingProperty(prop);
    setPName(prop.name || '');
    setPType(prop.propertyType || 'FlatApartment');
    setPCondition(prop.condition || 'Good');
    setPState(prop.state || 'Lagos');
    setPLga(prop.cityOrLga || '');
    setPNeighbourhood(prop.neighbourhood || '');
    setPEstate(prop.estateOrLandmark || '');
    setPStreet(prop.streetAddress || '');
    setPDesc(prop.description || '');
    setPYearBuilt(String(prop.yearBuilt || 2023));
    setPParking(String(prop.parkingSpaces ?? 2));
    setPBorehole(Boolean(prop.hasBoreholeWater));
    setPSecurity(Boolean(prop.has24HrSecurity));
    setPGenerator(Boolean(prop.hasStandbyGenerator));
    ensureLgasForState(prop.state || 'Lagos');
    setPropModalOpen(true);
  };

  const handleSaveProperty = async () => {
    if (!pName.trim() || !pNeighbourhood.trim() || !pStreet.trim() || !pLga.trim()) {
      setFeedback({
        type: 'err',
        text: 'Please enter the property name, State, LGA, neighbourhood, and street address.',
      });
      return;
    }
    setSavingProp(true);
    setFeedback(null);
    try {
      if (editingProperty?.id) {
        await mobileApiFetch(`/properties/${editingProperty.id}`, {
          method: 'PUT',
          organisationId,
          body: {
            name: pName.trim(),
            propertyType: pType,
            condition: pCondition,
            status: 'Active',
            description: pDesc.trim() || `${pName.trim()} in ${pNeighbourhood.trim()}, ${pState}`,
            streetAddress: pStreet.trim(),
            estateOrLandmark: pEstate.trim() || null,
            neighbourhood: pNeighbourhood.trim(),
            cityOrLga: pLga.trim(),
            state: pState,
            yearBuilt: Number(pYearBuilt) || 2023,
            parkingSpaces: Number(pParking) || 0,
            hasBoreholeWater: pBorehole,
            has24HrSecurity: pSecurity,
            hasStandbyGenerator: pGenerator,
          },
        });
        setFeedback({ type: 'ok', text: `Updated "${pName.trim()}".` });
      } else {
        await mobileApiFetch('/properties', {
          method: 'POST',
          organisationId,
          body: {
            name: pName.trim(),
            propertyType: pType,
            condition: pCondition,
            description: pDesc.trim() || `${pName.trim()} in ${pNeighbourhood.trim()}, ${pState}`,
            streetAddress: pStreet.trim(),
            estateOrLandmark: pEstate.trim() || null,
            neighbourhood: pNeighbourhood.trim(),
            cityOrLga: pLga.trim(),
            state: pState,
            yearBuilt: Number(pYearBuilt) || 2024,
            parkingSpaces: Number(pParking) || 2,
            hasBoreholeWater: pBorehole,
            has24HrSecurity: pSecurity,
            hasStandbyGenerator: pGenerator,
          },
        });
        setFeedback({ type: 'ok', text: `Property "${pName.trim()}" added successfully.` });
      }
      setPropModalOpen(false);
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not save property.' });
    } finally {
      setSavingProp(false);
    }
  };

  const handleConfirmDeleteProperty = async () => {
    if (!deletePropTarget?.id) return;
    setDeletingProp(true);
    try {
      await mobileApiFetch(`/properties/${deletePropTarget.id}`, {
        method: 'DELETE',
        organisationId,
      });
      if (selectedPropertyId === deletePropTarget.id) setSelectedPropertyId(null);
      setDeletePropTarget(null);
      setFeedback({ type: 'ok', text: 'Property deleted successfully.' });
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Unable to delete property.' });
    } finally {
      setDeletingProp(false);
    }
  };

  const openAddUnitModal = (propId: string) => {
    setEditingUnit(null);
    setUPropId(propId);
    setUNumber('');
    setUType('FlatApartment');
    setUCondition('Good');
    setUFurnishing('SemiFurnished');
    setUBeds('2');
    setUBaths('2');
    setUToilets('3');
    setUFloorArea('110');
    setURent('3500000');
    setUCycle('Annual');
    setUService('400000');
    setUDeposit('350000');
    setULegal('0');
    setUPublishMkt(false);
    setUnitModalOpen(true);
  };

  const openEditUnitModal = (unit: any) => {
    setEditingUnit(unit);
    setUPropId(unit.propertyId);
    setUNumber(unit.unitNumber || '');
    setUType(unit.unitType || 'FlatApartment');
    setUCondition(unit.condition || 'Good');
    setUFurnishing(unit.furnishing || 'SemiFurnished');
    setUBeds(String(unit.bedrooms ?? 2));
    setUBaths(String(unit.bathrooms ?? 2));
    setUToilets(String(unit.toilets ?? 2));
    setUFloorArea(unit.floorAreaSqm ? String(unit.floorAreaSqm) : '');
    setURent(String(unit.standardRentAmount ?? 0));
    setUCycle(unit.rentFrequency || 'Annual');
    setUService(String(unit.annualServiceCharge ?? 0));
    setUDeposit(String(unit.cautionDepositAmount ?? 0));
    setULegal(String(unit.legalFeeAmount ?? 0));
    setUnitModalOpen(true);
  };

  const handleSaveUnit = async () => {
    if (!uPropId || !uNumber.trim() || !(Number(uRent) > 0)) {
      setFeedback({
        type: 'err',
        text: 'Please enter the apartment number/label and standard rent amount.',
      });
      return;
    }
    setSavingUnit(true);
    setFeedback(null);
    try {
      if (editingUnit?.id) {
        await mobileApiFetch(`/units/${editingUnit.id}`, {
          method: 'PUT',
          organisationId,
          body: {
            unitNumber: uNumber.trim(),
            unitType: uType,
            condition: uCondition,
            furnishing: uFurnishing,
            bedrooms: Number(uBeds) || 0,
            bathrooms: Number(uBaths) || 1,
            toilets: Number(uToilets) || 1,
            floorAreaSqm: uFloorArea.trim() ? Number(uFloorArea) : null,
            standardRentAmount: Number(uRent) || 0,
            rentFrequency: uCycle,
            annualServiceCharge: Number(uService) || 0,
            cautionDepositAmount: Number(uDeposit) || 0,
            legalFeeAmount: Number(uLegal) || 0,
            agencyFeeAmount: 0,
            isEnabled: editingUnit.isEnabled !== false,
          },
        });
        setFeedback({ type: 'ok', text: `Apartment "${uNumber.trim()}" updated.` });
      } else {
        await mobileApiFetch('/units', {
          method: 'POST',
          organisationId,
          body: {
            propertyId: uPropId,
            unitNumber: uNumber.trim(),
            unitType: uType,
            condition: uCondition,
            furnishing: uFurnishing,
            bedrooms: Number(uBeds) || 0,
            bathrooms: Number(uBaths) || 1,
            toilets: Number(uToilets) || 1,
            floorAreaSqm: uFloorArea.trim() ? Number(uFloorArea) : null,
            standardRentAmount: Number(uRent) || 0,
            rentFrequency: uCycle,
            annualServiceCharge: Number(uService) || 0,
            cautionDepositAmount: Number(uDeposit) || 0,
            legalFeeAmount: Number(uLegal) || 0,
            agencyFeeAmount: 0,
            publishToMarketplace: uPublishMkt,
            isEnabled: true,
            isMarkedVacant: true,
          },
        });
        setFeedback({ type: 'ok', text: `Apartment "${uNumber.trim()}" created.` });
      }
      setUnitModalOpen(false);
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not save apartment.' });
    } finally {
      setSavingUnit(false);
    }
  };

  const handleCloneUnit = async () => {
    if (!cloneTargetUnit?.id) return;
    setCloningUnit(true);
    try {
      const cnt = Math.min(20, Math.max(1, Number(cloneCount) || 1));
      await mobileApiFetch(`/units/${cloneTargetUnit.id}/clone`, {
        method: 'POST',
        organisationId,
        body: {
          count: cnt,
          newUnitNumber: cnt === 1 && cloneCustomNumber.trim() ? cloneCustomNumber.trim() : null,
        },
      });
      setCloneTargetUnit(null);
      setCloneCustomNumber('');
      setFeedback({
        type: 'ok',
        text: `Cloned ${cnt} apartment${cnt === 1 ? '' : 's'} with bills & charges.`,
      });
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not clone apartment.' });
    } finally {
      setCloningUnit(false);
    }
  };

  const handleToggleUnitEnabled = async (unit: any) => {
    try {
      await mobileApiFetch(`/units/${unit.id}/enabled`, {
        method: 'PATCH',
        organisationId,
        body: { isEnabled: !unit.isEnabled },
      });
      setFeedback({
        type: 'ok',
        text: !unit.isEnabled
          ? `${unit.unitNumber} enabled.`
          : `${unit.unitNumber} disabled.`,
      });
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not change apartment status.' });
    }
  };

  const handleConfirmMarkVacant = async () => {
    if (!vacantTargetUnit?.id) return;
    setSavingVacant(true);
    try {
      const parsedDate = vacantDateStr.trim()
        ? new Date(`${vacantDateStr.trim()}T00:00:00Z`).toISOString()
        : new Date().toISOString();
      await mobileApiFetch(`/units/${vacantTargetUnit.id}/vacant`, {
        method: 'PATCH',
        organisationId,
        body: {
          isVacant: true,
          vacantDateUtc: parsedDate,
          endActiveTenancyNow,
        },
      });
      setVacantTargetUnit(null);
      setEndActiveTenancyNow(false);
      setFeedback({
        type: 'ok',
        text: `Marked "${vacantTargetUnit.unitNumber}" vacant (Vacant date: ${vacantDateStr}).`,
      });
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Unable to update vacancy status.' });
    } finally {
      setSavingVacant(false);
    }
  };

  const handlePublishUnitToMarketplace = async (prop: any, unit: any) => {
    try {
      await mobileApiFetch('/listings', {
        method: 'POST',
        organisationId,
        body: {
          propertyId: prop.id,
          unitId: unit.id,
          title: `${unit.bedrooms}-Bedroom ${formatPropertyTypeLabel(unit.unitType)} at ${prop.name} (${unit.unitNumber})`,
          description:
            prop.description ||
            `Well-maintained ${unit.bedrooms}-bedroom apartment in ${prop.neighbourhood}, ${prop.state}.`,
          propertyType: unit.unitType || prop.propertyType || 'FlatApartment',
          condition: unit.condition || prop.condition || 'Good',
          furnishing: unit.furnishing || 'SemiFurnished',
          streetAddress: prop.streetAddress || '',
          estateName: prop.estateOrLandmark || null,
          neighbourhood: prop.neighbourhood || '',
          cityOrLga: prop.cityOrLga || '',
          state: prop.state || 'Lagos',
          bedrooms: unit.bedrooms || 1,
          bathrooms: unit.bathrooms || 1,
          toilets: unit.toilets || 1,
          floorAreaSqm: unit.floorAreaSqm || null,
          askingRent: unit.standardRentAmount || 0,
          serviceCharge: unit.annualServiceCharge || 0,
          cautionDeposit: unit.cautionDepositAmount || 0,
          rentFrequency: unit.rentFrequency || 'Annual',
          imageUrls: Array.isArray(unit.photos) ? unit.photos.map((ph: any) => ph.url) : [],
        },
      });
      setFeedback({
        type: 'ok',
        text: `"${unit.unitNumber}" published to the OgaLandLord Verified Marketplace.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err.message || 'Could not publish apartment to Marketplace.',
      });
    }
  };

  // Bills & Custom Charges Handlers
  const refreshBillsUnitFromProps = async (unitId: string) => {
    await onRefreshPortfolio();
    for (const p of properties) {
      const found = (p.units || []).find((u: any) => u.id === unitId);
      if (found) setBillsUnit(found);
    }
  };

  const handleAddBill = async () => {
    if (!billsUnit?.id || !billName.trim() || !(Number(billAmount) > 0)) return;
    setSavingBillOrCharge(true);
    try {
      await mobileApiFetch(`/units/${billsUnit.id}/bills`, {
        method: 'POST',
        organisationId,
        body: {
          billName: billName.trim(),
          category: billCategory,
          amount: Number(billAmount),
          cycle: billCycle,
          isMandatory: true,
        },
      });
      await onRefreshPortfolio();
      setBillsUnit(null);
      setFeedback({ type: 'ok', text: `Added recurring ${billName.trim()} bill.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Unable to add utility bill.' });
    } finally {
      setSavingBillOrCharge(false);
    }
  };

  const handleDeleteBill = async (unitId: string, billId: string) => {
    try {
      await mobileApiFetch(`/units/${unitId}/bills/${billId}`, {
        method: 'DELETE',
        organisationId,
      });
      await refreshBillsUnitFromProps(unitId);
      setBillsUnit(null);
      setFeedback({ type: 'ok', text: 'Recurring bill removed.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Unable to delete bill.' });
    }
  };

  const handleAddCustomCharge = async () => {
    if (!billsUnit?.id || !chargeName.trim() || !(Number(chargeAmount) > 0)) return;
    setSavingBillOrCharge(true);
    try {
      await mobileApiFetch(`/units/${billsUnit.id}/charges`, {
        method: 'POST',
        organisationId,
        body: {
          chargeName: chargeName.trim(),
          amount: Number(chargeAmount),
          isRefundable: chargeRefundable,
        },
      });
      setChargeName('');
      setChargeAmount('');
      await onRefreshPortfolio();
      setBillsUnit(null);
      setFeedback({ type: 'ok', text: 'Custom charge added to apartment.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Unable to add custom charge.' });
    } finally {
      setSavingBillOrCharge(false);
    }
  };

  const handleDeleteCustomCharge = async (unitId: string, chargeId: string) => {
    try {
      await mobileApiFetch(`/units/${unitId}/charges/${chargeId}`, {
        method: 'DELETE',
        organisationId,
      });
      await onRefreshPortfolio();
      setBillsUnit(null);
      setFeedback({ type: 'ok', text: 'Custom charge removed.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Unable to delete charge.' });
    }
  };

  // 5-Picture Upload Studio Handlers (BR-LLD-003)
  const openPhotoStudio = async (unit: any) => {
    setStudioUnit(unit);
    setStagedImage(null);
    setStagedCaption('');
    setLoadingPhotos(true);
    try {
      const res = await mobileApiFetch<any>(`/units/${unit.id}/photos`, { organisationId });
      setStudioPhotos(Array.isArray(res?.photos) ? res.photos : []);
    } catch {
      setStudioPhotos(Array.isArray(unit.photos) ? unit.photos : []);
    } finally {
      setLoadingPhotos(false);
    }
  };

  const pickPhotoFromCameraOrGallery = async (useCamera: boolean) => {
    try {
      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setFeedback({
            type: 'err',
            text: 'Camera permission was declined. Enable camera access or pick from your photo gallery.',
          });
          return;
        }
      }
      const res = useCamera
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ['images'],
            quality: 0.78,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.78,
          });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      const fileName = asset.fileName || `apartment-photo-${Date.now()}.jpg`;
      setStagedImage({
        uri: asset.uri,
        name: fileName,
        mimeType: asset.mimeType || 'image/jpeg',
      });
      setStagedCaption(
        studioPhotos.length === 0 ? 'Front / Living Room View' : `Room View ${studioPhotos.length + 1}`
      );
    } catch {
      setFeedback({ type: 'err', text: 'Could not open image picker.' });
    }
  };

  const handleUploadStagedStudioPhoto = async () => {
    if (!studioUnit?.id || !stagedImage) return;
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      await appendMobileFileToFormData(fd, 'file', stagedImage);
      const uploaded = await mobileMultipartUpload<any>(
        `/units/${studioUnit.id}/photos`,
        fd,
        organisationId
      );
      let nextList = Array.isArray(uploaded?.photos) ? uploaded.photos : [];
      // Save custom caption on the newly added last photo if entered
      if (stagedCaption.trim() && nextList.length > 0) {
        const newest = nextList[nextList.length - 1];
        const patched = await mobileApiFetch<any>(
          `/units/${studioUnit.id}/photos/${newest.id}`,
          {
            method: 'PATCH',
            organisationId,
            body: { caption: stagedCaption.trim() },
          }
        );
        if (Array.isArray(patched?.photos)) nextList = patched.photos;
      }
      setStudioPhotos(nextList);
      setStagedImage(null);
      setStagedCaption('');
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Photo upload failed.' });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleReorderOrCaptionPhoto = async (
    photoId: string,
    payload: { caption?: string; makePrimary?: boolean; moveDirection?: number }
  ) => {
    if (!studioUnit?.id) return;
    try {
      const updated = await mobileApiFetch<any>(
        `/units/${studioUnit.id}/photos/${photoId}`,
        {
          method: 'PATCH',
          organisationId,
          body: payload,
        }
      );
      if (Array.isArray(updated?.photos)) setStudioPhotos(updated.photos);
      setEditingCaptionPhotoId(null);
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not update photo.' });
    }
  };

  const handleDeleteStudioPhoto = async (photoId: string) => {
    if (!studioUnit?.id) return;
    try {
      const updated = await mobileApiFetch<any>(
        `/units/${studioUnit.id}/photos/${photoId}`,
        {
          method: 'DELETE',
          organisationId,
        }
      );
      setStudioPhotos(Array.isArray(updated?.photos) ? updated.photos : []);
      await onRefreshPortfolio();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Could not delete photo.' });
    }
  };

  const selectedProperty = properties.find((p) => p.id === selectedPropertyId) || null;
  const currentLgaOptions = lgasByState[pState] || [];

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

      {/* MASTER VIEW: PROPERTY DIRECTORY */}
      {!selectedProperty ? (
        <>
          <View style={styles.headerBetween}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={[styles.sectionHeading, { fontSize: fs(17) }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                Properties &amp; Apartments
              </Text>
              <Text style={[styles.sectionSub, { fontSize: fs(12) }]} numberOfLines={2}>
                Tap a property to manage flats, 5-photo gallery, bills &amp; vacancy
              </Text>
            </View>
            <PrimaryButton
              icon="＋"
              label="Add"
              onPress={openCreatePropertyModal}
              style={{ paddingHorizontal: 13 }}
            />
          </View>

          {properties.length === 0 ? (
            <EmptyStateCard
              icon="🏢"
              title="No Properties Registered Yet"
              message="Add your first building, duplex, or commercial property across any of Nigeria's 36 States + FCT and 774 LGAs."
              actionLabel="＋ Add Your First Property"
              onAction={openCreatePropertyModal}
            />
          ) : (
            properties.map((prop) => {
              const units = Array.isArray(prop.units) ? prop.units : [];
              return (
                <TouchableOpacity
                  key={prop.id}
                  onPress={() => setSelectedPropertyId(prop.id)}
                  activeOpacity={0.86}
                  style={styles.propCard}
                >
                  <View style={styles.headerBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.propName, { fontSize: fs(16) }]}>{prop.name}</Text>
                      <Text style={[styles.propLoc, { fontSize: fs(12.5) }]}>
                        📍 {prop.neighbourhood}, {prop.cityOrLga}, {prop.state}
                      </Text>
                    </View>
                    <StatusBadge
                      label={formatPropertyTypeLabel(prop.propertyType)}
                      tone="info"
                      icon="🏘️"
                    />
                  </View>

                  {/* Amenity & Unit Summary */}
                  <View style={styles.badgeWrapRow}>
                    <StatusBadge
                      label={`${units.length} Flat${units.length === 1 ? '' : 's'}`}
                      tone="neutral"
                      icon="🚪"
                    />
                    <StatusBadge
                      label={`${prop.occupiedUnits ?? 0} Occupied`}
                      tone="success"
                    />
                    <StatusBadge
                      label={`${prop.vacantUnits ?? 0} Vacant`}
                      tone={(prop.vacantUnits ?? 0) > 0 ? 'warning' : 'neutral'}
                      icon="🔑"
                    />
                  </View>

                  <View style={styles.propCardFooter}>
                    <Text style={{ fontSize: fs(12.5), fontWeight: '800', color: COLORS.deepGreen }}>
                      Open Apartments, Photos &amp; Bills →
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </>
      ) : (
        /* DETAIL VIEW: SELECTED PROPERTY + APARTMENT DIRECTORY */
        <View style={{ gap: 14 }}>
          <SecondaryButton
            label="← Back to All Properties"
            onPress={() => setSelectedPropertyId(null)}
          />

          <View style={styles.propDetailHero}>
            <View style={styles.headerBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.propName, { fontSize: fs(18) }]}>
                  {selectedProperty.name}
                </Text>
                <Text style={[styles.propLoc, { fontSize: fs(12.5) }]}>
                  📍 {selectedProperty.streetAddress}, {selectedProperty.neighbourhood},{' '}
                  {selectedProperty.cityOrLga}, {selectedProperty.state}
                </Text>
              </View>
              <StatusBadge
                label={formatConditionLabel(selectedProperty.condition)}
                tone="success"
              />
            </View>

            <View style={styles.badgeWrapRow}>
              <StatusBadge
                label={formatPropertyTypeLabel(selectedProperty.propertyType)}
                tone="info"
                icon="🏢"
              />
              {selectedProperty.hasBoreholeWater ? (
                <StatusBadge label="Borehole Water" tone="neutral" icon="💧" />
              ) : null}
              {selectedProperty.has24HrSecurity ? (
                <StatusBadge label="24hr Security" tone="neutral" icon="🛡️" />
              ) : null}
              {selectedProperty.hasStandbyGenerator ? (
                <StatusBadge label="Standby Generator" tone="neutral" icon="⚡" />
              ) : null}
              <StatusBadge
                label={`${selectedProperty.parkingSpaces ?? 0} Parking`}
                tone="neutral"
                icon="🚗"
              />
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
              <SecondaryButton
                icon="✏️"
                label="Edit Property"
                onPress={() => openEditPropertyModal(selectedProperty)}
                style={{ flex: 1 }}
              />
              <DangerButton
                icon="🗑️"
                label="Delete"
                onPress={() => setDeletePropTarget(selectedProperty)}
              />
            </View>
          </View>

          <View style={styles.headerBetween}>
            <Text style={[styles.sectionHeading, { fontSize: fs(17) }]}>
              Apartments ({(selectedProperty.units || []).length})
            </Text>
            <PrimaryButton
              icon="＋"
              label="Add Apartment"
              onPress={() => openAddUnitModal(selectedProperty.id)}
            />
          </View>

          {(selectedProperty.units || []).length === 0 ? (
            <EmptyStateCard
              icon="🚪"
              title="No Apartments in This Property"
              message="Add the apartments, shops, or offices inside this property so you can upload 5 pictures, set utility bills, or rent them out."
              actionLabel="＋ Add First Apartment"
              onAction={() => openAddUnitModal(selectedProperty.id)}
            />
          ) : (
            (selectedProperty.units || []).map((unit: any) => {
              const photos: any[] = Array.isArray(unit.photos) ? unit.photos : [];
              const bills: any[] = Array.isArray(unit.bills) ? unit.bills : [];
              const charges: any[] = Array.isArray(unit.otherCharges) ? unit.otherCharges : [];
              const isOccupied = Boolean(unit.derivedOccupied);
              const isEnabled = unit.isEnabled !== false;

              return (
                <View key={unit.id} style={styles.unitCard}>
                  {/* Cover Strip / Gallery Preview */}
                  {photos.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => {
                        setLightboxImages(photos.map((ph) => ({ url: ph.url, caption: ph.caption })));
                        setLightboxIndex(0);
                        setLightboxOpen(true);
                      }}
                      activeOpacity={0.88}
                    >
                      <Image
                        source={{ uri: photos[0].url }}
                        style={styles.unitCoverImg}
                        resizeMode="cover"
                      />
                      <View style={styles.photoCountOverlay}>
                        <Text style={{ color: COLORS.white, fontWeight: '800', fontSize: 11.5 }}>
                          📷 {photos.length}/5 Photos · Tap to View Full Screen
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ) : null}

                  <View style={styles.headerBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.propName, { fontSize: fs(16) }]}>
                        {unit.unitNumber}
                      </Text>
                      <Text style={[styles.propLoc, { fontSize: fs(12.5) }]}>
                        {unit.bedrooms} Bed · {unit.bathrooms} Bath · {unit.toilets} Toilet ·{' '}
                        {unit.furnishing}
                      </Text>
                    </View>

                    {!isEnabled ? (
                      <StatusBadge label="Disabled" tone="danger" icon="⏸" />
                    ) : isOccupied ? (
                      <StatusBadge label="Occupied" tone="success" icon="🏠" />
                    ) : (
                      <StatusBadge
                        label={
                          unit.vacantDateUtc
                            ? `Vacant (${formatShortDate(unit.vacantDateUtc)})`
                            : 'Vacant & Ready'
                        }
                        tone="warning"
                        icon="🔑"
                      />
                    )}
                  </View>

                  {/* Pricing Grid */}
                  <View style={styles.priceBox}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.microLabel}>STANDARD RENT ({unit.rentFrequency})</Text>
                      <Text style={[styles.priceMain, { fontSize: fs(16) }]}>
                        {formatNaira(unit.standardRentAmount)}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.microLabel}>SERVICE CHARGE</Text>
                      <Text style={[styles.priceSub, { fontSize: fs(14) }]}>
                        {formatNaira(unit.annualServiceCharge)}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.microLabel}>CAUTION DEPOSIT</Text>
                      <Text style={[styles.priceSub, { fontSize: fs(14) }]}>
                        {formatNaira(unit.cautionDepositAmount)}
                      </Text>
                    </View>
                  </View>

                  <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                    📋 {bills.length} Recurring Bill{bills.length === 1 ? '' : 's'} ·{' '}
                    {charges.length} Custom Charge{charges.length === 1 ? '' : 's'} · 📷{' '}
                    {photos.length}/5 Pictures
                  </Text>

                  {/* Primary Action Row */}
                  <View style={styles.unitBtnGrid}>
                    {!isOccupied && isEnabled ? (
                      <PrimaryButton
                        icon="🔑"
                        label="Rent Out"
                        onPress={() => onStartRentOutForUnit(selectedProperty.id, unit)}
                        style={{ flex: 1 }}
                      />
                    ) : null}
                    <SecondaryButton
                      icon="📷"
                      label={`5-Photo Studio (${photos.length}/5)`}
                      onPress={() => openPhotoStudio(unit)}
                      style={{ flex: 1 }}
                    />
                  </View>

                  {/* Secondary Management Actions */}
                  <View style={styles.unitActionChips}>
                    <TouchableOpacity
                      onPress={() => setBillsUnit(unit)}
                      style={styles.miniActionChip}
                    >
                      <Text style={styles.miniActionChipText}>💡 Bills &amp; Charges</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => openEditUnitModal(unit)}
                      style={styles.miniActionChip}
                    >
                      <Text style={styles.miniActionChipText}>✏️ Edit</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => {
                        setCloneTargetUnit(unit);
                        setCloneCount('1');
                        setCloneCustomNumber('');
                      }}
                      style={styles.miniActionChip}
                    >
                      <Text style={styles.miniActionChipText}>📑 Clone</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => {
                        setVacantTargetUnit(unit);
                        setVacantDateStr(new Date().toISOString().slice(0, 10));
                        setEndActiveTenancyNow(false);
                      }}
                      style={styles.miniActionChip}
                    >
                      <Text style={styles.miniActionChipText}>📅 Mark Vacant</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => handleToggleUnitEnabled(unit)}
                      style={styles.miniActionChip}
                    >
                      <Text style={styles.miniActionChipText}>
                        {isEnabled ? '⏸ Disable' : '▶ Enable'}
                      </Text>
                    </TouchableOpacity>

                    {!isOccupied && isEnabled ? (
                      <TouchableOpacity
                        onPress={() => handlePublishUnitToMarketplace(selectedProperty, unit)}
                        style={[styles.miniActionChip, { backgroundColor: COLORS.softMint }]}
                      >
                        <Text style={[styles.miniActionChipText, { color: COLORS.deepGreen }]}>
                          🌐 Publish Marketplace
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </View>
      )}

      {/* MODAL 1: ADD / EDIT PROPERTY (36 States + FCT & 774 LGAs, 12 Types, Conditions, Amenities) */}
      <Modal
        visible={propModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPropModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.headerBetween}>
              <Text style={[styles.sectionHeading, { fontSize: fs(17) }]}>
                {editingProperty ? 'Edit Property' : 'Add New Property'}
              </Text>
              <TouchableOpacity
                onPress={() => setPropModalOpen(false)}
                style={styles.closeBtn}
              >
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 500 }} contentContainerStyle={{ gap: 12, paddingVertical: 8 }}>
              <FormField
                label="Property Name"
                value={pName}
                onChangeText={setPName}
                placeholder="e.g. Orchid Court Apartments"
                autoCapitalize="words"
              />

              <PickerModalField
                label="Property Type (12 BRS Categories)"
                value={pType}
                options={PROPERTY_TYPE_OPTIONS}
                onSelect={setPType}
              />

              <PickerModalField
                label="Building Condition"
                value={pCondition}
                options={PROPERTY_CONDITION_OPTIONS}
                onSelect={setPCondition}
              />

              <PickerModalField
                label="Nigerian State (36 States + FCT)"
                value={pState}
                options={stateOptions}
                searchable
                onSelect={(st) => {
                  setPState(st);
                  const firstLga = lgasByState[st]?.[0]?.value || '';
                  setPLga(firstLga);
                  ensureLgasForState(st);
                }}
              />

              {loadingLgas ? (
                <ActivityIndicator size="small" color={COLORS.emerald} />
              ) : currentLgaOptions.length > 0 ? (
                <PickerModalField
                  label="Local Government Area (774 LGAs)"
                  value={pLga}
                  options={currentLgaOptions}
                  searchable
                  onSelect={setPLga}
                />
              ) : (
                <FormField
                  label="City / Local Government Area (LGA)"
                  value={pLga}
                  onChangeText={setPLga}
                  placeholder="e.g. Ikeja"
                />
              )}

              <FormField
                label="Neighbourhood / Area"
                value={pNeighbourhood}
                onChangeText={setPNeighbourhood}
                placeholder="e.g. Lekki Phase 1"
                autoCapitalize="words"
              />

              <FormField
                label="Estate or Landmark (Optional)"
                value={pEstate}
                onChangeText={setPEstate}
                placeholder="e.g. Royal Pine Estate"
                autoCapitalize="words"
              />

              <FormField
                label="Street Address"
                value={pStreet}
                onChangeText={setPStreet}
                placeholder="e.g. 14 Admiralty Way"
              />

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FormField
                    label="Year Built"
                    value={pYearBuilt}
                    onChangeText={setPYearBuilt}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FormField
                    label="Parking Spaces"
                    value={pParking}
                    onChangeText={setPParking}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              {/* Core BRS Amenities */}
              <View style={styles.amenityBox}>
                <Text style={[styles.microLabel, { marginBottom: 4 }]}>PROPERTY AMENITIES</Text>
                {[
                  ['💧 Borehole Water', pBorehole, setPBorehole],
                  ['🛡️ 24hr Security', pSecurity, setPSecurity],
                  ['⚡ Standby Generator', pGenerator, setPGenerator],
                ].map(([lbl, val, setter]: any) => (
                  <View key={lbl} style={styles.switchRow}>
                    <Text style={{ fontSize: fs(13.5), fontWeight: '700', color: COLORS.charcoal }}>
                      {lbl}
                    </Text>
                    <Switch
                      value={val}
                      onValueChange={setter}
                      trackColor={{ false: '#CBD5D0', true: COLORS.emerald }}
                    />
                  </View>
                ))}
              </View>

              <FormField
                label="Short Description (Optional)"
                value={pDesc}
                onChangeText={setPDesc}
                placeholder="Describe access roads, power & compound rules"
                multiline
              />
            </ScrollView>

            <PrimaryButton
              label={editingProperty ? 'Save Property Changes' : 'Save Property'}
              loading={savingProp}
              onPress={handleSaveProperty}
              style={{ marginTop: 10 }}
            />
          </View>
        </View>
      </Modal>

      {/* MODAL 2: ADD / EDIT APARTMENT */}
      <Modal
        visible={unitModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setUnitModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.headerBetween}>
              <Text style={[styles.sectionHeading, { fontSize: fs(17) }]}>
                {editingUnit ? `Edit ${editingUnit.unitNumber}` : 'Add Apartment / Unit'}
              </Text>
              <TouchableOpacity onPress={() => setUnitModalOpen(false)} style={styles.closeBtn}>
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 500 }} contentContainerStyle={{ gap: 12, paddingVertical: 8 }}>
              <FormField
                label="Apartment Label / Number"
                value={uNumber}
                onChangeText={setUNumber}
                placeholder="e.g. Flat 2A or Suite 4"
              />

              <PickerModalField
                label="Apartment Type"
                value={uType}
                options={PROPERTY_TYPE_OPTIONS}
                onSelect={setUType}
              />

              <PickerModalField
                label="Furnishing Level"
                value={uFurnishing}
                options={FURNISHING_OPTIONS}
                onSelect={setUFurnishing}
              />

              <PickerModalField
                label="Condition"
                value={uCondition}
                options={PROPERTY_CONDITION_OPTIONS}
                onSelect={setUCondition}
              />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FormField label="Bedrooms" value={uBeds} onChangeText={setUBeds} keyboardType="numeric" />
                </View>
                <View style={{ flex: 1 }}>
                  <FormField label="Bathrooms" value={uBaths} onChangeText={setUBaths} keyboardType="numeric" />
                </View>
                <View style={{ flex: 1 }}>
                  <FormField label="Toilets" value={uToilets} onChangeText={setUToilets} keyboardType="numeric" />
                </View>
              </View>

              <FormField
                label="Floor Area in sqm (Optional)"
                value={uFloorArea}
                onChangeText={setUFloorArea}
                keyboardType="numeric"
                placeholder="e.g. 120"
              />

              <PickerModalField
                label="Rent Billing Cycle"
                value={uCycle}
                options={RENT_CYCLE_OPTIONS}
                onSelect={setUCycle}
              />

              <FormField
                label="Standard Rent Amount (₦)"
                value={uRent}
                onChangeText={setURent}
                keyboardType="numeric"
                helperText="Settled directly between tenant & landlord off-platform."
              />

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FormField
                    label="Annual Service Charge (₦)"
                    value={uService}
                    onChangeText={setUService}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FormField
                    label="Caution Deposit (₦)"
                    value={uDeposit}
                    onChangeText={setUDeposit}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <FormField
                label="Legal Fee (₦)"
                value={uLegal}
                onChangeText={setULegal}
                keyboardType="numeric"
              />

              {!editingUnit ? (
                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: fs(13.5), fontWeight: '800', color: COLORS.charcoal }}>
                      🌐 Publish to Verified Marketplace
                    </Text>
                    <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                      List vacant apartment for verified house seekers
                    </Text>
                  </View>
                  <Switch
                    value={uPublishMkt}
                    onValueChange={setUPublishMkt}
                    trackColor={{ false: '#CBD5D0', true: COLORS.emerald }}
                  />
                </View>
              ) : null}
            </ScrollView>

            <PrimaryButton
              label={editingUnit ? 'Save Apartment Changes' : 'Create Apartment'}
              loading={savingUnit}
              onPress={handleSaveUnit}
              style={{ marginTop: 10 }}
            />
          </View>
        </View>
      </Modal>

      {/* MODAL 3: CLONE APARTMENT */}
      <Modal
        visible={Boolean(cloneTargetUnit)}
        transparent
        animationType="slide"
        onRequestClose={() => setCloneTargetUnit(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.headerBetween}>
              <Text style={[styles.sectionHeading, { fontSize: fs(17) }]}>
                📑 Clone "{cloneTargetUnit?.unitNumber}"
              </Text>
              <TouchableOpacity onPress={() => setCloneTargetUnit(null)} style={styles.closeBtn}>
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>
            <View style={{ gap: 12, marginTop: 8 }}>
              <Text style={{ fontSize: fs(13), color: COLORS.slate }}>
                Copies bedrooms, rent, service charge, caution deposit, recurring utility bills, and custom charges into new vacant apartment(s).
              </Text>
              <FormField
                label="How many copies? (1 to 20)"
                value={cloneCount}
                onChangeText={setCloneCount}
                keyboardType="numeric"
              />
              {Number(cloneCount) === 1 ? (
                <FormField
                  label="New Apartment Number (Optional — auto-numbered if blank)"
                  value={cloneCustomNumber}
                  onChangeText={setCloneCustomNumber}
                  placeholder="e.g. Flat 2B"
                />
              ) : null}
              <PrimaryButton
                label="Clone Apartment Now"
                loading={cloningUnit}
                onPress={handleCloneUnit}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 4: MARK APARTMENT VACANT WITH EXPLICIT VACANT DATE */}
      <Modal
        visible={Boolean(vacantTargetUnit)}
        transparent
        animationType="slide"
        onRequestClose={() => setVacantTargetUnit(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.headerBetween}>
              <Text style={[styles.sectionHeading, { fontSize: fs(17) }]}>
                📅 Mark "{vacantTargetUnit?.unitNumber}" Vacant
              </Text>
              <TouchableOpacity onPress={() => setVacantTargetUnit(null)} style={styles.closeBtn}>
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>
            <View style={{ gap: 12, marginTop: 8 }}>
              <FormField
                label="Explicit Vacant Date (YYYY-MM-DD)"
                value={vacantDateStr}
                onChangeText={setVacantDateStr}
                placeholder="2026-12-01"
                autoCapitalize="none"
              />
              {vacantTargetUnit?.derivedOccupied ? (
                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: fs(13), fontWeight: '800', color: COLORS.error }}>
                      End Active Tenancy Immediately?
                    </Text>
                    <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                      Closes the current ongoing lease on this apartment
                    </Text>
                  </View>
                  <Switch
                    value={endActiveTenancyNow}
                    onValueChange={setEndActiveTenancyNow}
                    trackColor={{ false: '#CBD5D0', true: COLORS.error }}
                  />
                </View>
              ) : null}
              <PrimaryButton
                label="Confirm Vacant Date"
                loading={savingVacant}
                onPress={handleConfirmMarkVacant}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 5: RECURRING UTILITY BILLS & CUSTOM CHARGES */}
      <Modal
        visible={Boolean(billsUnit)}
        transparent
        animationType="slide"
        onRequestClose={() => setBillsUnit(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.headerBetween}>
              <Text style={[styles.sectionHeading, { fontSize: fs(17) }]}>
                💡 Bills &amp; Charges — {billsUnit?.unitNumber}
              </Text>
              <TouchableOpacity onPress={() => setBillsUnit(null)} style={styles.closeBtn}>
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 500 }} contentContainerStyle={{ gap: 12, paddingVertical: 8 }}>
              <Text style={styles.microLabel}>EXISTING RECURRING UTILITY BILLS</Text>
              {(billsUnit?.bills || []).length === 0 ? (
                <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
                  No recurring utility bills configured yet.
                </Text>
              ) : (
                (billsUnit?.bills || []).map((b: any) => (
                  <View key={b.id} style={styles.listRowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: fs(13.5), fontWeight: '800' }}>
                        {b.billName} ({b.category})
                      </Text>
                      <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                        {formatNaira(b.amount)} · {b.cycle}
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => handleDeleteBill(billsUnit.id, b.id)}>
                      <Text style={{ color: COLORS.error, fontWeight: '800' }}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                ))
              )}

              <View style={styles.divider} />
              <Text style={styles.microLabel}>ADD RECURRING UTILITY BILL</Text>
              <PickerModalField
                label="Utility Category"
                value={billCategory}
                options={UTILITY_BILL_CATEGORIES}
                onSelect={(cat) => {
                  setBillCategory(cat);
                  setBillName(`${cat} Levy`);
                }}
              />
              <FormField
                label="Bill Name"
                value={billName}
                onChangeText={setBillName}
                placeholder="e.g. LAWMA Waste Levy"
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FormField
                    label="Amount (₦)"
                    value={billAmount}
                    onChangeText={setBillAmount}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <PickerModalField
                    label="Billing Cycle"
                    value={billCycle}
                    options={RENT_CYCLE_OPTIONS}
                    onSelect={setBillCycle}
                  />
                </View>
              </View>
              <PrimaryButton
                label="＋ Add Recurring Utility Bill"
                loading={savingBillOrCharge}
                onPress={handleAddBill}
              />

              <View style={styles.divider} />
              <Text style={styles.microLabel}>CUSTOM MOVE-IN / OTHER CHARGES</Text>
              {(billsUnit?.otherCharges || []).map((c: any) => (
                <View key={c.id} style={styles.listRowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: fs(13.5), fontWeight: '800' }}>{c.chargeName}</Text>
                    <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                      {formatNaira(c.amount)} · {c.isRefundable ? 'Refundable' : 'Non-refundable'}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => handleDeleteCustomCharge(billsUnit.id, c.id)}>
                    <Text style={{ color: COLORS.error, fontWeight: '800' }}>Remove</Text>
                  </TouchableOpacity>
                </View>
              ))}
              <FormField
                label="Custom Charge Name"
                value={chargeName}
                onChangeText={setChargeName}
                placeholder="e.g. Estate Gate Card Fee"
              />
              <FormField
                label="Charge Amount (₦)"
                value={chargeAmount}
                onChangeText={setChargeAmount}
                keyboardType="numeric"
              />
              <View style={styles.switchRow}>
                <Text style={{ fontSize: fs(13), fontWeight: '700' }}>Refundable Deposit?</Text>
                <Switch
                  value={chargeRefundable}
                  onValueChange={setChargeRefundable}
                  trackColor={{ false: '#CBD5D0', true: COLORS.emerald }}
                />
              </View>
              <SecondaryButton
                label="＋ Add Custom Charge"
                onPress={handleAddCustomCharge}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL 6: DEDICATED FIVE-PICTURE UPLOAD STUDIO (BR-LLD-003) */}
      <Modal
        visible={Boolean(studioUnit)}
        transparent
        animationType="slide"
        onRequestClose={() => setStudioUnit(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.headerBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sectionHeading, { fontSize: fs(17) }]}>
                  📷 5-Picture Studio — {studioUnit?.unitNumber}
                </Text>
                <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                  {studioPhotos.length}/5 uploaded · First picture is the cover photo
                </Text>
              </View>
              <TouchableOpacity onPress={() => setStudioUnit(null)} style={styles.closeBtn}>
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 12, paddingVertical: 8 }}>
              {/* Camera / Gallery Picker Buttons */}
              {studioPhotos.length < 5 && !stagedImage ? (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <PrimaryButton
                    icon="📸"
                    label="Take Camera Photo"
                    onPress={() => pickPhotoFromCameraOrGallery(true)}
                    style={{ flex: 1 }}
                  />
                  <SecondaryButton
                    icon="🖼️"
                    label="Pick From Gallery"
                    onPress={() => pickPhotoFromCameraOrGallery(false)}
                    style={{ flex: 1 }}
                  />
                </View>
              ) : null}

              {/* Preview + Caption Step Before Cloud Upload */}
              {stagedImage ? (
                <View style={styles.stagedPhotoCard}>
                  <Image
                    source={{ uri: stagedImage.uri }}
                    style={{ width: '100%', height: 170, borderRadius: 12 }}
                    resizeMode="cover"
                  />
                  <FormField
                    label="Add Photo Caption"
                    value={stagedCaption}
                    onChangeText={setStagedCaption}
                    placeholder="e.g. Spacious Living Room with POP Ceiling"
                  />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <SecondaryButton
                      label="Cancel"
                      onPress={() => setStagedImage(null)}
                      style={{ flex: 1 }}
                    />
                    <PrimaryButton
                      label="Upload to Cloud →"
                      loading={uploadingPhoto}
                      onPress={handleUploadStagedStudioPhoto}
                      style={{ flex: 1.5 }}
                    />
                  </View>
                </View>
              ) : null}

              {loadingPhotos ? (
                <ActivityIndicator size="large" color={COLORS.emerald} />
              ) : studioPhotos.length === 0 ? (
                <EmptyStateCard
                  icon="🖼️"
                  title="No Apartment Photos Yet"
                  message="Upload up to 5 clear photos (living room, bedroom, kitchen, bathroom, compound) to build trust with prospective tenants."
                />
              ) : (
                studioPhotos.map((ph, idx) => (
                  <View key={ph.id} style={styles.studioItemCard}>
                    <TouchableOpacity
                      onPress={() => {
                        setLightboxImages(
                          studioPhotos.map((x) => ({ url: x.url, caption: x.caption }))
                        );
                        setLightboxIndex(idx);
                        setLightboxOpen(true);
                      }}
                    >
                      <Image
                        source={{ uri: ph.url }}
                        style={styles.studioThumb}
                        resizeMode="cover"
                      />
                    </TouchableOpacity>

                    <View style={{ flex: 1, gap: 6 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <StatusBadge
                          label={idx === 0 ? '★ Cover Photo' : `Slot ${idx + 1} of 5`}
                          tone={idx === 0 ? 'success' : 'neutral'}
                        />
                      </View>

                      {editingCaptionPhotoId === ph.id ? (
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <TextInput
                            value={editingCaptionText}
                            onChangeText={setEditingCaptionText}
                            style={[styles.inlineCaptionInput, { flex: 1 }]}
                            placeholder="Enter caption"
                          />
                          <TouchableOpacity
                            onPress={() =>
                              handleReorderOrCaptionPhoto(ph.id, { caption: editingCaptionText })
                            }
                            style={styles.miniActionChip}
                          >
                            <Text style={styles.miniActionChipText}>Save</Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <Text style={{ fontSize: fs(13), fontWeight: '700', color: COLORS.charcoal }}>
                          {ph.caption || 'No caption'}
                        </Text>
                      )}

                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => {
                            setEditingCaptionPhotoId(ph.id);
                            setEditingCaptionText(ph.caption || '');
                          }}
                          style={styles.miniActionChip}
                        >
                          <Text style={styles.miniActionChipText}>✏️ Caption</Text>
                        </TouchableOpacity>

                        {idx > 0 ? (
                          <TouchableOpacity
                            onPress={() =>
                              handleReorderOrCaptionPhoto(ph.id, { makePrimary: true })
                            }
                            style={styles.miniActionChip}
                          >
                            <Text style={styles.miniActionChipText}>★ Make Cover</Text>
                          </TouchableOpacity>
                        ) : null}

                        {idx > 0 ? (
                          <TouchableOpacity
                            onPress={() =>
                              handleReorderOrCaptionPhoto(ph.id, { moveDirection: -1 })
                            }
                            style={styles.miniActionChip}
                          >
                            <Text style={styles.miniActionChipText}>↑</Text>
                          </TouchableOpacity>
                        ) : null}

                        {idx < studioPhotos.length - 1 ? (
                          <TouchableOpacity
                            onPress={() =>
                              handleReorderOrCaptionPhoto(ph.id, { moveDirection: 1 })
                            }
                            style={styles.miniActionChip}
                          >
                            <Text style={styles.miniActionChipText}>↓</Text>
                          </TouchableOpacity>
                        ) : null}

                        <TouchableOpacity
                          onPress={() => handleDeleteStudioPhoto(ph.id)}
                          style={[styles.miniActionChip, { backgroundColor: COLORS.errorBg }]}
                        >
                          <Text style={[styles.miniActionChipText, { color: COLORS.error }]}>
                            🗑️ Delete
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <ConfirmActionModal
        visible={Boolean(deletePropTarget)}
        title="Delete Property Permanently?"
        message={`Are you sure you want to delete "${deletePropTarget?.name}" and its apartments and cloud photos? This action cannot be undone.`}
        confirmLabel="Yes, Delete"
        destructive
        loading={deletingProp}
        onConfirm={handleConfirmDeleteProperty}
        onCancel={() => setDeletePropTarget(null)}
      />

      <ImageLightboxModal
        visible={lightboxOpen}
        images={lightboxImages}
        initialIndex={lightboxIndex}
        onClose={() => setLightboxOpen(false)}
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
  sectionHeading: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  sectionSub: {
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
  propCard: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 15,
    gap: 10,
  },
  propDetailHero: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 16,
    gap: 10,
  },
  propName: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  propLoc: {
    color: COLORS.slate,
    marginTop: 2,
  },
  badgeWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  propCardFooter: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
  },
  unitCard: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
  },
  unitCoverImg: {
    width: '100%',
    height: 155,
    borderRadius: 14,
  },
  photoCountOverlay: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(18, 61, 50, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  priceBox: {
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
  priceMain: {
    fontWeight: '900',
    color: COLORS.forest,
    marginTop: 2,
  },
  priceSub: {
    fontWeight: '800',
    color: COLORS.charcoal,
    marginTop: 2,
  },
  unitBtnGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  unitActionChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  miniActionChip: {
    minHeight: 40,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
    backgroundColor: COLORS.warmIvory,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
  },
  miniActionChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.charcoal,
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
  amenityBox: {
    backgroundColor: COLORS.warmIvory,
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  switchRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  listRowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.warmIvory,
    borderRadius: 12,
    padding: 11,
    gap: 8,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 4,
  },
  stagedPhotoCard: {
    backgroundColor: COLORS.softMint,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.emerald,
    padding: 12,
    gap: 10,
  },
  studioItemCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: COLORS.warmIvory,
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  studioThumb: {
    width: 88,
    height: 88,
    borderRadius: 12,
  },
  inlineCaptionInput: {
    minHeight: 40,
    backgroundColor: COLORS.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.inputBorder,
    paddingHorizontal: 10,
    fontSize: 13,
  },
});
