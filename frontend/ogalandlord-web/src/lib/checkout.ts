import { apiFetch } from './api';

export interface CheckoutInput {
  purpose: 'LandlordSubscription' | 'TenantAiCredits' | 'HouseHuntingFee';
  amount: number;
  provider?: 'Paystack' | 'Flutterwave';
  organisationId?: string | null;
  subscriptionPlanId?: string | null;
  creditsQuantity?: number | null;
}

export interface CheckoutOutcome {
  redirectedToLiveGateway: boolean;
  paymentReference: string;
}

/**
 * Executes subscription / AI credit payment checkout respecting the platform's active Environment Mode.
 * Rent, service charges, caution deposits, and utility bills are NEVER paid on OgaLandLord.
 */
export async function performPlatformCheckout(input: CheckoutInput): Promise<CheckoutOutcome> {
  if (
    input.purpose !== 'LandlordSubscription' &&
    input.purpose !== 'TenantAiCredits' &&
    input.purpose !== 'HouseHuntingFee'
  ) {
    throw new Error(
      'Rent, service charge, and other tenancy payments are not processed on OgaLandLord. Only Landlord subscriptions and Tenant AI credits are permitted on the portal.'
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
    }),
  });

  const session = init?.session || {};
  const reference: string = session.paymentReference || session.reference;

  if (session.isLiveMode && session.authorizationUrl) {
    // Redirect user to real live Paystack / Flutterwave payment page
    window.location.assign(session.authorizationUrl);
    return {
      redirectedToLiveGateway: true,
      paymentReference: reference,
    };
  }

  // Development / Sandbox mode: verify server-side immediately
  const qs = input.subscriptionPlanId
    ? `?subscriptionPlanId=${encodeURIComponent(input.subscriptionPlanId)}`
    : '';
  await apiFetch(`/payments/verify/${encodeURIComponent(reference)}${qs}`, {
    method: 'POST',
  });

  return {
    redirectedToLiveGateway: false,
    paymentReference: reference,
  };
}
