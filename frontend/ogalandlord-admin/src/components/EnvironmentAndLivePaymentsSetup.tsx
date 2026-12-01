import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Lock,
  Power,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';

interface EnvironmentAndLivePaymentsSetupProps {
  adminFetch: <T = any>(path: string, options?: RequestInit) => Promise<T>;
  onBanner: (msg: string) => void;
  onModeChanged: (newMode: 'Development' | 'Live') => void;
}

export const EnvironmentAndLivePaymentsSetup: React.FC<EnvironmentAndLivePaymentsSetupProps> = ({
  adminFetch,
  onBanner,
  onModeChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<any | null>(null);
  const [gsmHealth, setGsmHealth] = useState<any | null>(null);
  const [syncingSecrets, setSyncingSecrets] = useState(false);

  const [envMode, setEnvMode] = useState<'Development' | 'Live'>('Development');
  const [provider, setProvider] = useState<'Paystack' | 'Flutterwave'>('Paystack');
  const [callbackUrl, setCallbackUrl] = useState('http://127.0.0.1:5173/payment-callback');
  const [allowTestEntitlements, setAllowTestEntitlements] = useState(true);

  // Paystack TEST + LIVE credentials
  const [pskTestPub, setPskTestPub] = useState('');
  const [pskTestSec, setPskTestSec] = useState('');
  const [pskLivePub, setPskLivePub] = useState('');
  const [pskLiveSec, setPskLiveSec] = useState('');

  // Flutterwave TEST + LIVE credentials
  const [flwTestPub, setFlwTestPub] = useState('');
  const [flwTestSec, setFlwTestSec] = useState('');
  const [flwTestHash, setFlwTestHash] = useState('');
  const [flwLivePub, setFlwLivePub] = useState('');
  const [flwLiveSec, setFlwLiveSec] = useState('');
  const [flwLiveHash, setFlwLiveHash] = useState('');

  const [googlePlayUrl, setGooglePlayUrl] = useState(
    'https://play.google.com/store/apps/details?id=ng.ogalandlord.app'
  );
  const [appleStoreUrl, setAppleStoreUrl] = useState(
    'https://apps.apple.com/app/ogalandlord/id6730000000'
  );

  const loadSettings = async () => {
    setLoading(true);
    try {
      const [s, gsm] = await Promise.all([
        adminFetch<any>('/admin/runtime-settings'),
        adminFetch<any>('/admin/secrets/status').catch(() => null),
      ]);
      setSettings(s);
      if (gsm) setGsmHealth(gsm);
      const m = s?.isLiveMode ? 'Live' : 'Development';
      setEnvMode(m);
      setProvider(s?.activePaymentProvider === 'Flutterwave' ? 'Flutterwave' : 'Paystack');
      setCallbackUrl(s?.paymentCallbackUrl || 'http://127.0.0.1:5173/payment-callback');
      setAllowTestEntitlements(s?.allowTestPaymentEntitlements ?? true);

      setPskTestPub(s?.paystackTestPublicKey || '');
      setPskTestSec('');
      setPskLivePub(s?.paystackLivePublicKey || '');
      setPskLiveSec('');

      setFlwTestPub(s?.flutterwaveTestPublicKey || '');
      setFlwTestSec('');
      setFlwTestHash('');
      setFlwLivePub(s?.flutterwaveLivePublicKey || '');
      setFlwLiveSec('');
      setFlwLiveHash('');

      if (s?.googlePlayStoreUrl) setGooglePlayUrl(s.googlePlayStoreUrl);
      if (s?.appleAppStoreUrl) setAppleStoreUrl(s.appleAppStoreUrl);
      onModeChanged(m);
    } catch (err: any) {
      onBanner(err.message || 'Unable to load runtime environment settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleQuickSwitch = async (nextMode: 'Development' | 'Live') => {
    const updated = await adminFetch<any>('/admin/runtime-settings/mode', {
      method: 'PATCH',
      body: JSON.stringify({ environmentMode: nextMode }),
    });
    setSettings(updated);
    setEnvMode(nextMode);
    onModeChanged(nextMode);
    onBanner(
      nextMode === 'Live'
        ? 'Platform payment mode switched to LIVE. Provider checkouts use LIVE keys (falling back to TEST hosted checkout with prominent warning if LIVE keys are missing).'
        : 'Platform payment mode switched to TEST. Provider checkouts strictly use genuine hosted TEST checkout.'
    );
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = await adminFetch<any>('/admin/runtime-settings', {
      method: 'PUT',
      body: JSON.stringify({
        environmentMode: envMode,
        activePaymentProvider: provider,
        paystackTestPublicKey: pskTestPub,
        paystackTestSecretKey: pskTestSec || null,
        paystackLivePublicKey: pskLivePub,
        paystackLiveSecretKey: pskLiveSec || null,
        flutterwaveTestPublicKey: flwTestPub,
        flutterwaveTestSecretKey: flwTestSec || null,
        flutterwaveTestWebhookHash: flwTestHash || null,
        flutterwaveLivePublicKey: flwLivePub,
        flutterwaveLiveSecretKey: flwLiveSec || null,
        flutterwaveLiveWebhookHash: flwLiveHash || null,
        allowTestPaymentEntitlements: allowTestEntitlements,
        paymentCallbackUrl: callbackUrl,
        googlePlayStoreUrl: googlePlayUrl.trim(),
        appleAppStoreUrl: appleStoreUrl.trim(),
      }),
    });
    setSettings(updated);
    setPskTestSec('');
    setPskLiveSec('');
    setFlwTestSec('');
    setFlwTestHash('');
    setFlwLiveSec('');
    setFlwLiveHash('');
    onModeChanged(envMode);
    onBanner(`Saved unified payment configuration (Application Mode: ${envMode === 'Live' ? 'LIVE' : 'TEST'}).`);
    await loadSettings();
  };

  const handleSyncToGoogleSecretManager = async () => {
    setSyncingSecrets(true);
    try {
      const res = await adminFetch<any>('/admin/secrets/sync', { method: 'POST' });
      await loadSettings();
      if (res?.errorDetails && !res?.succeeded) {
        onBanner(res.errorDetails);
      } else {
        onBanner(
          res?.message ||
            'Synced all platform secrets to Google Cloud Secret Manager and scrubbed local plaintext files.'
        );
      }
    } catch (err: any) {
      onBanner(err.message || 'Unable to sync secrets to Google Secret Manager.');
    } finally {
      setSyncingSecrets(false);
    }
  };

  const isLive = envMode === 'Live';
  const appModeLabel = settings?.applicationPaymentMode || (isLive ? 'LIVE' : 'TEST');
  const pskCard = settings?.paystackStatus;
  const flwCard = settings?.flutterwaveStatus;
  const lastVerif = settings?.lastSuccessfulVerification;

  if (loading && !settings) {
    return (
      <div className="bg-white rounded-lg border border-[#D8E2DD] p-8 text-xs text-[#65716B]">
        Loading unified payment &amp; environment configuration…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Prominent Warning when LIVE mode is falling back to TEST provider credentials (Section 12) */}
      {settings?.anyProviderFallingBackToTest && (
        <div className="rounded-lg bg-amber-50 border-2 border-amber-400 p-5 flex items-start gap-3.5 text-amber-950">
          <AlertTriangle className="w-6 h-6 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs leading-relaxed">
            <div className="text-sm font-extrabold uppercase tracking-wide text-amber-950">
              LIVE Mode Active — Falling Back to TEST Provider Credentials
            </div>
            <p className="font-medium">
              {settings.fallbackWarningMessage}
            </p>
          </div>
        </div>
      )}

      {/* Application Payment Mode Banner & Switcher */}
      <div
        className={`rounded-lg p-6 border flex flex-wrap items-center justify-between gap-6 ${
          isLive
            ? 'bg-[#123D32] text-white border-[#16845B]'
            : 'bg-amber-50 text-amber-950 border-amber-300'
        }`}
      >
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded text-xs font-extrabold uppercase tracking-wider bg-black/15">
            {isLive ? (
              <>
                <ShieldCheck className="w-4 h-4 text-[#34D399]" /> APPLICATION PAYMENT MODE: LIVE
              </>
            ) : (
              <>
                <Zap className="w-4 h-4 text-amber-700" /> APPLICATION PAYMENT MODE: TEST
              </>
            )}
          </div>
          <h2 className="text-xl font-extrabold">
            {isLive
              ? 'Hosted LIVE Gateway Checkout Enabled'
              : 'Hosted Provider TEST Checkout Enabled'}
          </h2>
          <p className={`text-xs leading-relaxed ${isLive ? 'text-emerald-100/85' : 'text-amber-900'}`}>
            All Landlord SaaS Subscriptions and Tenant Pay-As-You-Go AI Credit purchases execute strictly through genuine{' '}
            <strong>Paystack</strong> and <strong>Flutterwave</strong> hosted checkout pages across Web, Android, and iOS.
            Rent, service charges, caution deposits, legal/agency fees, and utility bills are never collected on OgaLandLord.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-white/15 p-1.5 rounded-lg border border-black/10">
          <ActionButton
            variant={!isLive ? 'forest' : 'outline'}
            size="sm"
            loadingText="Switching…"
            onClick={() => handleQuickSwitch('Development')}
          >
            TEST Mode
          </ActionButton>
          <ActionButton
            variant={isLive ? 'primary' : 'outline'}
            size="sm"
            loadingText="Switching…"
            onClick={() => handleQuickSwitch('Live')}
          >
            <Power className="w-3.5 h-3.5 mr-1 inline" /> Switch to LIVE Mode
          </ActionButton>
        </div>
      </div>

      {/* Authorised Administrative Payment Telemetry Summary (Section 12) */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div className="bg-white rounded-lg border border-[#D8E2DD] p-4 space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#65716B]">
            Application vs Actual Mode
          </div>
          <div className="text-base font-extrabold text-[#17211D]">
            App: {appModeLabel} → Actual: {settings?.actualEnvironmentSelected || 'UNAVAILABLE'}
          </div>
          <div className="text-[11px] text-[#65716B]">
            Default Provider: <strong>{settings?.activePaymentProvider || 'Paystack'}</strong>
            {settings?.isFallbackToTest ? ` · Fallback (${settings.fallbackReason})` : ''}
          </div>
        </div>

        {[pskCard, flwCard].filter(Boolean).map((card: any) => (
          <div key={card.provider} className="bg-white rounded-lg border border-[#D8E2DD] p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#123D32]">
                {card.provider} Health
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                  !card.canProceed
                    ? 'bg-red-50 text-[#C94B4B] border border-red-200'
                    : card.isFallbackToTest
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-[#E9F6EE] text-[#075B3D]'
                }`}
              >
                {card.actualEnvironmentSelected}
              </span>
            </div>
            <div className="font-bold text-[#17211D]">{card.configurationStatus}</div>
            <div className="text-[11px] text-[#65716B] flex flex-wrap gap-x-2 gap-y-0.5">
              <span>TEST: {card.testCredentialsAvailable ? 'Available' : 'Missing'}</span>
              <span>·</span>
              <span>LIVE: {card.liveCredentialsAvailable ? 'Available' : 'Missing'}</span>
            </div>
            <div className="text-[11px] font-semibold text-[#16845B]">{card.healthStatus}</div>
          </div>
        ))}

        <div className="bg-white rounded-lg border border-[#D8E2DD] p-4 space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#65716B] flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[#16845B]" /> Last Verified Checkout
          </div>
          {lastVerif ? (
            <>
              <div className="font-mono font-bold text-[#123D32] truncate">
                {lastVerif.paymentReference}
              </div>
              <div className="text-[11px] text-[#17211D] font-semibold">
                {lastVerif.provider} ({lastVerif.actualProviderMode})
              </div>
              <div className="text-[10.5px] text-[#65716B]">
                {new Date(lastVerif.verifiedAtUtc).toLocaleString()}
              </div>
            </>
          ) : (
            <div className="text-[11px] text-[#65716B] pt-1">
              No gateway-verified transactions recorded yet.
            </div>
          )}
        </div>
      </div>

      {/* Google Cloud Secret Manager Vault Status */}
      <div className="bg-white rounded-lg border border-[#D8E2DD] p-6 space-y-4 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#16845B]" /> Backend Secret Vault ({settings?.secretStorageBackend || 'GoogleSecretManager'})
              </h3>
              <span
                className={`px-2.5 py-0.5 rounded text-[10.5px] font-extrabold ${
                  gsmHealth?.hasIamAccess
                    ? 'bg-[#E9F6EE] text-[#16845B]'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                {gsmHealth?.hasIamAccess ? 'Connected & IAM Active' : 'Local / Vault Reference Mode'}
              </span>
            </div>
            <p className="text-[#65716B]">
              Secret keys are stored exclusively on the backend and never transmitted in API responses, web bundles, or mobile app storage.
            </p>
          </div>

          <ActionButton
            variant="forest"
            size="sm"
            disabled={syncingSecrets}
            loadingText="Syncing Secrets…"
            onClick={handleSyncToGoogleSecretManager}
          >
            <ShieldCheck className="w-3.5 h-3.5 mr-1.5 inline" /> Sync Secrets to Google Secret Manager
          </ActionButton>
        </div>
      </div>

      {/* Unified Paystack & Flutterwave TEST + LIVE Credentials Form */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white rounded-lg border border-[#D8E2DD] p-6 space-y-6 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E7E4]">
          <div>
            <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#16845B]" /> Unified Paystack &amp; Flutterwave Credentials (TEST &amp; LIVE)
            </h3>
            <p className="text-[#65716B] mt-0.5">
              Configure independent TEST and LIVE credentials for both providers. Secret key inputs are write-only and masked once stored.
            </p>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label className="block font-semibold mb-1">Application Payment Mode</label>
            <select
              value={envMode}
              onChange={(e) => setEnvMode(e.target.value as 'Development' | 'Live')}
              className="w-full rounded-md border border-[#D8DFDC] px-3 py-2 text-sm font-bold"
            >
              <option value="Development">TEST Mode (Hosted Provider Test Checkout)</option>
              <option value="Live">LIVE Mode (Hosted Live Checkout + Safe Fallback)</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Default Payment Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as 'Paystack' | 'Flutterwave')}
              className="w-full rounded-md border border-[#D8DFDC] px-3 py-2 text-sm font-semibold"
            >
              <option value="Paystack">Paystack</option>
              <option value="Flutterwave">Flutterwave</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Web Payment Callback URL</label>
            <input
              required
              value={callbackUrl}
              onChange={(e) => setCallbackUrl(e.target.value)}
              placeholder="https://app.ogalandlord.ng/payment-callback"
              className="w-full rounded-md border border-[#D8DFDC] px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>

        {/* Controlled Testing Entitlement Policy */}
        <label className="flex items-start gap-3 rounded-lg bg-[#F6F7F3] border border-[#D8E2DD] p-4 cursor-pointer">
          <input
            type="checkbox"
            checked={allowTestEntitlements}
            onChange={(e) => setAllowTestEntitlements(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#075B3D]"
          />
          <div>
            <div className="font-bold text-[#17211D]">
              Allow Isolated Test Entitlements During Acceptance Testing (TEST Mode Only)
            </div>
            <div className="text-[11px] text-[#65716B] mt-0.5">
              When enabled, verified TEST transactions in TEST mode activate isolated test-flagged entitlements for QA verification. TEST payments are always excluded from real revenue and never grant paid LIVE entitlements when the application is in LIVE mode.
            </div>
          </div>
        </label>

        {/* PAYSTACK TEST & LIVE CREDENTIALS */}
        <div className="grid md:grid-cols-2 gap-5">
          <div className="rounded-lg bg-[#F6F7F3] border border-[#D8E2DD] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-xs text-[#123D32] uppercase tracking-wider">
                Paystack TEST Credentials
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  settings?.hasPaystackTestSecretKey
                    ? 'bg-[#E9F6EE] text-[#16845B]'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {settings?.hasPaystackTestSecretKey
                  ? `Secret Configured (${settings.maskedPaystackTestSecretKey || '••••'})`
                  : 'Test Secret Missing'}
              </span>
            </div>
            <div>
              <label className="block font-semibold mb-1">Paystack Test Public Key</label>
              <input
                value={pskTestPub}
                onChange={(e) => setPskTestPub(e.target.value)}
                placeholder="pk_test_..."
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Paystack Test Secret Key (Leave blank to keep existing)
              </label>
              <input
                type="password"
                value={pskTestSec}
                onChange={(e) => setPskTestSec(e.target.value)}
                placeholder={settings?.maskedPaystackTestSecretKey || 'sk_test_...'}
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          <div className="rounded-lg bg-[#F6F7F3] border border-[#D8E2DD] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-xs text-[#123D32] uppercase tracking-wider">
                Paystack LIVE Credentials
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  settings?.hasPaystackLiveSecretKey
                    ? 'bg-[#E9F6EE] text-[#16845B]'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {settings?.hasPaystackLiveSecretKey
                  ? `Secret Configured (${settings.maskedPaystackLiveSecretKey || '••••'})`
                  : 'Live Secret Missing'}
              </span>
            </div>
            <div>
              <label className="block font-semibold mb-1">Paystack Live Public Key</label>
              <input
                value={pskLivePub}
                onChange={(e) => setPskLivePub(e.target.value)}
                placeholder="pk_live_..."
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Paystack Live Secret Key (Leave blank to keep existing)
              </label>
              <input
                type="password"
                value={pskLiveSec}
                onChange={(e) => setPskLiveSec(e.target.value)}
                placeholder={settings?.maskedPaystackLiveSecretKey || 'sk_live_...'}
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
        </div>

        {/* FLUTTERWAVE TEST & LIVE CREDENTIALS */}
        <div className="grid md:grid-cols-2 gap-5">
          <div className="rounded-lg bg-[#F6F7F3] border border-[#D8E2DD] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-xs text-[#123D32] uppercase tracking-wider">
                Flutterwave TEST Credentials
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  settings?.hasFlutterwaveTestSecretKey
                    ? 'bg-[#E9F6EE] text-[#16845B]'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {settings?.hasFlutterwaveTestSecretKey
                  ? `Secret Configured (${settings.maskedFlutterwaveTestSecretKey || '••••'})`
                  : 'Test Secret Missing'}
              </span>
            </div>
            <div>
              <label className="block font-semibold mb-1">Flutterwave Test Public Key</label>
              <input
                value={flwTestPub}
                onChange={(e) => setFlwTestPub(e.target.value)}
                placeholder="FLWPUBK_TEST-..."
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Flutterwave Test Secret Key (Leave blank to keep existing)
              </label>
              <input
                type="password"
                value={flwTestSec}
                onChange={(e) => setFlwTestSec(e.target.value)}
                placeholder={settings?.maskedFlutterwaveTestSecretKey || 'FLWSECK_TEST-...'}
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Flutterwave Test Webhook Secret Hash
              </label>
              <input
                type="password"
                value={flwTestHash}
                onChange={(e) => setFlwTestHash(e.target.value)}
                placeholder={settings?.maskedFlutterwaveTestWebhookHash || 'Test webhook verif-hash'}
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          <div className="rounded-lg bg-[#F6F7F3] border border-[#D8E2DD] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-xs text-[#123D32] uppercase tracking-wider">
                Flutterwave LIVE Credentials
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  settings?.hasFlutterwaveLiveSecretKey
                    ? 'bg-[#E9F6EE] text-[#16845B]'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {settings?.hasFlutterwaveLiveSecretKey
                  ? `Secret Configured (${settings.maskedFlutterwaveLiveSecretKey || '••••'})`
                  : 'Live Secret Missing'}
              </span>
            </div>
            <div>
              <label className="block font-semibold mb-1">Flutterwave Live Public Key</label>
              <input
                value={flwLivePub}
                onChange={(e) => setFlwLivePub(e.target.value)}
                placeholder="FLWPUBK-..."
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Flutterwave Live Secret Key (Leave blank to keep existing)
              </label>
              <input
                type="password"
                value={flwLiveSec}
                onChange={(e) => setFlwLiveSec(e.target.value)}
                placeholder={settings?.maskedFlutterwaveLiveSecretKey || 'FLWSECK-...'}
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Flutterwave Live Webhook Secret Hash
              </label>
              <input
                type="password"
                value={flwLiveHash}
                onChange={(e) => setFlwLiveHash(e.target.value)}
                placeholder={settings?.maskedFlutterwaveWebhookHash || 'Live webhook verif-hash'}
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
        </div>

        {/* Mobile App Store Links */}
        <div className="rounded-lg bg-[#F6F7F3] border border-[#D8E2DD] p-4 space-y-3">
          <div className="font-bold text-xs text-[#123D32] uppercase tracking-wider">
            Mobile App Store Installation Links (All Outgoing Emails)
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold mb-1">Google Play Store URL (Android)</label>
              <input
                required
                type="url"
                value={googlePlayUrl}
                onChange={(e) => setGooglePlayUrl(e.target.value)}
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Apple App Store URL (iOS)</label>
              <input
                required
                type="url"
                value={appleStoreUrl}
                onChange={(e) => setAppleStoreUrl(e.target.value)}
                className="w-full rounded-md bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <ActionButton type="submit" variant="primary" loadingText="Saving Configuration…">
            Save Unified Payment &amp; Environment Settings
          </ActionButton>
        </div>
      </form>
    </div>
  );
};
