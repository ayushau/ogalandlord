import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { PublicNavbar } from '../components/PublicNavbar';
import { PublicFooter } from '../components/PublicPageShell';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export const PaymentCallbackPage: React.FC = () => {
  const [params] = useSearchParams();
  const { refreshMe } = useAuth();
  const [status, setStatus] = useState<'verifying' | 'success' | 'failed'>('verifying');
  const [message, setMessage] = useState('Verifying your live payment with the payment gateway…');

  const reference =
    params.get('reference') || params.get('trxref') || params.get('tx_ref') || '';
  const purpose = params.get('purpose') || '';
  const subscriptionPlanId = params.get('subscriptionPlanId') || '';

  useEffect(() => {
    if (!reference) {
      setStatus('failed');
      setMessage('No payment reference was found in the callback URL.');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const qs = subscriptionPlanId
          ? `?subscriptionPlanId=${encodeURIComponent(subscriptionPlanId)}`
          : '';
        await apiFetch(`/payments/verify/${encodeURIComponent(reference)}${qs}`, {
          method: 'POST',
        });
        await refreshMe().catch(() => {});
        if (!cancelled) {
          setStatus('success');
          setMessage('Your live payment has been verified and your receipt / entitlement is active.');
        }
      } catch (err: any) {
        if (!cancelled) {
          setStatus('failed');
          setMessage(
            err.message ||
              'Payment could not be verified yet. If your account was debited, your receipt will update automatically upon webhook confirmation.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reference, subscriptionPlanId]);

  const returnHref =
    purpose === 'LandlordSubscription'
      ? '/landlord'
      : purpose === 'TenantAiCredits'
      ? '/house-hunting?tab=credits'
      : purpose === 'HouseHuntingFee'
      ? '/house-hunting'
      : '/tenant';

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F3]">
      <PublicNavbar />
      <main className="flex-1 max-w-lg w-full mx-auto px-4 py-16 flex items-center justify-center">
        <div className="bg-white rounded-3xl border border-[#E2E7E4] p-8 text-center space-y-4 shadow-lg w-full">
          {status === 'verifying' && (
            <>
              <Loader2 className="w-10 h-10 text-[#16845B] animate-spin mx-auto" />
              <h1 className="text-xl font-extrabold text-[#17211D]">Verifying Live Payment</h1>
              <p className="text-xs text-[#65716B]">{message}</p>
            </>
          )}

          {status === 'success' && (
            <>
              <div className="w-12 h-12 rounded-2xl bg-[#E9F6EE] text-[#16845B] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h1 className="text-xl font-extrabold text-[#17211D]">Payment Verified</h1>
              <p className="text-xs text-[#65716B]">{message}</p>
              <div className="text-[11px] font-mono text-[#123D32] bg-[#F6F7F3] rounded-xl py-2 px-3">
                Ref: {reference}
              </div>
              <Link
                to={returnHref}
                className="inline-block w-full py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-bold"
              >
                Continue to Workspace →
              </Link>
            </>
          )}

          {status === 'failed' && (
            <>
              <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#C94B4B] flex items-center justify-center mx-auto">
                <AlertTriangle className="w-7 h-7" />
              </div>
              <h1 className="text-xl font-extrabold text-[#17211D]">Verification Incomplete</h1>
              <p className="text-xs text-[#65716B]">{message}</p>
              <Link
                to={returnHref}
                className="inline-block w-full py-3 rounded-xl bg-[#123D32] text-white text-sm font-bold"
              >
                Return to Workspace
              </Link>
            </>
          )}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
};
