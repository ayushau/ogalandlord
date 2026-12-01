import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BrandLogo } from '@shared-ui/BrandLogo';
import { StatusBanner } from '@shared-ui/StatusBanner';
import { PublicAuthLayout } from '../components/PublicPageShell';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useRuntimeMode } from '../hooks/useRuntimeMode';

const DEMO_ACCOUNTS = [
  { label: 'Landlord (abiola.sheikh+2)', email: 'abiola.sheikh+2@gmail.com', pass: 'password', dest: '/landlord' },
  { label: 'Property Manager (abiola.sheikh+3)', email: 'abiola.sheikh+3@gmail.com', pass: 'password', dest: '/landlord' },
];

export const LoginPage: React.FC = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { loginWithTokens } = useAuth();
  const { isLiveMode, demoLoginsEnabled, loaded: runtimeLoaded } = useRuntimeMode();

  const [mode, setMode] = useState<'login' | 'forgot' | 'reset' | 'otp'>('login');
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const demo = params.get('demo');
    const urlMode = params.get('mode');
    const urlEmail = params.get('email');

    if (urlMode === 'forgot' || urlMode === 'reset' || urlMode === 'otp') {
      if (urlMode === 'otp' && isLiveMode) {
        setMode('login');
      } else {
        setMode(urlMode);
      }
    }
    if (urlEmail) {
      setEmailOrPhone(urlEmail);
    } else if (import.meta.env.DEV && runtimeLoaded && !isLiveMode && demoLoginsEnabled) {
      if (demo === 'tenant') {
        setEmailOrPhone('abiola.sheikh+4@gmail.com');
        setPassword('password');
      } else if (demo === 'hunter') {
        setEmailOrPhone('abiola.sheikh+5@gmail.com');
        setPassword('password');
      } else if (demo === 'landlord') {
        setEmailOrPhone('abiola.sheikh+2@gmail.com');
        setPassword('password');
      }
    } else if (isLiveMode) {
      // Clear any prefilled demo credentials immediately in Live mode
      if (!urlEmail && emailOrPhone.startsWith('abiola.sheikh+')) {
        setEmailOrPhone('');
        setPassword('');
      }
    }
  }, [params, isLiveMode, demoLoginsEnabled, runtimeLoaded]);

  const submitLogin = async (email: string, pass: string, preferredDest?: string) => {
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<any>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          emailOrPhone: email,
          password: pass,
          mfaCode: mfaCode.trim() || undefined,
          platform: 'web',
        }),
      });
      loginWithTokens(res.accessToken, res.refreshToken, res.user);
      if (preferredDest) {
        navigate(preferredDest);
      } else if (res.user.organisations?.length > 0) {
        navigate('/landlord');
      } else if (sessionStorage.getItem('ogl_pending_invite_code')) {
        navigate('/tenant?tab=activate-invitation');
      } else {
        navigate('/tenant');
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('multi-factor') || msg.toLowerCase().includes('mfa')) {
        setMfaRequired(true);
      }
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      await apiFetch('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: emailOrPhone }),
      });
      setInfoMsg('Password recovery code sent to your email! Enter the 6-digit code below.');
      setMode('reset');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email: emailOrPhone,
          resetToken,
          newPassword,
        }),
      });
      setPassword(newPassword);
      setInfoMsg('Password changed! Confirmation email sent. You can now sign in.');
      setMode('login');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      await apiFetch('/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({ email: emailOrPhone, purpose: 'Account Verification' }),
      });
      setInfoMsg(`OTP verification email dispatched to ${emailOrPhone}!`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const headingTitle =
    mode === 'login'
      ? 'Sign in to OgaLandLord'
      : mode === 'forgot'
      ? 'Recover Your Account Password'
      : mode === 'reset'
      ? 'Set Your New Password'
      : 'Verify Account via Email OTP';

  return (
    <PublicAuthLayout
      heading={headingTitle}
      subheading="Access your Landlord & Estate Manager Suite, your free Tenant Portal, or the Registered-Tenant House-Hunting Add-On."
    >
      <div className="space-y-1">
        <BrandLogo size="md" />
        <h2 className="text-xl font-extrabold text-[#17211D] pt-2">{headingTitle}</h2>
        <p className="text-xs text-[#65716B]">
          Manage properties and tenancies as a landlord, or interact seamlessly as a registered tenant.
        </p>
      </div>

      <div className="space-y-5">
        <StatusBanner message={error} tone="error" onDismiss={() => setError(null)} />
        <StatusBanner message={infoMsg} tone="success" onDismiss={() => setInfoMsg(null)} />

        {mode === 'login' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitLogin(emailOrPhone, password);
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-semibold text-[#17211D] mb-1">
                Email or Telephone
              </label>
              <input
                required
                value={emailOrPhone}
                onChange={(e) => setEmailOrPhone(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-xs font-semibold text-[#17211D]">Password</label>
                <button
                  type="button"
                  onClick={() => setMode('forgot')}
                  className="text-xs font-semibold text-[#16845B] hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
            </div>
            {mfaRequired && (
              <div>
                <label className="block text-xs font-semibold text-[#17211D] mb-1">
                  6-Digit Authenticator MFA Code
                </label>
                <input
                  required
                  maxLength={6}
                  placeholder="000000"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm font-mono tracking-widest"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold cursor-pointer"
            >
              {submitting ? 'Signing in…' : mfaRequired ? 'Verify MFA & Sign In' : 'Sign In'}
            </button>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleForgotPassword} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#17211D] mb-1">
                Registered Email Address
              </label>
              <input
                required
                type="email"
                value={emailOrPhone}
                onChange={(e) => setEmailOrPhone(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold cursor-pointer"
            >
              {submitting ? 'Sending Reset Code…' : 'Send Password Reset Code'}
            </button>
            <button
              type="button"
              onClick={() => setMode('login')}
              className="w-full text-xs font-semibold text-[#65716B] hover:underline cursor-pointer"
            >
              ← Back to Sign In
            </button>
          </form>
        )}

        {mode === 'reset' && (
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#17211D] mb-1">Email</label>
              <input
                required
                type="email"
                value={emailOrPhone}
                onChange={(e) => setEmailOrPhone(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#17211D] mb-1">
                Password Reset Code (from email)
              </label>
              <input
                required
                placeholder="8-character code"
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#17211D] mb-1">
                New Password (min 8 chars, upper, lower &amp; number/symbol)
              </label>
              <input
                required
                type="password"
                minLength={8}
                maxLength={128}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold cursor-pointer"
            >
              {submitting ? 'Updating Password…' : 'Confirm Password Reset'}
            </button>
            <button
              type="button"
              onClick={() => setMode('login')}
              className="w-full text-xs font-semibold text-[#65716B] hover:underline cursor-pointer"
            >
              ← Back to Sign In
            </button>
          </form>
        )}

        {mode === 'otp' && (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#17211D] mb-1">
                Email Address for OTP
              </label>
              <input
                required
                type="email"
                value={emailOrPhone}
                onChange={(e) => setEmailOrPhone(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#123D32] text-white text-sm font-semibold cursor-pointer"
            >
              {submitting ? 'Sending OTP…' : 'Send Email OTP'}
            </button>
            <button
              type="button"
              onClick={() => setMode('login')}
              className="w-full text-xs font-semibold text-[#65716B] hover:underline cursor-pointer"
            >
              ← Back to Sign In
            </button>
          </form>
        )}

        {import.meta.env.DEV && runtimeLoaded && !isLiveMode && demoLoginsEnabled && (
          <div className="pt-4 border-t border-[#E2E7E4] space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#65716B]">
                Dev Sandbox Personas (Password: password)
              </span>
              <button
                type="button"
                onClick={() => setMode('otp')}
                className="text-[11px] font-bold text-[#16845B] hover:underline cursor-pointer"
              >
                Test OTP Email
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((d) => (
                <button
                  key={d.email}
                  type="button"
                  onClick={() => submitLogin(d.email, d.pass, d.dest)}
                  className="text-left px-3 py-2 rounded-xl bg-[#F6F7F3] hover:bg-[#E9F6EE] border border-[#E2E7E4] text-xs font-semibold text-[#123D32] cursor-pointer"
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="text-center text-xs text-[#65716B] pt-2">
          New to OgaLandLord?{' '}
          <Link to="/register" className="font-bold text-[#16845B] hover:underline">
            Create an account
          </Link>{' '}
          ·{' '}
          <Link to="/accept-invitation" className="font-bold text-[#123D32] hover:underline">
            Accept Tenant Invite
          </Link>
        </div>
      </div>
    </PublicAuthLayout>
  );
};

export const RegisterPage: React.FC = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { loginWithTokens } = useAuth();

  const [step, setStep] = useState<'details' | 'otp' | 'password'>('details');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [role, setRole] = useState(params.get('role') || 'OrganisationOwner');
  const [organisationName, setOrganisationName] = useState('');

  const [otpCode, setOtpCode] = useState('');
  const [registrationToken, setRegistrationToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const sendOtpForDetails = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      await apiFetch('/auth/register/send-otp', {
        method: 'POST',
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
          phoneNumber: phoneNumber.trim(),
          initialRole: role,
          organisationName: role === 'OrganisationOwner' ? organisationName.trim() || null : null,
        }),
      });
      setOtpCode('');
      setStep('otp');
      setInfoMsg(`We sent a 6-digit verification code to ${email.trim()}.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ verified: boolean; registrationToken: string }>(
        '/auth/register/verify-otp',
        {
          method: 'POST',
          body: JSON.stringify({
            email: email.trim(),
            otpCode: otpCode.trim(),
          }),
        }
      );
      setRegistrationToken(res.registrationToken);
      setPassword('');
      setConfirmPassword('');
      setStep('password');
      setInfoMsg('Email verified! Set your password below to complete registration.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);

    if (password.length < 8) {
      setError(
        'Password must be at least 8 characters and include uppercase, lowercase, and a number or symbol.'
      );
      return;
    }
    if (password !== confirmPassword) {
      setError('Password and confirm password do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<any>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
          phoneNumber: phoneNumber.trim(),
          password,
          confirmPassword,
          registrationToken,
          initialRole: role,
          organisationName: role === 'OrganisationOwner' ? organisationName.trim() || null : null,
          marketingConsent: true,
        }),
      });
      loginWithTokens(res.accessToken, res.refreshToken, res.user);
      navigate(
        role === 'OrganisationOwner'
          ? '/landlord'
          : sessionStorage.getItem('ogl_pending_invite_code')
          ? '/tenant?tab=activate-invitation'
          : '/tenant'
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const stepsMeta = [
    { key: 'details', num: 1, label: 'Details' },
    { key: 'otp', num: 2, label: 'Verify OTP' },
    { key: 'password', num: 3, label: 'Set Password' },
  ] as const;

  const activeStepIndex = stepsMeta.findIndex((s) => s.key === step);

  return (
    <PublicAuthLayout
      heading="Manage Properties. Find Better Homes."
      subheading="Join landlords, property managers, existing tenants, and prospective tenants across Nigeria on one intelligent property platform."
    >
      <div className="space-y-3">
        <BrandLogo size="md" />
        <div>
          <h2 className="text-xl font-extrabold text-[#17211D]">
            {step === 'details'
              ? 'Create Your OgaLandLord Account'
              : step === 'otp'
              ? 'Enter Your Verification Code'
              : 'Create Your Password'}
          </h2>
          <p className="text-xs text-[#65716B] mt-0.5">
            {step === 'details'
              ? 'Enter your details and email address to receive a 6-digit verification code.'
              : step === 'otp'
              ? `Enter the 6-digit code sent to ${email.trim()}.`
              : `Email verified (${email.trim()}). Choose a secure password to finish registering.`}
          </p>
        </div>

        {/* 3-Step Visual Progress Indicator */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          {stepsMeta.map((s, idx) => {
            const completed = idx < activeStepIndex;
            const current = idx === activeStepIndex;
            return (
              <div
                key={s.key}
                className={`rounded-xl px-2.5 py-2 border text-center text-[11px] font-bold transition-colors ${
                  current
                    ? 'bg-[#123D32] text-white border-[#123D32]'
                    : completed
                    ? 'bg-[#E9F6EE] text-[#16845B] border-[#B7E4C7]'
                    : 'bg-[#F6F7F3] text-[#65716B] border-[#E2E7E4]'
                }`}
              >
                {completed ? '✓ ' : `${s.num}. `}
                {s.label}
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-4">
        <StatusBanner message={error} tone="error" onDismiss={() => setError(null)} />
        <StatusBanner message={infoMsg} tone="success" onDismiss={() => setInfoMsg(null)} />

        {/* STEP 1: DETAILS & EMAIL */}
        {step === 'details' && (
          <form onSubmit={sendOtpForDetails} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#17211D] mb-1">
                I am joining as:
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              >
                <option value="OrganisationOwner">
                  Landlord or Property Manager (Manage Properties &amp; Tenancies)
                </option>
                <option value="ProspectiveTenant">
                  Prospective Tenant (AI House Hunting &amp; Rent Intelligence)
                </option>
                <option value="Tenant">
                  Existing Tenant (Free Tenancy Portal &amp; Receipts)
                </option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="First name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
              <input
                required
                placeholder="Last name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
            </div>

            {role === 'OrganisationOwner' && (
              <input
                placeholder="Property Portfolio / Company Name"
                value={organisationName}
                onChange={(e) => setOrganisationName(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
            )}

            <input
              required
              type="email"
              name="register_email"
              autoComplete="off"
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
            />
            <input
              required
              type="tel"
              name="register_phone"
              autoComplete="off"
              placeholder="Phone number (+234...)"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold cursor-pointer"
            >
              {submitting ? 'Sending OTP…' : 'Continue'}
            </button>
          </form>
        )}

        {/* STEP 2: OTP INPUT & VALIDATION */}
        {step === 'otp' && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#17211D] mb-1.5">
                6-Digit Verification Code
              </label>
              <input
                required
                autoFocus
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                placeholder="Enter 6-digit code"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="w-full rounded-xl border border-[#D8DFDC] px-4 py-3 text-center text-lg font-bold tracking-[0.3em] font-mono"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || otpCode.length < 6}
              className="w-full py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
            >
              {submitting ? 'Verifying Code…' : 'Verify Code'}
            </button>

            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfoMsg(null);
                  setStep('details');
                }}
                className="font-semibold text-[#65716B] hover:underline cursor-pointer"
              >
                ← Edit Details / Email
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => sendOtpForDetails()}
                className="font-bold text-[#16845B] hover:underline cursor-pointer"
              >
                Resend Code
              </button>
            </div>
          </form>
        )}

        {/* STEP 3: PASSWORD & CONFIRM PASSWORD */}
        {step === 'password' && (
          <form onSubmit={handleCompleteRegistration} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#17211D] mb-1">
                Password
              </label>
              <input
                required
                autoFocus
                type="password"
                name="register_password"
                autoComplete="new-password"
                minLength={6}
                placeholder="Create password (min. 6 characters)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#17211D] mb-1">
                Confirm Password
              </label>
              <input
                required
                type="password"
                name="register_confirm_password"
                autoComplete="new-password"
                minLength={6}
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
              />
              {confirmPassword.length > 0 && password !== confirmPassword && (
                <p className="text-[11px] text-[#C94B4B] font-medium mt-1">
                  Passwords do not match.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold cursor-pointer"
            >
              {submitting ? 'Creating Account…' : 'Complete Registration'}
            </button>
          </form>
        )}

        <p className="text-center text-xs text-[#65716B]">
          Already registered?{' '}
          <Link to="/login" className="font-bold text-[#16845B]">
            Sign in
          </Link>
        </p>
      </div>
    </PublicAuthLayout>
  );
};

export const AcceptInvitationPage: React.FC = () => {
  const { user, refreshMe } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [token, setToken] = useState(() => {
    const fromUrl = params.get('code') || params.get('token') || '';
    if (fromUrl) {
      sessionStorage.setItem('ogl_pending_invite_code', fromUrl);
      return fromUrl;
    }
    return sessionStorage.getItem('ogl_pending_invite_code') || '';
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const fromUrl = params.get('code') || params.get('token');
    if (fromUrl) {
      setToken(fromUrl);
      sessionStorage.setItem('ogl_pending_invite_code', fromUrl);
    }
  }, [params]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await apiFetch('/tenant-invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ invitationToken: token.trim() }),
      });
      sessionStorage.removeItem('ogl_pending_invite_code');
      await refreshMe();
      setMsg('Tenancy invitation accepted! Redirecting to your free Tenant Portal...');
      setTimeout(() => navigate('/tenant'), 1200);
    } catch (ex: any) {
      setErr(ex.message);
    }
  };

  return (
    <PublicAuthLayout
      badgeLabel="Consent-First Tenancy Onboarding"
      heading="Accept Your Landlord Tenancy Invitation"
      subheading="Activate your always-free OgaLandLord Tenant Portal to review your tenancy agreement, track maintenance repairs, and communicate with your landlord."
    >
      <div className="space-y-4">
        <BrandLogo size="md" />
        <h2 className="text-xl font-extrabold text-[#17211D]">
          Accept Landlord Tenancy Invitation
        </h2>
        <p className="text-xs text-[#65716B] leading-relaxed">
          Enter the Tenancy Invitation Code (<code className="font-mono">OGL-INV-...</code>) sent
          to your email when your landlord created your tenancy. OgaLandLord does not collect rent
          or service charges — your Tenant Portal is completely free.
        </p>

        {!user ? (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 space-y-1.5">
            {token && (
              <div className="font-mono font-bold text-[#123D32]">
                Detected Code: {token} (saved for after sign-in)
              </div>
            )}
            <div>
              Please{' '}
              <Link to="/login" className="font-bold underline">
                sign in
              </Link>{' '}
              or{' '}
              <Link to="/register?role=Tenant" className="font-bold underline">
                register as an Existing Tenant
              </Link>{' '}
              first, then return here to activate your tenancy.
            </div>
          </div>
        ) : (
          <form onSubmit={handleAccept} className="space-y-3">
            <StatusBanner message={err} tone="error" onDismiss={() => setErr(null)} />
            <StatusBanner message={msg} tone="success" onDismiss={() => setMsg(null)} />
            <input
              required
              placeholder="OGL-INV-..."
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm font-mono"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold cursor-pointer"
            >
              Accept Invitation &amp; Open Free Tenant Portal
            </button>
          </form>
        )}
      </div>
    </PublicAuthLayout>
  );
};
