/**
 * Plain-language formatters so Tenants, Landlords, and Estate Managers never see
 * internal enum codes, technical terms, or developer jargon.
 */

export function formatPropertyType(raw?: string | null): string {
  switch (raw) {
    case 'FlatApartment':
      return 'Flat / Apartment';
    case 'SelfContain':
      return 'Self-Contain';
    case 'MiniFlat':
      return 'Mini Flat (1 Bedroom)';
    case 'TerracedDuplex':
      return 'Terraced Duplex';
    case 'SemiDetachedDuplex':
      return 'Semi-Detached Duplex';
    case 'FullyDetachedDuplex':
      return 'Detached Duplex';
    case 'Bungalow':
      return 'Bungalow';
    case 'Penthouse':
      return 'Penthouse';
    case 'CommercialOffice':
      return 'Commercial / Office';
    default:
      return splitCamelCase(raw || 'Apartment');
  }
}

export function formatCondition(raw?: string | null): string {
  switch (raw) {
    case 'NewlyBuilt':
      return 'Newly Built';
    case 'Renovated':
      return 'Recently Renovated';
    case 'Good':
      return 'Well Maintained';
    case 'Fair':
      return 'Standard Condition';
    case 'NeedsRenovation':
      return 'Needs Renovation';
    default:
      return splitCamelCase(raw || 'Good');
  }
}

export function formatTenancyStatus(raw?: string | null, endDateUtc?: string | null): string {
  if (endDateUtc && new Date(endDateUtc).getTime() < Date.now()) {
    if (raw === 'Terminated') return 'Ended';
    return 'Expired';
  }
  switch (raw) {
    case 'Active':
      return 'Ongoing';
    case 'ExpiringSoon':
      return 'Ongoing (Expiring Soon)';
    case 'Expired':
      return 'Expired';
    case 'Terminated':
      return 'Ended';
    case 'PendingInvitation':
      return 'Awaiting Tenant Acceptance';
    default:
      return splitCamelCase(raw || 'Ongoing');
  }
}

export function isTenancyOngoing(status?: string | null, endDateUtc?: string | null): boolean {
  if (!status) return false;
  if (status === 'Expired' || status === 'Terminated') return false;
  if (endDateUtc && new Date(endDateUtc).getTime() < Date.now()) return false;
  return status === 'Active' || status === 'ExpiringSoon' || status === 'PendingInvitation';
}

export function formatPaymentSource(raw?: string | null): string {
  switch (raw) {
    case 'GatewayVerified':
    case 'Gateway Confirmed':
      return 'Online Payment';
    case 'ManualRecord':
    case 'Manually Recorded by Landlord':
      return 'Bank Transfer / Offline';
    default:
      return splitCamelCase(raw || 'Verified Payment');
  }
}

export function formatMaintenanceStatus(raw?: string | null): string {
  switch (raw) {
    case 'Submitted':
      return 'New Request';
    case 'UnderReview':
      return 'Under Review';
    case 'Assigned':
      return 'Technician Assigned';
    case 'InProgress':
      return 'Work in Progress';
    case 'Resolved':
      return 'Completed (Awaiting Tenant Sign-Off)';
    case 'TenantConfirmation':
      return 'Confirmed Fixed by Tenant';
    case 'Reopened':
      return 'Reopened by Tenant';
    default:
      return splitCamelCase(raw || 'Submitted');
  }
}

export function formatAgreementStatus(raw?: string | null): string {
  switch (raw) {
    case 'Draft':
      return 'Draft';
    case 'Issued':
    case 'SentForReview':
      return 'Uploaded & Shared with Tenant';
    case 'Acknowledged':
      return 'Reviewed & Confirmed by Tenant';
    case 'Expired':
      return 'Expired';
    default:
      return splitCamelCase(raw || 'Active');
  }
}

export function formatRoleLabel(raw?: string | null): string {
  switch (raw) {
    case 'OrganisationOwner':
      return 'Landlord / Owner';
    case 'PropertyManager':
      return 'Estate / Property Manager';
    case 'FinanceOfficer':
      return 'Accounts & Finance';
    case 'MaintenanceCoordinator':
      return 'Facility Supervisor';
    case 'Tenant':
      return 'Resident Tenant';
    case 'ProspectiveTenant':
      return 'House Hunter';
    default:
      return splitCamelCase(raw || 'Member');
  }
}

export function splitCamelCase(text: string): string {
  if (!text) return '';
  return text
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
}
