import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { PublicNavbar } from '../components/PublicNavbar';
import { PublicFooter } from '../components/PublicPageShell';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatNaira } from '@shared-ui/tokens';

type CallbackVerificationState =
  | 'verifying'
  | 'Succeeded'
  | 'Pending'
  | 'Cancelled'
  | 'Failed'
  | 'Unavailable';

export const PaymentCallbackPage: React.FC = () => {
  const [params] = useSearchParams();
  const { refreshMe } = useAuth();
  const [state, setState] = useState<CallbackVerificationState>('verifying');
  const [message, setMessage] = useState(
    'Independently verifying your transaction directly with the payment provider…'
  );
  const [tx, setTx] = useState<any | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const refreshMeRef = useRef(refreshMe);
  refreshMeRef.current = refreshMe;
  const autoVerifiedRef = useRef<string | null>(null);

  // Extract ONLY navigation reference — never trust status, amount, or environment from query params!
  const reference =
    params.get('reference') || params.get('trxref') || params.get('tx_ref') || '';
  const purposeParam = params.get('purpose') || '';
  const subscriptionPlanId = params.get('subscriptionPlanId') || '';
  const rawCallbackStatus = (params.get('status') || '').toLowerCase();
  const clientCancelledHint =
    rawCallbackStatus === 'cancelled' || rawCallbackStatus === 'canceled';

  const verifyWithBackend = useCallback(
    async (isManualRetry = false) => {
      if (!reference) {
        setState('Failed');
        setMessage('No transaction reference was found in the callback URL.');
        return;
      }

      if (isManualRetry) setRechecking(true);
      else setState('verifying');

      try {
        const q = new URLSearchParams();
        if (subscriptionPlanId) q.set('subscriptionPlanId', subscriptionPlanId);
        if (clientCancelledHint && !isManualRetry) q.set('clientCancelled', 'true');
        const qs = q.toString() ? `?${q.toString()}` : '';

        const res = await apiFetch<any>(
          `/payments/status/${encodeURIComponent(reference)}${qs}`
        );
        const vState = (res?.verificationState || 'Failed') as CallbackVerificationState;
        const txDto = res?.transaction || res?.payment || null;
        setTx(txDto);
        setState(vState);

        if (vState === 'Succeeded') {
          setMessage(
            txDto?.actualProviderMode === 'TEST'
              ? 'Test payment verified with provider. No real money was collected.'
              : 'Your payment has been independently verified and your entitlement is active.'
          );
          await refreshMeRef.current().catch(() => {});
        } else if (vState === 'Pending') {
          setMessage(
            'Your payment is still awaiting confirmation from the payment provider. Click Re-check Status below once completed.'
          );
        } else if (vState === 'Cancelled') {
          setMessage('Checkout was cancelled before payment completion. No charges were applied.');
        } else if (vState === 'Unavailable') {
          setMessage(
            'Unable to reach the payment provider verification service right now. Your reference is saved — please retry verification shortly.'
          );
        } else {
          setMessage(
            txDto?.failureReason ||
              'Payment could not be verified as successful. No subscription or AI credits were granted.'
          );
        }
      } catch (err: any) {
        setState('Unavailable');
        setMessage(
          err?.message ||
            'Payment status could not be verified right now. If you completed payment, retry verification or await automatic webhook confirmation.'
        );
      } finally {
        setRechecking(false);
      }
    },
    [reference, subscriptionPlanId, clientCancelledHint]
  );

  useEffect(() => {
    const key = `${reference}|${subscriptionPlanId}|${clientCancelledHint}`;
    if (autoVerifiedRef.current === key) return;
    autoVerifiedRef.current = key;
    verifyWithBackend(false);
  }, [reference, subscriptionPlanId, clientCancelledHint, verifyWithBackend]);

  const effectivePurpose = tx?.purpose || purposeParam;
  const returnHref =
    effectivePurpose === 'LandlordSubscription'
      ? '/landlord'
      : effectivePurpose === 'TenantAiCredits'
      ? '/tenant?tab=credits'
      : '/landlord';

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F3]">
      <PublicNavbar />
      <main className="flex-1 max-w-lg w-full mx-auto px-4 py-16 flex items-center justify-center">
        <div className="bg-white rounded-lg border border-[#D8E2DD] p-8 text-center space-y-4 shadow-sm w-full">
          {state === 'verifying' && (
            <>
              <Loader2 className="w-10 h-10 text-[#16845B] animate-spin mx-auto" />
              <h1 className="text-xl font-extrabold text-[#17211D]">Verifying Hosted Payment</h1>
              <p className="text-xs text-[#65716B]">{message}</p>
            </>
          )}

          {state === 'Succeeded' && (
            <>
              <div className="w-12 h-12 rounded-lg bg-[#E9F6EE] text-[#16845B] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h1 className="text-xl font-extrabold text-[#17211D]">Payment Verified</h1>
              <p className="text-xs text-[#65716B]">{message}</p>

              {tx?.actualProviderMode === 'TEST' && (
                <div className="rounded-md bg-amber-50 border border-amber-300 p-3 text-left text-xs text-amber-950">
                  <div className="font-extrabold uppercase">TEST PAYMENT MODE</div>
                  <div>This transaction was processed in TEST mode. No real money was collected.</div>
                </div>
              )}

              <div className="rounded-md bg-[#F6F7F3] border border-[#D8E2DD] p-3 text-xs space-y-1.5 text-left">
                <div className="flex justify-between gap-2">
                  <span className="text-[#65716B]">Reference</span>
                  <span className="font-mono font-bold text-[#123D32]">{reference}</span>
                </div>
                {tx?.provider && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#65716B]">Provider &amp; Mode</span>
                    <span className="font-bold text-[#17211D]">
                      {tx.provider} ({tx.actualProviderMode})
                    </span>
                  </div>
                )}
                {tx?.amount != null && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#65716B]">Verified Amount</span>
                    <span className="font-extrabold text-[#123D32]">{formatNaira(tx.amount)}</span>
                  </div>
                )}
              </div>

              <Link
                to={returnHref}
                className="inline-block w-full py-3 rounded-md bg-[#075B3D] hover:bg-[#123D32] text-white text-sm font-bold"
              >
                Continue to Workspace →
              </Link>
            </>
          )}

          {(state === 'Pending' || state === 'Unavailable') && (
            <>
              <div className="w-12 h-12 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center mx-auto">
                <Clock className="w-7 h-7" />
              </div>
              <h1 className="text-xl font-extrabold text-[#17211D]">
                {state === 'Pending' ? 'Payment Pending Verification' : 'Payment Status Unavailable'}
              </h1>
              <p className="text-xs text-[#65716B]">{message}</p>
              {reference && (
                <div className="text-[11px] font-mono text-[#123D32] bg-[#F6F7F3] rounded-md py-2 px-3 border border-[#D8E2DD]">
                  Ref: {reference}
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  disabled={rechecking}
                  onClick={() => verifyWithBackend(true)}
                  className="flex-1 py-2.5 px-4 rounded-md bg-[#075B3D] hover:bg-[#123D32] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${rechecking ? 'animate-spin' : ''}`} />
                  {rechecking ? 'Checking…' : 'Re-check Status'}
                </button>
                <Link
                  to={returnHref}
                  className="flex-1 py-2.5 px-4 rounded-md border border-[#075B3D] text-[#075B3D] text-xs font-bold inline-flex items-center justify-center"
                >
                  Return to Workspace
                </Link>
              </div>
            </>
          )}

          {(state === 'Cancelled' || state === 'Failed') && (
            <>
              <div className="w-12 h-12 rounded-lg bg-red-50 text-[#C94B4B] border border-red-200 flex items-center justify-center mx-auto">
                {state === 'Cancelled' ? (
                  <AlertTriangle className="w-7 h-7" />
                ) : (
                  <XCircle className="w-7 h-7" />
                )}
              </div>
              <h1 className="text-xl font-extrabold text-[#17211D]">
                {state === 'Cancelled' ? 'Payment Cancelled' : 'Payment Verification Failed'}
              </h1>
              <p className="text-xs text-[#65716B]">{message}</p>
              {reference && (
                <div className="text-[11px] font-mono text-[#123D32] bg-[#F6F7F3] rounded-md py-2 px-3 border border-[#D8E2DD]">
                  Ref: {reference}
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  disabled={rechecking}
                  onClick={() => verifyWithBackend(true)}
                  className="flex-1 py-2.5 px-4 rounded-md border border-[#D8E2DD] text-[#17211D] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${rechecking ? 'animate-spin' : ''}`} />
                  Re-check with Provider
                </button>
                <Link
                  to={returnHref}
                  className="flex-1 py-2.5 px-4 rounded-md bg-[#123D32] text-white text-xs font-bold inline-flex items-center justify-center"
                >
                  Return to Workspace
                </Link>
              </div>
            </>
          )}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
};
