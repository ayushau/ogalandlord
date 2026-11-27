export const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5088/api/v1';
export const HUB_URL = import.meta.env.VITE_HUB_URL || 'http://localhost:5088/hubs/communications';

export interface OrganisationMembership {
  organisationId: string;
  organisationName: string;
  role: string;
  canAccessAllProperties: boolean;
}

export interface UserSummary {
  id: string;
  email: string;
  phoneNumber: string;
  firstName: string;
  lastName: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  mfaEnabled: boolean;
  globalRoles: string[];
  organisations: OrganisationMembership[];
  hasActiveTenancy: boolean;
  hasActiveHouseHuntingEntitlement: boolean;
}

export async function apiFetch<T = any>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = localStorage.getItem('ogl_access_token');
  const activeOrgId = localStorage.getItem('ogl_active_org_id');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (activeOrgId) headers['X-Organisation-Id'] = activeOrgId;

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || (json && json.success === false)) {
    throw new Error(json?.message || `Request failed (${res.status})`);
  }
  return json?.data !== undefined ? json.data : json;
}
