import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, tryRotateRefreshToken, UserSummary } from '../lib/api';
import { getAccessToken, setAccessToken } from '../lib/tokenStore';

interface AuthContextValue {
  user: UserSummary | null;
  loading: boolean;
  activeOrgId: string | null;
  setActiveOrgId: (orgId: string) => void;
  loginWithTokens: (accessToken: string, refreshToken: string, user: UserSummary) => void;
  refreshMe: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeOrgId, setActiveOrgIdState] = useState<string | null>(
    localStorage.getItem('ogl_active_org_id')
  );

  const setActiveOrgId = (orgId: string) => {
    localStorage.setItem('ogl_active_org_id', orgId);
    setActiveOrgIdState(orgId);
  };

  // The refresh token is held by the API in an HttpOnly cookie; only the short-lived access token is kept (in memory).
  const loginWithTokens = (accessToken: string, _refreshToken: string, u: UserSummary) => {
    setAccessToken(accessToken);
    if (u.organisations?.length > 0 && !localStorage.getItem('ogl_active_org_id')) {
      localStorage.setItem('ogl_active_org_id', u.organisations[0].organisationId);
      setActiveOrgIdState(u.organisations[0].organisationId);
    }
    setUser(u);
  };

  const refreshMe = async () => {
    // Page load: the access token is memory-only, so restore the session from the HttpOnly refresh cookie.
    const token = getAccessToken() ?? (await tryRotateRefreshToken());
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<UserSummary>('/auth/me');
      setUser(me);
      if (me.organisations?.length > 0 && !localStorage.getItem('ogl_active_org_id')) {
        setActiveOrgId(me.organisations[0].organisationId);
      }
    } catch {
      setAccessToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshMe();
  }, []);

  const logout = async () => {
    // Capture current auth call in background so Sign Out is 0ms instant (never blocks UI/redirect)
    void apiFetch('/auth/logout', { method: 'POST', keepalive: true }).catch(() => {});

    setAccessToken(null);
    localStorage.removeItem('ogl_access_token');
    localStorage.removeItem('ogl_refresh_token');
    localStorage.removeItem('ogl_active_org_id');
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (
          k &&
          (k.startsWith('ogl_landlord_ai_threads_') || k.startsWith('ogl_tenant_ai_threads_'))
        ) {
          localStorage.removeItem(k);
        }
      }
      sessionStorage.removeItem('ogl_web_pending_checkout_v2');
    } catch {
      // ignore storage enumeration errors
    }
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, activeOrgId, setActiveOrgId, loginWithTokens, refreshMe, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
