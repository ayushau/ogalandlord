import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { getSecureItem, removeSecureItem, setSecureItem } from './storage';
import { mobileApiFetch } from './api';

try {
  WebBrowser.maybeCompleteAuthSession();
} catch {
  // Safe no-op outside browser/auth session context
}

export type MobilePaymentProvider = 'Paystack' | 'Flutterwave';
export type MobilePaymentPurpose = 'LandlordSubscription' | 'TenantAiCredits';

export type MobileCheckoutUxState =
  | 'preparing'
  | 'ready_to_confirm'
  | 'config_blocked'
  | 'opening_checkout'
  | 'awaiting_confirmation'
  | 'pending_verification'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'status_unavailable';

export interface MobileProviderEnvInfo {
  provider: MobilePaymentProvider;
  applicationMode: 'TEST' | 'LIVE';
  actualProviderMode: 'TEST' | 'LIVE' | 'UNAVAILABLE';
  canProceed: boolean;
  isFallbackToTest: boolean;
  fallbackReason?: string | null;
  configurationError?: string | null;
  requiresTestModeWarning: boolean;
  testModeWarningTitle?: string | null;
  testModeWarningMessage?: string | null;
}

export interface MobileCheckoutConfig {
  applicationMode: 'TEST' | 'LIVE';
  defaultProvider: MobilePaymentProvider;
  allowTestPaymentEntitlements: boolean;
  providers: Record<string, MobileProviderEnvInfo>;
}

export interface MobileCheckoutInitiateInput {
  userId: string;
  purpose: MobilePaymentPurpose;
  amount: number;
  provider: MobilePaymentProvider;
  itemTitle: string;
  organisationId?: string | null;
  subscriptionPlanId?: string | null;
  creditsQuantity?: number | null;
  idempotencyKey?: string;
}

export interface PersistedMobilePaymentIntent {
  paymentId: string;
  paymentReference: string;
  userId: string;
  purpose: MobilePaymentPurpose;
  provider: MobilePaymentProvider;
  itemTitle: string;
  amount: number;
  currency: string;
  organisationId?: string | null;
  subscriptionPlanId?: string | null;
  applicationMode: 'TEST' | 'LIVE';
  actualProviderMode: 'TEST' | 'LIVE';
  isFallbackToTest: boolean;
  fallbackReason?: string | null;
  authorizationUrl: string;
  createdAtUtc: string;
}

export interface ValidatedMobileDeepLinkReturn {
  valid: boolean;
  reason?: string;
  reference?: string;
  provider?: MobilePaymentProvider;
  purpose?: string;
}

export interface MobileVerificationOutcome {
  verificationState: 'Succeeded' | 'Failed' | 'Cancelled' | 'Pending' | 'Unavailable';
  message: string;
  transaction: any | null;
}

export const PENDING_MOBILE_PAYMENT_KEY = 'ogl_mobile_pending_payment_v2';

const TRUSTED_DEEP_LINK_HOSTS = new Set([
  'payment-callback',
  'app.ogalandlord.ng',
  'api.ogalandlord.ng',
  'localhost',
  '127.0.0.1',
  '10.0.2.2',
]);

const TRUSTED_PROVIDER_CHECKOUT_DOMAINS = [
  'paystack.com',
  'paystack.co',
  'flutterwave.com',
  'ravepay.co',
];

export async function generatePaymentIdempotencyKey(): Promise<string> {
  try {
    return Crypto.randomUUID();
  } catch {
    return `mob-idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function resolveMobileClientPlatform(): 'Android' | 'iOS' | 'Web' {
  if (Platform.OS === 'ios') return 'iOS';
  if (Platform.OS === 'android') return 'Android';
  return 'Web';
}

export function validateGenuineProviderUrl(url: string): boolean {
  if (!url || !url.startsWith('https://')) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return TRUSTED_PROVIDER_CHECKOUT_DOMAINS.some(
      (d) => host === d || host.endsWith(`.${d}`)
    );
  } catch {
    return false;
  }
}

export async function fetchMobileCheckoutConfig(): Promise<MobileCheckoutConfig | null> {
  try {
    return await mobileApiFetch<MobileCheckoutConfig>('/payments/checkout-config');
  } catch {
    return null;
  }
}

export async function savePendingMobilePayment(intent: PersistedMobilePaymentIntent): Promise<void> {
  try {
    await setSecureItem(PENDING_MOBILE_PAYMENT_KEY, JSON.stringify(intent));
  } catch {
    // Ignore secure store errors
  }
}

export async function loadPendingMobilePayment(
  currentUserId?: string | null
): Promise<PersistedMobilePaymentIntent | null> {
  try {
    const raw = await getSecureItem(PENDING_MOBILE_PAYMENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedMobilePaymentIntent;
    if (!parsed?.paymentReference || !parsed?.userId) return null;
    // Prevent cross-user transaction recovery on shared devices
    if (currentUserId && parsed.userId !== currentUserId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function clearPendingMobilePayment(): Promise<void> {
  try {
    await removeSecureItem(PENDING_MOBILE_PAYMENT_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Initiates a genuine Paystack or Flutterwave hosted checkout session on the backend.
 * Persists the transaction intent locally before opening the secure browser so interrupted
 * sessions can always be recovered from the backend.
 */
export async function initiateMobileHostedCheckout(
  input: MobileCheckoutInitiateInput
): Promise<PersistedMobilePaymentIntent> {
  if (input.purpose !== 'LandlordSubscription' && input.purpose !== 'TenantAiCredits') {
    throw new Error(
      'Only Landlord SaaS subscriptions and Tenant Pay-As-You-Go AI credit purchases are permitted on OgaLandLord.'
    );
  }

  const idemKey = input.idempotencyKey || (await generatePaymentIdempotencyKey());
  const clientPlatform = resolveMobileClientPlatform();

  const init = await mobileApiFetch<any>('/payments/checkout', {
    method: 'POST',
    organisationId: input.organisationId,
    body: {
      purpose: input.purpose,
      amount: input.amount,
      provider: input.provider,
      organisationId: input.organisationId || undefined,
      subscriptionPlanId: input.subscriptionPlanId || undefined,
      creditsQuantity: input.creditsQuantity || undefined,
      clientPlatform,
      idempotencyKey: idemKey,
    },
  });

  const session = init?.session || {};
  const reference: string = session.paymentReference || session.reference || '';
  const authorizationUrl: string = session.authorizationUrl || '';

  if (!reference || !validateGenuineProviderUrl(authorizationUrl)) {
    throw new Error(
      'Payment provider did not return a valid HTTPS hosted checkout URL. Please verify gateway configuration.'
    );
  }

  const actualProviderMode: 'TEST' | 'LIVE' =
    String(session.actualProviderMode || '').toUpperCase() === 'LIVE' ? 'LIVE' : 'TEST';
  const applicationMode: 'TEST' | 'LIVE' =
    String(session.applicationMode || '').toUpperCase() === 'LIVE' ? 'LIVE' : 'TEST';

  const persisted: PersistedMobilePaymentIntent = {
    paymentId: String(init?.paymentId || ''),
    paymentReference: reference,
    userId: input.userId,
    purpose: input.purpose,
    provider: session.provider === 'Flutterwave' ? 'Flutterwave' : 'Paystack',
    itemTitle: input.itemTitle,
    amount: Number(session.amount ?? input.amount),
    currency: String(session.currency || 'NGN'),
    organisationId: input.organisationId || null,
    subscriptionPlanId: input.subscriptionPlanId || null,
    applicationMode,
    actualProviderMode,
    isFallbackToTest: Boolean(session.isFallbackToTest),
    fallbackReason: session.fallbackReason || null,
    authorizationUrl,
    createdAtUtc: new Date().toISOString(),
  };

  await savePendingMobilePayment(persisted);
  return persisted;
}

/**
 * Opens the provider's hosted checkout page inside Android Custom Tabs or iOS ASWebAuthenticationSession.
 * Never assumes browser dismissal or return URL means payment succeeded!
 */
export async function openMobileHostedProviderSession(
  authorizationUrl: string
): Promise<{ browserOutcome: 'returned' | 'cancelled_or_dismissed'; callbackUrl?: string }> {
  if (!validateGenuineProviderUrl(authorizationUrl)) {
    throw new Error('Blocked untrusted or non-HTTPS checkout URL.');
  }

  const returnUri = Linking.createURL('payment-callback', { scheme: 'ogalandlord' });

  if (Platform.OS === 'android') {
    await WebBrowser.warmUpAsync().catch(() => {});
  }

  try {
    const res = await WebBrowser.openAuthSessionAsync(authorizationUrl, returnUri, {
      preferEphemeralSession: false,
      showInRecents: true,
      toolbarColor: '#123D32',
      controlsColor: '#FFFFFF',
    });

    if (res.type === 'success' && 'url' in res && res.url) {
      return { browserOutcome: 'returned', callbackUrl: res.url };
    }

    return { browserOutcome: 'cancelled_or_dismissed' };
  } finally {
    if (Platform.OS === 'android') {
      WebBrowser.coolDownAsync().catch(() => {});
    }
  }
}

/**
 * Validates mobile return deep links / App Links / Universal Links:
 * - Enforces expected scheme ("ogalandlord" or "https") and trusted callback host/path.
 * - Extracts ONLY the transaction reference (ignores status, amount, environment, or paid flags!).
 * - Validates authenticated user and original payment intent when present.
 */
export async function parseAndValidateMobilePaymentDeepLink(
  rawUrl: string | null | undefined,
  authenticatedUserId: string | null | undefined
): Promise<ValidatedMobileDeepLinkReturn> {
  if (!rawUrl || !authenticatedUserId) {
    return { valid: false, reason: 'Missing callback URL or unauthenticated session.' };
  }

  let scheme = '';
  let hostname = '';
  let path = '';
  let queryParams: Record<string, any> = {};

  try {
    const parsed = Linking.parse(rawUrl);
    scheme = (parsed.scheme || '').toLowerCase();
    hostname = (parsed.hostname || '').toLowerCase();
    path = (parsed.path || '').toLowerCase();
    queryParams = parsed.queryParams || {};
  } catch {
    return { valid: false, reason: 'Malformed callback URL.' };
  }

  const isCustomScheme = scheme === 'ogalandlord';
  const isHttpsLink =
    scheme === 'https' || (__DEV__ && scheme === 'http');

  if (!isCustomScheme && !isHttpsLink) {
    return { valid: false, reason: `Untrusted callback URL scheme '${scheme}'.` };
  }

  const combinedRoute = `${hostname}/${path}`.replace(/\/+/g, '/');
  const isPaymentRoute =
    hostname === 'payment-callback' ||
    combinedRoute.includes('payment-callback') ||
    combinedRoute.includes('payments/mobile-return');

  if (!isPaymentRoute) {
    return { valid: false, reason: 'URL is not a payment callback route.' };
  }

  if (isHttpsLink && hostname && !TRUSTED_DEEP_LINK_HOSTS.has(hostname)) {
    return { valid: false, reason: `Untrusted callback domain '${hostname}'.` };
  }

  const refCandidate = String(
    queryParams.reference || queryParams.trxref || queryParams.tx_ref || ''
  ).trim();

  if (!refCandidate || !/^[A-Za-z0-9_-]{6,80}$/.test(refCandidate)) {
    return { valid: false, reason: 'Invalid or missing payment reference in return link.' };
  }

  // Validate against saved payment intent if one exists on device
  const savedIntent = await loadPendingMobilePayment(authenticatedUserId);
  if (savedIntent && savedIntent.paymentReference !== refCandidate) {
    return {
      valid: false,
      reason: 'Callback payment reference does not match your active payment intent.',
    };
  }

  const rawProv = String(queryParams.provider || savedIntent?.provider || 'Paystack');
  const normProv: MobilePaymentProvider =
    rawProv.toLowerCase() === 'flutterwave' ? 'Flutterwave' : 'Paystack';

  // Intentionally discard any status, amount, paid, or environment params from deep link!
  return {
    valid: true,
    reference: refCandidate,
    provider: normProv,
    purpose: String(queryParams.purpose || savedIntent?.purpose || ''),
  };
}

/**
 * Queries the backend's server-side verification endpoint.
 * Entitlements are ONLY refreshed when backend returns verificationState === 'Succeeded'.
 */
export async function verifyMobilePaymentWithBackend(
  reference: string,
  options: {
    organisationId?: string | null;
    subscriptionPlanId?: string | null;
    clientCancelled?: boolean;
  } = {}
): Promise<MobileVerificationOutcome> {
  try {
    const q: string[] = [];
    if (options.subscriptionPlanId) {
      q.push(`subscriptionPlanId=${encodeURIComponent(options.subscriptionPlanId)}`);
    }
    if (options.clientCancelled) {
      q.push('clientCancelled=true');
    }
    const qs = q.length > 0 ? `?${q.join('&')}` : '';

    const data = await mobileApiFetch<any>(
      `/payments/status/${encodeURIComponent(reference)}${qs}`,
      { organisationId: options.organisationId }
    );

    const state = (data?.verificationState || 'Unavailable') as MobileVerificationOutcome['verificationState'];
    const tx = data?.transaction || data?.payment || null;

    if (state === 'Succeeded' || state === 'Failed' || state === 'Cancelled') {
      await clearPendingMobilePayment();
    }

    const defaultMsg =
      state === 'Succeeded'
        ? tx?.actualProviderMode === 'TEST'
          ? 'Test payment verified with provider. No real money was collected.'
          : 'Payment verified with provider and entitlement activated.'
        : state === 'Pending'
        ? 'Payment is awaiting provider confirmation. Tap Check Status Again shortly.'
        : state === 'Cancelled'
        ? 'Payment was cancelled before completion. No subscription or credits were granted.'
        : state === 'Failed'
        ? tx?.failureReason || 'Payment failed verification at the payment provider.'
        : 'Payment status is temporarily unavailable. Your reference is saved so you can retry.';

    return {
      verificationState: state,
      message: defaultMsg,
      transaction: tx,
    };
  } catch (err: any) {
    return {
      verificationState: 'Unavailable',
      message:
        err?.message ||
        'Unable to verify payment status right now. Your transaction reference is saved — retry when connected.',
      transaction: null,
    };
  }
}
