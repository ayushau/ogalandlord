/**
 * Web session tokens.
 * - Access token (15 min): memory only, so it never persists in Web Storage where injected scripts could read it later.
 * - Refresh token: HttpOnly Secure SameSite=Strict cookie set by the API (`X-Auth-Transport: cookie`);
 *   JavaScript never sees it. Reloading the page restores the session through a cookie-based refresh.
 */
const LEGACY_ACCESS_KEY = 'ogl_access_token';
const LEGACY_REFRESH_KEY = 'ogl_refresh_token';

let accessToken: string | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null) {
  accessToken = token || null;
}

/**
 * One-time migration for sessions created before the cookie transport: returns the legacy refresh token
 * (so it can be exchanged once for an HttpOnly cookie) and removes both legacy keys from localStorage.
 */
export function takeLegacyRefreshToken(): string | null {
  try {
    const legacy = localStorage.getItem(LEGACY_REFRESH_KEY);
    localStorage.removeItem(LEGACY_REFRESH_KEY);
    localStorage.removeItem(LEGACY_ACCESS_KEY);
    return legacy;
  } catch {
    return null;
  }
}
