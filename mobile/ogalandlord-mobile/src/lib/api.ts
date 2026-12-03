import { Platform, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { getSecureItem, setSecureItem, removeSecureItem } from './storage';
import type { MobileStagedAttachment } from '../components/CommonUI';

const DEFAULT_DEV_API =
  Platform.OS === 'android'
    ? 'http://10.0.2.2:5088/api/v1'
    : 'http://localhost:5088/api/v1';

let runtimeApiBaseOverride: string | null = null;

export function getApiBase(): string {
  if (runtimeApiBaseOverride) return runtimeApiBaseOverride;
  const envUrl = (globalThis as any)?.process?.env?.EXPO_PUBLIC_API_BASE_URL;
  const resolved = envUrl || (__DEV__ ? DEFAULT_DEV_API : 'https://api.oga-landlord.com/api/v1');
  if (!__DEV__ && !resolved.startsWith('https://') && !resolved.startsWith('http://')) {
    throw new Error('Production mobile builds must use a valid HTTP(S) API endpoint.');
  }
  return resolved.replace(/\/+$/, '');
}

export function getApiOrigin(): string {
  return getApiBase().replace(/\/api\/v1\/?$/i, '');
}

export function resolveBackendUrl(urlOrPath?: string | null): string | null {
  if (!urlOrPath) return null;
  if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
    return urlOrPath;
  }
  const path = urlOrPath.startsWith('/') ? urlOrPath : `/${urlOrPath}`;
  return `${getApiOrigin()}${path}`;
}

export function setRuntimeApiBase(nextUrl: string | null) {
  runtimeApiBaseOverride = nextUrl ? nextUrl.trim().replace(/\/+$/, '') : null;
}

export function getHubUrl(): string {
  return `${getApiOrigin()}/hubs/communications`;
}

export interface OrganisationMembership {
  organisationId: string;
  organisationName: string;
  role: string;
  canAccessAllProperties: boolean;
}

export interface MobileUserSummary {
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

const LANDLORD_ORG_ROLES = new Set([
  'OrganisationOwner',
  'OrganisationAdministrator',
  'PropertyManager',
  'FinanceOfficer',
  'MaintenanceOfficer',
  'PropertyAgent',
]);

/**
 * Strictly resolves the single role-locked mobile portal for an authenticated user.
 * Landlord/Organisation staff accounts are locked to the Landlord portal; Tenant/ProspectiveTenant
 * accounts are locked to the Tenant portal — cross-role switching is never permitted.
 */
export function resolveLockedPortalForUser(user: MobileUserSummary): 'landlord' | 'tenant' {
  const hasOrgMembership = (user.organisations?.length || 0) > 0;
  const hasLandlordRole = (user.globalRoles || []).some((r) =>
    LANDLORD_ORG_ROLES.has(String(r))
  );
  if (hasOrgMembership || hasLandlordRole) {
    return 'landlord';
  }
  return 'tenant';
}

export const ACCESS_TOKEN_KEY = 'ogl_mobile_access_token';
export const REFRESH_TOKEN_KEY = 'ogl_mobile_refresh_token';
export const PKCE_VERIFIER_KEY = 'ogl_mobile_pkce_verifier';
export const ACTIVE_ORG_ID_KEY = 'ogl_mobile_active_org_id';

let inMemoryAccessToken: string | null = null;
let inMemoryActiveOrgId: string | null = null;
let activeRefreshPromise: Promise<string | null> | null = null;
let sessionExpiredHandler: (() => void) | null = null;

// 3G Network Optimization: coalesce identical in-flight GETs + 15s hot memory cache
const inFlightGetRequests = new Map<string, Promise<any>>();
const hotGetCache = new Map<string, { savedAt: number; data: any }>();
const HOT_GET_TTL_MS = 15000;

export function clearHotApiCache() {
  hotGetCache.clear();
  inFlightGetRequests.clear();
}

export function setOnSessionExpired(handler: (() => void) | null) {
  sessionExpiredHandler = handler;
}

export function setSessionContext(accessToken?: string | null, activeOrgId?: string | null) {
  if (accessToken !== undefined) {
    inMemoryAccessToken = accessToken;
  }
  if (activeOrgId !== undefined) {
    inMemoryActiveOrgId = activeOrgId;
  }
}

export function getActiveOrgId(): string | null {
  return inMemoryActiveOrgId;
}

export async function generatePkceChallenge(): Promise<{ verifier: string; challenge: string }> {
  try {
    const randomBytes = await Crypto.getRandomBytesAsync(32);
    const verifier = Array.from(randomBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const digest = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      verifier,
      { encoding: Crypto.CryptoEncoding.BASE64 }
    );
    const challenge = digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return { verifier, challenge };
  } catch {
    const fallback = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return { verifier: fallback, challenge: fallback };
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 22000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(
        'Network connection timed out. Please check your mobile data or Wi-Fi and try again.'
      );
    }
    throw new Error(
      'Unable to reach Oga-Landlord right now. Please check your internet connection and retry.'
    );
  } finally {
    clearTimeout(timer);
  }
}

async function tryRefreshMobileToken(): Promise<string | null> {
  const refreshToken = await getSecureItem(REFRESH_TOKEN_KEY);
  if (!refreshToken) return null;
  if (activeRefreshPromise) return activeRefreshPromise;

  activeRefreshPromise = (async () => {
    try {
      const pkceVerifier = await getSecureItem(PKCE_VERIFIER_KEY);
      const resp = await fetchWithTimeout(
        `${getApiBase()}/auth/refresh`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            refreshToken,
            pkceCodeVerifier: pkceVerifier || undefined,
          }),
        },
        15000
      );
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.success || !json?.data?.accessToken) {
        await clearStoredSession();
        sessionExpiredHandler?.();
        return null;
      }
      const newAccess = json.data.accessToken as string;
      const newRefresh = (json.data.refreshToken as string) || refreshToken;
      inMemoryAccessToken = newAccess;
      await setSecureItem(ACCESS_TOKEN_KEY, newAccess);
      await setSecureItem(REFRESH_TOKEN_KEY, newRefresh);
      return newAccess;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

export async function clearStoredSession(): Promise<void> {
  inMemoryAccessToken = null;
  inMemoryActiveOrgId = null;
  clearHotApiCache();
  await Promise.all([
    removeSecureItem(ACCESS_TOKEN_KEY),
    removeSecureItem(REFRESH_TOKEN_KEY),
    removeSecureItem(PKCE_VERIFIER_KEY),
    removeSecureItem(ACTIVE_ORG_ID_KEY),
  ]);
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const scopedKeys = allKeys.filter(
      (k) =>
        k.startsWith('ogl_cache_v2:') ||
        k.startsWith('ogl_mobile_ai_threads_') ||
        k.startsWith('ogl_mobile_pending_checkout')
    );
    if (scopedKeys.length > 0) {
      await AsyncStorage.multiRemove(scopedKeys);
    }
  } catch {
    // ignore cache cleanup error
  }
}

/**
 * Safe read-only cache for Nigerian mobile networks (never caches cross-user without scoping key!)
 */
export async function saveCachedRead(cacheKey: string, payload: any): Promise<void> {
  try {
    await AsyncStorage.setItem(
      `ogl_cache_v2:${cacheKey}`,
      JSON.stringify({ savedAt: Date.now(), payload })
    );
  } catch {}
}

export async function loadCachedRead<T = any>(cacheKey: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(`ogl_cache_v2:${cacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return (parsed?.payload ?? null) as T | null;
  } catch {
    return null;
  }
}

export async function mobileApiFetch<T = any>(
  path: string,
  options: {
    method?: string;
    body?: any;
    headers?: Record<string, string>;
    organisationId?: string | null;
    skipAuth?: boolean;
    timeoutMs?: number;
    cacheKey?: string;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const token = options.skipAuth
    ? null
    : inMemoryAccessToken || (await getSecureItem(ACCESS_TOKEN_KEY));
  const orgId =
    options.organisationId !== undefined ? options.organisationId : inMemoryActiveOrgId;

  const buildHeaders = (bearer: string | null): Record<string, string> => ({
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate',
    'Content-Type': 'application/json',
    ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    ...(orgId ? { 'X-Organisation-Id': orgId } : {}),
    ...(options.headers || {}),
  });

  const url = `${getApiBase()}${path}`;
  const isGet = method.toUpperCase() === 'GET';
  const reqDedupKey = `${orgId || ''}:${url}`;

  if (!isGet) {
    // Any mutation invalidates hot GET cache so subsequent reads are fresh
    hotGetCache.clear();
  } else {
    const hot = hotGetCache.get(reqDedupKey);
    if (hot && Date.now() - hot.savedAt < HOT_GET_TTL_MS) {
      return hot.data as T;
    }
    const existingFlight = inFlightGetRequests.get(reqDedupKey);
    if (existingFlight) {
      return existingFlight as Promise<T>;
    }
  }

  const serializedBody =
    options.body !== undefined
      ? typeof options.body === 'string'
        ? options.body
        : JSON.stringify(options.body)
      : undefined;

  const timeoutMs = options.timeoutMs ?? (path.includes('/ai/') ? 50000 : 16000);

  const executeFetch = async (): Promise<T> => {
    let res: Response;
    try {
      res = await fetchWithTimeout(
        url,
        {
          method,
          headers: buildHeaders(token),
          body: serializedBody,
        },
        timeoutMs
      );
    } catch (netErr) {
      if (isGet && options.cacheKey) {
        const cached = await loadCachedRead<T>(options.cacheKey);
        if (cached !== null) return cached;
      }
      throw netErr;
    }

    if (res.status === 401 && !options.skipAuth && !path.startsWith('/auth/')) {
      const refreshed = await tryRefreshMobileToken();
      if (refreshed) {
        res = await fetchWithTimeout(
          url,
          {
            method,
            headers: buildHeaders(refreshed),
            body: serializedBody,
          },
          timeoutMs
        );
      }
    }

    for (let attempt = 0; res.status === 429 && isGet && attempt < 2; attempt++) {
      const header = Number(res.headers.get('Retry-After'));
      const baseSeconds = Number.isFinite(header) && header > 0 ? header : 1 + attempt;
      await new Promise<void>((resolve) =>
        setTimeout(resolve, Math.min(baseSeconds, 8) * 1000 + Math.floor(Math.random() * 400))
      );
      const latestToken = options.skipAuth ? null : inMemoryAccessToken || token;
      res = await fetchWithTimeout(
        url,
        { method, headers: buildHeaders(latestToken), body: serializedBody },
        timeoutMs
      );
    }

    const json = await res.json().catch(() => null);
    if (!res.ok || json?.success === false) {
      const err = new Error(
        json?.message ||
          json?.detail ||
          json?.title ||
          `Request failed (${res.status}). Please check your connection and try again.`
      ) as Error & { code?: string; status?: number };
      err.code = json?.errorCode || json?.code;
      err.status = res.status;
      throw err;
    }

    const data = (json && 'data' in json ? json.data : json) as T;
    if (isGet) {
      hotGetCache.set(reqDedupKey, { savedAt: Date.now(), data });
      if (options.cacheKey) {
        saveCachedRead(options.cacheKey, data).catch(() => {});
      }
    }
    return data;
  };

  if (isGet) {
    const p = executeFetch().finally(() => {
      inFlightGetRequests.delete(reqDedupKey);
    });
    inFlightGetRequests.set(reqDedupKey, p);
    return p;
  }

  return executeFetch();
}

export async function appendMobileFileToFormData(
  fd: FormData,
  fieldName: string,
  file: { uri: string; name: string; mimeType: string }
): Promise<void> {
  if (Platform.OS === 'web') {
    const blobResp = await fetch(file.uri);
    const blob = await blobResp.blob();
    fd.append(fieldName, blob, file.name);
  } else {
    fd.append(fieldName, {
      uri: file.uri,
      name: file.name,
      type: file.mimeType,
    } as any);
  }
}

export async function mobileMultipartUpload<T = any>(
  path: string,
  formData: FormData,
  organisationId?: string | null
): Promise<T> {
  const token = inMemoryAccessToken || (await getSecureItem(ACCESS_TOKEN_KEY));
  const orgId = organisationId !== undefined ? organisationId : inMemoryActiveOrgId;

  const resp = await fetchWithTimeout(
    `${getApiBase()}${path}`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(orgId ? { 'X-Organisation-Id': orgId } : {}),
      },
      body: formData,
    },
    45000
  );

  const json = await resp.json().catch(() => null);
  if (!resp.ok || json?.success === false) {
    throw new Error(
      json?.message ||
        json?.detail ||
        `Upload failed (${resp.status}). Please check your network and try again.`
    );
  }
  return (json && 'data' in json ? json.data : json) as T;
}

export interface UploadedMobileChatAttachment {
  storageFileId?: string | null;
  objectKey: string;
  fileName: string;
  contentType: string;
}

const ALLOWED_CHAT_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif']);
const ALLOWED_CHAT_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_CHAT_BYTES = 15 * 1024 * 1024;

export function validateMobileChatAttachment(file: {
  uri: string;
  name: string;
  mimeType?: string;
  size?: number;
}): { staged?: MobileStagedAttachment; error?: string } {
  const name = file.name || `attachment-${Date.now()}.jpg`;
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx).toLowerCase() : '';
  const mime = (file.mimeType || '').toLowerCase();

  const extOk = ALLOWED_CHAT_EXTENSIONS.has(ext);
  const mimeOk = !mime || mime === 'application/octet-stream' || ALLOWED_CHAT_MIMES.has(mime);
  if (!extOk || !mimeOk) {
    return {
      error: `"${name}" is not supported. Only PDF documents and images (JPG, PNG, WebP, GIF) are allowed in chat.`,
    };
  }
  if (file.size && file.size > MAX_CHAT_BYTES) {
    return { error: `"${name}" exceeds the 15 MB chat file limit.` };
  }

  const isPdf = ext === '.pdf' || mime === 'application/pdf';
  const resolvedMime = isPdf
    ? 'application/pdf'
    : mime && ALLOWED_CHAT_MIMES.has(mime)
      ? mime
      : ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.gif'
            ? 'image/gif'
            : 'image/jpeg';

  return {
    staged: {
      id: `mob-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      uri: file.uri,
      fileName: name,
      contentType: resolvedMime,
      sizeBytes: file.size,
      isPdf,
      isImage: !isPdf,
    },
  };
}

export async function uploadMobileChatAttachments(
  conversationId: string,
  items: MobileStagedAttachment[]
): Promise<UploadedMobileChatAttachment[]> {
  const uploaded: UploadedMobileChatAttachment[] = [];
  for (const item of items) {
    const fd = new FormData();
    await appendMobileFileToFormData(fd, 'file', {
      uri: item.uri,
      name: item.fileName,
      mimeType: item.contentType,
    });
    const data = await mobileMultipartUpload<any>(
      `/conversations/${conversationId}/upload-attachment`,
      fd
    );
    uploaded.push({
      storageFileId: data.storageFileId || null,
      objectKey: data.objectKey,
      fileName: data.fileName || item.fileName,
      contentType: data.contentType || item.contentType,
    });
  }
  return uploaded;
}

/**
 * Strictly restricted to Landlord Annual Subscriptions & Tenant Pay-As-You-Go AI Credits!
 * Rent, service charges, caution deposits, legal/agency fees & utilities are NEVER processed on OgaLandLord.
 * Direct checkout calls are deprecated in favour of MobilePaymentCheckoutScreen so every mobile checkout
 * displays the confirmation screen + TEST PAYMENT MODE warning before launching hosted provider checkout.
 */
export async function performMobilePlatformCheckout(): Promise<never> {
  throw new Error(
    'Direct silent checkout is disabled. Use MobilePaymentCheckoutScreen for Paystack checkout.'
  );
}
