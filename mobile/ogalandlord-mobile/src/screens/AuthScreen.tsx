import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { COLORS, FLAT_GLOSS, useResponsiveLayout } from '../theme/colors';
import {
  ACCESS_TOKEN_KEY,
  ACTIVE_ORG_ID_KEY,
  MobileUserSummary,
  PKCE_VERIFIER_KEY,
  REFRESH_TOKEN_KEY,
  generatePkceChallenge,
  getApiBase,
  mobileApiFetch,
  setRuntimeApiBase,
  setSessionContext,
} from '../lib/api';
import { getSecureItem, removeSecureItem, setSecureItem } from '../lib/storage';
import { LANGUAGE_OPTIONS, usePreferences } from '../i18n/translations';
import {
  AppIcon,
  FormField,
  LanguageAndAccessibilityModal,
  OgaHouseLogo,
  PrimaryButton,
  ReadAloudButton,
  SecondaryButton,
  StepProgressHeader,
} from '../design-system/DesignSystem';
import { registerForPushNotificationsAsync } from '../lib/pushNotifications';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';
type RegisterStep = 'details' | 'otp' | 'password';
type RegisterRole = 'OrganisationOwner' | 'Tenant' | 'ProspectiveTenant';

export const AuthScreen: React.FC<{
  initialMode?: 'login' | 'register';
  initialRole?: RegisterRole;
  onBackToLanding?: () => void;
  onAuthenticated: (
    accessToken: string,
    user: MobileUserSummary,
    activeOrgId: string | null
  ) => void;
}> = ({
  initialMode = 'login',
  initialRole = 'OrganisationOwner',
  onBackToLanding,
  onAuthenticated,
}) => {
  const { language, textScale, fs, t } = usePreferences();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [langModalOpen, setLangModalOpen] = useState(false);

  // Runtime environment check (Demo quick-logins MUST NOT appear in Live Mode — Section 6)
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [devServerOpen, setDevServerOpen] = useState(false);
  const [customApiUrl, setCustomApiUrl] = useState(getApiBase());

  // Login State
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState('');

  // Fingerprint / Biometric Login State (opt-in after first login)
  const BIOMETRIC_CREDS_KEY = 'ogl_biometric_login_creds_v1';
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [enableBiometricOnLogin, setEnableBiometricOnLogin] = useState(true);
  const [biometricSaved, setBiometricSaved] = useState<{
    emailOrPhone: string;
    password: string;
    fullName?: string;
  } | null>(null);
  const [biometricBusy, setBiometricBusy] = useState(false);

  // Forgot / Reset Password State
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // 3-Step Registration State (BR-SHD-002)
  const [regStep, setRegStep] = useState<RegisterStep>('details');
  const [regRole, setRegRole] = useState<RegisterRole>(initialRole);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('+234');
  const [orgName, setOrgName] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [registrationToken, setRegistrationToken] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  useEffect(() => {
    mobileApiFetch<any>('/system/runtime-mode', { skipAuth: true })
      .then((rm) => {
        setDemoEnabled(Boolean(rm && !rm.isLiveMode && rm.demoLoginsEnabled !== false));
      })
      .catch(() => {
        setDemoEnabled(false);
      });

    // Check device fingerprint/biometric availability and any previously saved credentials
    (async () => {
      try {
        if (Platform.OS === 'web') return;
        const hasHw = await LocalAuthentication.hasHardwareAsync();
        const enrolled = hasHw ? await LocalAuthentication.isEnrolledAsync() : false;
        setBiometricAvailable(Boolean(hasHw && enrolled));
        if (hasHw && enrolled) {
          const raw = await getSecureItem(BIOMETRIC_CREDS_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.emailOrPhone && parsed?.password) {
              setBiometricSaved(parsed);
              setEnableBiometricOnLogin(true);
            }
          }
        }
      } catch {
        setBiometricAvailable(false);
      }
    })();
  }, []);

  const completeSessionLogin = async (authData: any) => {
    const accessToken: string = authData.accessToken;
    const refreshToken: string = authData.refreshToken || '';
    const user: MobileUserSummary = authData.user;
    const firstOrgId: string | null = user?.organisations?.[0]?.organisationId || null;

    setSessionContext(accessToken, firstOrgId);
    await setSecureItem(ACCESS_TOKEN_KEY, accessToken);
    if (refreshToken) await setSecureItem(REFRESH_TOKEN_KEY, refreshToken);
    if (firstOrgId) await setSecureItem(ACTIVE_ORG_ID_KEY, firstOrgId);

    const platformName =
      Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
    // Register the real Expo push token (null on simulators/web or if the user declines permission).
    registerForPushNotificationsAsync()
      .then((pushToken) =>
        mobileApiFetch('/devices', {
          method: 'POST',
          body: {
            deviceIdentifier: `ogl-${platformName}-${user.id.slice(0, 8)}`,
            deviceName: Platform.OS === 'ios' ? 'Oga-Landlord iOS' : 'Oga-Landlord Android',
            platform: platformName,
            appVersion: '2.0.0',
            pushToken: pushToken ?? undefined,
          },
        })
      )
      .catch(() => {});

    onAuthenticated(accessToken, user, firstOrgId);
  };

  const handleSignIn = async (overrideEmail?: string, overridePass?: string) => {
    const targetEmail = (overrideEmail ?? emailOrPhone).trim();
    const targetPass = overridePass ?? password;
    if (!targetEmail || !targetPass) {
      setError('Please enter your email or phone number and your password.');
      return;
    }

    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const { verifier, challenge } = await generatePkceChallenge();
      await setSecureItem(PKCE_VERIFIER_KEY, verifier);
      const platformName =
        Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';

      const authData = await mobileApiFetch<any>('/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: {
          emailOrPhone: targetEmail,
          password: targetPass,
          mfaCode: mfaCode.trim() || undefined,
          pkceCodeChallenge: challenge,
          deviceIdentifier: `ogl-${platformName}-client`,
          deviceName: Platform.OS === 'ios' ? 'Oga-Landlord iOS' : 'Oga-Landlord Android',
          platform: platformName,
        },
      });

      if (biometricAvailable) {
        if (enableBiometricOnLogin) {
          const toSave = {
            emailOrPhone: targetEmail,
            password: targetPass,
            fullName: authData?.user?.fullName || targetEmail,
          };
          await setSecureItem(BIOMETRIC_CREDS_KEY, JSON.stringify(toSave)).catch(() => {});
          setBiometricSaved(toSave);
        } else {
          await removeSecureItem(BIOMETRIC_CREDS_KEY).catch(() => {});
          setBiometricSaved(null);
        }
      }

      await completeSessionLogin(authData);
    } catch (err: any) {
      if (
        err?.code === 'MFA_REQUIRED' ||
        String(err?.message || '').toLowerCase().includes('multi-factor')
      ) {
        setMfaRequired(true);
        setInfo('Enter the 6-digit security verification code sent to you.');
      } else {
        setError(err.message || 'Could not sign in. Please check your details and try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleBiometricSignIn = async () => {
    if (!biometricSaved || biometricBusy || loading) return;
    setError(null);
    setInfo(null);
    setBiometricBusy(true);
    try {
      const authRes = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Sign in to Oga-Landlord',
        cancelLabel: 'Use Password',
        fallbackLabel: 'Use Password',
        disableDeviceFallback: false,
      });
      if (authRes.success) {
        await handleSignIn(biometricSaved.emailOrPhone, biometricSaved.password);
      } else if (authRes.error && authRes.error !== 'user_cancel' && authRes.error !== 'system_cancel') {
        setError('Fingerprint verification did not succeed. You can sign in with your password.');
      }
    } catch {
      setError('Unable to launch fingerprint authentication. Please sign in with your password.');
    } finally {
      setBiometricBusy(false);
    }
  };

  const handleDisableBiometric = async () => {
    await removeSecureItem(BIOMETRIC_CREDS_KEY).catch(() => {});
    setBiometricSaved(null);
    setEnableBiometricOnLogin(false);
    setInfo('Fingerprint sign-in disabled on this device.');
  };

  const handleSendRegOtp = async () => {
    if (!firstName.trim() || !lastName.trim() || !regEmail.trim() || !regPhone.trim()) {
      setError('Please enter your first name, last name, email address, and phone number.');
      return;
    }
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      await mobileApiFetch('/auth/register/send-otp', {
        method: 'POST',
        skipAuth: true,
        body: {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: regEmail.trim().toLowerCase(),
          phoneNumber: regPhone.trim(),
          initialRole: regRole,
          organisationName:
            regRole === 'OrganisationOwner' && orgName.trim() ? orgName.trim() : undefined,
        },
      });
      setRegStep('otp');
      setInfo(`We sent a 6-digit verification code to ${regEmail.trim().toLowerCase()}.`);
    } catch (err: any) {
      setError(err.message || 'Could not send verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyRegOtp = async () => {
    if (otpCode.trim().length !== 6) {
      setError('Please enter the 6-digit code sent to your email.');
      return;
    }
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const verified = await mobileApiFetch<any>('/auth/register/verify-otp', {
        method: 'POST',
        skipAuth: true,
        body: {
          email: regEmail.trim().toLowerCase(),
          otpCode: otpCode.trim(),
        },
      });
      setRegistrationToken(verified.registrationToken);
      setRegStep('password');
      setInfo('Email verified! Now create your password to finish.');
    } catch (err: any) {
      setError(err.message || 'Incorrect or expired verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteRegistration = async () => {
    if (regPassword.length < 8) {
      setError('Your password must be at least 8 characters long.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError('Your passwords do not match. Please check and try again.');
      return;
    }
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const authData = await mobileApiFetch<any>('/auth/register', {
        method: 'POST',
        skipAuth: true,
        body: {
          email: regEmail.trim().toLowerCase(),
          phoneNumber: regPhone.trim(),
          password: regPassword,
          confirmPassword: regConfirmPassword,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          initialRole: regRole,
          organisationName:
            regRole === 'OrganisationOwner' && orgName.trim() ? orgName.trim() : undefined,
          registrationToken,
        },
      });
      if (biometricAvailable && enableBiometricOnLogin) {
        const regEmailNorm = regEmail.trim().toLowerCase();
        const toSave = {
          emailOrPhone: regEmailNorm,
          password: regPassword,
          fullName: authData?.user?.fullName || regEmailNorm,
        };
        await setSecureItem(BIOMETRIC_CREDS_KEY, JSON.stringify(toSave)).catch(() => {});
        setBiometricSaved(toSave);
      }

      await completeSessionLogin(authData);
    } catch (err: any) {
      setError(err.message || 'Could not complete registration.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    const mail = (resetEmail || emailOrPhone).trim().toLowerCase();
    if (!mail || !mail.includes('@')) {
      setError('Please enter your registered email address.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await mobileApiFetch('/auth/forgot-password', {
        method: 'POST',
        skipAuth: true,
        body: { email: mail },
      });
      setResetEmail(mail);
      setMode('reset');
      setInfo(`If an account exists for ${mail}, a 6-digit recovery code has been sent.`);
    } catch (err: any) {
      setError(err.message || 'Unable to request password recovery.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (resetCode.trim().length < 6 || newPassword.length < 8) {
      setError('Enter the 6-digit code and a new password of at least 8 characters.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await mobileApiFetch('/auth/reset-password', {
        method: 'POST',
        skipAuth: true,
        body: {
          email: resetEmail.trim().toLowerCase(),
          resetToken: resetCode.trim(),
          newPassword,
        },
      });
      setMode('login');
      setEmailOrPhone(resetEmail.trim().toLowerCase());
      setPassword('');
      setInfo('Password changed! You can now sign in with your new password.');
    } catch (err: any) {
      setError(err.message || 'Invalid or expired reset code.');
    } finally {
      setLoading(false);
    }
  };

  const activeLangObj = LANGUAGE_OPTIONS.find((l) => l.code === language) || LANGUAGE_OPTIONS[0];

  if (langModalOpen) {
    return (
      <SafeAreaView style={styles.safeRoot}>
        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 32 }}>
          <LanguageAndAccessibilityModal
            visible
            onClose={() => setLangModalOpen(false)}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeRoot}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ paddingBottom: 32 }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Forest Green Brand Header */}
          <View style={styles.heroHeader}>
            <View style={styles.heroTopRow}>
              <View style={styles.brandGroup}>
                {onBackToLanding ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Back to landing screen"
                    onPress={onBackToLanding}
                    style={styles.langPillBtn}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <AppIcon name="arrow-left" size={14} color={COLORS.lightMint} />
                      <Text style={[styles.langPillText, { fontSize: fs(11.5) }]}>Home</Text>
                    </View>
                  </TouchableOpacity>
                ) : null}
                <OgaHouseLogo size={38} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.brandName, { fontSize: fs(17) }]} numberOfLines={1}>
                    Oga-Landlord®
                  </Text>
                  <Text style={[styles.brandTagline, { fontSize: fs(11) }]} numberOfLines={1}>
                    Trusted Property &amp; Tenancy App
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                accessible
                accessibilityRole="button"
                accessibilityLabel="Change language or text size"
                onPress={() => setLangModalOpen(true)}
                style={styles.langPillBtn}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <AppIcon name="globe" size={14} color={COLORS.white} />
                  <Text style={[styles.langPillText, { fontSize: fs(12) }]}>
                    {activeLangObj.shortCode} {textScale === 'large' ? '· Aa+' : ''}
                  </Text>
                  <AppIcon name="chevron-down" size={13} color={COLORS.lightMint} />
                </View>
              </TouchableOpacity>
            </View>

            {/* Primary Mode Segmented Control */}
            <View style={styles.modeSegment}>
              <TouchableOpacity
                onPress={() => {
                  setMode('login');
                  setError(null);
                }}
                style={[
                  styles.modeTab,
                  (mode === 'login' || mode === 'forgot' || mode === 'reset') &&
                    styles.modeTabActive,
                ]}
              >
                <Text
                  style={[
                    styles.modeTabText,
                    { fontSize: fs(13.5) },
                    (mode === 'login' || mode === 'forgot' || mode === 'reset') &&
                      styles.modeTabTextActive,
                  ]}
                >
                  {t('signInTab')}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setMode('register');
                  setError(null);
                }}
                style={[styles.modeTab, mode === 'register' && styles.modeTabActive]}
              >
                <Text
                  style={[
                    styles.modeTabText,
                    { fontSize: fs(13.5) },
                    mode === 'register' && styles.modeTabTextActive,
                  ]}
                >
                  {t('createAccount')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.bodyPad}>
            {error ? (
              <View style={styles.errorAlert}>
                <Text style={[styles.errorAlertText, { fontSize: fs(13) }]}>⚠ {error}</Text>
              </View>
            ) : null}

            {info ? (
              <View style={styles.infoAlert}>
                <Text style={[styles.infoAlertText, { fontSize: fs(13) }]}>✓ {info}</Text>
              </View>
            ) : null}

            {/* LOGIN VIEW */}
            {mode === 'login' ? (
              <View style={{ gap: 14 }}>
                <View style={styles.titleRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.pageTitle, { fontSize: fs(21) }]}>
                      {t('welcomeBack')}
                    </Text>
                    <Text style={[styles.pageSubtitle, { fontSize: fs(13) }]}>
                      {t('signInSubtitle')}
                    </Text>
                  </View>
                  <ReadAloudButton
                    speechText={`${t('welcomeBack')}. ${t('signInSubtitle')}.`}
                  />
                </View>

                <FormField
                  label="Email Address or Phone Number"
                  value={emailOrPhone}
                  onChangeText={setEmailOrPhone}
                  placeholder="e.g. name@email.com or +234803..."
                  keyboardType="email-address"
                  autoCapitalize="none"
                />

                <View style={{ gap: 5 }}>
                  <View style={styles.labelBetween}>
                    <Text style={[styles.inlineLabel, { fontSize: fs(13) }]}>Password</Text>
                    <TouchableOpacity
                      onPress={() => {
                        setResetEmail(emailOrPhone.includes('@') ? emailOrPhone : '');
                        setMode('forgot');
                        setError(null);
                      }}
                    >
                      <Text style={[styles.forgotLink, { fontSize: fs(12.5) }]}>
                        Forgot password?
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <FormField
                    label=""
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Enter your password"
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    rightElement={
                      <TouchableOpacity
                        onPress={() => setShowPassword((p) => !p)}
                        style={styles.showHideBtn}
                      >
                        <Text style={{ fontSize: fs(11.5), fontWeight: '800', color: COLORS.deepGreen }}>
                          {showPassword ? 'HIDE' : 'SHOW'}
                        </Text>
                      </TouchableOpacity>
                    }
                  />
                </View>

                {mfaRequired ? (
                  <View style={styles.mfaBox}>
                    <Text style={[styles.mfaTitle, { fontSize: fs(13.5) }]}>
                      🛡️ 6-Digit Security Code Required
                    </Text>
                    <FormField
                      label="Enter 6-Digit MFA Code"
                      value={mfaCode}
                      onChangeText={setMfaCode}
                      placeholder="123456"
                      keyboardType="numeric"
                    />
                  </View>
                ) : null}

                {biometricAvailable ? (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: '#F3F7F5',
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderWidth: 1,
                      borderColor: COLORS.border,
                    }}
                  >
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={{ fontSize: fs(12.5), fontWeight: '700', color: COLORS.charcoal }}>
                        Enable Fingerprint Sign-In
                      </Text>
                      <Text style={{ fontSize: fs(11), color: COLORS.slate }}>
                        Use fingerprint on future logins (password still works anytime)
                      </Text>
                    </View>
                    <Switch
                      value={enableBiometricOnLogin}
                      onValueChange={setEnableBiometricOnLogin}
                      trackColor={{ false: '#CBD5D0', true: COLORS.emerald }}
                    />
                  </View>
                ) : null}

                <PrimaryButton
                  label={`${t('signInBtn')} →`}
                  loading={loading}
                  onPress={() => handleSignIn()}
                />

                {biometricAvailable && biometricSaved ? (
                  <View
                    style={{
                      backgroundColor: '#ECFDF5',
                      borderWidth: 1.5,
                      borderColor: COLORS.emerald,
                      borderRadius: 14,
                      padding: 12,
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: fs(12), fontWeight: '800', color: COLORS.deepGreen }}>
                        👆 Fingerprint Ready ({biometricSaved.emailOrPhone})
                      </Text>
                      <TouchableOpacity onPress={handleDisableBiometric}>
                        <Text style={{ fontSize: fs(11.5), fontWeight: '700', color: COLORS.slate }}>
                          Turn Off
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <SecondaryButton
                      label={biometricBusy ? 'Verifying Fingerprint…' : '👆 Sign In with Fingerprint'}
                      disabled={biometricBusy || loading}
                      onPress={handleBiometricSignIn}
                    />
                  </View>
                ) : null}

                {/* Tenant Invite Helper Card */}
                <TouchableOpacity
                  onPress={() => {
                    setMode('register');
                    setRegRole('Tenant');
                    setRegStep('details');
                  }}
                  activeOpacity={0.85}
                  style={styles.inviteHelperCard}
                >
                  <View style={styles.inviteIconBox}>
                    <OgaHouseLogo size={28} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.inviteHelperTitle, { fontSize: fs(13.5) }]}>
                      Got an Invitation Code from Your Landlord?
                    </Text>
                    <Text style={[styles.inviteHelperSub, { fontSize: fs(12) }]}>
                      Tap here to open your 100% free Tenant account, then enter your code.
                    </Text>
                  </View>
                </TouchableOpacity>

                {__DEV__ ? (
                  <View style={{ marginTop: 4 }}>
                    <TouchableOpacity onPress={() => setDevServerOpen((v) => !v)}>
                      <Text style={{ fontSize: 11.5, color: COLORS.slate, textAlign: 'center' }}>
                        ⚙️ API Endpoint: {getApiBase()}
                      </Text>
                    </TouchableOpacity>
                    {devServerOpen ? (
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                        <TextInput
                          value={customApiUrl}
                          onChangeText={setCustomApiUrl}
                          style={[styles.devInput, { flex: 1 }]}
                          autoCapitalize="none"
                        />
                        <SecondaryButton
                          label="Save"
                          onPress={() => {
                            setRuntimeApiBase(customApiUrl);
                            setDevServerOpen(false);
                          }}
                        />
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* 3-STEP REGISTRATION VIEW (BR-SHD-002) */}
            {mode === 'register' ? (
              <View style={{ gap: 14 }}>
                {regStep === 'details' ? (
                  <>
                    <StepProgressHeader
                      currentStep={1}
                      totalSteps={3}
                      stepTitle={t('whoAreYou')}
                    />
                    <Text style={[styles.pageSubtitle, { fontSize: fs(12.5), marginTop: -6 }]}>
                      {t('tapOneCard')}
                    </Text>

                    {/* 3 Visual Illustrated Role Cards */}
                    <View style={{ gap: 10 }}>
                      {[
                        {
                          role: 'OrganisationOwner' as RegisterRole,
                          icon: 'layers',
                          title: t('roleLandlordTitle'),
                          sub: t('roleLandlordSub'),
                        },
                        {
                          role: 'Tenant' as RegisterRole,
                          icon: 'home',
                          title: t('roleTenantTitle'),
                          sub: t('roleTenantSub'),
                        },
                        {
                          role: 'ProspectiveTenant' as RegisterRole,
                          icon: 'search',
                          title: t('roleSeekerTitle'),
                          sub: t('roleSeekerSub'),
                        },
                      ].map((card) => {
                        const selected = regRole === card.role;
                        return (
                          <TouchableOpacity
                            key={card.role}
                            accessible
                            accessibilityRole="radio"
                            accessibilityState={{ checked: selected }}
                            onPress={() => setRegRole(card.role)}
                            activeOpacity={0.85}
                            style={[styles.roleCard, selected && styles.roleCardActive]}
                          >
                            <View
                              style={[
                                styles.roleIconWrap,
                                { backgroundColor: selected ? COLORS.lightMint : COLORS.warmIvory },
                              ]}
                            >
                              <AppIcon name={card.icon} size={20} color={COLORS.forest} />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={[styles.roleCardTitle, { fontSize: fs(14) }]}>
                                {card.title}
                              </Text>
                              <Text style={[styles.roleCardSub, { fontSize: fs(12) }]}>
                                {card.sub}
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.radioCircle,
                                selected && { backgroundColor: COLORS.emerald },
                              ]}
                            >
                              {selected ? (
                                <AppIcon name="check" size={13} color={COLORS.white} />
                              ) : null}
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <View style={{ flex: 1 }}>
                        <FormField
                          label="First Name"
                          value={firstName}
                          onChangeText={setFirstName}
                          placeholder="e.g. Chinedu"
                          autoCapitalize="words"
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <FormField
                          label="Last Name"
                          value={lastName}
                          onChangeText={setLastName}
                          placeholder="e.g. Okafor"
                          autoCapitalize="words"
                        />
                      </View>
                    </View>

                    {regRole === 'OrganisationOwner' ? (
                      <FormField
                        label="Portfolio or Company Name (Optional)"
                        value={orgName}
                        onChangeText={setOrgName}
                        placeholder="e.g. Okafor Family Properties"
                        autoCapitalize="words"
                      />
                    ) : null}

                    <FormField
                      label="Email Address"
                      value={regEmail}
                      onChangeText={setRegEmail}
                      placeholder="you@example.com"
                      keyboardType="email-address"
                      autoCapitalize="none"
                    />

                    <FormField
                      label="Nigerian Phone Number"
                      value={regPhone}
                      onChangeText={setRegPhone}
                      placeholder="+2348030000000"
                      keyboardType="phone-pad"
                    />

                    <PrimaryButton
                      label="Send 6-Digit Email Code →"
                      loading={loading}
                      onPress={handleSendRegOtp}
                    />
                  </>
                ) : null}

                {regStep === 'otp' ? (
                  <>
                    <StepProgressHeader
                      currentStep={2}
                      totalSteps={3}
                      stepTitle="Verify Your Email Address"
                    />
                    <View style={styles.otpCard}>
                      <Text style={{ fontSize: 32 }}>📩</Text>
                      <Text style={[styles.roleCardTitle, { fontSize: fs(16), textAlign: 'center' }]}>
                        Enter Your 6-Digit Code
                      </Text>
                      <Text style={[styles.roleCardSub, { fontSize: fs(12.5), textAlign: 'center' }]}>
                        Check {regEmail.trim().toLowerCase()} and enter the 6-digit verification code below (valid for 15 minutes).
                      </Text>
                      <TextInput
                        value={otpCode}
                        onChangeText={(v) => setOtpCode(v.replace(/[^0-9]/g, '').slice(0, 6))}
                        placeholder="000000"
                        placeholderTextColor={COLORS.mutedText}
                        keyboardType="numeric"
                        maxLength={6}
                        style={[styles.otpInput, { fontSize: fs(24) }]}
                      />
                      <TouchableOpacity onPress={handleSendRegOtp} disabled={loading}>
                        <Text style={[styles.forgotLink, { fontSize: fs(12.5) }]}>
                          Didn't get the email? Resend Code
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <SecondaryButton
                        label="← Back"
                        onPress={() => setRegStep('details')}
                        style={{ flex: 1 }}
                      />
                      <PrimaryButton
                        label="Verify Code →"
                        loading={loading}
                        onPress={handleVerifyRegOtp}
                        style={{ flex: 1.4 }}
                      />
                    </View>
                  </>
                ) : null}

                {regStep === 'password' ? (
                  <>
                    <StepProgressHeader
                      currentStep={3}
                      totalSteps={3}
                      stepTitle="Create Your Password"
                    />
                    <FormField
                      label="Password (8 or more characters)"
                      value={regPassword}
                      onChangeText={setRegPassword}
                      placeholder="Create a strong password"
                      secureTextEntry={!showRegPassword}
                      autoCapitalize="none"
                      rightElement={
                        <TouchableOpacity
                          onPress={() => setShowRegPassword((p) => !p)}
                          style={styles.showHideBtn}
                        >
                          <Text style={{ fontSize: fs(11.5), fontWeight: '800', color: COLORS.deepGreen }}>
                            {showRegPassword ? 'HIDE' : 'SHOW'}
                          </Text>
                        </TouchableOpacity>
                      }
                    />
                    <FormField
                      label="Repeat Password"
                      value={regConfirmPassword}
                      onChangeText={setRegConfirmPassword}
                      placeholder="Type the same password again"
                      secureTextEntry={!showRegPassword}
                      autoCapitalize="none"
                    />

                    <PrimaryButton
                      label="Complete Registration & Enter →"
                      loading={loading}
                      onPress={handleCompleteRegistration}
                    />
                  </>
                ) : null}
              </View>
            ) : null}

            {/* FORGOT PASSWORD */}
            {mode === 'forgot' ? (
              <View style={{ gap: 14 }}>
                <Text style={[styles.pageTitle, { fontSize: fs(20) }]}>Reset Your Password</Text>
                <Text style={[styles.pageSubtitle, { fontSize: fs(13) }]}>
                  Enter your registered email address to receive a 6-digit recovery code valid for 30 minutes.
                </Text>
                <FormField
                  label="Registered Email Address"
                  value={resetEmail}
                  onChangeText={setResetEmail}
                  placeholder="you@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
                <PrimaryButton
                  label="Send 6-Digit Recovery Code"
                  loading={loading}
                  onPress={handleForgotPassword}
                />
                <SecondaryButton label="← Back to Sign In" onPress={() => setMode('login')} />
              </View>
            ) : null}

            {/* RESET PASSWORD WITH 6-DIGIT CODE */}
            {mode === 'reset' ? (
              <View style={{ gap: 14 }}>
                <Text style={[styles.pageTitle, { fontSize: fs(20) }]}>Enter Recovery Code</Text>
                <FormField
                  label="Email Address"
                  value={resetEmail}
                  onChangeText={setResetEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
                <FormField
                  label="6-Digit Email Recovery Code"
                  value={resetCode}
                  onChangeText={setResetCode}
                  placeholder="123456"
                  keyboardType="numeric"
                />
                <FormField
                  label="New Password (8+ characters)"
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder="Enter new password"
                  secureTextEntry
                  autoCapitalize="none"
                />
                <PrimaryButton
                  label="Save New Password"
                  loading={loading}
                  onPress={handleResetPassword}
                />
                <SecondaryButton label="← Back to Sign In" onPress={() => setMode('login')} />
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeRoot: {
    flex: 1,
    backgroundColor: COLORS.warmIvory,
  },
  heroHeader: {
    backgroundColor: COLORS.forest,
    paddingHorizontal: 18,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 34) + 14 : 12,
    paddingBottom: 18,
    gap: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  brandName: {
    color: COLORS.white,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  brandTagline: {
    color: COLORS.lightMint,
    marginTop: 1,
  },
  langPillBtn: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
    ...FLAT_GLOSS.darkHeaderPill,
  },
  langPillText: {
    color: COLORS.lightMint,
    fontWeight: '800',
  },
  modeSegment: {
    flexDirection: 'row',
    backgroundColor: '#0A4B35',
    borderWidth: 1,
    borderColor: 'rgba(167,243,208,0.28)',
    padding: 4,
    borderRadius: 14,
    gap: 6,
  },
  modeTab: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTabActive: {
    ...FLAT_GLOSS.secondaryButton,
    borderRadius: 10,
  },
  modeTabText: {
    color: COLORS.lightMint,
    fontWeight: '800',
  },
  modeTabTextActive: {
    color: COLORS.forest,
  },
  bodyPad: {
    padding: 18,
    gap: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  pageTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  pageSubtitle: {
    color: COLORS.slate,
    marginTop: 2,
    lineHeight: 18,
  },
  labelBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: -4,
  },
  inlineLabel: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  forgotLink: {
    fontWeight: '800',
    color: COLORS.deepGreen,
    textDecorationLine: 'underline',
  },
  showHideBtn: {
    minHeight: 38,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  errorAlert: {
    backgroundColor: COLORS.errorBg,
    borderWidth: 1.5,
    borderColor: COLORS.error,
    borderRadius: 14,
    padding: 12,
  },
  errorAlertText: {
    color: '#9F2D2D',
    fontWeight: '700',
  },
  infoAlert: {
    backgroundColor: COLORS.softMint,
    borderWidth: 1.5,
    borderColor: COLORS.emerald,
    borderRadius: 14,
    padding: 12,
  },
  infoAlertText: {
    color: COLORS.deepGreen,
    fontWeight: '700',
  },
  mfaBox: {
    backgroundColor: COLORS.softMint,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1.5,
    borderColor: COLORS.emerald,
    gap: 8,
  },
  mfaTitle: {
    fontWeight: '800',
    color: COLORS.deepGreen,
  },
  inviteHelperCard: {
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    ...FLAT_GLOSS.card,
  },
  inviteIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: '#F6D58E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteHelperTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  inviteHelperSub: {
    color: COLORS.slate,
    marginTop: 2,
  },
  sandboxBox: {
    padding: 12,
    ...FLAT_GLOSS.subCard,
  },
  sandboxTitle: {
    fontWeight: '800',
    color: COLORS.slate,
    textAlign: 'center',
  },
  devInput: {
    minHeight: 44,
    paddingHorizontal: 10,
    fontSize: 12,
    ...FLAT_GLOSS.input,
  },
  roleCard: {
    minHeight: 72,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    ...FLAT_GLOSS.card,
  },
  roleCardActive: {
    borderColor: COLORS.emerald,
    backgroundColor: '#EBF8F1',
  },
  roleIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleCardTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  roleCardSub: {
    color: COLORS.slate,
    marginTop: 2,
  },
  radioCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpCard: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  otpInput: {
    minHeight: 58,
    width: '100%',
    textAlign: 'center',
    letterSpacing: 10,
    fontWeight: '900',
    color: COLORS.forest,
    backgroundColor: COLORS.warmIvory,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: COLORS.emerald,
    marginVertical: 4,
  },
});
