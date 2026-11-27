import React, { useEffect, useState } from 'react';
import {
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

  const [envMode, setEnvMode] = useState<'Development' | 'Live'>('Development');
  const [provider, setProvider] = useState<'Paystack' | 'Flutterwave'>('Paystack');
  const [callbackUrl, setCallbackUrl] = useState('http://127.0.0.1:5173/payment-callback');
  const [pskPub, setPskPub] = useState('');
  const [pskSec, setPskSec] = useState('');
  const [flwPub, setFlwPub] = useState('');
  const [flwSec, setFlwSec] = useState('');
  const [flwHash, setFlwHash] = useState('');

  const loadSettings = async () => {
    setLoading(true);
    try {
      const s = await adminFetch<any>('/admin/runtime-settings');
      setSettings(s);
      const m = s?.isLiveMode ? 'Live' : 'Development';
      setEnvMode(m);
      setProvider(s?.activePaymentProvider === 'Flutterwave' ? 'Flutterwave' : 'Paystack');
      setCallbackUrl(s?.paymentCallbackUrl || 'http://127.0.0.1:5173/payment-callback');
      setPskPub(s?.paystackLivePublicKey || '');
      setPskSec('');
      setFlwPub(s?.flutterwaveLivePublicKey || '');
      setFlwSec('');
      setFlwHash('');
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
        ? 'Platform is now in LIVE mode. All demo logins/features are disabled and live payment gateway processing is active.'
        : 'Platform switched to DEVELOPMENT mode. Demo logins and sandbox payment simulator are active.'
    );
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = await adminFetch<any>('/admin/runtime-settings', {
      method: 'PUT',
      body: JSON.stringify({
        environmentMode: envMode,
        activePaymentProvider: provider,
        paystackLivePublicKey: pskPub,
        paystackLiveSecretKey: pskSec || null,
        flutterwaveLivePublicKey: flwPub,
        flutterwaveLiveSecretKey: flwSec || null,
        flutterwaveLiveWebhookHash: flwHash || null,
        paymentCallbackUrl: callbackUrl,
      }),
    });
    setSettings(updated);
    setPskSec('');
    setFlwSec('');
    setFlwHash('');
    onModeChanged(envMode);
    onBanner(`Saved environment & live payment configuration (Mode: ${envMode}).`);
  };

  const isLive = envMode === 'Live';

  if (loading && !settings) {
    return (
      <div className="bg-white rounded-2xl border border-[#E2E7E4] p-8 text-xs text-[#65716B]">
        Loading platform environment &amp; payment settings…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Prominent Environment Mode Banner & Instant Switcher */}
      <div
        className={`rounded-3xl p-6 sm:p-7 border flex flex-wrap items-center justify-between gap-6 ${
          isLive
            ? 'bg-[#123D32] text-white border-[#16845B]'
            : 'bg-amber-50 text-amber-950 border-amber-300'
        }`}
      >
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider bg-black/15">
            {isLive ? (
              <>
                <ShieldCheck className="w-4 h-4 text-[#34D399]" /> LIVE PRODUCTION MODE ACTIVE
              </>
            ) : (
              <>
                <Zap className="w-4 h-4 text-amber-700" /> DEVELOPMENT / SANDBOX MODE ACTIVE
              </>
            )}
          </div>
          <h2 className="text-xl font-extrabold">
            {isLive
              ? 'Live Operations & Real Payment Gateway Enforced'
              : 'Development Sandbox & Demo Personas Enabled'}
          </h2>
          <p className={`text-xs leading-relaxed ${isLive ? 'text-emerald-100/85' : 'text-amber-900'}`}>
            {isLive
              ? 'All seeded demo logins, ?demo= shortcuts, Try Demo links, and simulated payment approvals are strictly disabled across Web, Admin, and Mobile APIs. All platform subscription checkouts execute against the live payment gateway (rent and service charges are never paid on the portal).'
              : 'Demo persona quick-logins, Landing Page demo previews, and instant sandbox payment verification are enabled for testing. Switch to Live before serving real production users.'}
          </p>
        </div>

        <div className="flex items-center gap-2 bg-white/15 p-1.5 rounded-2xl border border-black/10">
          <ActionButton
            variant={!isLive ? 'forest' : 'outline'}
            size="sm"
            loadingText="Switching…"
            onClick={() => handleQuickSwitch('Development')}
          >
            Development (Sandbox)
          </ActionButton>
          <ActionButton
            variant={isLive ? 'primary' : 'outline'}
            size="sm"
            loadingText="Switching…"
            onClick={() => handleQuickSwitch('Live')}
          >
            <Power className="w-3.5 h-3.5 mr-1 inline" /> Switch to Live Mode
          </ActionButton>
        </div>
      </div>

      {/* What Changes Between Dev and Live Matrix */}
      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        {[
          {
            title: 'Demo Persona Accounts',
            dev: 'Quick-login buttons & demo accounts (+2..+5) enabled',
            live: 'Blocked at API (HTTP 403) & hidden on Sign In page',
          },
          {
            title: 'Demo Links & Prefills',
            dev: 'Try Demo links & ?demo= URL prefills enabled',
            live: 'All demo CTAs hidden; zero pre-populated credentials',
          },
          {
            title: 'Payment Checkout',
            dev: 'Instant local sandbox simulator checkout',
            live: `Live ${provider} HTTPS hosted checkout redirect`,
          },
          {
            title: 'Transaction Verification',
            dev: 'Sandbox pass-through for rapid testing',
            live: `Strict live ${provider} API & HMAC webhook verification`,
          },
        ].map((item) => (
          <div
            key={item.title}
            className="bg-white rounded-2xl border border-[#E2E7E4] p-4 space-y-2"
          >
            <div className="font-bold text-[#17211D] flex items-center justify-between">
              <span>{item.title}</span>
              <CheckCircle2 className="w-4 h-4 text-[#16845B]" />
            </div>
            <div
              className={`rounded-xl p-2.5 font-semibold ${
                isLive
                  ? 'bg-[#EAF6EE] text-[#123D32] border border-[#D9F2E4]'
                  : 'bg-amber-50 text-amber-900 border border-amber-200'
              }`}
            >
              {isLive ? item.live : item.dev}
            </div>
          </div>
        ))}
      </div>

      {/* Live Payment Gateway Configuration Form */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-5 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E7E4]">
          <div>
            <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#16845B]" /> Live Payment Gateway Credentials
            </h3>
            <p className="text-[#65716B] mt-0.5">
              Used automatically whenever the platform is in <strong>Live</strong> mode exclusively
              for <strong>Platform Subscriptions</strong> (Landlord Annual Subscriptions and Tenant
              House-Hunting Passes). Rent and service charges are never paid on the portal.
            </p>
          </div>
          {isLive &&
            ((provider === 'Paystack' && !settings?.hasPaystackLiveSecretKey) ||
              (provider === 'Flutterwave' && !settings?.hasFlutterwaveLiveSecretKey)) && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 border border-red-200 text-[#C94B4B] font-bold">
                <AlertTriangle className="w-3.5 h-3.5" /> Add your Live {provider} Secret Key to
                process live checkouts
              </span>
            )}
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label className="block font-semibold mb-1">Environment Mode</label>
            <select
              value={envMode}
              onChange={(e) => setEnvMode(e.target.value as 'Development' | 'Live')}
              className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-bold"
            >
              <option value="Development">Development (Sandbox &amp; Demo Mode)</option>
              <option value="Live">Live (Production &amp; Live Payments)</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Primary Live Payment Gateway</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as 'Paystack' | 'Flutterwave')}
              className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-semibold"
            >
              <option value="Paystack">Paystack (Live NGN Checkout)</option>
              <option value="Flutterwave">Flutterwave (Live NGN Checkout)</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Live Payment Callback URL</label>
            <input
              required
              value={callbackUrl}
              onChange={(e) => setCallbackUrl(e.target.value)}
              placeholder="https://app.ogalandlord.ng/payment-callback"
              className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-5 pt-2">
          {/* Paystack Live Keys */}
          <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-xs text-[#123D32] uppercase tracking-wider">
                Paystack Live Credentials
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  settings?.hasPaystackLiveSecretKey
                    ? 'bg-[#E9F6EE] text-[#16845B]'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {settings?.hasPaystackLiveSecretKey
                  ? `Secret Saved (${settings.maskedPaystackLiveSecretKey})`
                  : 'Secret Not Set'}
              </span>
            </div>
            <div>
              <label className="block font-semibold mb-1">Paystack Live Public Key</label>
              <input
                value={pskPub}
                onChange={(e) => setPskPub(e.target.value)}
                placeholder="pk_live_..."
                className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Paystack Live Secret Key (Leave blank to keep existing)
              </label>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-[#65716B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={pskSec}
                  onChange={(e) => setPskSec(e.target.value)}
                  placeholder={
                    settings?.maskedPaystackLiveSecretKey || 'sk_live_...'
                  }
                  className="w-full rounded-xl bg-white border border-[#D8DFDC] pl-9 pr-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          {/* Flutterwave Live Keys */}
          <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-xs text-[#123D32] uppercase tracking-wider">
                Flutterwave Live Credentials
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  settings?.hasFlutterwaveLiveSecretKey
                    ? 'bg-[#E9F6EE] text-[#16845B]'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {settings?.hasFlutterwaveLiveSecretKey
                  ? `Secret Saved (${settings.maskedFlutterwaveLiveSecretKey})`
                  : 'Secret Not Set'}
              </span>
            </div>
            <div>
              <label className="block font-semibold mb-1">Flutterwave Live Public Key</label>
              <input
                value={flwPub}
                onChange={(e) => setFlwPub(e.target.value)}
                placeholder="FLWPUBK-..."
                className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Flutterwave Live Secret Key (Leave blank to keep existing)
              </label>
              <input
                type="password"
                value={flwSec}
                onChange={(e) => setFlwSec(e.target.value)}
                placeholder={settings?.maskedFlutterwaveLiveSecretKey || 'FLWSECK-...'}
                className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Flutterwave Webhook Secret Hash (Optional)
              </label>
              <input
                type="password"
                value={flwHash}
                onChange={(e) => setFlwHash(e.target.value)}
                placeholder={settings?.maskedFlutterwaveWebhookHash || 'Webhook verif-hash'}
                className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <ActionButton type="submit" variant="primary" loadingText="Saving Configuration…">
            Save Environment &amp; Live Payment Settings
          </ActionButton>
        </div>
      </form>
    </div>
  );
};
