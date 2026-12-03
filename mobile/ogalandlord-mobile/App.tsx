import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { COLORS } from './src/theme/colors';
import { BrandThemeProvider } from './src/theme/BrandThemeProvider';
import {
  ACCESS_TOKEN_KEY,
  ACTIVE_ORG_ID_KEY,
  MobileUserSummary,
  clearStoredSession,
  mobileApiFetch,
  resolveLockedPortalForUser,
  setOnSessionExpired,
  setSessionContext,
} from './src/lib/api';
import { getSecureItem } from './src/lib/storage';
import { PreferencesProvider } from './src/i18n/translations';
import { AuthScreen } from './src/screens/AuthScreen';
import {
  LandingAuthRole,
  MobileLandingScreen,
} from './src/screens/MobileLandingScreen';
import { TenantMobileShell } from './src/screens/TenantMobileShell';
import { LandlordMobileShell } from './src/screens/LandlordMobileShell';
import { MobileSimulatorFrame } from './src/components/MobileSimulatorFrame';
import { MobileSplashScreen } from './src/screens/MobileSplashScreen';
import { configureForegroundNotificationHandling } from './src/lib/pushNotifications';

configureForegroundNotificationHandling();

export default function App() {
  const [booting, setBooting] = useState(true);
  const [splashVisible, setSplashVisible] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<MobileUserSummary | null>(null);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [guestScreen, setGuestScreen] = useState<'landing' | 'auth'>('landing');
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>('login');
  const [authInitialRole, setAuthInitialRole] = useState<LandingAuthRole>('OrganisationOwner');

  useEffect(() => {
    setOnSessionExpired(() => {
      setToken(null);
      setUser(null);
      setActiveOrgId(null);
    });

    (async () => {
      try {
        const [savedToken, savedOrgId] = await Promise.all([
          getSecureItem(ACCESS_TOKEN_KEY),
          getSecureItem(ACTIVE_ORG_ID_KEY),
        ]);

        if (savedToken) {
          setSessionContext(savedToken, savedOrgId);
          const me = await mobileApiFetch<MobileUserSummary>('/auth/me');
          if (me?.id) {
            const resolvedOrg =
              savedOrgId || me.organisations?.[0]?.organisationId || null;
            setSessionContext(savedToken, resolvedOrg);
            setToken(savedToken);
            setUser(me);
            setActiveOrgId(resolvedOrg);
          } else {
            await clearStoredSession();
          }
        }
      } catch {
        await clearStoredSession();
      } finally {
        setBooting(false);
      }
    })();

    return () => {
      setOnSessionExpired(null);
    };
  }, []);

  const handleAuthenticated = (
    accessToken: string,
    authenticatedUser: MobileUserSummary,
    firstOrgId: string | null
  ) => {
    setToken(accessToken);
    setUser(authenticatedUser);
    setActiveOrgId(firstOrgId);
  };

  const handleLogout = () => {
    // Immediately redirect to the home/landing screen (0ms wait), and revoke/clear session in background
    const tokenSnap = token;
    setToken(null);
    setUser(null);
    setActiveOrgId(null);
    setGuestScreen('landing');

    (async () => {
      try {
        if (tokenSnap) {
          await mobileApiFetch('/auth/logout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${tokenSnap}` },
            timeoutMs: 6000,
          }).catch(() => {});
        }
      } finally {
        await clearStoredSession().catch(() => {});
      }
    })();
  };

  const lockedPortal = user ? resolveLockedPortalForUser(user) : null;

  return (
    <BrandThemeProvider>
      <PreferencesProvider>
        <MobileSimulatorFrame>
          <View style={[styles.rootWrap, { backgroundColor: COLORS.forest }]}>
            <StatusBar style="light" backgroundColor={COLORS.forest} />
            {!booting ? (
              !token || !user ? (
                guestScreen === 'landing' ? (
                  <MobileLandingScreen
                    onOpenAuth={(mode, role) => {
                      setAuthInitialMode(mode);
                      setAuthInitialRole(role || 'OrganisationOwner');
                      setGuestScreen('auth');
                    }}
                  />
                ) : (
                  <AuthScreen
                    initialMode={authInitialMode}
                    initialRole={authInitialRole}
                    onBackToLanding={() => setGuestScreen('landing')}
                    onAuthenticated={handleAuthenticated}
                  />
                )
              ) : lockedPortal === 'landlord' ? (
                <LandlordMobileShell
                  user={user}
                  initialOrgId={activeOrgId}
                  onLogout={handleLogout}
                />
              ) : (
                <TenantMobileShell user={user} onLogout={handleLogout} />
              )
            ) : null}

            {splashVisible ? (
              <MobileSplashScreen
                ready={!booting}
                onFinished={() => setSplashVisible(false)}
              />
            ) : null}
          </View>
        </MobileSimulatorFrame>
      </PreferencesProvider>
    </BrandThemeProvider>
  );
}

const styles = StyleSheet.create({
  rootWrap: {
    flex: 1,
    position: 'relative',
    backgroundColor: COLORS.forest,
  },
});
