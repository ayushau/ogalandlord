import { formatErrorMessage, parseApiErrorResponse } from '@shared-ui/StatusBanner';
import { getAccessToken, setAccessToken, takeLegacyRefreshToken } from './tokenStore';

import { resolveRuntimeApiBase, resolveRuntimeHubUrl } from '@shared-ui/runtimeConfig';

// Dev: same-origin through the Vite proxy so the SameSite=Strict refresh cookie is first-party.
// Production: edit dist/config.js (window.__OGL_CONFIG__.API_BASE_URL) on the server without rebuilding,
// or set VITE_API_BASE_URL at build time.
export const API_BASE = resolveRuntimeApiBase(
  import.meta.env.VITE_API_BASE_URL,
  import.meta.env.DEV ? '/api/v1' : 'http://localhost:5088/api/v1'
);
export const HUB_URL = resolveRuntimeHubUrl(
  import.meta.env.VITE_HUB_URL,
  import.meta.env.VITE_API_BASE_URL,
  import.meta.env.DEV ? '/hubs/communications' : 'http://localhost:5088/hubs/communications'
);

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

/** Header that tells the API to use the HttpOnly refresh-token cookie for this browser client. */
export const AUTH_TRANSPORT_HEADERS = { 'X-Auth-Transport': 'cookie' } as const;

/**
 * Obtains a new access token using the HttpOnly refresh cookie (single-flight). Also used on page load
 * to restore the session, since the access token lives only in memory.
 */
export async function tryRotateRefreshToken(): Promise<string | null> {
  if (activeRefreshPromise) return activeRefreshPromise;

  activeRefreshPromise = (async () => {
    try {
      const legacyRefreshToken = takeLegacyRefreshToken();
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...AUTH_TRANSPORT_HEADERS },
        body: JSON.stringify(legacyRefreshToken ? { refreshToken: legacyRefreshToken } : {}),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data?.accessToken) {
        setAccessToken(null);
        return null;
      }
      setAccessToken(json.data.accessToken);
      return json.data.accessToken as string;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Delay before retrying a throttled read: honour Retry-After (max 8 s) plus jitter. */
function retryDelayMs(res: Response, attempt: number): number {
  const header = Number(res.headers.get('Retry-After'));
  const baseSeconds = Number.isFinite(header) && header > 0 ? header : 1 + attempt;
  return Math.min(baseSeconds, 8) * 1000 + Math.floor(Math.random() * 400);
}

export async function apiFetch<T = any>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const executeRequest = async (overrideToken?: string | null) => {
    const token = overrideToken ?? getAccessToken();
    const activeOrgId = localStorage.getItem('ogl_active_org_id');

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...AUTH_TRANSPORT_HEADERS,
      ...(options.headers as Record<string, string>),
    };

    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (activeOrgId) headers['X-Organisation-Id'] = activeOrgId;

    return fetch(`${API_BASE}${endpoint}`, {
      ...options,
      // Needed so login/logout can set/clear the HttpOnly refresh cookie (path-scoped to /api/v1/auth).
      credentials: 'include',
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
      !endpoint.startsWith('/auth/register')
    ) {
      const newAccessToken = await tryRotateRefreshToken();
      if (newAccessToken) {
        res = await executeRequest(newAccessToken);
      }
    }

    // Throttled (429): safe idempotent reads back off for the server-advised Retry-After
    // (capped, with jitter) and retry up to twice. Writes are never auto-retried.
    const method = (options.method || 'GET').toUpperCase();
    for (let attempt = 0; res.status === 429 && (method === 'GET' || method === 'HEAD') && attempt < 2; attempt++) {
      await sleep(retryDelayMs(res, attempt));
      res = await executeRequest();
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
