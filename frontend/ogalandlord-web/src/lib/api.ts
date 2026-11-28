import { formatErrorMessage, parseApiErrorResponse } from '@shared-ui/StatusBanner';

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

let activeRefreshPromise: Promise<string | null> | null = null;

async function tryRotateRefreshToken(): Promise<string | null> {
  const refreshToken = localStorage.getItem('ogl_refresh_token');
  if (!refreshToken) return null;

  if (activeRefreshPromise) return activeRefreshPromise;

  activeRefreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data?.accessToken) {
        localStorage.removeItem('ogl_access_token');
        localStorage.removeItem('ogl_refresh_token');
        return null;
      }
      localStorage.setItem('ogl_access_token', json.data.accessToken);
      if (json.data.refreshToken) {
        localStorage.setItem('ogl_refresh_token', json.data.refreshToken);
      }
      return json.data.accessToken as string;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

export async function apiFetch<T = any>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const executeRequest = async (overrideToken?: string | null) => {
    const token = overrideToken ?? localStorage.getItem('ogl_access_token');
    const activeOrgId = localStorage.getItem('ogl_active_org_id');

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };

    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (activeOrgId) headers['X-Organisation-Id'] = activeOrgId;

    return fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
    });
  };

  let res: Response;
  try {
    res = await executeRequest();
    if (
      res.status === 401 &&
      !endpoint.startsWith('/auth/login') &&
      !endpoint.startsWith('/auth/refresh') &&
      localStorage.getItem('ogl_refresh_token')
    ) {
      const newAccessToken = await tryRotateRefreshToken();
      if (newAccessToken) {
        res = await executeRequest(newAccessToken);
      }
    }
  } catch (networkErr) {
    throw new Error(formatErrorMessage(networkErr));
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || (json && json.success === false)) {
    throw new Error(parseApiErrorResponse(json, res.status));
  }
  return json?.data !== undefined ? json.data : json;
}
