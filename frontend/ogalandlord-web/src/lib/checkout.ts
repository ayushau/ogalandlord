import { apiFetch } from './api';

export type SupportedPaymentProvider = 'Paystack' | 'Flutterwave';
export type SupportedPaymentPurpose = 'LandlordSubscription' | 'TenantAiCredits';

export interface ProviderEnvironmentInfo {
  provider: SupportedPaymentProvider;
  applicationMode: 'TEST' | 'LIVE';
  actualProviderMode: 'TEST' | 'LIVE' | 'UNAVAILABLE';
  canProceed: boolean;
  isFallbackToTest: boolean;
  fallbackReason?: string | null;
  configurationError?: string | null;
  publicKey?: string | null;
  requiresTestModeWarning: boolean;
  testModeWarningTitle?: string | null;
  testModeWarningMessage?: string | null;
}

export interface UnifiedCheckoutConfig {
  applicationMode: 'TEST' | 'LIVE';
  defaultProvider: SupportedPaymentProvider;
  allowTestPaymentEntitlements: boolean;
  supportedPurposes: string[];
  providers: Record<string, ProviderEnvironmentInfo>;
}

export interface CheckoutInput {
  purpose: SupportedPaymentPurpose;
  amount: number;
  provider?: SupportedPaymentProvider;
  organisationId?: string | null;
  subscriptionPlanId?: string | null;
  creditsQuantity?: number | null;
  idempotencyKey?: string;
}

export interface InitiatedCheckoutSession {
  paymentId: string;
  paymentReference: string;
  provider: SupportedPaymentProvider;
  authorizationUrl: string;
  amount: number;
  currency: string;
  applicationMode: 'TEST' | 'LIVE';
  actualProviderMode: 'TEST' | 'LIVE';
  isFallbackToTest: boolean;
  fallbackReason?: string | null;
  requiresTestModeWarning: boolean;
}

export interface CheckoutOutcome {
  redirectedToHostedGateway: boolean;
  redirectedToLiveGateway: boolean;
  paymentReference: string;
  actualProviderMode: 'TEST' | 'LIVE';
}

const PENDING_WEB_CHECKOUT_KEY = 'ogl_web_pending_checkout_v2';

const TRUSTED_CHECKOUT_HOST_SUFFIXES = [
  'paystack.com',
  'paystack.co',
  'flutterwave.com',
  'ravemodal-dev.herokuapp.com',
];

export function isTrustedHostedCheckoutUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return TRUSTED_CHECKOUT_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
  } catch {
    return false;
  }
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function fetchUnifiedCheckoutConfig(): Promise<UnifiedCheckoutConfig | null> {
  try {
    return await apiFetch<UnifiedCheckoutConfig>('/payments/checkout-config');
  } catch {
    return null;
  }
}

/**
 * Initiates a genuine Paystack or Flutterwave hosted checkout session on the backend.
 * Never simulates payment or verifies client-side — always redirects to the provider's hosted URL.
 * Rent, service charges, caution deposits, legal/agency fees, and utility bills are strictly prohibited.
 */
export async function initiateHostedPlatformCheckout(
  input: CheckoutInput
): Promise<InitiatedCheckoutSession> {
  if (input.purpose !== 'LandlordSubscription' && input.purpose !== 'TenantAiCredits') {
    throw new Error(
      'Rent, service charges, caution deposits, legal/agency fees, and utility bills are not processed on OgaLandLord. Only Landlord SaaS subscriptions and Tenant AI credit purchases are permitted.'
    );
  }

  const init = await apiFetch<any>('/payments/checkout', {
    method: 'POST',
    body: JSON.stringify({
      purpose: input.purpose,
      amount: input.amount,
      provider: input.provider || 'Paystack',
      organisationId: input.organisationId || undefined,
      subscriptionPlanId: input.subscriptionPlanId || undefined,
      creditsQuantity: input.creditsQuantity || undefined,
      clientPlatform: 'Web',
      idempotencyKey: input.idempotencyKey || makeIdempotencyKey(),
    }),
  });

  const session = init?.session || {};
  const reference: string = session.paymentReference || session.reference;
  const authorizationUrl: string = session.authorizationUrl || '';

  if (!isTrustedHostedCheckoutUrl(authorizationUrl)) {
    throw new Error(
      'Payment provider did not return a trusted HTTPS Paystack or Flutterwave checkout URL. Please check payment gateway configuration.'
    );
  }

  const actualProviderMode: 'TEST' | 'LIVE' =
    String(session.actualProviderMode || '').toUpperCase() === 'LIVE' ? 'LIVE' : 'TEST';
  const applicationMode: 'TEST' | 'LIVE' =
    String(session.applicationMode || '').toUpperCase() === 'LIVE' ? 'LIVE' : 'TEST';

  const result: InitiatedCheckoutSession = {
    paymentId: init?.paymentId || '',
    paymentReference: reference,
    provider: session.provider === 'Flutterwave' ? 'Flutterwave' : 'Paystack',
    authorizationUrl,
    amount: Number(session.amount ?? input.amount),
    currency: session.currency || 'NGN',
    applicationMode,
    actualProviderMode,
    isFallbackToTest: Boolean(session.isFallbackToTest),
    fallbackReason: session.fallbackReason || null,
    requiresTestModeWarning: actualProviderMode === 'TEST',
  };

  try {
    sessionStorage.setItem(
      PENDING_WEB_CHECKOUT_KEY,
      JSON.stringify({
        paymentReference: result.paymentReference,
        provider: result.provider,
        purpose: input.purpose,
        actualProviderMode: result.actualProviderMode,
        createdAt: Date.now(),
      })
    );
  } catch {
    // Ignore sessionStorage quota issues
  }

  return result;
}

export function redirectBrowserToHostedCheckout(authorizationUrl: string): void {
  if (!isTrustedHostedCheckoutUrl(authorizationUrl)) {
    throw new Error('Cannot redirect to an untrusted or non-HTTPS checkout URL.');
  }
  window.location.assign(authorizationUrl);
}

export async function performPlatformCheckout(input: CheckoutInput): Promise<CheckoutOutcome> {
  const session = await initiateHostedPlatformCheckout(input);
  redirectBrowserToHostedCheckout(session.authorizationUrl);
  return {
    redirectedToHostedGateway: true,
    redirectedToLiveGateway: session.actualProviderMode === 'LIVE',
    paymentReference: session.paymentReference,
    actualProviderMode: session.actualProviderMode,
  };
}
