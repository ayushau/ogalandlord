import React, { useEffect, useState } from 'react';
import { AlertTriangle, CreditCard, ExternalLink, Lock, ShieldCheck, X } from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import {
  CheckoutInput,
  InitiatedCheckoutSession,
  SupportedPaymentProvider,
  UnifiedCheckoutConfig,
  fetchUnifiedCheckoutConfig,
  initiateHostedPlatformCheckout,
  redirectBrowserToHostedCheckout,
} from '../lib/checkout';
import { formatNaira } from '@shared-ui/tokens';

interface UnifiedPaymentCheckoutBarProps {
  selectedProvider: SupportedPaymentProvider;
  onSelectProvider: (provider: SupportedPaymentProvider) => void;
  onConfigLoaded?: (cfg: UnifiedCheckoutConfig | null) => void;
}

export const UnifiedPaymentCheckoutBar: React.FC<UnifiedPaymentCheckoutBarProps> = ({
  selectedProvider,
  onSelectProvider,
  onConfigLoaded,
}) => {
  const [config, setConfig] = useState<UnifiedCheckoutConfig | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      const cfg = await fetchUnifiedCheckoutConfig();
      if (!mounted) return;
      setConfig(cfg);
      if (cfg?.defaultProvider && (cfg.defaultProvider === 'Paystack' || cfg.defaultProvider === 'Flutterwave')) {
        onSelectProvider(cfg.defaultProvider);
      }
      onConfigLoaded?.(cfg);
      setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const activeInfo =
    config?.providers?.[selectedProvider] ||
    config?.providers?.[selectedProvider.toLowerCase()] ||
    null;

  const isTestMode = activeInfo?.actualProviderMode === 'TEST';
  const isUnavailable = activeInfo ? !activeInfo.canProceed : false;

  return (
    <div className="rounded-lg border border-[#D8E2DD] bg-[#F6F7F3] p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="font-bold text-[#17211D] flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-[#16845B]" />
            <span>Select Hosted Payment Provider</span>
          </div>
          <p className="text-[11px] text-[#65716B]">
            Redirects securely to the official hosted checkout page of your selected payment gateway.
          </p>
        </div>

        <div className="inline-flex flex-wrap gap-1.5 bg-white p-1 rounded-md border border-[#D8E2DD]">
          {(['Paystack', 'Flutterwave'] as SupportedPaymentProvider[]).map((prov) => {
            const pInfo = config?.providers?.[prov];
            const active = selectedProvider === prov;
            return (
              <button
                key={prov}
                type="button"
                onClick={() => onSelectProvider(prov)}
                className={`px-3.5 py-2 rounded text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-[#075B3D] text-white'
                    : 'bg-transparent text-[#17211D] hover:bg-[#F6F7F3]'
                }`}
              >
                <span>{prov}</span>
                {pInfo && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ${
                      !pInfo.canProceed
                        ? active
                          ? 'bg-red-500/30 text-white'
                          : 'bg-red-50 text-[#C94B4B]'
                        : pInfo.actualProviderMode === 'LIVE'
                        ? active
                          ? 'bg-emerald-400/25 text-white'
                          : 'bg-[#E9F6EE] text-[#075B3D]'
                        : active
                        ? 'bg-amber-400/30 text-amber-100'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {pInfo.canProceed ? pInfo.actualProviderMode : 'UNCONFIGURED'}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mandatory Customer Warning whenever ActualProviderMode === TEST (Section 5) */}
      {!loading && isTestMode && (
        <div
          role="alert"
          data-testid="test-payment-mode-warning"
          className="rounded-md bg-amber-50 border border-amber-300 p-3.5 flex items-start gap-3 text-amber-950"
        >
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5 leading-relaxed">
            <div className="font-extrabold uppercase tracking-wide text-amber-950">
              TEST PAYMENT MODE
            </div>
            <p className="font-semibold">
              This transaction is for testing only. No real money will be collected.
            </p>
            {activeInfo?.isFallbackToTest && (
              <p className="text-[11px] text-amber-900/90">
                Application mode is LIVE, but LIVE {selectedProvider} credentials are not configured — automatically falling back to genuine {selectedProvider} TEST hosted checkout.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Safe Configuration Block when credentials are unavailable (Section 5) */}
      {!loading && isUnavailable && (
        <div
          role="alert"
          data-testid="payment-config-blocked-alert"
          className="rounded-md bg-red-50 border border-red-200 p-3.5 flex items-start gap-3 text-[#9F2D2D]"
        >
          <AlertTriangle className="w-5 h-5 text-[#C94B4B] shrink-0 mt-0.5" />
          <div className="space-y-0.5 leading-relaxed">
            <div className="font-extrabold">
              {selectedProvider} Checkout Unavailable — Configuration Required
            </div>
            <p>
              {activeInfo?.configurationError ||
                `Valid ${selectedProvider} credentials are not configured yet. Please select another configured provider or contact the platform administrator.`}
            </p>
          </div>
        </div>
      )}

      {!loading && activeInfo?.actualProviderMode === 'LIVE' && (
        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#075B3D]">
          <ShieldCheck className="w-4 h-4 text-[#16845B] shrink-0" />
          <span>
            Live {selectedProvider} hosted checkout active — verified server-side before entitlement activation.
          </span>
        </div>
      )}
    </div>
  );
};

interface HostedCheckoutConfirmDialogProps {
  open: boolean;
  itemTitle: string;
  input: CheckoutInput | null;
  onClose: () => void;
  onError: (msg: string) => void;
}

export const HostedCheckoutConfirmDialog: React.FC<HostedCheckoutConfirmDialogProps> = ({
  open,
  itemTitle,
  input,
  onClose,
  onError,
}) => {
  const [preparing, setPreparing] = useState(false);
  const [session, setSession] = useState<InitiatedCheckoutSession | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    if (!open || !input) {
      setSession(null);
      setInitError(null);
      setPreparing(false);
      setRedirecting(false);
      return;
    }

    let cancelled = false;
    (async () => {
      setPreparing(true);
      setInitError(null);
      try {
        const created = await initiateHostedPlatformCheckout(input);
        if (!cancelled) {
          setSession(created);
        }
      } catch (err: any) {
        if (!cancelled) {
          const msg = err?.message || 'Unable to prepare hosted checkout session.';
          setInitError(msg);
          onError(msg);
        }
      } finally {
        if (!cancelled) setPreparing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, input]);

  if (!open || !input) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
      <div className="bg-white rounded-lg border border-[#D8E2DD] max-w-md w-full p-6 space-y-4 shadow-xl text-xs">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E2E7E4]">
          <div>
            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#16845B]">
              Hosted Payment Confirmation
            </div>
            <h3 className="text-base font-extrabold text-[#17211D] mt-0.5">{itemTitle}</h3>
          </div>
          <button
            type="button"
            disabled={redirecting}
            onClick={onClose}
            className="p-1.5 rounded hover:bg-[#F6F7F3] cursor-pointer"
          >
            <X className="w-4 h-4 text-[#65716B]" />
          </button>
        </div>

        {preparing && (
          <div className="py-6 text-center space-y-2">
            <div className="h-7 w-7 rounded-full border-2 border-[#075B3D] border-t-transparent animate-spin mx-auto" />
            <div className="font-bold text-[#17211D]">
              Preparing {input.provider || 'Paystack'} hosted checkout session…
            </div>
            <div className="text-[#65716B]">Generating unique reference and verifying environment…</div>
          </div>
        )}

        {!preparing && initError && (
          <div className="space-y-4">
            <div className="rounded-md bg-red-50 border border-red-200 p-3.5 text-[#9F2D2D] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#C94B4B] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-extrabold">Checkout Blocked</div>
                <p>{initError}</p>
              </div>
            </div>
            <div className="flex justify-end">
              <ActionButton variant="outline" size="sm" onClick={onClose}>
                Close
              </ActionButton>
            </div>
          </div>
        )}

        {!preparing && session && (
          <div className="space-y-4">
            <div className="rounded-md bg-[#F6F7F3] border border-[#D8E2DD] p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[#65716B]">Provider</span>
                <span className="font-bold text-[#17211D]">{session.provider} Hosted Checkout</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#65716B]">Amount</span>
                <span className="text-sm font-extrabold text-[#123D32]">
                  {formatNaira(session.amount)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#65716B]">Reference</span>
                <span className="font-mono font-bold text-[#123D32]">{session.paymentReference}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#65716B]">Environment</span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                    session.actualProviderMode === 'LIVE'
                      ? 'bg-[#E9F6EE] text-[#075B3D]'
                      : 'bg-amber-100 text-amber-900 border border-amber-300'
                  }`}
                >
                  {session.actualProviderMode}
                </span>
              </div>
            </div>

            {session.actualProviderMode === 'TEST' && (
              <div
                role="alert"
                className="rounded-md bg-amber-50 border-2 border-amber-400 p-3.5 flex items-start gap-2.5 text-amber-950"
              >
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-extrabold uppercase tracking-wide">TEST PAYMENT MODE</div>
                  <p className="font-semibold">
                    This transaction is for testing only. No real money will be collected.
                  </p>
                  {session.isFallbackToTest && (
                    <p className="text-[11px] text-amber-900">
                      Fallback reason: {session.fallbackReason || 'Live credentials not configured'}.
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-[#65716B]">
              <Lock className="w-3.5 h-3.5 text-[#16845B] shrink-0" />
              <span>
                You will be redirected to {session.provider}&apos;s secure hosted page. Card details are never entered or stored on OgaLandLord.
              </span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <ActionButton
                variant="outline"
                size="sm"
                disabled={redirecting}
                onClick={onClose}
              >
                Cancel
              </ActionButton>
              <ActionButton
                variant="primary"
                size="sm"
                loading={redirecting}
                loadingText="Opening Checkout…"
                onClick={() => {
                  setRedirecting(true);
                  redirectBrowserToHostedCheckout(session.authorizationUrl);
                }}
              >
                Proceed to {session.provider} <ExternalLink className="w-3.5 h-3.5 ml-1 inline" />
              </ActionButton>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
