import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  AppStateStatus,
  Modal,
  Platform,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import * as Linking from 'expo-linking';
import { COLORS, FLAT_GLOSS, formatNaira } from '../../theme/colors';
import { usePreferences } from '../../i18n/translations';
import {
  AppIcon,
  MobileSubScreenHeader,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
} from '../../design-system/DesignSystem';
import {
  MobileCheckoutInitiateInput,
  MobileCheckoutUxState,
  PersistedMobilePaymentIntent,
  clearPendingMobilePayment,
  initiateMobileHostedCheckout,
  openMobileHostedProviderSession,
  parseAndValidateMobilePaymentDeepLink,
  verifyMobilePaymentWithBackend,
} from '../../lib/mobilePayments';

export interface MobilePaymentCheckoutScreenProps {
  userId: string;
  initialRequest?: MobileCheckoutInitiateInput | null;
  recoveryIntent?: PersistedMobilePaymentIntent | null;
  recoveryReference?: string | null;
  organisationId?: string | null;
  onBack: () => void;
  onVerifiedSuccess: () => Promise<void> | void;
}

const UX_STATE_TITLE: Record<MobileCheckoutUxState, string> = {
  preparing: 'Preparing payment',
  ready_to_confirm: 'Confirm Hosted Payment',
  config_blocked: 'Checkout Configuration Required',
  opening_checkout: 'Opening secure checkout',
  awaiting_confirmation: 'Awaiting confirmation',
  pending_verification: 'Payment pending verification',
  succeeded: 'Payment successful',
  failed: 'Payment failed',
  cancelled: 'Payment cancelled',
  status_unavailable: 'Payment status unavailable',
};

export const MobilePaymentCheckoutScreen: React.FC<MobilePaymentCheckoutScreenProps> = ({
  userId,
  initialRequest,
  recoveryIntent,
  recoveryReference,
  organisationId,
  onBack,
  onVerifiedSuccess,
}) => {
  const { fs } = usePreferences();
  const [uxState, setUxState] = useState<MobileCheckoutUxState>(
    recoveryIntent || recoveryReference ? 'pending_verification' : 'preparing'
  );
  const [intent, setIntent] = useState<PersistedMobilePaymentIntent | null>(
    recoveryIntent || null
  );
  const [verifiedTx, setVerifiedTx] = useState<any | null>(null);
  const [inAppWebViewOpen, setInAppWebViewOpen] = useState(false);
  const [webViewLoading, setWebViewLoading] = useState(true);
  const [detailMessage, setDetailMessage] = useState<string>(
    recoveryIntent || recoveryReference
      ? 'Verifying transaction status directly with the payment provider…'
      : 'Generating unique payment reference and resolving payment environment…'
  );

  // Single-flight guards preventing duplicate initiation or overlapping verifications
  const launchLockRef = useRef(false);
  const verifyLockRef = useRef(false);
  const browserActiveRef = useRef(false);

  const runServerVerification = useCallback(
    async (refToVerify: string, clientCancelled = false) => {
      if (!refToVerify || verifyLockRef.current) return;
      verifyLockRef.current = true;
      setUxState('pending_verification');
      setDetailMessage('Independently verifying transaction with payment provider…');

      try {
        const outcome = await verifyMobilePaymentWithBackend(refToVerify, {
          organisationId: intent?.organisationId ?? organisationId,
          subscriptionPlanId: intent?.subscriptionPlanId ?? initialRequest?.subscriptionPlanId,
          clientCancelled,
        });

        setVerifiedTx(outcome.transaction);
        setDetailMessage(outcome.message);

        if (outcome.verificationState === 'Succeeded') {
          setUxState('succeeded');
          await Promise.resolve(onVerifiedSuccess()).catch(() => {});
        } else if (outcome.verificationState === 'Failed') {
          setUxState('failed');
        } else if (outcome.verificationState === 'Cancelled') {
          setUxState('cancelled');
        } else if (outcome.verificationState === 'Pending') {
          setUxState('pending_verification');
        } else {
          setUxState('status_unavailable');
        }
      } finally {
        verifyLockRef.current = false;
      }
    },
    [intent, organisationId, initialRequest?.subscriptionPlanId, onVerifiedSuccess]
  );

  // Step 1: Prepare payment or verify recovered transaction on screen mount
  useEffect(() => {
    let cancelled = false;

    if (recoveryReference || recoveryIntent) {
      const ref = recoveryReference || recoveryIntent?.paymentReference || '';
      if (ref) {
        runServerVerification(ref, false);
      }
      return;
    }

    if (!initialRequest) {
      setUxState('config_blocked');
      setDetailMessage('No payment package was selected.');
      return;
    }

    (async () => {
      setUxState('preparing');
      setDetailMessage(
        `Preparing ${initialRequest.provider} hosted checkout session on Oga-Landlord servers…`
      );
      try {
        const created = await initiateMobileHostedCheckout(initialRequest);
        if (!cancelled) {
          setIntent(created);
          setUxState('ready_to_confirm');
          setDetailMessage(
            `Review your ${created.provider} checkout details below before proceeding.`
          );
        }
      } catch (err: any) {
        if (!cancelled) {
          setUxState('config_blocked');
          setDetailMessage(
            err?.message ||
              'Checkout could not be initiated. Please verify payment provider configuration.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Step 2: Listen for secure deep-link callbacks & iOS/Android AppState suspension/restoration
  useEffect(() => {
    const activeRef = intent?.paymentReference || recoveryReference;
    if (!activeRef) return;

    const urlSub = Linking.addEventListener('url', async (ev) => {
      const validated = await parseAndValidateMobilePaymentDeepLink(ev.url, userId);
      if (validated.valid && validated.reference === activeRef) {
        browserActiveRef.current = false;
        await runServerVerification(validated.reference, false);
      }
    });

    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active' && browserActiveRef.current) {
        browserActiveRef.current = false;
        runServerVerification(activeRef, false);
      }
    });

    return () => {
      urlSub.remove();
      appStateSub.remove();
    };
  }, [intent?.paymentReference, recoveryReference, userId, runServerVerification]);

  const isPaystackCallbackUrl = (url: string): boolean => {
    if (!url) return false;
    const lower = url.toLowerCase();
    return (
      lower.startsWith('ogalandlord://') ||
      lower.startsWith('ng.ogalandlord.mobile://') ||
      lower.includes('/payment-callback') ||
      lower.includes('/payments/mobile-return') ||
      lower.includes('standard.paystack.co/close') ||
      lower.includes('paystack.com/close')
    );
  };

  const handleInAppWebViewComplete = useCallback(
    async (clientCancelled: boolean) => {
      if (!intent) return;
      setInAppWebViewOpen(false);
      browserActiveRef.current = false;
      launchLockRef.current = false;
      await runServerVerification(intent.paymentReference, clientCancelled);
    },
    [intent, runServerVerification]
  );

  const handleConfirmAndOpenCheckout = async () => {
    if (!intent || launchLockRef.current) return;
    launchLockRef.current = true;

    // On Android & iOS, keep Paystack checkout 100% IN-APP using WebView (no external browser redirect!)
    if (Platform.OS !== 'web') {
      setUxState('awaiting_confirmation');
      setDetailMessage('Completing secure Paystack payment inside Oga-Landlord…');
      setWebViewLoading(true);
      setInAppWebViewOpen(true);
      return;
    }

    try {
      setUxState('opening_checkout');
      setDetailMessage(
        `Launching official ${intent.provider} secure checkout…`
      );

      browserActiveRef.current = true;
      setUxState('awaiting_confirmation');
      const browserRes = await openMobileHostedProviderSession(intent.authorizationUrl);
      browserActiveRef.current = false;

      if (browserRes.browserOutcome === 'returned' && browserRes.callbackUrl) {
        const validated = await parseAndValidateMobilePaymentDeepLink(
          browserRes.callbackUrl,
          userId
        );
        if (!validated.valid) {
          await runServerVerification(intent.paymentReference, false);
          return;
        }
        await runServerVerification(validated.reference || intent.paymentReference, false);
      } else {
        await runServerVerification(intent.paymentReference, true);
      }
    } catch (err: any) {
      browserActiveRef.current = false;
      setUxState('status_unavailable');
      setDetailMessage(
        err?.message ||
          'Secure checkout session was interrupted. Tap Check Payment Status to verify with the server.'
      );
    } finally {
      launchLockRef.current = false;
    }
  };

  const activeReference =
    intent?.paymentReference || verifiedTx?.paymentReference || recoveryReference || '';
  const activeProvider = intent?.provider || verifiedTx?.provider || initialRequest?.provider || 'Paystack';
  const activeAmount = intent?.amount ?? verifiedTx?.amount ?? initialRequest?.amount ?? 0;
  const activeMode =
    intent?.actualProviderMode || verifiedTx?.actualProviderMode || 'TEST';
  const isTestMode = String(activeMode).toUpperCase() === 'TEST';

  return (
    <View style={{ gap: 14 }}>
      <MobileSubScreenHeader
        title="Secure Hosted Payment"
        subtitle={`${activeProvider} Hosted Checkout · Verified Server-Side`}
        backLabel="Back"
        onBack={onBack}
        rightElement={
          <StatusBadge
            label={activeMode === 'LIVE' ? 'LIVE MODE' : 'TEST MODE'}
            tone={activeMode === 'LIVE' ? 'success' : 'warning'}
          />
        }
      />

      {/* Live State Banner */}
      <View style={styles.stateCard}>
        <View style={styles.rowBetween}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <AppIcon
              name={
                uxState === 'succeeded'
                  ? 'check-circle'
                  : uxState === 'failed' || uxState === 'config_blocked'
                  ? 'alert-circle'
                  : uxState === 'cancelled'
                  ? 'x-circle'
                  : 'shield'
              }
              size={18}
              color={
                uxState === 'succeeded'
                  ? COLORS.emerald
                  : uxState === 'failed' || uxState === 'config_blocked'
                  ? COLORS.error
                  : COLORS.forest
              }
            />
            <Text style={[styles.stateTitle, { fontSize: fs(15.5) }]}>
              {UX_STATE_TITLE[uxState]}
            </Text>
          </View>
          {(uxState === 'preparing' ||
            uxState === 'opening_checkout' ||
            uxState === 'awaiting_confirmation' ||
            uxState === 'pending_verification') && (
            <ActivityIndicator size="small" color={COLORS.emerald} />
          )}
        </View>
        <Text style={{ fontSize: fs(12.5), color: COLORS.slate, lineHeight: 19 }}>
          {detailMessage}
        </Text>
      </View>

      {/* Mandatory Customer Warning BEFORE & DURING TEST Checkout (Sections 5 & 7) */}
      {isTestMode && uxState !== 'config_blocked' && (
        <View style={styles.testWarningBox}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <AppIcon name="alert-triangle" size={18} color="#9A6700" />
            <Text style={[styles.testWarningTitle, { fontSize: fs(13.5) }]}>
              TEST PAYMENT MODE
            </Text>
          </View>
          <Text style={[styles.testWarningBody, { fontSize: fs(12.5) }]}>
            This transaction is for testing only. No real money will be collected.
          </Text>
          {intent?.isFallbackToTest ? (
            <Text style={{ fontSize: fs(11.5), color: '#785000', lineHeight: 17 }}>
              Fallback active: {intent.fallbackReason || 'Live credentials not configured'}. Using genuine {activeProvider} TEST hosted checkout.
            </Text>
          ) : null}
        </View>
      )}

      {/* Order & Transaction Summary */}
      {(intent || verifiedTx || initialRequest) && (
        <View style={styles.summaryCard}>
          <Text style={[styles.sectionLabel, { fontSize: fs(11) }]}>
            TRANSACTION SUMMARY
          </Text>
          <View style={styles.rowBetween}>
            <Text style={styles.metaKey}>Item</Text>
            <Text style={[styles.metaVal, { fontSize: fs(13) }]}>
              {intent?.itemTitle || initialRequest?.itemTitle || verifiedTx?.purpose || 'Platform Purchase'}
            </Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.metaKey}>Provider</Text>
            <Text style={[styles.metaVal, { fontSize: fs(13) }]}>{activeProvider} Hosted</Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.metaKey}>Amount</Text>
            <Text style={[styles.amountVal, { fontSize: fs(16) }]}>
              {formatNaira(activeAmount)}
            </Text>
          </View>
          {activeReference ? (
            <View style={styles.rowBetween}>
              <Text style={styles.metaKey}>Reference</Text>
              <Text style={[styles.monoRef, { fontSize: fs(12) }]}>{activeReference}</Text>
            </View>
          ) : null}
          <View style={styles.rowBetween}>
            <Text style={styles.metaKey}>Actual Environment</Text>
            <Text style={[styles.metaVal, { fontSize: fs(12.5) }]}>{activeMode}</Text>
          </View>
        </View>
      )}

      {/* Action Controls by UX State */}
      {uxState === 'ready_to_confirm' && intent && (
        <View style={{ gap: 10 }}>
          <PrimaryButton
            icon="lock"
            label={`Confirm & Pay via ${intent.provider} (${formatNaira(intent.amount)})`}
            onPress={handleConfirmAndOpenCheckout}
          />
          <SecondaryButton
            label="Cancel Checkout"
            onPress={async () => {
              await clearPendingMobilePayment();
              onBack();
            }}
          />
        </View>
      )}

      {(uxState === 'awaiting_confirmation' ||
        uxState === 'pending_verification' ||
        uxState === 'status_unavailable') &&
        activeReference !== '' && (
          <View style={{ gap: 10 }}>
            <PrimaryButton
              icon="refresh-cw"
              label="Check Payment Status"
              loading={uxState === 'pending_verification'}
              onPress={() => runServerVerification(activeReference, false)}
            />
            <SecondaryButton label="Return to Workspace" onPress={onBack} />
          </View>
        )}

      {(uxState === 'cancelled' || uxState === 'failed') && (
        <View style={{ gap: 10 }}>
          {activeReference ? (
            <PrimaryButton
              icon="refresh-cw"
              label="Re-verify Status with Provider"
              onPress={() => runServerVerification(activeReference, false)}
            />
          ) : null}
          <SecondaryButton label="Back to Plans & Packages" onPress={onBack} />
        </View>
      )}

      {uxState === 'succeeded' && (
        <PrimaryButton
          icon="check"
          label="Done — Return to Workspace"
          onPress={onBack}
        />
      )}

      {uxState === 'config_blocked' && (
        <SecondaryButton label="Back" onPress={onBack} />
      )}

      {/* Full-Screen In-App Paystack Checkout Modal (No External Browser Redirect!) */}
      <Modal
        visible={inAppWebViewOpen && Boolean(intent?.authorizationUrl)}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => handleInAppWebViewComplete(true)}
      >
        <StatusBar barStyle="light-content" backgroundColor={COLORS.forest} />
        <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.forest }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 14,
              paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 34) + 8 : 10,
              paddingBottom: 12,
              backgroundColor: COLORS.forest,
              gap: 10,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: '#FFFFFF', fontSize: fs(15), fontWeight: '800' }} numberOfLines={1}>
                🔒 Paystack Secure Checkout
              </Text>
              <Text style={{ color: COLORS.lightMint, fontSize: fs(11.5), fontWeight: '600' }} numberOfLines={1}>
                {formatNaira(activeAmount)} · {isTestMode ? 'TEST MODE' : 'LIVE MODE'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => handleInAppWebViewComplete(true)}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 8,
                backgroundColor: 'rgba(255,255,255,0.16)',
              }}
              accessibilityLabel="Cancel payment"
            >
              <Text style={{ color: '#FFFFFF', fontSize: fs(12.5), fontWeight: '800' }}>✕ Close</Text>
            </TouchableOpacity>
          </View>

          <View style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
            {webViewLoading ? (
              <View
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  zIndex: 10,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: '#FFFFFF',
                  gap: 10,
                }}
              >
                <ActivityIndicator size="large" color={COLORS.emerald} />
                <Text style={{ fontSize: fs(13), fontWeight: '700', color: COLORS.forest }}>
                  Loading Paystack Checkout…
                </Text>
              </View>
            ) : null}

            {intent?.authorizationUrl ? (
              <WebView
                source={{ uri: intent.authorizationUrl }}
                style={{ flex: 1 }}
                javaScriptEnabled
                domStorageEnabled
                sharedCookiesEnabled
                thirdPartyCookiesEnabled
                onLoadEnd={() => setWebViewLoading(false)}
                onShouldStartLoadWithRequest={(req) => {
                  if (isPaystackCallbackUrl(req.url)) {
                    void handleInAppWebViewComplete(false);
                    return false;
                  }
                  return true;
                }}
                onNavigationStateChange={(navState) => {
                  if (navState?.url && isPaystackCallbackUrl(navState.url)) {
                    void handleInAppWebViewComplete(false);
                  }
                }}
              />
            ) : null}
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  stateCard: {
    padding: 15,
    gap: 8,
    ...FLAT_GLOSS.card,
  },
  stateTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
    flexShrink: 1,
  },
  testWarningBox: {
    padding: 14,
    gap: 6,
    borderRadius: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1.5,
    borderColor: '#F59E0B',
  },
  testWarningTitle: {
    fontWeight: '900',
    color: '#78350F',
    letterSpacing: 0.4,
  },
  testWarningBody: {
    fontWeight: '700',
    color: '#92400E',
    lineHeight: 19,
  },
  summaryCard: {
    padding: 15,
    gap: 10,
    ...FLAT_GLOSS.card,
  },
  sectionLabel: {
    fontWeight: '800',
    color: COLORS.forest,
    letterSpacing: 0.5,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaKey: {
    fontSize: 12.5,
    color: COLORS.slate,
    fontWeight: '600',
  },
  metaVal: {
    color: COLORS.charcoal,
    fontWeight: '800',
    flexShrink: 1,
    textAlign: 'right',
  },
  amountVal: {
    color: COLORS.forest,
    fontWeight: '900',
  },
  monoRef: {
    color: COLORS.deepGreen,
    fontWeight: '800',
  },
});
