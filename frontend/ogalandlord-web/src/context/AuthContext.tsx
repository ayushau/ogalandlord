import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, UserSummary } from '../lib/api';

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

  const loginWithTokens = (accessToken: string, refreshToken: string, u: UserSummary) => {
    localStorage.setItem('ogl_access_token', accessToken);
    localStorage.setItem('ogl_refresh_token', refreshToken);
    if (u.organisations?.length > 0 && !localStorage.getItem('ogl_active_org_id')) {
      localStorage.setItem('ogl_active_org_id', u.organisations[0].organisationId);
      setActiveOrgIdState(u.organisations[0].organisationId);
    }
    setUser(u);
  };

  const refreshMe = async () => {
    const token = localStorage.getItem('ogl_access_token');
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
      localStorage.removeItem('ogl_access_token');
      localStorage.removeItem('ogl_refresh_token');
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshMe();
  }, []);

  const logout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    localStorage.removeItem('ogl_access_token');
    localStorage.removeItem('ogl_refresh_token');
    localStorage.removeItem('ogl_active_org_id');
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
