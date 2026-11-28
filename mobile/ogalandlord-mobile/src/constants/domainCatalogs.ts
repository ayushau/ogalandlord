import type { PickerOption } from '../design-system/DesignSystem';

/**
 * Authoritative OGL-BRS-WEB-2026-V2 Domain Enumerations & Labels
 */
export const PROPERTY_TYPE_OPTIONS: PickerOption[] = [
  { value: 'FlatApartment', label: 'Block of Flats', subtitle: 'Multi-unit residential apartments' },
  { value: 'StudioSelfContain', label: 'Studio / Self-Contain', subtitle: 'Single self-contained room & bath' },
  { value: 'Duplex', label: 'Duplex / Terrace', subtitle: 'Two-floor duplex or terraced house' },
  { value: 'DetachedHouse', label: 'Detached House', subtitle: 'Standalone family residence' },
  { value: 'SemiDetachedHouse', label: 'Semi-Detached House', subtitle: 'Paired twin residence' },
  { value: 'Bungalow', label: 'Bungalow', subtitle: 'Single-floor standalone home' },
  { value: 'ServicedApartment', label: 'Serviced Apartment', subtitle: 'Managed apartment with power/services' },
  { value: 'Mansion', label: 'Mansion', subtitle: 'Large luxury executive estate home' },
  { value: 'Office', label: 'Office', subtitle: 'Corporate or business workspace' },
  { value: 'Shop', label: 'Shop', subtitle: 'Retail plaza or streetfront shop' },
  { value: 'Warehouse', label: 'Warehouse', subtitle: 'Storage or logistics facility' },
  { value: 'CommercialPremises', label: 'Commercial Premises', subtitle: 'Other commercial building' },
];

export const PROPERTY_CONDITION_OPTIONS: PickerOption[] = [
  { value: 'NewlyBuilt', label: 'Newly Built', subtitle: 'Brand new construction' },
  { value: 'LuxuryServiced', label: 'Luxury Serviced', subtitle: 'Premium finishing & full estate services' },
  { value: 'Renovated', label: 'Renovated', subtitle: 'Recently upgraded & repainted' },
  { value: 'Good', label: 'Good', subtitle: 'Well maintained and move-in ready' },
  { value: 'Fair', label: 'Fair', subtitle: 'Livable with minor wear' },
  { value: 'NeedsWork', label: 'Needs Work', subtitle: 'Requires repairs before move-in' },
];

export const FURNISHING_OPTIONS: PickerOption[] = [
  { value: 'Unfurnished', label: 'Unfurnished', subtitle: 'Standard empty apartment' },
  { value: 'SemiFurnished', label: 'Semi-Furnished', subtitle: 'Wardrobes, kitchen cabinets & fittings' },
  { value: 'FullyFurnished', label: 'Fully Furnished', subtitle: 'Furniture, appliances & beds included' },
  { value: 'Serviced', label: 'Serviced', subtitle: 'Managed power, water & estate services' },
];

export const RENT_CYCLE_OPTIONS: PickerOption[] = [
  { value: 'Annual', label: 'Annual (Yearly)', subtitle: 'Once every 12 months' },
  { value: 'Biannual', label: 'Biannual (Every 6 Months)', subtitle: 'Twice a year' },
  { value: 'Quarterly', label: 'Quarterly (Every 3 Months)', subtitle: 'Four times a year' },
  { value: 'Monthly', label: 'Monthly', subtitle: 'Every month' },
];

export const UTILITY_BILL_CATEGORIES: PickerOption[] = [
  { value: 'Water', label: '💧 Water', subtitle: 'Borehole or treated water supply' },
  { value: 'Security', label: '🛡️ Security', subtitle: 'Estate / compound security levy' },
  { value: 'Waste/LAWMA', label: '🗑️ Waste / LAWMA', subtitle: 'Refuse & waste disposal' },
  { value: 'Power', label: '⚡ Power', subtitle: 'Diesel generator or shared power' },
  { value: 'Cleaning', label: '🧹 Cleaning', subtitle: 'Common area & compound cleaning' },
  { value: 'Internet', label: '📶 Internet', subtitle: 'Shared fibre or compound Wi-Fi' },
  { value: 'Sewage', label: '🚰 Sewage', subtitle: 'Septic / sewage evacuation' },
  { value: 'General', label: '📋 General', subtitle: 'Other recurring estate utility' },
];

export const TENANCY_DOCUMENT_CATEGORIES: PickerOption[] = [
  { value: 'SignedTenancyAgreement', label: '📄 Signed Tenancy Agreement', subtitle: 'Executed lease agreement' },
  { value: 'MoveInInspection', label: '📸 Move-In Inspection', subtitle: 'Condition checklist & move-in record' },
  { value: 'HouseRules', label: '📋 House Rules', subtitle: 'Compound & estate rules' },
  { value: 'PaymentReceipts', label: '🧾 Payment Receipts', subtitle: 'Direct rent or bill payment proof' },
  { value: 'Addenda', label: '📎 Addenda', subtitle: 'Renewal letters & supplementary clauses' },
];

export const MAINTENANCE_CATEGORY_CARDS: Array<{
  value: string;
  label: string;
  icon: string;
  hint: string;
}> = [
  { value: 'Plumbing', label: 'Plumbing & Water', icon: '🚰', hint: 'Leaking pipe, tap, toilet or tank' },
  { value: 'Electrical', label: 'Electrical & Power', icon: '⚡', hint: 'Sparks, socket, wiring or breaker' },
  { value: 'Roofing', label: 'Roof & Ceiling', icon: '🏠', hint: 'Leaking roof, POP or ceiling stain' },
  { value: 'HVAC', label: 'AC & Ventilation', icon: '❄️', hint: 'Air conditioner or extractor fan' },
  { value: 'Structural', label: 'Wall, Floor & Tiles', icon: '🧱', hint: 'Cracks, broken tiles or damp wall' },
  { value: 'Security', label: 'Door, Lock & Gate', icon: '🔐', hint: 'Broken lock, burglary proof or gate' },
  { value: 'General', label: 'General Repair', icon: '🛠️', hint: 'Painting, carpentry or other issue' },
];

export const STAFF_ROLE_OPTIONS: PickerOption[] = [
  {
    value: 'OrganisationOwner',
    label: 'Organisation Owner',
    subtitle: 'Full portfolio, billing, staff & deletion authority',
  },
  {
    value: 'OrganisationAdministrator',
    label: 'Organisation Administrator',
    subtitle: 'Manage properties, tenancies, staff & announcements',
  },
  {
    value: 'PropertyManager',
    label: 'Property Manager',
    subtitle: 'Manage properties, flats, tenants, agreements & repairs',
  },
  {
    value: 'FinanceOfficer',
    label: 'Finance Officer',
    subtitle: 'View rent schedules, receipts, arrears & expenses',
  },
  {
    value: 'MaintenanceOfficer',
    label: 'Maintenance Officer',
    subtitle: 'Assign contractors, update repair status & costs',
  },
  {
    value: 'PropertyAgent',
    label: 'Property Agent',
    subtitle: 'Publish vacant listings & onboard prospective tenants',
  },
];

export function formatPropertyTypeLabel(raw?: string | null): string {
  const found = PROPERTY_TYPE_OPTIONS.find((x) => x.value === raw);
  return found ? found.label : raw || 'Property';
}

export function formatConditionLabel(raw?: string | null): string {
  const found = PROPERTY_CONDITION_OPTIONS.find((x) => x.value === raw);
  return found ? found.label : raw || 'Good';
}
