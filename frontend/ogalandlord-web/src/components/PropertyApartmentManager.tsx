import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  ExternalLink,
  Images,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  Maximize2,
  Plus,
  Power,
  Receipt,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatNaira } from '@shared-ui/tokens';
import { formatPropertyType, formatCondition, splitCamelCase } from '@shared-ui/humanise';
import { ImageSlideLightbox } from '@shared-ui/ImageSlideLightbox';
import { ModalErrorAlert, formatErrorMessage, parseApiErrorResponse } from '@shared-ui/StatusBanner';
import { useWarningConfirm } from '@shared-ui/WarningConfirmDialog';
import { API_BASE, apiFetch } from '../lib/api';
import { useNigeriaLocations, type LookupEntryOption } from '../hooks/useNigeriaLocations';
import { getAccessToken } from '../lib/tokenStore';

interface PropertyApartmentManagerProps {
  properties: any[];
  onRefresh: () => Promise<void>;
  onBanner: (msg: string) => void;
  onRentOutUnit?: (property: any, unit: any) => void;
  canManageProperties?: boolean;
  canRentOut?: boolean;
  canManageBills?: boolean;
  canPublishMarketplace?: boolean;
  packageSummary?: {
    planName: string;
    isFreemium: boolean;
    usedProperties: number;
    maxProperties: number;
    usedUnits: number;
    maxUnits: number;
  } | null;
  onUpgradeClick?: () => void;
}

type LookupOptionDto = LookupEntryOption;

const FALLBACK_PROPERTY_TYPES: LookupOptionDto[] = [
  { category: 'PropertyType', code: 'FlatApartment', label: 'Block of Flats / Apartments', systemEnumValue: 'FlatApartment' },
  { category: 'PropertyType', code: 'StudioSelfContain', label: 'Studio / Self-Contain', systemEnumValue: 'StudioSelfContain' },
  { category: 'PropertyType', code: 'Duplex', label: 'Duplex / Terrace Estate', systemEnumValue: 'Duplex' },
  { category: 'PropertyType', code: 'DetachedHouse', label: 'Detached House', systemEnumValue: 'DetachedHouse' },
  { category: 'PropertyType', code: 'SemiDetachedHouse', label: 'Semi-Detached House', systemEnumValue: 'SemiDetachedHouse' },
  { category: 'PropertyType', code: 'Bungalow', label: 'Bungalow', systemEnumValue: 'Bungalow' },
  { category: 'PropertyType', code: 'ServicedApartment', label: 'Serviced Apartment', systemEnumValue: 'ServicedApartment' },
  { category: 'PropertyType', code: 'Mansion', label: 'Luxury Mansion / Villa', systemEnumValue: 'Mansion' },
  { category: 'PropertyType', code: 'Office', label: 'Office Suite / Workspace', systemEnumValue: 'Office' },
  { category: 'PropertyType', code: 'Shop', label: 'Retail Shop / Showroom', systemEnumValue: 'Shop' },
  { category: 'PropertyType', code: 'Warehouse', label: 'Warehouse / Industrial Bay', systemEnumValue: 'Warehouse' },
  { category: 'PropertyType', code: 'CommercialPremises', label: 'Commercial Complex / Plaza', systemEnumValue: 'CommercialPremises' },
];

const FALLBACK_CONDITIONS: LookupOptionDto[] = [
  { category: 'PropertyCondition', code: 'NewlyBuilt', label: 'Newly Built', systemEnumValue: 'NewlyBuilt' },
  { category: 'PropertyCondition', code: 'LuxuryServiced', label: 'Luxury Serviced', systemEnumValue: 'LuxuryServiced' },
  { category: 'PropertyCondition', code: 'Renovated', label: 'Recently Renovated', systemEnumValue: 'Renovated' },
  { category: 'PropertyCondition', code: 'Good', label: 'Good / Well Maintained', systemEnumValue: 'Good' },
  { category: 'PropertyCondition', code: 'Fair', label: 'Fair / Standard Condition', systemEnumValue: 'Fair' },
  { category: 'PropertyCondition', code: 'NeedsWork', label: 'Needs Minor Upgrade', systemEnumValue: 'NeedsWork' },
];

const FALLBACK_FURNISHING: LookupOptionDto[] = [
  { category: 'FurnishingType', code: 'Unfurnished', label: 'Unfurnished', systemEnumValue: 'Unfurnished' },
  { category: 'FurnishingType', code: 'SemiFurnished', label: 'Semi-Furnished', systemEnumValue: 'SemiFurnished' },
  { category: 'FurnishingType', code: 'FullyFurnished', label: 'Fully Furnished', systemEnumValue: 'FullyFurnished' },
  { category: 'FurnishingType', code: 'Serviced', label: 'Furnished & Serviced', systemEnumValue: 'Serviced' },
];

const FALLBACK_BILL_CATEGORIES: LookupOptionDto[] = [
  { category: 'BillCategory', code: 'Water', label: 'Water Supply & Treatment' },
  { category: 'BillCategory', code: 'Security', label: 'Estate Security' },
  { category: 'BillCategory', code: 'Waste', label: 'Waste Disposal (LAWMA / AEPB)' },
  { category: 'BillCategory', code: 'Power', label: 'Power / Generator & Diesel' },
  { category: 'BillCategory', code: 'Cleaning', label: 'Common Area Cleaning' },
  { category: 'BillCategory', code: 'Internet', label: 'Fibre Internet' },
  { category: 'BillCategory', code: 'Sewage', label: 'Sewage & Evacuation' },
  { category: 'BillCategory', code: 'General', label: 'General Facility Levy' },
];

export const PropertyApartmentManager: React.FC<PropertyApartmentManagerProps> = ({
  properties,
  onRefresh,
  onBanner,
  onRentOutUnit,
  canManageProperties = true,
  canRentOut = true,
  canManageBills = true,
  canPublishMarketplace = true,
  packageSummary = null,
  onUpgradeClick,
}) => {
  // Selected property ID when managing apartments for a specific property
  const [managingPropertyId, setManagingPropertyId] = useState<string | null>(null);
  // Collapsible accordion state per apartment ID in the Apartments list
  const [expandedUnitIds, setExpandedUnitIds] = useState<Record<string, boolean>>({});
  // Selected apartment ID when opened in its dedicated Apartment View + 5-Picture Upload Studio
  const [viewingUnitId, setViewingUnitId] = useState<string | null>(null);
  const [uploadingUnitPhotos, setUploadingUnitPhotos] = useState<boolean>(false);
  const [dragOverFrame, setDragOverFrame] = useState<boolean>(false);
  const unitPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [stagedPhotosByUnitId, setStagedPhotosByUnitId] = useState<
    Record<
      string,
      {
        localId: string;
        file: File;
        previewUrl: string;
        caption: string;
      }[]
    >
  >({});
  const stagedPhotosRef = useRef(stagedPhotosByUnitId);
  stagedPhotosRef.current = stagedPhotosByUnitId;

  useEffect(() => {
    return () => {
      Object.values(stagedPhotosRef.current)
        .flat()
        .forEach((d) => URL.revokeObjectURL(d.previewUrl));
    };
  }, []);
  const [slideLightbox, setSlideLightbox] = useState<{
    open: boolean;
    images: string[];
    initialIndex: number;
    title: string;
    subtitle?: string;
  }>({ open: false, images: [], initialIndex: 0, title: '' });
  const { requestWarningConfirm, warningDialogNode } = useWarningConfirm();

  // All 36 States + FCT (37) & 774 mapped LGAs + DB Lookups
  const { states: statesCatalog, lookups } = useNigeriaLocations();
  const propertyTypes =
    Array.isArray(lookups.PropertyType) && lookups.PropertyType.length > 0
      ? lookups.PropertyType
      : FALLBACK_PROPERTY_TYPES;
  const propertyConditions =
    Array.isArray(lookups.PropertyCondition) && lookups.PropertyCondition.length > 0
      ? lookups.PropertyCondition
      : FALLBACK_CONDITIONS;
  const furnishingTypes =
    Array.isArray(lookups.FurnishingType) && lookups.FurnishingType.length > 0
      ? lookups.FurnishingType
      : FALLBACK_FURNISHING;
  const billCategories =
    Array.isArray(lookups.BillCategory) && lookups.BillCategory.length > 0
      ? lookups.BillCategory
      : FALLBACK_BILL_CATEGORIES;

  const propertyQuotaReached = Boolean(
    packageSummary && packageSummary.usedProperties >= packageSummary.maxProperties
  );
  const unitQuotaReached = Boolean(
    packageSummary && packageSummary.usedUnits >= packageSummary.maxUnits
  );

  // Add / Edit Property Modal state
  const [modalError, setModalError] = useState<string | null>(null);
  const [propertyModalOpen, setPropertyModalOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<any | null>(null);
  const [savingProperty, setSavingProperty] = useState(false);
  const [pName, setPName] = useState('');
  const [pTypeCode, setPTypeCode] = useState('FlatApartment');
  const [pConditionCode, setPConditionCode] = useState('NewlyBuilt');
  const [pStatus, setPStatus] = useState('Active');
  const [pStreet, setPStreet] = useState('');
  const [pEstate, setPEstate] = useState('');
  const [pNeighbourhood, setPNeighbourhood] = useState('');
  const [pState, setPState] = useState('Lagos');
  const [pCity, setPCity] = useState('Eti-Osa');
  const [pYearBuilt, setPYearBuilt] = useState(2024);
  const [pParking, setPParking] = useState(2);
  const [pDesc, setPDesc] = useState('');
  const [pWater, setPWater] = useState(true);
  const [pSecurity, setPSecurity] = useState(true);
  const [pGen, setPGen] = useState(false);

  // Add / Edit Apartment Modal state
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<any | null>(null);
  const [savingUnit, setSavingUnit] = useState(false);
  const [uNumber, setUNumber] = useState('');
  const [uTypeCode, setUTypeCode] = useState('FlatApartment');
  const [uConditionCode, setUConditionCode] = useState('NewlyBuilt');
  const [uFurnishingCode, setUFurnishingCode] = useState('Unfurnished');
  const [uBeds, setUBeds] = useState(2);
  const [uBaths, setUBaths] = useState(2);
  const [uToilets, setUToilets] = useState(3);
  const [uArea, setUArea] = useState<number>(115);
  const [uRent, setURent] = useState<number>(3200000);
  const [uFreq, setUFreq] = useState('Annual');
  const [uLegalFee, setULegalFee] = useState<number>(320000);
  const [uSecurityDamages, setUSecurityDamages] = useState<number>(300000);
  const [uServiceCharge, setUServiceCharge] = useState<number>(450000);
  const [uAgencyFee, setUAgencyFee] = useState<number>(0);
  const [uEnabled, setUEnabled] = useState(true);
  const [uPublish, setUPublish] = useState(true);
  const [uOtherCharges, setUOtherCharges] = useState<
    { chargeName: string; amount: number; isRefundable: boolean }[]
  >([]);
  const [uBills, setUBills] = useState<
    { billName: string; category: string; amount: number; cycle: string; isMandatory: boolean }[]
  >([]);
  const [clonedFromUnitId, setClonedFromUnitId] = useState<string>('');
  const [cloneCopiesCount, setCloneCopiesCount] = useState<number>(1);

  // Set Vacant (Vacant Date) Modal state
  const [vacantModalUnit, setVacantModalUnit] = useState<any | null>(null);
  const [vacantDate, setVacantDate] = useState(new Date().toISOString().split('T')[0]);
  const [endTenancyNow, setEndTenancyNow] = useState(false);

  useEffect(() => {
    setModalError(null);
  }, [propertyModalOpen, unitModalOpen, vacantModalUnit]);

  // Per-Apartment Add/Edit Bill form state
  const [billFormUnitId, setBillFormUnitId] = useState<string | null>(null);
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [savingBill, setSavingBill] = useState(false);
  const [billName, setBillName] = useState('Water Supply & Treatment');
  const [billCategory, setBillCategory] = useState('Water');
  const [billAmount, setBillAmount] = useState<number>(15000);
  const [billCycle, setBillCycle] = useState('Monthly');
  const [billMandatory, setBillMandatory] = useState(true);

  const activeProperty = properties.find((p) => p.id === managingPropertyId) || null;
  const viewingUnit =
    activeProperty && viewingUnitId
      ? (activeProperty.units || []).find((u: any) => u.id === viewingUnitId) || null
      : null;
  const MAX_UNIT_PHOTOS = 5;

  // Mapped LGAs for the currently selected State in the Property Modal
  const selectedStateObj = useMemo(
    () =>
      statesCatalog.find((s) => s.name.toLowerCase() === (pState || '').toLowerCase()) ||
      statesCatalog[0],
    [statesCatalog, pState]
  );

  const mappedLgasForState = useMemo(() => {
    const base = selectedStateObj?.lgas ? [...selectedStateObj.lgas] : [];
    if (pCity && !base.some((l) => l.name.toLowerCase() === pCity.toLowerCase())) {
      base.unshift({ name: pCity });
    }
    return base;
  }, [selectedStateObj, pCity]);

  const handleStateSelectionChange = (nextStateName: string) => {
    setPState(nextStateName);
    const matchedState = statesCatalog.find(
      (s) => s.name.toLowerCase() === nextStateName.toLowerCase()
    );
    const lgas = matchedState?.lgas || [];
    if (lgas.length > 0) {
      // Pick popular urban LGA default where applicable, otherwise first mapped LGA
      const preferred =
        nextStateName === 'Lagos'
          ? lgas.find((l) => l.name === 'Eti-Osa')
          : nextStateName === 'FCT'
          ? lgas.find((l) => l.name.includes('AMAC') || l.name.includes('Abuja Municipal'))
          : nextStateName === 'Rivers'
          ? lgas.find((l) => l.name === 'Port Harcourt')
          : undefined;
      setPCity((preferred || lgas[0]).name);
    } else {
      setPCity('');
    }
  };

  const resolveLookupSelection = (
    options: LookupOptionDto[],
    selectedCode: string,
    fallbackEnum: string
  ) => {
    const match = options.find((o) => o.code === selectedCode);
    if (!match) {
      return { enumValue: selectedCode || fallbackEnum, label: null as string | null };
    }
    return {
      enumValue: match.systemEnumValue || fallbackEnum,
      label: match.label,
    };
  };

  const matchCodeFromSavedEntity = (
    options: LookupOptionDto[],
    savedEnum?: string | null,
    savedLabel?: string | null,
    defaultCode = ''
  ) => {
    if (savedLabel) {
      const byLabel = options.find((o) => o.label.toLowerCase() === savedLabel.toLowerCase());
      if (byLabel) return byLabel.code;
    }
    if (savedEnum) {
      const byCode = options.find((o) => o.code.toLowerCase() === savedEnum.toLowerCase());
      if (byCode) return byCode.code;
      const bySys = options.find(
        (o) => (o.systemEnumValue || '').toLowerCase() === savedEnum.toLowerCase()
      );
      if (bySys) return bySys.code;
    }
    return options[0]?.code || defaultCode;
  };

  // --- Property Modal Handlers ---
  const openCreatePropertyModal = () => {
    setModalError(null);
    setEditingProperty(null);
    setPName('');
    setPTypeCode(propertyTypes[0]?.code || 'FlatApartment');
    setPConditionCode(propertyConditions[0]?.code || 'NewlyBuilt');
    setPStatus('Active');
    setPStreet('');
    setPEstate('');
    setPNeighbourhood('');
    const defaultState =
      statesCatalog.find((s) => s.name === 'Lagos')?.name || statesCatalog[0]?.name || 'Lagos';
    handleStateSelectionChange(defaultState);
    setPYearBuilt(2024);
    setPParking(2);
    setPDesc('');
    setPWater(true);
    setPSecurity(true);
    setPGen(false);
    setPropertyModalOpen(true);
  };

  const openEditPropertyModal = (p: any) => {
    setModalError(null);
    setEditingProperty(p);
    setPName(p.name || '');
    setPTypeCode(
      matchCodeFromSavedEntity(propertyTypes, p.propertyType, p.propertyTypeLabel, 'FlatApartment')
    );
    setPConditionCode(
      matchCodeFromSavedEntity(propertyConditions, p.condition, p.conditionLabel, 'Good')
    );
    setPStatus(p.status || 'Active');
    setPStreet(p.streetAddress || '');
    setPEstate(p.estateOrLandmark || '');
    setPNeighbourhood(p.neighbourhood || '');
    setPState(p.state || 'Lagos');
    setPCity(p.cityOrLga || '');
    setPYearBuilt(p.yearBuilt || 2023);
    setPParking(p.parkingSpaces ?? 2);
    setPDesc(p.description || '');
    setPWater(Boolean(p.hasBoreholeWater));
    setPSecurity(Boolean(p.has24HrSecurity));
    setPGen(Boolean(p.hasStandbyGenerator));
    setPropertyModalOpen(true);
  };

  const handleSaveProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    setSavingProperty(true);
    try {
      const resolvedType = resolveLookupSelection(propertyTypes, pTypeCode, 'Other');
      const resolvedCondition = resolveLookupSelection(propertyConditions, pConditionCode, 'Good');

      if (editingProperty) {
        await apiFetch(`/properties/${editingProperty.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: pName,
            propertyType: resolvedType.enumValue,
            propertyTypeLabel: resolvedType.label,
            condition: resolvedCondition.enumValue,
            conditionLabel: resolvedCondition.label,
            status: pStatus,
            description: pDesc || `${pName} in ${pNeighbourhood}, ${pCity}, ${pState}`,
            streetAddress: pStreet,
            estateOrLandmark: pEstate || null,
            neighbourhood: pNeighbourhood,
            cityOrLga: pCity,
            state: pState,
            yearBuilt: Number(pYearBuilt),
            parkingSpaces: Number(pParking),
            hasBoreholeWater: pWater,
            has24HrSecurity: pSecurity,
            hasStandbyGenerator: pGen,
          }),
        });
        onBanner(`Updated property "${pName}" (${pCity}, ${pState}).`);
      } else {
        await apiFetch('/properties', {
          method: 'POST',
          body: JSON.stringify({
            name: pName,
            propertyType: resolvedType.enumValue,
            propertyTypeLabel: resolvedType.label,
            condition: resolvedCondition.enumValue,
            conditionLabel: resolvedCondition.label,
            description: pDesc || `${pName} located in ${pNeighbourhood}, ${pCity}, ${pState}.`,
            streetAddress: pStreet,
            estateOrLandmark: pEstate || null,
            neighbourhood: pNeighbourhood,
            cityOrLga: pCity,
            state: pState,
            latitude: 6.4478,
            longitude: 3.4723,
            yearBuilt: Number(pYearBuilt),
            parkingSpaces: Number(pParking),
            hasBoreholeWater: pWater,
            has24HrSecurity: pSecurity,
            hasStandbyGenerator: pGen,
          }),
        });
        onBanner(`Registered new property "${pName}" in ${pCity}, ${pState}.`);
      }
      setModalError(null);
      setPropertyModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Unable to save property details.'));
    } finally {
      setSavingProperty(false);
    }
  };

  const handleDeleteProperty = (p: any) => {
    requestWarningConfirm({
      title: 'Delete Property & All Cloud Pictures',
      itemLabel: `${p.name} (${p.neighbourhood}, ${p.state})`,
      description: `Are you sure you want to permanently delete "${p.name}"?`,
      warningNote: `Deleting this property permanently removes all ${
        p.totalUnits ?? 0
      } apartment(s), marketplace listings, valuations, tenancies/agreements, and deletes all associated pictures and documents from Google Cloud Storage.`,
      confirmText: 'Yes, Delete Property',
      onConfirm: async () => {
        try {
          await apiFetch(`/properties/${p.id}`, { method: 'DELETE' });
          if (managingPropertyId === p.id) {
            setViewingUnitId(null);
            setManagingPropertyId(null);
          }
          onBanner(
            `Deleted property "${p.name}" along with all its references and Google Cloud pictures.`
          );
          await onRefresh();
        } catch (err: any) {
          onBanner(err.message || 'Unable to delete property.');
        }
      },
    });
  };

  // --- Apartment / Unit Modal & Cloning Handlers ---
  const suggestNextUnitLabel = (baseName: string, existingUnits: any[]): string => {
    const trimmed = (baseName || 'Flat 1').trim();
    const existingSet = new Set(
      (existingUnits || []).map((u: any) => String(u.unitNumber || '').trim().toLowerCase())
    );

    const letterMatch = trimmed.match(/^(.*\d)([A-Za-z])$/);
    if (letterMatch) {
      const prefix = letterMatch[1];
      const ch = letterMatch[2];
      const isUpper = ch === ch.toUpperCase();
      const baseCode = ch.toUpperCase().charCodeAt(0) - 65;
      for (let d = 1; d < 26; d++) {
        if (baseCode + d >= 26) break;
        const nextChar = String.fromCharCode((isUpper ? 65 : 97) + baseCode + d);
        const candidate = `${prefix}${nextChar}`;
        if (!existingSet.has(candidate.toLowerCase())) return candidate;
      }
    }

    const numMatch = trimmed.match(/^(.*?)(\d+)$/);
    if (numMatch) {
      const prefix = numMatch[1];
      const digits = numMatch[2];
      const startNum = parseInt(digits, 10);
      for (let next = startNum + 1; next < startNum + 200; next++) {
        const formatted = digits.startsWith('0')
          ? String(next).padStart(digits.length, '0')
          : String(next);
        const candidate = `${prefix}${formatted}`;
        if (!existingSet.has(candidate.toLowerCase())) return candidate;
      }
    }

    for (let n = 2; n < 100; n++) {
      const candidate = n === 2 ? `${trimmed} (Copy)` : `${trimmed} (Copy ${n})`;
      if (!existingSet.has(candidate.toLowerCase())) return candidate;
    }
    return `${trimmed}-Copy`;
  };

  const populateFieldsFromUnit = (u: any, unitsInProp: any[]) => {
    setUNumber(suggestNextUnitLabel(u.unitNumber || 'Flat 1', unitsInProp));
    setUTypeCode(
      matchCodeFromSavedEntity(propertyTypes, u.unitType, u.unitTypeLabel, 'FlatApartment')
    );
    setUConditionCode(
      matchCodeFromSavedEntity(propertyConditions, u.condition, u.conditionLabel, 'Good')
    );
    setUFurnishingCode(
      matchCodeFromSavedEntity(furnishingTypes, u.furnishing, u.furnishingLabel, 'Unfurnished')
    );
    setUBeds(u.bedrooms ?? 2);
    setUBaths(u.bathrooms ?? 2);
    setUToilets(u.toilets ?? 3);
    setUArea(u.floorAreaSqm ?? 115);
    setURent(u.standardRentAmount ?? 0);
    setUFreq(u.rentFrequency || 'Annual');
    setULegalFee(u.legalFeeAmount ?? 0);
    setUSecurityDamages(u.cautionDepositAmount ?? 0);
    setUServiceCharge(u.annualServiceCharge ?? 0);
    setUAgencyFee(u.agencyFeeAmount ?? 0);
    setUEnabled(u.isEnabled !== false);
    setUOtherCharges(
      (u.otherCharges || []).map((c: any) => ({
        chargeName: c.chargeName,
        amount: c.amount,
        isRefundable: Boolean(c.isRefundable),
      }))
    );
    setUBills(
      (u.bills || []).map((b: any) => ({
        billName: b.billName,
        category: b.category || 'General',
        amount: b.amount,
        cycle: b.cycle || 'Monthly',
        isMandatory: b.isMandatory !== false,
      }))
    );
  };

  const openAddUnitModal = () => {
    setModalError(null);
    setEditingUnit(null);
    setClonedFromUnitId('');
    setCloneCopiesCount(1);
    setUNumber('');
    setUTypeCode(propertyTypes[0]?.code || 'FlatApartment');
    setUConditionCode(propertyConditions[0]?.code || 'NewlyBuilt');
    setUFurnishingCode(furnishingTypes[0]?.code || 'Unfurnished');
    setUBeds(2);
    setUBaths(2);
    setUToilets(3);
    setUArea(115);
    setURent(3200000);
    setUFreq('Annual');
    setULegalFee(320000);
    setUSecurityDamages(300000);
    setUServiceCharge(450000);
    setUAgencyFee(0);
    setUEnabled(true);
    setUPublish(true);
    setUOtherCharges([]);
    setUBills([]);
    setUnitModalOpen(true);
  };

  const openCloneUnitModal = (sourceUnit: any) => {
    setModalError(null);
    setEditingUnit(null);
    setClonedFromUnitId(sourceUnit.id);
    setCloneCopiesCount(1);
    setUPublish(true);
    populateFieldsFromUnit(sourceUnit, activeProperty?.units || []);
    setUnitModalOpen(true);
  };

  const openEditUnitModal = (u: any) => {
    setModalError(null);
    setEditingUnit(u);
    setClonedFromUnitId('');
    setCloneCopiesCount(1);
    setUNumber(u.unitNumber || '');
    setUTypeCode(
      matchCodeFromSavedEntity(propertyTypes, u.unitType, u.unitTypeLabel, 'FlatApartment')
    );
    setUConditionCode(
      matchCodeFromSavedEntity(propertyConditions, u.condition, u.conditionLabel, 'Good')
    );
    setUFurnishingCode(
      matchCodeFromSavedEntity(furnishingTypes, u.furnishing, u.furnishingLabel, 'Unfurnished')
    );
    setUBeds(u.bedrooms ?? 2);
    setUBaths(u.bathrooms ?? 2);
    setUToilets(u.toilets ?? 3);
    setUArea(u.floorAreaSqm ?? 115);
    setURent(u.standardRentAmount ?? 0);
    setUFreq(u.rentFrequency || 'Annual');
    setULegalFee(u.legalFeeAmount ?? 0);
    setUSecurityDamages(u.cautionDepositAmount ?? 0);
    setUServiceCharge(u.annualServiceCharge ?? 0);
    setUAgencyFee(u.agencyFeeAmount ?? 0);
    setUEnabled(u.isEnabled !== false);
    setUOtherCharges(
      (u.otherCharges || []).map((c: any) => ({
        chargeName: c.chargeName,
        amount: c.amount,
        isRefundable: Boolean(c.isRefundable),
      }))
    );
    setUBills([]);
    setUnitModalOpen(true);
  };

  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProperty) return;
    setModalError(null);
    setSavingUnit(true);
    try {
      const resolvedType = resolveLookupSelection(propertyTypes, uTypeCode, 'Other');
      const resolvedCondition = resolveLookupSelection(propertyConditions, uConditionCode, 'Good');
      const resolvedFurnishing = resolveLookupSelection(
        furnishingTypes,
        uFurnishingCode,
        'Unfurnished'
      );

      if (editingUnit) {
        await apiFetch(`/units/${editingUnit.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            unitNumber: uNumber,
            unitType: resolvedType.enumValue,
            unitTypeLabel: resolvedType.label,
            condition: resolvedCondition.enumValue,
            conditionLabel: resolvedCondition.label,
            furnishing: resolvedFurnishing.enumValue,
            furnishingLabel: resolvedFurnishing.label,
            bedrooms: Number(uBeds),
            bathrooms: Number(uBaths),
            toilets: Number(uToilets),
            floorAreaSqm: Number(uArea),
            standardRentAmount: Number(uRent),
            rentFrequency: uFreq,
            annualServiceCharge: Number(uServiceCharge),
            cautionDepositAmount: Number(uSecurityDamages),
            legalFeeAmount: Number(uLegalFee),
            agencyFeeAmount: Number(uAgencyFee),
            isEnabled: uEnabled,
            otherCharges: uOtherCharges,
          }),
        });
        onBanner(`Updated apartment "${uNumber}" rent & charges.`);
      } else {
        const createdUnit = await apiFetch<any>('/units', {
          method: 'POST',
          body: JSON.stringify({
            propertyId: activeProperty.id,
            unitNumber: uNumber,
            unitType: resolvedType.enumValue,
            unitTypeLabel: resolvedType.label,
            condition: resolvedCondition.enumValue,
            conditionLabel: resolvedCondition.label,
            furnishing: resolvedFurnishing.enumValue,
            furnishingLabel: resolvedFurnishing.label,
            bedrooms: Number(uBeds),
            bathrooms: Number(uBaths),
            toilets: Number(uToilets),
            floorAreaSqm: Number(uArea),
            standardRentAmount: Number(uRent),
            annualServiceCharge: Number(uServiceCharge),
            cautionDepositAmount: Number(uSecurityDamages),
            legalFeeAmount: Number(uLegalFee),
            agencyFeeAmount: Number(uAgencyFee),
            rentFrequency: uFreq,
            isEnabled: uEnabled,
            isMarkedVacant: true,
            vacantDateUtc: new Date().toISOString(),
            publishToMarketplace: uPublish,
            otherCharges: uOtherCharges,
            bills: uBills,
          }),
        });

        const totalCopies = Math.max(1, Math.min(20, Number(cloneCopiesCount) || 1));
        if (totalCopies > 1 && createdUnit?.id) {
          await apiFetch(`/units/${createdUnit.id}/clone`, {
            method: 'POST',
            body: JSON.stringify({
              count: totalCopies - 1,
              publishToMarketplace: uPublish,
            }),
          });
          onBanner(
            `Created "${uNumber}" and cloned ${totalCopies - 1} additional apartment(s) inside ${activeProperty.name}.`
          );
        } else {
          onBanner(
            `Added apartment "${uNumber}"${clonedFromUnitId ? ' (cloned)' : ''} to ${activeProperty.name}.`
          );
        }
        if (createdUnit?.id) {
          setExpandedUnitIds((prev) => ({ ...prev, [createdUnit.id]: true }));
        }
      }
      setModalError(null);
      setUnitModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Unable to save apartment details.'));
    } finally {
      setSavingUnit(false);
    }
  };

  const handleToggleEnabled = async (u: any) => {
    try {
      const nextState = !u.isEnabled;
      await apiFetch(`/units/${u.id}/enabled`, {
        method: 'PATCH',
        body: JSON.stringify({ isEnabled: nextState }),
      });
      onBanner(`Apartment "${u.unitNumber}" ${nextState ? 'enabled' : 'disabled'}.`);
      await onRefresh();
    } catch (err: any) {
      onBanner(formatErrorMessage(err, 'Unable to update apartment status.'));
    }
  };

  const handleDeleteUnit = (u: any) => {
    requestWarningConfirm({
      title: 'Delete Apartment',
      itemLabel: u.unitNumber,
      description: `Are you sure you want to delete apartment "${u.unitNumber}" from ${
        activeProperty?.name || 'this property'
      }?`,
      warningNote:
        'This action archives the apartment and removes it from active letting and marketplace listings.',
      confirmText: 'Yes, Delete Apartment',
      onConfirm: async () => {
        try {
          await apiFetch(`/units/${u.id}`, { method: 'DELETE' });
          if (viewingUnitId === u.id) {
            setViewingUnitId(null);
          }
          onBanner(`Apartment "${u.unitNumber}" deleted.`);
          await onRefresh();
        } catch (err: any) {
          onBanner(formatErrorMessage(err, 'Unable to delete apartment.'));
        }
      },
    });
  };

  const handleSaveVacantDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vacantModalUnit) return;
    setModalError(null);
    try {
      await apiFetch(`/units/${vacantModalUnit.id}/vacant`, {
        method: 'PATCH',
        body: JSON.stringify({
          isVacant: true,
          vacantDateUtc: new Date(`${vacantDate}T00:00:00Z`).toISOString(),
          endActiveTenancyNow: endTenancyNow,
        }),
      });
      onBanner(`Set "${vacantModalUnit.unitNumber}" as vacant effective ${vacantDate}.`);
      setModalError(null);
      setVacantModalUnit(null);
      setEndTenancyNow(false);
      await onRefresh();
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Unable to set apartment vacant date.'));
    }
  };

  const handleClearVacant = async (unitId: string) => {
    setModalError(null);
    try {
      await apiFetch(`/units/${unitId}/vacant`, {
        method: 'PATCH',
        body: JSON.stringify({ isVacant: false, vacantDateUtc: null, endActiveTenancyNow: false }),
      });
      onBanner('Cleared manual vacant status.');
      setVacantModalUnit(null);
      await onRefresh();
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Unable to clear manual vacant status.'));
    }
  };

  // --- Per-Apartment Bill Handlers ---
  const openAddBillForm = (unitId: string) => {
    const defaultCat = billCategories[0] || { code: 'Water', label: 'Water Supply' };
    setBillFormUnitId(unitId);
    setEditingBillId(null);
    setBillName(defaultCat.label);
    setBillCategory(defaultCat.code);
    setBillAmount(15000);
    setBillCycle('Monthly');
    setBillMandatory(true);
  };

  const openEditBillForm = (unitId: string, b: any) => {
    setBillFormUnitId(unitId);
    setEditingBillId(b.id);
    setBillName(b.billName);
    setBillCategory(b.category || 'General');
    setBillAmount(b.amount);
    setBillCycle(b.cycle || 'Monthly');
    setBillMandatory(b.isMandatory !== false);
  };

  const handleSaveBill = async (e: React.FormEvent, unitId: string) => {
    e.preventDefault();
    setSavingBill(true);
    try {
      if (editingBillId) {
        await apiFetch(`/units/${unitId}/bills/${editingBillId}`, {
          method: 'PUT',
          body: JSON.stringify({
            billName,
            category: billCategory,
            amount: Number(billAmount),
            cycle: billCycle,
            isMandatory: billMandatory,
          }),
        });
        onBanner(`Updated "${billName}" (${billCycle}) bill.`);
      } else {
        await apiFetch(`/units/${unitId}/bills`, {
          method: 'POST',
          body: JSON.stringify({
            billName,
            category: billCategory,
            amount: Number(billAmount),
            cycle: billCycle,
            isMandatory: billMandatory,
          }),
        });
        onBanner(`Added "${billName}" (${billCycle}) bill to apartment.`);
      }
      setBillFormUnitId(null);
      setEditingBillId(null);
      await onRefresh();
    } catch (err: any) {
      onBanner(formatErrorMessage(err, 'Unable to save recurring apartment bill.'));
    } finally {
      setSavingBill(false);
    }
  };

  const handleDeleteBill = (unitId: string, billId: string, name: string) => {
    requestWarningConfirm({
      title: 'Remove Recurring Apartment Bill',
      itemLabel: name,
      description: `Are you sure you want to remove the "${name}" recurring bill from this apartment?`,
      warningNote: 'This recurring utility/service bill will be permanently removed from this unit.',
      confirmText: 'Remove Bill',
      onConfirm: async () => {
        try {
          await apiFetch(`/units/${unitId}/bills/${billId}`, { method: 'DELETE' });
          onBanner(`Removed "${name}" bill.`);
          await onRefresh();
        } catch (err: any) {
          onBanner(err.message || 'Unable to remove recurring bill.');
        }
      },
    });
  };

  // --- Accordion, Dedicated Apartment View & 5-Picture Gallery Handlers ---
  const toggleUnitAccordion = (unitId: string) => {
    setExpandedUnitIds((prev) => ({ ...prev, [unitId]: !prev[unitId] }));
  };

  const setAllAccordions = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    (activeProperty?.units || []).forEach((u: any) => {
      next[u.id] = expand;
    });
    setExpandedUnitIds(next);
  };

  const openUnitSlideshow = (u: any, startIndex = 0) => {
    const publishedPhotos: any[] = Array.isArray(u?.photos) ? u.photos : [];
    const stagedDrafts = stagedPhotosByUnitId[u?.id] || [];
    const urls = [
      ...publishedPhotos.map((p) => p?.url).filter(Boolean),
      ...stagedDrafts.map((d) => d.previewUrl).filter(Boolean),
    ];
    if (urls.length === 0) return;
    setSlideLightbox({
      open: true,
      images: urls,
      initialIndex: Math.max(0, Math.min(startIndex, urls.length - 1)),
      title: `${u.unitNumber} — ${activeProperty?.name || ''}`,
      subtitle: `${formatNaira(u.standardRentAmount)} / ${u.rentFrequency} · ${u.bedrooms} Bed · ${
        u.bathrooms
      } Bath${stagedDrafts.length > 0 ? ` · Includes ${stagedDrafts.length} Unsaved Preview Draft(s)` : ''}`,
    });
  };

  const handleStageUnitPhotos = (u: any, rawFiles: FileList | File[] | null) => {
    if (!u || !rawFiles || uploadingUnitPhotos) return;
    const filesArr = Array.from(rawFiles);
    if (filesArr.length === 0) return;

    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    const validFiles = filesArr.filter((f) => allowedTypes.has((f.type || '').toLowerCase()));
    if (validFiles.length === 0) {
      onBanner('Please select supported image files (JPG, PNG, WebP, or GIF).');
      if (unitPhotoInputRef.current) unitPhotoInputRef.current.value = '';
      return;
    }

    const publishedCount = Array.isArray(u.photos) ? u.photos.length : 0;
    const existingStaged = stagedPhotosByUnitId[u.id] || [];
    const remainingSlots = Math.max(0, MAX_UNIT_PHOTOS - publishedCount - existingStaged.length);

    if (remainingSlots <= 0) {
      onBanner(
        `Maximum of ${MAX_UNIT_PHOTOS} pictures reached for "${u.unitNumber}". Remove a draft or delete a published picture first.`
      );
      if (unitPhotoInputRef.current) unitPhotoInputRef.current.value = '';
      return;
    }

    const toStage = validFiles.slice(0, remainingSlots);
    const skipped = filesArr.length - toStage.length;

    const stagedItems = toStage.map((file, idx) => ({
      localId: `draft-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      caption: file.name.replace(/\.[^/.]+$/, ''),
    }));

    setStagedPhotosByUnitId((prev) => ({
      ...prev,
      [u.id]: [...(prev[u.id] || []), ...stagedItems],
    }));

    if (unitPhotoInputRef.current) {
      unitPhotoInputRef.current.value = '';
    }

    onBanner(
      skipped > 0
        ? `Staged ${stagedItems.length} picture(s) locally (${skipped} extra skipped due to 5-picture limit). Preview them below and click "Publish to Cloud" to upload to Google Cloud.`
        : `Staged ${stagedItems.length} picture(s) for preview. Review in the frame or Slide Preview, then click "Publish to Cloud" to send to Google Cloud.`
    );
  };

  const handleRemoveStagedUnitPhoto = (unitId: string, localId: string, caption: string) => {
    requestWarningConfirm({
      title: 'Remove Unsaved Draft Picture',
      itemLabel: caption || 'Draft Picture',
      description: 'Remove this staged picture from your preview before publishing?',
      warningNote: 'This draft picture has not been uploaded to Google Cloud yet.',
      confirmText: 'Remove Draft',
      onConfirm: () => {
        setStagedPhotosByUnitId((prev) => {
          const list = prev[unitId] || [];
          const target = list.find((d) => d.localId === localId);
          if (target) URL.revokeObjectURL(target.previewUrl);
          return {
            ...prev,
            [unitId]: list.filter((d) => d.localId !== localId),
          };
        });
      },
    });
  };

  const handleDiscardStagedUnitPhotos = (unitId: string, unitNumber: string) => {
    const count = (stagedPhotosByUnitId[unitId] || []).length;
    if (count === 0) return;
    requestWarningConfirm({
      title: 'Discard Unsaved Draft Pictures',
      itemLabel: `${count} staged draft picture(s) (${unitNumber})`,
      description: `Discard all ${count} unpublished draft picture(s) for "${unitNumber}"?`,
      warningNote: 'None of these draft pictures were uploaded to Google Cloud.',
      confirmText: 'Discard Drafts',
      onConfirm: () => {
        setStagedPhotosByUnitId((prev) => {
          (prev[unitId] || []).forEach((d) => URL.revokeObjectURL(d.previewUrl));
          const next = { ...prev };
          delete next[unitId];
          return next;
        });
        onBanner(`Discarded ${count} unpublished draft picture(s).`);
      },
    });
  };

  const handlePublishStagedUnitPhotos = async (u: any) => {
    const staged = stagedPhotosByUnitId[u?.id] || [];
    if (!u || staged.length === 0 || uploadingUnitPhotos) return;

    const formData = new FormData();
    staged.forEach((d) => formData.append('files', d.file));

    setUploadingUnitPhotos(true);
    try {
      const token = getAccessToken() || '';
      const activeOrg = localStorage.getItem('ogl_active_org_id') || '';
      const resp = await fetch(`${API_BASE}/units/${u.id}/photos`, {
        method: 'POST',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(activeOrg ? { 'X-Organisation-Id': activeOrg } : {}),
        },
        body: formData,
      });

      const json = await resp.json().catch(() => null);
      if (!resp.ok || json?.success === false) {
        throw new Error(
          parseApiErrorResponse(
            json,
            resp.status,
            'Unable to publish apartment picture(s) to Google Cloud.'
          )
        );
      }

      setStagedPhotosByUnitId((prev) => {
        (prev[u.id] || []).forEach((d) => URL.revokeObjectURL(d.previewUrl));
        const next = { ...prev };
        delete next[u.id];
        return next;
      });

      await onRefresh();
      onBanner(
        json?.message ||
          `Published ${staged.length} picture(s) to Google Cloud for "${u.unitNumber}".`
      );
    } catch (err: any) {
      onBanner(err.message || 'Unable to publish apartment pictures.');
    } finally {
      setUploadingUnitPhotos(false);
    }
  };

  const handleDeleteUnitPhoto = (u: any, photo: any, slotNum: number) => {
    requestWarningConfirm({
      title: 'Delete Apartment Picture from Cloud',
      itemLabel: photo.caption
        ? `${photo.caption} (${u.unitNumber})`
        : `Picture #${slotNum} (${u.unitNumber})`,
      description: `Are you sure you want to delete this published picture from "${u.unitNumber}"?`,
      warningNote:
        'This picture will be permanently deleted from Google Cloud Storage, this apartment, and any linked marketplace listing.',
      confirmText: 'Delete Picture',
      onConfirm: async () => {
        try {
          await apiFetch(`/units/${u.id}/photos/${photo.id}`, { method: 'DELETE' });
          onBanner(`Deleted picture from "${u.unitNumber}" and removed it from Google Cloud.`);
          await onRefresh();
        } catch (err: any) {
          onBanner(err.message || 'Unable to delete apartment picture.');
        }
      },
    });
  };

  const renderUnitFinancialsAndBills = (u: any) => (
    <div className="space-y-4">
      {/* Rent Value & Other Charges Strip */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
        <div className="rounded-xl bg-[#EAF6EE] border border-[#D9F2E4] p-3">
          <div className="text-[11px] font-semibold text-[#123D32]">
            Rent Value ({u.rentFrequency})
          </div>
          <div className="text-base font-extrabold text-[#123D32]">
            {formatNaira(u.standardRentAmount)}
          </div>
        </div>
        <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3">
          <div className="text-[11px] text-[#65716B]">Legal &amp; Agreement Fee</div>
          <div className="text-sm font-bold text-[#17211D]">
            {formatNaira(u.legalFeeAmount || 0)}
          </div>
        </div>
        <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3">
          <div className="text-[11px] text-[#65716B]">Security / Damages Deposit</div>
          <div className="text-sm font-bold text-[#17211D]">
            {formatNaira(u.cautionDepositAmount || 0)}
          </div>
        </div>
        <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3">
          <div className="text-[11px] text-[#65716B]">Base Service Charge</div>
          <div className="text-sm font-bold text-[#17211D]">
            {formatNaira(u.annualServiceCharge || 0)}
          </div>
        </div>
        <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3">
          <div className="text-[11px] text-[#65716B]">Agency / Other Fee</div>
          <div className="text-sm font-bold text-[#17211D]">
            {formatNaira(u.agencyFeeAmount || 0)}
          </div>
        </div>
      </div>

      {/* Custom Extra Charges Pills if configured */}
      {(u.otherCharges || []).length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span className="font-semibold text-[#65716B]">Additional Charges:</span>
          {(u.otherCharges || []).map((c: any) => (
            <span
              key={c.id}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#F6F7F3] border border-[#E2E7E4] text-[#17211D]"
            >
              <strong>{c.chargeName}:</strong> {formatNaira(c.amount)}
              {c.isRefundable && (
                <span className="text-[10px] text-[#16845B] font-semibold">(Refundable)</span>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Recurring Apartment Bills & Billing Cycles Section */}
      <div className="pt-4 border-t border-[#E2E7E4] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#16845B]" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#123D32]">
              Recurring Apartment Bills &amp; Billing Cycles ({(u.bills || []).length})
            </h4>
          </div>
          {canManageBills ? (
            <button
              type="button"
              onClick={() =>
                billFormUnitId === u.id && !editingBillId
                  ? setBillFormUnitId(null)
                  : openAddBillForm(u.id)
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E9F6EE] hover:bg-[#D9F2E4] text-[#123D32] text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Bill (Water, Security, Waste…)
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onUpgradeClick && onUpgradeClick()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold cursor-pointer"
            >
              <Lock className="w-3 h-3" /> Recurring Bills (Upgrade Package)
            </button>
          )}
        </div>

        {(u.bills || []).length === 0 ? (
          <p className="text-xs text-[#65716B]">
            No recurring utility/facility bills added for this apartment yet.
          </p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 tabular-nums">
            {(u.bills || []).map((b: any) => (
              <div
                key={b.id}
                className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-bold text-[#17211D]">{b.billName}</div>
                  <div className="text-[#16845B] font-semibold">
                    {formatNaira(b.amount)} / {b.cycle}
                    <span className="text-[#65716B] font-normal">
                      {' '}
                      · {b.isMandatory ? 'Mandatory' : 'Optional'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditBillForm(u.id, b)}
                    title="Edit bill"
                    className="p-1.5 rounded-lg hover:bg-white text-[#123D32] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteBill(u.id, b.id, b.billName)}
                    title="Remove bill"
                    className="p-1.5 rounded-lg hover:bg-red-50 text-[#C94B4B] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {billFormUnitId === u.id && (
          <form
            onSubmit={(e) => handleSaveBill(e, u.id)}
            className="rounded-2xl bg-[#F6F7F3] border border-[#16845B] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#123D32]">
                {editingBillId ? 'Edit Apartment Bill & Cycle' : `Add Recurring Bill to ${u.unitNumber}`}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {billCategories.slice(0, 6).map((preset) => (
                  <button
                    key={preset.code}
                    type="button"
                    onClick={() => {
                      setBillName(preset.label);
                      setBillCategory(preset.code);
                    }}
                    className="px-2.5 py-0.5 rounded-full bg-white border border-[#D8DFDC] hover:border-[#16845B] text-[11px] font-medium text-[#123D32] cursor-pointer"
                  >
                    + {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#65716B] mb-1">
                  Bill Name
                </label>
                <input
                  required
                  value={billName}
                  onChange={(e) => setBillName(e.target.value)}
                  placeholder="e.g. Water, Security, Waste"
                  className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#65716B] mb-1">
                  Category
                </label>
                <select
                  value={billCategory}
                  onChange={(e) => setBillCategory(e.target.value)}
                  className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-xs"
                >
                  {billCategories.map((bc) => (
                    <option key={bc.code} value={bc.code}>
                      {bc.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#65716B] mb-1">
                  Amount (₦)
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  step={500}
                  value={billAmount}
                  onChange={(e) => setBillAmount(Number(e.target.value))}
                  className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#65716B] mb-1">
                  Billing Cycle
                </label>
                <select
                  value={billCycle}
                  onChange={(e) => setBillCycle(e.target.value)}
                  className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-xs"
                >
                  <option value="Monthly">Monthly</option>
                  <option value="Quarterly">Quarterly</option>
                  <option value="Biannual">Biannual (Every 6 Months)</option>
                  <option value="Annual">Annual (Yearly)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-[#17211D]">
                <input
                  type="checkbox"
                  checked={billMandatory}
                  onChange={(e) => setBillMandatory(e.target.checked)}
                />
                Mandatory apartment utility bill
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBillFormUnitId(null);
                    setEditingBillId(null);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[#D8DFDC] bg-white text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBill}
                  className="px-4 py-1.5 rounded-lg bg-[#16845B] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {savingBill ? 'Saving…' : editingBillId ? 'Update Bill' : 'Save Bill'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* VIEW 1: PROPERTIES LISTING TABLE WITH APARTMENT COUNTS & ROW ACTIONS   */}
      {/* ===================================================================== */}
      {!activeProperty ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-[#E2E7E4] p-5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-[#17211D]">Managed Properties</h2>
                {packageSummary && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#EAF6EE] text-[#123D32] text-[11px] font-bold tabular-nums">
                    {packageSummary.planName} · {packageSummary.usedProperties}/
                    {packageSummary.maxProperties} Properties · {packageSummary.usedUnits}/
                    {packageSummary.maxUnits} Apartments
                  </span>
                )}
              </div>
              <p className="text-xs text-[#65716B]">
                View your properties across all 37 Nigerian states &amp; 774 LGAs, manage
                apartments, charges, vacancy dates, and recurring utility bills.
              </p>
            </div>
            {!canManageProperties || propertyQuotaReached ? (
              <button
                onClick={() =>
                  onUpgradeClick
                    ? onUpgradeClick()
                    : onBanner(
                        `Property limit reached on your ${packageSummary?.planName || 'current'} package. Upgrade to register more properties.`
                      )
                }
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                {propertyQuotaReached
                  ? `Property Limit Reached (${packageSummary?.usedProperties}/${packageSummary?.maxProperties}) — Upgrade`
                  : 'Upgrade Package to Register Property'}
              </button>
            ) : (
              <button
                onClick={openCreatePropertyModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-xs font-semibold cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" /> Register New Property
              </button>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-[#E2E7E4] overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F6F7F3] text-[#65716B] uppercase border-b border-[#E2E7E4]">
                  <tr>
                    <th className="p-4">Property Details</th>
                    <th className="p-4">Location (LGA &amp; State)</th>
                    <th className="p-4 text-center">No. of Apartments</th>
                    <th className="p-4">Condition &amp; Status</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E7E4]">
                  {properties.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-10 text-center text-[#65716B]">
                        No properties registered yet. Click &ldquo;Register New Property&rdquo; to
                        begin.
                      </td>
                    </tr>
                  ) : (
                    properties.map((p) => (
                      <tr key={p.id} className="hover:bg-[#F6F7F3]/50 transition-colors">
                        <td className="p-4">
                          <div className="font-bold text-sm text-[#17211D]">{p.name}</div>
                          <div className="text-[11px] text-[#65716B] mt-0.5">
                            {p.propertyTypeLabel || formatPropertyType(p.propertyType)} · Built{' '}
                            {p.yearBuilt}
                          </div>
                        </td>
                        <td className="p-4 text-[#4A5550]">
                          <div className="font-medium text-[#17211D]">{p.streetAddress}</div>
                          <div className="text-[11px] text-[#65716B]">
                            {p.neighbourhood}, {p.cityOrLga}, {p.state}
                          </div>
                        </td>
                        <td className="p-4 text-center tabular-nums">
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF6EE] text-[#123D32] font-extrabold text-xs">
                            <Building2 className="w-3.5 h-3.5 text-[#16845B]" />
                            {p.totalUnits} Apartment{p.totalUnits === 1 ? '' : 's'}
                          </span>
                          <div className="text-[11px] text-[#65716B] mt-1">
                            {p.occupiedUnits} Occupied · {p.vacantUnits} Vacant
                          </div>
                        </td>
                        <td className="p-4">
                          <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#E9F6EE] text-[#16845B] font-semibold">
                            {splitCamelCase(p.status)}
                          </span>
                          <div className="text-[11px] text-[#65716B] mt-1">
                            {p.conditionLabel || formatCondition(p.condition)}
                          </div>
                        </td>
                        <td className="p-4 text-right">
                          {(() => {
                            const freeUnitsInProp = (p.units || []).filter(
                              (u: any) => !u.derivedOccupied && u.isEnabled !== false
                            );
                            return (
                              <div className="inline-flex flex-wrap justify-end gap-2">
                                {canRentOut && onRentOutUnit && freeUnitsInProp.length > 0 && (
                                  <button
                                    onClick={() => onRentOutUnit(p, freeUnitsInProp[0])}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white font-semibold cursor-pointer"
                                  >
                                    <KeyRound className="w-3.5 h-3.5" /> Rent
                                  </button>
                                )}
                                <button
                                  onClick={() => openEditPropertyModal(p)}
                                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] text-[#17211D] font-semibold cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5 text-[#123D32]" /> Edit
                                </button>
                                {canManageProperties && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteProperty(p)}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-[#C94B4B] font-semibold cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" /> Delete
                                  </button>
                                )}
                                <button
                                  onClick={() => {
                                    setViewingUnitId(null);
                                    setManagingPropertyId(p.id);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#123D32] hover:bg-[#16845B] text-white font-semibold cursor-pointer transition-colors"
                                >
                                  <Building2 className="w-3.5 h-3.5" /> Manage Apartments (
                                  {p.totalUnits})
                                </button>
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : viewingUnit ? (
        /* =================================================================== */
        /* VIEW 3: DEDICATED APARTMENT VIEW + 5-PICTURE UPLOAD & SLIDE STUDIO  */
        /* =================================================================== */
        (() => {
          const u = viewingUnit;
          const isEnabled = u.isEnabled !== false;
          const photos: any[] = Array.isArray(u.photos) ? u.photos : [];
          const stagedDrafts = stagedPhotosByUnitId[u.id] || [];
          const totalFilledSlots = photos.length + stagedDrafts.length;
          const remainingSlots = Math.max(0, MAX_UNIT_PHOTOS - totalFilledSlots);
          const vacantLabel = u.derivedOccupied
            ? u.isMarkedVacant && u.vacantDateUtc
              ? `Occupied · Scheduled Vacant ${new Date(u.vacantDateUtc).toLocaleDateString()}`
              : 'Occupied'
            : u.vacantDateUtc
            ? `Vacant (from ${new Date(u.vacantDateUtc).toLocaleDateString()})`
            : 'Vacant';

          return (
            <div className="space-y-5">
              {/* Top Breadcrumb & Apartment Hero Header */}
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setViewingUnitId(null)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16845B] hover:underline cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> Back to Apartments in{' '}
                      {activeProperty.name}
                    </button>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-extrabold text-[#17211D]">{u.unitNumber}</h2>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          isEnabled ? 'bg-[#E9F6EE] text-[#16845B]' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {isEnabled ? 'Enabled' : 'Disabled'}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          u.derivedOccupied
                            ? 'bg-blue-50 text-blue-800 border border-blue-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {vacantLabel}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#F6F7F3] border border-[#E2E7E4] text-[11px] font-bold text-[#123D32] tabular-nums">
                        {photos.length} / {MAX_UNIT_PHOTOS} Pictures
                      </span>
                    </div>
                    <p className="text-xs text-[#65716B]">
                      {activeProperty.name} · {activeProperty.neighbourhood},{' '}
                      {activeProperty.cityOrLga}, {activeProperty.state} · {u.bedrooms} Bed ·{' '}
                      {u.bathrooms} Bath · {u.toilets ?? u.bathrooms + 1} Toilet ·{' '}
                      {u.unitTypeLabel || formatPropertyType(u.unitType)} ·{' '}
                      {u.conditionLabel || formatCondition(u.condition)} ·{' '}
                      {u.furnishingLabel || splitCamelCase(u.furnishing)}
                      {u.floorAreaSqm ? ` · ${u.floorAreaSqm} sqm` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!u.derivedOccupied && u.isEnabled !== false && canRentOut && onRentOutUnit && (
                      <button
                        type="button"
                        onClick={() => onRentOutUnit(activeProperty, u)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-xs font-bold text-white cursor-pointer shadow-xs"
                      >
                        <KeyRound className="w-3.5 h-3.5" /> Rent Apartment
                      </button>
                    )}
                    {!unitQuotaReached && canManageProperties && (
                      <button
                        type="button"
                        onClick={() => openCloneUnitModal(u)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#16845B] bg-[#EAF6EE] hover:bg-[#D9F2E4] text-xs font-bold text-[#123D32] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#16845B]" /> Clone
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditUnitModal(u)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] text-xs font-semibold text-[#17211D] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#123D32]" /> Edit Rent &amp; Charges
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVacantModalUnit(u);
                        setVacantDate(
                          u.vacantDateUtc
                            ? new Date(u.vacantDateUtc).toISOString().split('T')[0]
                            : new Date().toISOString().split('T')[0]
                        );
                        setEndTenancyNow(false);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900 cursor-pointer"
                    >
                      <Calendar className="w-3.5 h-3.5" /> Set Vacant
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleEnabled(u)}
                      className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                        isEnabled
                          ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                          : 'border-[#16845B] bg-[#E9F6EE] text-[#16845B]'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" /> {isEnabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteUnit(u)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-red-200 text-[#C94B4B] hover:bg-red-50 text-xs font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </div>
                </div>
              </div>

              {/* 5-Picture Stage, Preview & Cloud Publish Frame */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (remainingSlots > 0 && !uploadingUnitPhotos) setDragOverFrame(true);
                }}
                onDragLeave={() => setDragOverFrame(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverFrame(false);
                  if (remainingSlots > 0 && !uploadingUnitPhotos) {
                    handleStageUnitPhotos(u, e.dataTransfer.files);
                  }
                }}
                className={`bg-white rounded-3xl border-2 p-6 space-y-5 transition-colors ${
                  dragOverFrame
                    ? 'border-[#16845B] bg-[#EAF6EE]/40'
                    : stagedDrafts.length > 0
                    ? 'border-amber-400'
                    : 'border-[#E2E7E4]'
                }`}
              >
                <input
                  ref={unitPhotoInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={(e) => handleStageUnitPhotos(u, e.target.files)}
                  className="hidden"
                />

                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EAF6EE] text-[#123D32] text-[10.5px] font-extrabold uppercase tracking-wider">
                        <Camera className="w-3.5 h-3.5 text-[#16845B]" /> Apartment Picture Frame
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#123D32] text-white text-[11px] font-extrabold tabular-nums">
                        {photos.length} / {MAX_UNIT_PHOTOS} Published
                      </span>
                      {stagedDrafts.length > 0 && (
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-extrabold tabular-nums">
                          {stagedDrafts.length} Draft Preview{stagedDrafts.length === 1 ? '' : 's'} Ready to Publish
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-extrabold text-[#17211D]">
                      Preview &amp; Publish Apartment Pictures (Up to 5 Pictures)
                    </h3>
                    <p className="text-xs text-[#65716B]">
                      Selected pictures stay in local browser preview first — inspect them in the frame
                      or Slide Preview, then click <strong>Publish to Cloud</strong> to upload to Google Cloud.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {totalFilledSlots > 0 && (
                      <button
                        type="button"
                        onClick={() => openUnitSlideshow(u, 0)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#123D32] hover:bg-[#0E2F26] text-white text-xs font-bold cursor-pointer shadow-xs transition-colors"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-[#6EE7B7]" /> Preview Slide Popup (
                        {totalFilledSlots})
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={remainingSlots <= 0 || uploadingUnitPhotos}
                      onClick={() => unitPhotoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#16845B] bg-[#EAF6EE] hover:bg-[#D9F2E4] disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 text-[#123D32] text-xs font-bold cursor-pointer disabled:cursor-not-allowed transition-colors"
                    >
                      {remainingSlots <= 0 ? (
                        <>5 / 5 Slots Filled</>
                      ) : (
                        <>
                          <Upload className="w-3.5 h-3.5 text-[#16845B]" /> Select Picture
                          {remainingSlots > 1 ? `s (${remainingSlots} left)` : ' (1 left)'}
                        </>
                      )}
                    </button>

                    {stagedDrafts.length > 0 && (
                      <>
                        <button
                          type="button"
                          disabled={uploadingUnitPhotos}
                          onClick={() => handleDiscardStagedUnitPhotos(u.id, u.unitNumber)}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-50 text-amber-900 text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5" /> Discard Drafts
                        </button>
                        <button
                          type="button"
                          disabled={uploadingUnitPhotos}
                          onClick={() => handlePublishStagedUnitPhotos(u)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-xs font-extrabold cursor-pointer shadow-sm disabled:opacity-60 transition-colors"
                        >
                          {uploadingUnitPhotos ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Publishing to Cloud…
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" /> Publish {stagedDrafts.length}{' '}
                              Picture{stagedDrafts.length === 1 ? '' : 's'} to Cloud
                            </>
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {stagedDrafts.length > 0 && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                    <div>
                      <strong>Unpublished Local Preview:</strong> You have{' '}
                      <strong>
                        {stagedDrafts.length} picture{stagedDrafts.length === 1 ? '' : 's'}
                      </strong>{' '}
                      staged locally. Nothing is sent to Google Cloud until you click{' '}
                      <strong>Publish to Cloud</strong>.
                    </div>
                  </div>
                )}

                {/* 5-Slot Visual Picture Upload & Gallery Frame */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                  {[0, 1, 2, 3, 4].map((slotIdx) => {
                    const publishedPhoto = photos[slotIdx];
                    const draftIdx = slotIdx - photos.length;
                    const stagedDraft =
                      !publishedPhoto && draftIdx >= 0 ? stagedDrafts[draftIdx] : undefined;
                    const slotNumber = slotIdx + 1;

                    if (publishedPhoto) {
                      return (
                        <div
                          key={publishedPhoto.id || slotIdx}
                          className="group relative aspect-4/3 rounded-2xl border border-[#E2E7E4] hover:border-[#16845B] bg-[#123D32]/5 overflow-hidden shadow-2xs"
                        >
                          <img
                            src={publishedPhoto.url}
                            alt={publishedPhoto.caption || `${u.unitNumber} — Picture ${slotNumber}`}
                            referrerPolicy="no-referrer"
                            onClick={() => openUnitSlideshow(u, slotIdx)}
                            className="w-full h-full object-cover cursor-zoom-in group-hover:scale-105 transition-transform duration-300"
                          />

                          {/* Top Slot Badge + Delete Button */}
                          <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold shadow-xs ${
                                slotIdx === 0
                                  ? 'bg-[#16845B] text-white'
                                  : 'bg-black/65 text-white'
                              }`}
                            >
                              {slotIdx === 0 ? '#1 · Cover (Published)' : `#${slotNumber} · Published`}
                            </span>

                            <button
                              type="button"
                              title="Delete picture from Google Cloud"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteUnitPhoto(u, publishedPhoto, slotNumber);
                              }}
                              className="w-7 h-7 rounded-lg bg-white/95 hover:bg-[#C94B4B] text-[#C94B4B] hover:text-white flex items-center justify-center shadow-sm cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {/* Bottom Slide Preview Trigger */}
                          <button
                            type="button"
                            onClick={() => openUnitSlideshow(u, slotIdx)}
                            className="absolute bottom-2 left-2 right-2 py-1.5 px-2.5 rounded-xl bg-black/65 hover:bg-[#123D32]/90 text-white text-[10.5px] font-bold flex items-center justify-center gap-1.5 opacity-95 group-hover:opacity-100 cursor-pointer transition-colors"
                          >
                            <Maximize2 className="w-3 h-3 text-[#6EE7B7]" /> Slide Preview
                          </button>
                        </div>
                      );
                    }

                    if (stagedDraft) {
                      return (
                        <div
                          key={stagedDraft.localId}
                          className="group relative aspect-4/3 rounded-2xl border-2 border-dashed border-amber-400 bg-amber-50/40 overflow-hidden shadow-2xs"
                        >
                          <img
                            src={stagedDraft.previewUrl}
                            alt={stagedDraft.caption || `${u.unitNumber} — Draft ${slotNumber}`}
                            onClick={() => openUnitSlideshow(u, slotIdx)}
                            className="w-full h-full object-cover cursor-zoom-in group-hover:scale-105 transition-transform duration-300"
                          />

                          <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1.5">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-500 text-amber-950 shadow-xs">
                              #{slotNumber} · Draft Preview
                            </span>

                            <button
                              type="button"
                              title="Remove unsaved draft"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveStagedUnitPhoto(u.id, stagedDraft.localId, stagedDraft.caption);
                              }}
                              className="w-7 h-7 rounded-lg bg-white/95 hover:bg-[#C94B4B] text-[#C94B4B] hover:text-white flex items-center justify-center shadow-sm cursor-pointer transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => openUnitSlideshow(u, slotIdx)}
                            className="absolute bottom-2 left-2 right-2 py-1.5 px-2.5 rounded-xl bg-amber-950/85 hover:bg-[#123D32] text-white text-[10.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Maximize2 className="w-3 h-3 text-amber-300" /> Preview Before Publish
                          </button>
                        </div>
                      );
                    }

                    return (
                      <button
                        key={`empty-slot-${slotNumber}`}
                        type="button"
                        disabled={uploadingUnitPhotos}
                        onClick={() => unitPhotoInputRef.current?.click()}
                        className="aspect-4/3 rounded-2xl border-2 border-dashed border-[#D8DFDC] hover:border-[#16845B] bg-[#FAFBF9] hover:bg-[#EAF6EE]/45 p-3 flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer disabled:opacity-50 transition-all group"
                      >
                        <div className="w-9 h-9 rounded-xl bg-white border border-[#E2E7E4] group-hover:border-[#16845B]/50 text-[#123D32] group-hover:text-[#16845B] flex items-center justify-center shadow-2xs transition-colors">
                          {uploadingUnitPhotos ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Upload className="w-4 h-4" />
                          )}
                        </div>
                        <div className="text-[11px] font-extrabold text-[#17211D]">
                          Picture Slot #{slotNumber}
                        </div>
                        <div className="text-[10px] text-[#65716B]">
                          {slotIdx === 0 ? 'Cover Photo · Select to preview' : 'Select or drop to preview'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Full Rent, Charges & Recurring Bills Card inside Apartment View */}
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6">
                {renderUnitFinancialsAndBills(u)}
              </div>
            </div>
          );
        })()
      ) : (
        /* =================================================================== */
        /* VIEW 2: COLLAPSIBLE APARTMENTS ACCORDION LIST FOR SELECTED PROPERTY */
        /* =================================================================== */
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <button
                onClick={() => {
                  setViewingUnitId(null);
                  setManagingPropertyId(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16845B] hover:underline cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Properties List
              </button>
              <h2 className="text-xl font-extrabold text-[#17211D]">
                Apartments in {activeProperty.name}
              </h2>
              <p className="text-xs text-[#65716B]">
                {activeProperty.streetAddress}, {activeProperty.neighbourhood},{' '}
                {activeProperty.cityOrLga} LGA, {activeProperty.state} ·{' '}
                <strong>{activeProperty.totalUnits} Apartment(s)</strong> · Click any apartment row
                to expand its accordion, or open its dedicated view to upload up to 5 pictures.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(activeProperty.units || []).length > 0 && (
                <div className="inline-flex items-center rounded-xl border border-[#E2E7E4] bg-[#F6F7F3] p-0.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setAllAccordions(true)}
                    className="px-2.5 py-1.5 rounded-lg hover:bg-white text-[#123D32] cursor-pointer transition-colors"
                  >
                    Expand All
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllAccordions(false)}
                    className="px-2.5 py-1.5 rounded-lg hover:bg-white text-[#65716B] hover:text-[#123D32] cursor-pointer transition-colors"
                  >
                    Collapse All
                  </button>
                </div>
              )}

              <button
                onClick={() => openEditPropertyModal(activeProperty)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#D8DFDC] bg-white text-xs font-semibold text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit Property Details
              </button>
              {canManageProperties && (
                <button
                  type="button"
                  onClick={() => handleDeleteProperty(activeProperty)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-[#C94B4B] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Property
                </button>
              )}
              {unitQuotaReached ? (
                <button
                  onClick={() =>
                    onUpgradeClick
                      ? onUpgradeClick()
                      : onBanner('Apartment limit reached on your current package.')
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" /> Apartment Limit ({packageSummary?.usedUnits}/
                  {packageSummary?.maxUnits}) — Upgrade
                </button>
              ) : (
                <button
                  onClick={openAddUnitModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-xs font-bold cursor-pointer shadow-xs"
                >
                  <Plus className="w-4 h-4" /> Add Apartment
                </button>
              )}
            </div>
          </div>

          {(activeProperty.units || []).length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E2E7E4] p-12 text-center space-y-3">
              <p className="font-bold text-[#17211D]">
                No apartments added to {activeProperty.name} yet.
              </p>
              <p className="text-xs text-[#65716B]">
                Add apartments to configure rent values, upload up to 5 apartment pictures, manage
                charges, vacancy dates, and recurring utility bills.
              </p>
              <button
                onClick={openAddUnitModal}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#16845B] text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add First Apartment
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {(activeProperty.units || []).map((u: any) => {
                const isEnabled = u.isEnabled !== false;
                const isExpanded = Boolean(expandedUnitIds[u.id]);
                const photos: any[] = Array.isArray(u.photos) ? u.photos : [];
                const vacantLabel = u.derivedOccupied
                  ? u.isMarkedVacant && u.vacantDateUtc
                    ? `Occupied · Scheduled Vacant ${new Date(u.vacantDateUtc).toLocaleDateString()}`
                    : 'Occupied'
                  : u.vacantDateUtc
                  ? `Vacant (from ${new Date(u.vacantDateUtc).toLocaleDateString()})`
                  : 'Vacant';

                return (
                  <div
                    key={u.id}
                    className={`bg-white rounded-2xl border overflow-hidden transition-all ${
                      isEnabled
                        ? isExpanded
                          ? 'border-[#16845B]/60 shadow-xs'
                          : 'border-[#E2E7E4] hover:border-[#16845B]/40'
                        : 'border-slate-300 bg-slate-50/70 opacity-85'
                    }`}
                  >
                    {/* Collapsible Accordion Header */}
                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={isExpanded}
                      onClick={() => toggleUnitAccordion(u.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleUnitAccordion(u.id);
                        }
                      }}
                      className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 cursor-pointer select-none hover:bg-[#FAFBF9] transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                            isExpanded
                              ? 'bg-[#123D32] text-white'
                              : 'bg-[#F6F7F3] text-[#123D32] border border-[#E2E7E4]'
                          }`}
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>

                        {/* Cover Photo Thumbnail or Camera Placeholder */}
                        {photos.length > 0 ? (
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              openUnitSlideshow(u, 0);
                            }}
                            title="Click to preview apartment pictures in slide popup"
                            className="relative w-13 h-13 rounded-xl overflow-hidden border border-[#E2E7E4] shrink-0 group"
                          >
                            <img
                              src={photos[0].url}
                              alt={u.unitNumber}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                            <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/70 text-white text-[9px] font-extrabold tabular-nums">
                              {photos.length}/5
                            </span>
                          </div>
                        ) : (
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewingUnitId(u.id);
                            }}
                            title="Open apartment view to upload pictures"
                            className="w-13 h-13 rounded-xl bg-[#F6F7F3] border border-dashed border-[#D8DFDC] hover:border-[#16845B] text-[#65716B] hover:text-[#16845B] flex flex-col items-center justify-center shrink-0 transition-colors"
                          >
                            <Camera className="w-4 h-4" />
                            <span className="text-[9px] font-bold mt-0.5">0/5</span>
                          </div>
                        )}

                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-extrabold text-[#17211D] truncate">
                              {u.unitNumber}
                            </h3>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                                isEnabled
                                  ? 'bg-[#E9F6EE] text-[#16845B]'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {isEnabled ? 'Enabled' : 'Disabled'}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                                u.derivedOccupied
                                  ? 'bg-blue-50 text-blue-800 border border-blue-200'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {vacantLabel}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F6F7F3] border border-[#E2E7E4] text-[10.5px] font-bold text-[#4A5550] tabular-nums">
                              <Images className="w-3 h-3 text-[#16845B]" /> {photos.length}/5
                            </span>
                          </div>
                          <p className="text-xs text-[#65716B] truncate">
                            {u.bedrooms} Bed · {u.bathrooms} Bath ·{' '}
                            {u.unitTypeLabel || formatPropertyType(u.unitType)} ·{' '}
                            {u.conditionLabel || formatCondition(u.condition)} ·{' '}
                            {u.furnishingLabel || splitCamelCase(u.furnishing)}
                          </p>
                        </div>
                      </div>

                      {/* Right Header Price + Quick Open Apartment View Action */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex flex-wrap items-center gap-2.5 ml-auto"
                      >
                        <div className="text-right tabular-nums mr-1">
                          <div className="text-sm sm:text-base font-extrabold text-[#123D32]">
                            {formatNaira(u.standardRentAmount)}
                          </div>
                          <div className="text-[10.5px] text-[#65716B] font-semibold">
                            per {u.rentFrequency} · {(u.bills || []).length} bill
                            {(u.bills || []).length === 1 ? '' : 's'}
                          </div>
                        </div>

                        {!u.derivedOccupied &&
                          u.isEnabled !== false &&
                          canRentOut &&
                          onRentOutUnit && (
                            <button
                              type="button"
                              onClick={() => onRentOutUnit(activeProperty, u)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-xs font-bold text-white cursor-pointer shadow-xs"
                            >
                              <KeyRound className="w-3.5 h-3.5" /> Rent
                            </button>
                          )}

                        <button
                          type="button"
                          onClick={() => setViewingUnitId(u.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#123D32] hover:bg-[#16845B] text-white text-xs font-bold cursor-pointer transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Open Apartment &amp; Pictures
                        </button>
                      </div>
                    </div>

                    {/* Collapsible Accordion Body */}
                    {isExpanded && (
                      <div className="px-5 pb-5 pt-4 border-t border-[#F0F3F1] space-y-4 bg-white">
                        {/* Operational Action Toolbar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0F3F1]">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setViewingUnitId(u.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EAF6EE] hover:bg-[#D9F2E4] border border-[#16845B]/40 text-xs font-bold text-[#123D32] cursor-pointer"
                            >
                              <Camera className="w-3.5 h-3.5 text-[#16845B]" /> Upload / Manage
                              Pictures ({photos.length}/5)
                            </button>
                            {photos.length > 0 && (
                              <button
                                type="button"
                                onClick={() => openUnitSlideshow(u, 0)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] text-xs font-semibold text-[#123D32] cursor-pointer"
                              >
                                <Maximize2 className="w-3.5 h-3.5 text-[#16845B]" /> Slide Preview
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {!unitQuotaReached && canManageProperties && (
                              <button
                                type="button"
                                onClick={() => openCloneUnitModal(u)}
                                title="Clone this apartment's specs, charges & recurring bills"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#16845B] bg-[#EAF6EE] hover:bg-[#D9F2E4] text-xs font-bold text-[#123D32] cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5 text-[#16845B]" /> Clone
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditUnitModal(u)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] text-xs font-semibold text-[#17211D] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-[#123D32]" /> Edit Rent &amp;
                              Charges
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setVacantModalUnit(u);
                                setVacantDate(
                                  u.vacantDateUtc
                                    ? new Date(u.vacantDateUtc).toISOString().split('T')[0]
                                    : new Date().toISOString().split('T')[0]
                                );
                                setEndTenancyNow(false);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900 cursor-pointer"
                            >
                              <Calendar className="w-3.5 h-3.5" /> Set Vacant
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleEnabled(u)}
                              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                                isEnabled
                                  ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                                  : 'border-[#16845B] bg-[#E9F6EE] text-[#16845B]'
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" /> {isEnabled ? 'Disable' : 'Enable'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteUnit(u)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-red-200 text-[#C94B4B] hover:bg-red-50 text-xs font-semibold cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                          </div>
                        </div>

                        {/* Quick Inline Thumbnail Strip when Pictures Exist */}
                        {photos.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2.5">
                            {photos.map((ph: any, pIdx: number) => (
                              <button
                                key={ph.id || pIdx}
                                type="button"
                                onClick={() => openUnitSlideshow(u, pIdx)}
                                className="relative w-20 h-15 rounded-xl overflow-hidden border border-[#E2E7E4] hover:border-[#16845B] cursor-zoom-in group"
                              >
                                <img
                                  src={ph.url}
                                  alt={ph.caption || `${u.unitNumber} #${pIdx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                />
                                <span className="absolute bottom-1 left-1 px-1 rounded bg-black/65 text-white text-[9px] font-bold">
                                  #{pIdx + 1}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {renderUnitFinancialsAndBills(u)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: REGISTER OR EDIT PROPERTY (WITH STATE, MAPPED LGA & LOOKUPS) */}
      {/* ===================================================================== */}
      {propertyModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 space-y-4 shadow-2xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-[#17211D]">
                  {editingProperty
                    ? `Edit Property — ${editingProperty.name}`
                    : 'Register New Property'}
                </h3>
                <p className="text-[11px] text-[#65716B]">
                  Select the Nigerian State and mapped Local Government Area (LGA) for accurate
                  addressing and market benchmarks.
                </p>
              </div>
              <button
                onClick={() => {
                  setModalError(null);
                  setPropertyModalOpen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleSaveProperty} className="space-y-4 text-xs">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Property Name</label>
                  <input
                    required
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="e.g. Emerald Court Residences"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Property Type</label>
                  <select
                    value={pTypeCode}
                    onChange={(e) => setPTypeCode(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  >
                    {propertyTypes.map((pt) => (
                      <option key={pt.code} value={pt.code}>
                        {pt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Building Condition</label>
                  <select
                    value={pConditionCode}
                    onChange={(e) => setPConditionCode(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  >
                    {propertyConditions.map((pc) => (
                      <option key={pc.code} value={pc.code}>
                        {pc.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Operational Status</label>
                  <select
                    value={pStatus}
                    onChange={(e) => setPStatus(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  >
                    <option value="Active">Active</option>
                    <option value="UnderMaintenance">Under Maintenance</option>
                    <option value="Draft">Draft</option>
                  </select>
                </div>
              </div>

              {/* Dedicated Location Block: State -> Mapped LGA -> Neighbourhood -> Street */}
              <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-bold text-xs text-[#123D32] uppercase tracking-wider">
                    <MapPin className="w-3.5 h-3.5 text-[#16845B]" /> Location &amp; Local
                    Government Area
                  </span>
                  <span className="text-[11px] text-[#65716B]">
                    {statesCatalog.length} States · {mappedLgasForState.length} LGAs in {pState}
                  </span>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold mb-1">State</label>
                    <select
                      required
                      value={pState}
                      onChange={(e) => handleStateSelectionChange(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm font-medium"
                    >
                      {statesCatalog.map((st) => (
                        <option key={st.code || st.name} value={st.name}>
                          {st.name === 'FCT' ? 'FCT — Abuja' : `${st.name} State`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">
                      Local Government Area (LGA)
                    </label>
                    <select
                      required
                      value={pCity}
                      onChange={(e) => setPCity(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm font-medium"
                    >
                      {mappedLgasForState.map((lga) => (
                        <option key={lga.name} value={lga.name}>
                          {lga.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Neighbourhood / District</label>
                    <input
                      required
                      value={pNeighbourhood}
                      onChange={(e) => setPNeighbourhood(e.target.value)}
                      placeholder="e.g. Lekki Phase 1, Wuse 2, GRA"
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Estate / Landmark (Optional)</label>
                    <input
                      value={pEstate}
                      onChange={(e) => setPEstate(e.target.value)}
                      placeholder="e.g. Off Admiralty Way"
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold mb-1">Street Address</label>
                    <input
                      required
                      value={pStreet}
                      onChange={(e) => setPStreet(e.target.value)}
                      placeholder="e.g. 14B Fola Osibo Road"
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Year Built</label>
                  <input
                    type="number"
                    value={pYearBuilt}
                    onChange={(e) => setPYearBuilt(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Parking Spaces</label>
                  <input
                    type="number"
                    min={0}
                    value={pParking}
                    onChange={(e) => setPParking(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Property Description</label>
                <textarea
                  rows={2}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  placeholder="Brief overview of property facilities and surroundings..."
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={pWater}
                    onChange={(e) => setPWater(e.target.checked)}
                  />
                  Treated Borehole Water
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={pSecurity}
                    onChange={(e) => setPSecurity(e.target.checked)}
                  />
                  24/7 Estate Security
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={pGen}
                    onChange={(e) => setPGen(e.target.checked)}
                  />
                  Standby Generator
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E7E4]">
                <button
                  type="button"
                  onClick={() => setPropertyModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#D8DFDC] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProperty}
                  className="px-5 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingProperty
                    ? 'Saving Property…'
                    : editingProperty
                    ? 'Save Property Changes'
                    : 'Register Property'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: ADD OR EDIT APARTMENT (RENT VALUE & ALL OTHER CHARGES)       */}
      {/* ===================================================================== */}
      {unitModalOpen && activeProperty && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 space-y-4 shadow-2xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#17211D]">
                {editingUnit
                  ? `Edit Apartment — ${editingUnit.unitNumber}`
                  : `Add Apartment to ${activeProperty.name}`}
              </h3>
              <button
                onClick={() => {
                  setModalError(null);
                  setUnitModalOpen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleSaveUnit} className="space-y-4 text-xs">
              {/* Clone Existing Apartment Selector inside Add Apartment Modal */}
              {!editingUnit && (activeProperty.units || []).length > 0 && (
                <div className="rounded-2xl bg-[#EAF6EE] border border-[#16845B]/40 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-xs text-[#123D32] uppercase tracking-wider">
                      <Copy className="w-3.5 h-3.5 text-[#16845B]" /> Clone Existing Apartment to
                      Reduce Data Input
                    </span>
                    {clonedFromUnitId && (
                      <span className="px-2.5 py-0.5 rounded-full bg-white text-[#16845B] text-[11px] font-bold">
                        Specs, {uOtherCharges.length} Extra Charge(s) &amp; {uBills.length} Bill(s)
                        Cloned
                      </span>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-8">
                      <label className="block font-semibold text-[#123D32] mb-1">
                        Copy From Apartment in {activeProperty.name}
                      </label>
                      <select
                        value={clonedFromUnitId}
                        onChange={(e) => {
                          const srcId = e.target.value;
                          setClonedFromUnitId(srcId);
                          if (!srcId) {
                            setUBills([]);
                            return;
                          }
                          const found = (activeProperty.units || []).find(
                            (x: any) => x.id === srcId
                          );
                          if (found) {
                            populateFieldsFromUnit(found, activeProperty.units || []);
                          }
                        }}
                        className="w-full rounded-xl bg-white border border-[#16845B]/40 px-3 py-2 text-sm font-medium text-[#17211D]"
                      >
                        <option value="">-- Enter new apartment manually (No clone) --</option>
                        {(activeProperty.units || []).map((existingU: any) => (
                          <option key={existingU.id} value={existingU.id}>
                            Clone: {existingU.unitNumber} ({existingU.bedrooms} Bed ·{' '}
                            {formatNaira(existingU.standardRentAmount)} / {existingU.rentFrequency})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block font-semibold text-[#123D32] mb-1">
                        Units to Create
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={
                          packageSummary
                            ? Math.max(
                                1,
                                Math.min(15, packageSummary.maxUnits - packageSummary.usedUnits)
                              )
                            : 15
                        }
                        value={cloneCopiesCount}
                        onChange={(e) =>
                          setCloneCopiesCount(Math.max(1, Math.min(15, Number(e.target.value) || 1)))
                        }
                        className="w-full rounded-xl bg-white border border-[#16845B]/40 px-3 py-2 text-sm font-bold tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Apartment Name / No.</label>
                  <input
                    required
                    placeholder="e.g. Flat 3A"
                    value={uNumber}
                    onChange={(e) => setUNumber(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Apartment Type</label>
                  <select
                    value={uTypeCode}
                    onChange={(e) => setUTypeCode(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  >
                    {propertyTypes.map((pt) => (
                      <option key={pt.code} value={pt.code}>
                        {pt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Condition</label>
                  <select
                    value={uConditionCode}
                    onChange={(e) => setUConditionCode(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  >
                    {propertyConditions.map((pc) => (
                      <option key={pc.code} value={pc.code}>
                        {pc.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Furnishing</label>
                  <select
                    value={uFurnishingCode}
                    onChange={(e) => setUFurnishingCode(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  >
                    {furnishingTypes.map((ft) => (
                      <option key={ft.code} value={ft.code}>
                        {ft.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Bedrooms</label>
                  <input
                    type="number"
                    min={0}
                    value={uBeds}
                    onChange={(e) => setUBeds(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Bathrooms</label>
                  <input
                    type="number"
                    min={0}
                    value={uBaths}
                    onChange={(e) => setUBaths(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Floor Area (sqm)</label>
                  <input
                    type="number"
                    min={10}
                    value={uArea}
                    onChange={(e) => setUArea(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Rent & Standard Charges */}
              <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-3">
                <div className="font-bold text-xs text-[#123D32] uppercase tracking-wider">
                  Rent Value &amp; Tenancy Charges (₦)
                </div>
                <div className="grid sm:grid-cols-3 gap-3 tabular-nums">
                  <div>
                    <label className="block font-semibold mb-1">Rent Value (₦)</label>
                    <input
                      required
                      type="number"
                      min={0}
                      step={50000}
                      value={uRent}
                      onChange={(e) => setURent(Number(e.target.value))}
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Rent Cycle</label>
                    <select
                      value={uFreq}
                      onChange={(e) => setUFreq(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                    >
                      <option value="Annual">Annual (Yearly)</option>
                      <option value="Biannual">Biannual (6 Months)</option>
                      <option value="Quarterly">Quarterly</option>
                      <option value="Monthly">Monthly</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Legal &amp; Agreement (₦)</label>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={uLegalFee}
                      onChange={(e) => setULegalFee(Number(e.target.value))}
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">
                      Security / Damages Deposit (₦)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={uSecurityDamages}
                      onChange={(e) => setUSecurityDamages(Number(e.target.value))}
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Base Service Charge (₦)</label>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={uServiceCharge}
                      onChange={(e) => setUServiceCharge(Number(e.target.value))}
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Agency / Admin Charge (₦)</label>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={uAgencyFee}
                      onChange={(e) => setUAgencyFee(Number(e.target.value))}
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                {/* Custom Additional Charges Builder */}
                <div className="pt-2 border-t border-[#E2E7E4] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#4A5550]">
                      Additional Custom Charges (Development Levy, Meter Card, Gate Pass…)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setUOtherCharges([
                          ...uOtherCharges,
                          { chargeName: '', amount: 50000, isRefundable: false },
                        ])
                      }
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#16845B] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Extra Charge
                    </button>
                  </div>

                  {uOtherCharges.map((ch, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        placeholder="Charge Title (e.g. Gate Pass)"
                        value={ch.chargeName}
                        onChange={(e) => {
                          const copy = [...uOtherCharges];
                          copy[idx].chargeName = e.target.value;
                          setUOtherCharges(copy);
                        }}
                        className="col-span-5 rounded-lg bg-white border border-[#D8DFDC] px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        min={0}
                        value={ch.amount}
                        onChange={(e) => {
                          const copy = [...uOtherCharges];
                          copy[idx].amount = Number(e.target.value);
                          setUOtherCharges(copy);
                        }}
                        className="col-span-4 rounded-lg bg-white border border-[#D8DFDC] px-2.5 py-1.5 text-xs tabular-nums"
                      />
                      <label className="col-span-2 inline-flex items-center gap-1 text-[11px]">
                        <input
                          type="checkbox"
                          checked={ch.isRefundable}
                          onChange={(e) => {
                            const copy = [...uOtherCharges];
                            copy[idx].isRefundable = e.target.checked;
                            setUOtherCharges(copy);
                          }}
                        />
                        Refundable
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          requestWarningConfirm({
                            title: 'Remove Custom Charge',
                            itemLabel: ch.chargeName?.trim() || 'Extra Apartment Charge',
                            description:
                              'Are you sure you want to remove this custom charge from the apartment fee schedule?',
                            confirmText: 'Remove Charge',
                            onConfirm: () => {
                              setUOtherCharges((prev) => prev.filter((_, cIdx) => cIdx !== idx));
                            },
                          })
                        }
                        className="col-span-1 text-[#C94B4B] hover:bg-red-50 p-1 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5">
                <label className="inline-flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={uEnabled}
                    onChange={(e) => setUEnabled(e.target.checked)}
                  />
                  Apartment Enabled
                </label>
                {!editingUnit && canPublishMarketplace && (
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#123D32]">
                    <input
                      type="checkbox"
                      checked={uPublish}
                      onChange={(e) => setUPublish(e.target.checked)}
                    />
                    Publish to Marketplace &amp; Run AI Rent Benchmark Immediately
                  </label>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E7E4]">
                <button
                  type="button"
                  onClick={() => setUnitModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#D8DFDC] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingUnit}
                  className="px-5 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingUnit
                    ? 'Saving Apartment…'
                    : editingUnit
                    ? 'Save Apartment Changes'
                    : 'Create Apartment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: SET APARTMENT VACANT & CONFIGURE VACANT DATE                 */}
      {/* ===================================================================== */}
      {vacantModalUnit && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#17211D]">
                Set Apartment Vacant — {vacantModalUnit.unitNumber}
              </h3>
              <button
                onClick={() => {
                  setModalError(null);
                  setVacantModalUnit(null);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleSaveVacantDate} className="space-y-4 text-xs">
              <p className="text-[#4A5550] leading-relaxed">
                Select the date from which <strong>{vacantModalUnit.unitNumber}</strong> becomes
                vacant and available for a new tenancy.
              </p>

              <div>
                <label className="block font-semibold mb-1">Vacant Effective Date</label>
                <input
                  required
                  type="date"
                  value={vacantDate}
                  onChange={(e) => setVacantDate(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2.5 text-sm"
                />
              </div>

              {vacantModalUnit.derivedOccupied && (
                <label className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-950">
                  <input
                    type="checkbox"
                    checked={endTenancyNow}
                    onChange={(e) => setEndTenancyNow(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong>End active tenancy immediately:</strong> Terminates the current active
                    tenancy on this apartment so occupancy switches to Vacant right away.
                  </span>
                </label>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-[#E2E7E4]">
                {vacantModalUnit.isMarkedVacant ? (
                  <button
                    type="button"
                    onClick={() =>
                      requestWarningConfirm({
                        title: 'Clear Manual Vacant Status',
                        itemLabel: vacantModalUnit.unitNumber,
                        description: `Clear the manual vacant effective date configured for "${vacantModalUnit.unitNumber}"?`,
                        tone: 'warning',
                        confirmText: 'Clear Vacant Date',
                        onConfirm: () => handleClearVacant(vacantModalUnit.id),
                      })
                    }
                    className="text-xs font-semibold text-[#C94B4B] hover:underline cursor-pointer"
                  >
                    Clear Vacant Date
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setVacantModalUnit(null)}
                    className="px-3.5 py-2 rounded-xl border border-[#D8DFDC] font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white font-semibold cursor-pointer"
                  >
                    Confirm Vacant Date
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
      <ImageSlideLightbox
        open={slideLightbox.open}
        images={slideLightbox.images}
        initialIndex={slideLightbox.initialIndex}
        title={slideLightbox.title}
        subtitle={slideLightbox.subtitle}
        onClose={() => setSlideLightbox((prev) => ({ ...prev, open: false }))}
      />
      {warningDialogNode}
    </div>
  );
};
