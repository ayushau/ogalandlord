import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, FLAT_GLOSS, formatNaira, formatShortDate } from '../../theme/colors';
import { STAFF_ROLE_OPTIONS } from '../../constants/domainCatalogs';
import { mobileApiFetch } from '../../lib/api';
import {
  MobileCheckoutConfig,
  MobileCheckoutInitiateInput,
  MobilePaymentProvider,
  PersistedMobilePaymentIntent,
  fetchMobileCheckoutConfig,
  loadPendingMobilePayment,
} from '../../lib/mobilePayments';
import { usePreferences } from '../../i18n/translations';
import {
  AppIcon,
  EmptyStateCard,
  FormField,
  PickerModalField,
  PrimaryButton,
  SecondaryButton,
  SegmentedTabBar,
  StatusBadge,
} from '../../design-system/DesignSystem';
import { MobilePaymentCheckoutScreen } from './MobilePaymentCheckoutScreen';

/**
 * Shared provider selector + mandatory TEST PAYMENT MODE / configuration alert banner for Mobile.
 */
const MobileGatewaySelectorCard: React.FC<{
  selectedProvider: MobilePaymentProvider;
  onSelectProvider: (p: MobilePaymentProvider) => void;
  checkoutConfig: MobileCheckoutConfig | null;
}> = ({ selectedProvider, onSelectProvider, checkoutConfig }) => {
  const { fs } = usePreferences();
  const activeInfo = checkoutConfig?.providers?.[selectedProvider] || null;
  const isTestMode = activeInfo?.actualProviderMode === 'TEST';
  const isBlocked = activeInfo != null && !activeInfo.canProceed;

  return (
    <View style={styles.card}>
      <Text style={[styles.cardTitle, { fontSize: fs(14) }]}>
        Hosted Payment Provider
      </Text>
      <SegmentedTabBar
        activeKey={selectedProvider}
        onSelect={(k) => onSelectProvider(k as MobilePaymentProvider)}
        items={[
          {
            key: 'Paystack',
            label: checkoutConfig?.providers?.Paystack
              ? `Paystack (${checkoutConfig.providers.Paystack.canProceed ? checkoutConfig.providers.Paystack.actualProviderMode : 'Unconfigured'})`
              : 'Paystack',
          },
          {
            key: 'Flutterwave',
            label: checkoutConfig?.providers?.Flutterwave
              ? `Flutterwave (${checkoutConfig.providers.Flutterwave.canProceed ? checkoutConfig.providers.Flutterwave.actualProviderMode : 'Unconfigured'})`
              : 'Flutterwave',
          },
        ]}
      />

      {isTestMode && (
        <View style={styles.testModeBox}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <AppIcon name="alert-triangle" size={16} color="#92400E" />
            <Text style={{ fontWeight: '900', color: '#78350F', fontSize: fs(12.5) }}>
              TEST PAYMENT MODE
            </Text>
          </View>
          <Text style={{ fontWeight: '700', color: '#92400E', fontSize: fs(12), lineHeight: 18 }}>
            This transaction is for testing only. No real money will be collected.
          </Text>
        </View>
      )}

      {isBlocked && (
        <View style={[styles.msgBox, styles.msgErr]}>
          <Text style={{ fontWeight: '800', color: '#9F2D2D', fontSize: fs(12), lineHeight: 18 }}>
            {activeInfo?.configurationError ||
              `${selectedProvider} credentials are not configured yet.`}
          </Text>
        </View>
      )}
    </View>
  );
};

/**
 * 1. LANDLORD ANNUAL SUBSCRIPTION & TEAM STAFF MANAGEMENT (BR-LLD-011)
 */
export const LandlordSubscriptionAndStaffView: React.FC<{
  organisationId: string | null;
  userId?: string;
  initialRecoveryReference?: string | null;
  onConsumedRecoveryReference?: () => void;
}> = ({
  organisationId,
  userId,
  initialRecoveryReference,
  onConsumedRecoveryReference,
}) => {
  const { fs } = usePreferences();
  const [subTab, setSubTab] = useState<'plan' | 'staff'>('plan');
  const [loading, setLoading] = useState(false);
  const [entitlements, setEntitlements] = useState<any | null>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [staffList, setStaffList] = useState<any[]>([]);
  const [pendingStaffInvites, setPendingStaffInvites] = useState<any[]>([]);
  const [gatewayProvider, setGatewayProvider] = useState<MobilePaymentProvider>('Paystack');
  const [checkoutConfig, setCheckoutConfig] = useState<MobileCheckoutConfig | null>(null);
  const [savedPendingIntent, setSavedPendingIntent] =
    useState<PersistedMobilePaymentIntent | null>(null);
  const [activeCheckoutReq, setActiveCheckoutReq] =
    useState<MobileCheckoutInitiateInput | null>(null);
  const [activeRecoveryRef, setActiveRecoveryRef] = useState<string | null>(
    initialRecoveryReference || null
  );
  const [activatingFreeId, setActivatingFreeId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [resolvedUserId, setResolvedUserId] = useState<string>(userId || '');

  // Invite Staff State
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('PropertyManager');
  const [inviteAllProps, setInviteAllProps] = useState(true);
  const [invitingStaff, setInvitingStaff] = useState(false);

  const loadData = async () => {
    if (!organisationId) return;
    setLoading(true);
    try {
      const [curSub, allPlans, staffRes, payCfg, meRes] = await Promise.all([
        mobileApiFetch<any>('/subscriptions/current', { organisationId }).catch(() => null),
        mobileApiFetch<any[]>('/subscriptions/plans?audience=Landlord').catch(() => []),
        mobileApiFetch<any>(`/organisations/${organisationId}/staff`, { organisationId }).catch(
          () => ({ staff: [], pendingInvitations: [] })
        ),
        fetchMobileCheckoutConfig(),
        userId ? Promise.resolve({ id: userId }) : mobileApiFetch<any>('/auth/me').catch(() => null),
      ]);
      const uid = userId || meRes?.id || '';
      setResolvedUserId(uid);
      setEntitlements(curSub?.resolved || null);
      setPlans(Array.isArray(allPlans) ? allPlans : []);
      setStaffList(Array.isArray(staffRes?.staff) ? staffRes.staff : []);
      setPendingStaffInvites(
        Array.isArray(staffRes?.pendingInvitations) ? staffRes.pendingInvitations : []
      );
      if (payCfg) {
        setCheckoutConfig(payCfg);
        if (payCfg.defaultProvider) setGatewayProvider(payCfg.defaultProvider);
      }
      if (uid) {
        const saved = await loadPendingMobilePayment(uid);
        setSavedPendingIntent(
          saved && saved.purpose === 'LandlordSubscription' ? saved : null
        );
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [organisationId]);

  useEffect(() => {
    if (initialRecoveryReference) {
      setActiveRecoveryRef(initialRecoveryReference);
      onConsumedRecoveryReference?.();
    }
  }, [initialRecoveryReference]);

  const handleCheckoutPlan = async (plan: any) => {
    if (!organisationId) return;
    setFeedback(null);

    if (plan.isFreemium || Number(plan.annualPrice || 0) <= 0) {
      setActivatingFreeId(plan.id);
      try {
        await mobileApiFetch(`/subscriptions/activate-freemium?planId=${plan.id}`, {
          method: 'POST',
          organisationId,
        });
        setFeedback({ ok: true, text: `Activated ${plan.name} package.` });
        await loadData();
      } catch (err: any) {
        setFeedback({ ok: false, text: err.message || 'Could not activate package.' });
      } finally {
        setActivatingFreeId(null);
      }
      return;
    }

    const provInfo = checkoutConfig?.providers?.[gatewayProvider];
    if (provInfo && !provInfo.canProceed) {
      setFeedback({
        ok: false,
        text:
          provInfo.configurationError ||
          `${gatewayProvider} checkout is unavailable until credentials are configured.`,
      });
      return;
    }

    setActiveCheckoutReq({
      userId: resolvedUserId || 'authenticated-user',
      purpose: 'LandlordSubscription',
      amount: Number(plan.annualPrice),
      provider: gatewayProvider,
      itemTitle: `${plan.name} — Annual SaaS Subscription`,
      organisationId,
      subscriptionPlanId: plan.id,
    });
  };

  const handleInviteStaff = async () => {
    if (!organisationId || !inviteName.trim() || !inviteEmail.trim()) return;
    setInvitingStaff(true);
    setFeedback(null);
    try {
      await mobileApiFetch(`/organisations/${organisationId}/staff`, {
        method: 'POST',
        organisationId,
        body: {
          fullName: inviteName.trim(),
          email: inviteEmail.trim().toLowerCase(),
          role: inviteRole,
          canAccessAllProperties: inviteAllProps,
        },
      });
      setInviteName('');
      setInviteEmail('');
      setFeedback({ ok: true, text: 'Staff invitation sent via email!' });
      await loadData();
    } catch (err: any) {
      setFeedback({ ok: false, text: err.message || 'Could not invite team member.' });
    } finally {
      setInvitingStaff(false);
    }
  };

  // Dedicated Full-Screen Hosted Payment Confirmation & Verification Screen (Zero Popups!)
  if (activeCheckoutReq || activeRecoveryRef) {
    return (
      <MobilePaymentCheckoutScreen
        userId={resolvedUserId || 'authenticated-user'}
        initialRequest={activeCheckoutReq}
        recoveryIntent={activeRecoveryRef ? savedPendingIntent : null}
        recoveryReference={activeRecoveryRef}
        organisationId={organisationId}
        onBack={() => {
          setActiveCheckoutReq(null);
          setActiveRecoveryRef(null);
          loadData();
        }}
        onVerifiedSuccess={async () => {
          await loadData();
        }}
      />
    );
  }

  const limits = entitlements?.limits || {};
  const usage = entitlements?.usage || {};
  const selectedProvBlocked =
    checkoutConfig?.providers?.[gatewayProvider] != null &&
    !checkoutConfig.providers[gatewayProvider].canProceed;

  return (
    <View style={{ gap: 14 }}>
      <Text style={[styles.heading, { fontSize: fs(17) }]}>Subscription &amp; Team</Text>

      <SegmentedTabBar
        activeKey={subTab}
        onSelect={(k) => setSubTab(k as 'plan' | 'staff')}
        items={[
          { key: 'plan', label: 'Plans & Quotas' },
          { key: 'staff', label: `Team (${staffList.length})` },
        ]}
      />

      {savedPendingIntent && (
        <View style={styles.recoveryCard}>
          <View style={styles.headerBetween}>
            <Text style={{ fontWeight: '800', color: COLORS.forest, fontSize: fs(13) }}>
              Unfinished Checkout ({savedPendingIntent.paymentReference})
            </Text>
            <StatusBadge label="Recoverable" tone="warning" />
          </View>
          <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
            {savedPendingIntent.itemTitle} via {savedPendingIntent.provider}
          </Text>
          <SecondaryButton
            icon="refresh-cw"
            label="Verify Transaction Status"
            onPress={() => setActiveRecoveryRef(savedPendingIntent.paymentReference)}
          />
        </View>
      )}

      {feedback ? (
        <View style={[styles.msgBox, feedback.ok ? styles.msgOk : styles.msgErr]}>
          <Text
            style={{
              fontWeight: '700',
              fontSize: fs(12.5),
              color: feedback.ok ? COLORS.deepGreen : '#9F2D2D',
            }}
          >
            {feedback.text}
          </Text>
        </View>
      ) : null}

      {loading ? (
        <ActivityIndicator size="large" color={COLORS.emerald} />
      ) : subTab === 'plan' ? (
        <>
          {entitlements ? (
            <View style={styles.heroCard}>
              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroMicro}>ACTIVE PACKAGE</Text>
                  <Text style={[styles.heroPlanTitle, { fontSize: fs(20) }]}>
                    {entitlements.planName || 'Starter'}
                  </Text>
                </View>
                <StatusBadge
                  label={
                    entitlements.expiresAtUtc
                      ? `Expires ${formatShortDate(entitlements.expiresAtUtc)}`
                      : 'Active'
                  }
                  tone="success"
                />
              </View>

              {[
                ['Properties', usage.usedProperties ?? 0, limits.maxProperties ?? 1],
                ['Apartments / Units', usage.usedUnits ?? 0, limits.maxUnits ?? 5],
                ['Staff Accounts', usage.usedStaffAccounts ?? 0, limits.maxStaffAccounts ?? 1],
                [
                  'Marketplace Listings',
                  usage.usedActiveMarketplaceListings ?? 0,
                  limits.activeMarketplaceListingsAllowance ?? 1,
                ],
                [
                  'Monthly AI Allowance',
                  usage.usedAiRequestsThisMonth ?? 0,
                  limits.monthlyAiRequestsAllowance ?? 20,
                ],
              ].map(([lbl, used, max]: any) => {
                const pct = Math.min(
                  100,
                  Math.round((Number(used) / Math.max(1, Number(max))) * 100)
                );
                return (
                  <View key={lbl} style={{ gap: 4 }}>
                    <View style={styles.headerBetween}>
                      <Text style={{ color: COLORS.lightMint, fontSize: fs(12), fontWeight: '700' }}>
                        {lbl}
                      </Text>
                      <Text style={{ color: COLORS.white, fontSize: fs(12), fontWeight: '800' }}>
                        {used} / {max}
                      </Text>
                    </View>
                    <View style={styles.quotaTrack}>
                      <View style={[styles.quotaFill, { width: `${pct}%` }]} />
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          <MobileGatewaySelectorCard
            selectedProvider={gatewayProvider}
            onSelectProvider={setGatewayProvider}
            checkoutConfig={checkoutConfig}
          />

          {plans.map((pl) => {
            const isFree = pl.isFreemium || Number(pl.annualPrice || 0) <= 0;
            return (
              <View key={pl.id} style={styles.card}>
                <View style={styles.headerBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.cardTitle, { fontSize: fs(16) }]}>{pl.name}</Text>
                    <Text style={{ fontSize: fs(12), color: COLORS.slate }}>{pl.description}</Text>
                  </View>
                  <Text style={[styles.priceBig, { fontSize: fs(17) }]}>
                    {isFree ? 'Free' : `${formatNaira(pl.annualPrice)}/yr`}
                  </Text>
                </View>
                <Text style={{ fontSize: fs(12), color: COLORS.charcoal }}>
                  Up to {pl.maxProperties} Properties · {pl.maxUnits} Apartments ·{' '}
                  {pl.maxStaffAccounts} Staff · {pl.monthlyAiRequestsAllowance} AI Queries/mo
                </Text>
                <PrimaryButton
                  label={
                    isFree
                      ? `Activate ${pl.name}`
                      : selectedProvBlocked
                      ? `${gatewayProvider} Unconfigured`
                      : `Subscribe via ${gatewayProvider} (${formatNaira(pl.annualPrice)})`
                  }
                  disabled={!isFree && selectedProvBlocked}
                  loading={activatingFreeId === pl.id}
                  onPress={() => handleCheckoutPlan(pl)}
                />
              </View>
            );
          })}
        </>
      ) : (
        <>
          <View style={styles.card}>
            <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>Invite Staff Member</Text>
            <FormField
              label="Staff Full Name"
              value={inviteName}
              onChangeText={setInviteName}
              placeholder="e.g. Funke Adebayo"
              autoCapitalize="words"
            />
            <FormField
              label="Staff Email Address"
              value={inviteEmail}
              onChangeText={setInviteEmail}
              placeholder="funke@company.ng"
              keyboardType="email-address"
              autoCapitalize="none"
            />
            <PickerModalField
              label="Role & Permissions (6 BRS Roles)"
              value={inviteRole}
              options={STAFF_ROLE_OPTIONS}
              onSelect={setInviteRole}
            />
            <View style={styles.headerBetween}>
              <Text style={{ flex: 1, fontSize: fs(13), fontWeight: '700', color: COLORS.charcoal }}>
                Can access all properties in organisation?
              </Text>
              <Switch
                value={inviteAllProps}
                onValueChange={setInviteAllProps}
                trackColor={{ false: '#CBD5D0', true: COLORS.emerald }}
              />
            </View>
            <PrimaryButton
              label="Send Staff Invitation"
              loading={invitingStaff}
              onPress={handleInviteStaff}
            />
          </View>

          <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>Active Team Members</Text>
          {staffList.map((st) => {
            const roleDesc = STAFF_ROLE_OPTIONS.find((r) => r.value === st.role)?.subtitle;
            return (
              <View key={st.id} style={styles.card}>
                <View style={styles.headerBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.cardTitle, { fontSize: fs(15) }]}>{st.fullName}</Text>
                    <Text style={{ fontSize: fs(12), color: COLORS.slate }}>{st.email}</Text>
                  </View>
                  <StatusBadge label={st.role} tone="info" />
                </View>
                {roleDesc ? (
                  <Text style={{ fontSize: fs(12), color: COLORS.slate }}>{roleDesc}</Text>
                ) : null}
              </View>
            );
          })}

          {pendingStaffInvites.length > 0 ? (
            <>
              <Text style={[styles.cardTitle, { fontSize: fs(15) }]}>Pending Staff Invitations</Text>
              {pendingStaffInvites.map((inv: any) => (
                <View key={inv.id} style={styles.card}>
                  <Text style={{ fontWeight: '800', fontSize: fs(14) }}>
                    {inv.fullName} ({inv.email}) — {inv.role}
                  </Text>
                </View>
              ))}
            </>
          ) : null}
        </>
      )}
    </View>
  );
};

/**
 * 2. TENANT PAY-AS-YOU-GO NON-EXPIRING AI CREDITS WALLET (BR-TNT-011)
 */
export const TenantAiCreditsView: React.FC<{
  userId?: string;
  initialRecoveryReference?: string | null;
  onConsumedRecoveryReference?: () => void;
}> = ({ userId, initialRecoveryReference, onConsumedRecoveryReference }) => {
  const { fs } = usePreferences();
  const [wallet, setWallet] = useState<any | null>(null);
  const [config, setConfig] = useState<any | null>(null);
  const [creditsQty, setCreditsQty] = useState('50');
  const [provider, setProvider] = useState<MobilePaymentProvider>('Paystack');
  const [checkoutConfig, setCheckoutConfig] = useState<MobileCheckoutConfig | null>(null);
  const [savedPendingIntent, setSavedPendingIntent] =
    useState<PersistedMobilePaymentIntent | null>(null);
  const [activeCheckoutReq, setActiveCheckoutReq] =
    useState<MobileCheckoutInitiateInput | null>(null);
  const [activeRecoveryRef, setActiveRecoveryRef] = useState<string | null>(
    initialRecoveryReference || null
  );
  const [resolvedUserId, setResolvedUserId] = useState<string>(userId || '');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const loadWallet = async () => {
    setLoading(true);
    try {
      const [cfg, myW, payCfg, meRes] = await Promise.all([
        mobileApiFetch<any>('/ai-credits/config', { skipAuth: true }).catch(() => null),
        mobileApiFetch<any>('/ai-credits/my-wallet').catch(() => null),
        fetchMobileCheckoutConfig(),
        userId ? Promise.resolve({ id: userId }) : mobileApiFetch<any>('/auth/me').catch(() => null),
      ]);
      const uid = userId || meRes?.id || '';
      setResolvedUserId(uid);
      setConfig(cfg);
      setWallet(myW);
      if (payCfg) {
        setCheckoutConfig(payCfg);
        if (payCfg.defaultProvider) setProvider(payCfg.defaultProvider);
      }
      if (cfg?.minCreditPurchase && Number(creditsQty) < Number(cfg.minCreditPurchase)) {
        setCreditsQty(String(cfg.minCreditPurchase));
      }
      if (uid) {
        const saved = await loadPendingMobilePayment(uid);
        setSavedPendingIntent(saved && saved.purpose === 'TenantAiCredits' ? saved : null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWallet();
  }, []);

  useEffect(() => {
    if (initialRecoveryReference) {
      setActiveRecoveryRef(initialRecoveryReference);
      onConsumedRecoveryReference?.();
    }
  }, [initialRecoveryReference]);

  const unitPrice = Number(wallet?.pricePerCreditNgn ?? config?.pricePerCreditNgn ?? 50);
  const minPurchase = Number(wallet?.minCreditPurchase ?? config?.minCreditPurchase ?? 10);
  const qtyNum = Math.max(minPurchase, Number(creditsQty) || minPurchase);
  const totalNgn = Math.round(qtyNum * unitPrice);

  const handleOpenCreditCheckout = () => {
    setNotice(null);
    const provInfo = checkoutConfig?.providers?.[provider];
    if (provInfo && !provInfo.canProceed) {
      setNotice({
        ok: false,
        text:
          provInfo.configurationError ||
          `${provider} checkout is unavailable until credentials are configured.`,
      });
      return;
    }

    setActiveCheckoutReq({
      userId: resolvedUserId || 'authenticated-user',
      purpose: 'TenantAiCredits',
      amount: totalNgn,
      provider,
      itemTitle: `${qtyNum.toLocaleString()} Pay-As-You-Go AI Credits`,
      creditsQuantity: qtyNum,
    });
  };

  // Dedicated Full-Screen Hosted Payment Confirmation & Verification Screen (Zero Popups!)
  if (activeCheckoutReq || activeRecoveryRef) {
    return (
      <MobilePaymentCheckoutScreen
        userId={resolvedUserId || 'authenticated-user'}
        initialRequest={activeCheckoutReq}
        recoveryIntent={activeRecoveryRef ? savedPendingIntent : null}
        recoveryReference={activeRecoveryRef}
        onBack={() => {
          setActiveCheckoutReq(null);
          setActiveRecoveryRef(null);
          loadWallet();
        }}
        onVerifiedSuccess={async () => {
          await loadWallet();
        }}
      />
    );
  }

  const selectedProvBlocked =
    checkoutConfig?.providers?.[provider] != null &&
    !checkoutConfig.providers[provider].canProceed;

  return (
    <View style={{ gap: 14 }}>
      <Text style={[styles.heading, { fontSize: fs(19) }]}>AI House-Hunting Credits</Text>

      {loading && !wallet ? (
        <ActivityIndicator size="large" color={COLORS.emerald} />
      ) : (
        <>
          <View style={styles.heroCard}>
            <Text style={styles.heroMicro}>REMAINING NON-EXPIRING BALANCE</Text>
            <Text style={[styles.heroPlanTitle, { fontSize: fs(28) }]}>
              {Number(wallet?.balanceCredits ?? 0).toLocaleString()} Credits
            </Text>
            <Text style={{ color: COLORS.lightMint, fontSize: fs(12) }}>
              Purchased: {Number(wallet?.totalCreditsPurchased ?? 0).toLocaleString()} · Used:{' '}
              {Number(wallet?.totalCreditsUsed ?? 0).toLocaleString()} · Credits never expire!
            </Text>
          </View>

          {savedPendingIntent && (
            <View style={styles.recoveryCard}>
              <View style={styles.headerBetween}>
                <Text style={{ fontWeight: '800', color: COLORS.forest, fontSize: fs(13) }}>
                  Unfinished Checkout ({savedPendingIntent.paymentReference})
                </Text>
                <StatusBadge label="Recoverable" tone="warning" />
              </View>
              <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                {savedPendingIntent.itemTitle} via {savedPendingIntent.provider}
              </Text>
              <SecondaryButton
                icon="refresh-cw"
                label="Verify Transaction Status"
                onPress={() => setActiveRecoveryRef(savedPendingIntent.paymentReference)}
              />
            </View>
          )}

          {notice ? (
            <View style={[styles.msgBox, notice.ok ? styles.msgOk : styles.msgErr]}>
              <Text
                style={{
                  fontWeight: '700',
                  fontSize: fs(12.5),
                  color: notice.ok ? COLORS.deepGreen : '#9F2D2D',
                }}
              >
                {notice.text}
              </Text>
            </View>
          ) : null}

          <MobileGatewaySelectorCard
            selectedProvider={provider}
            onSelectProvider={setProvider}
            checkoutConfig={checkoutConfig}
          />

          <View style={styles.card}>
            <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>
              Top Up Pay-As-You-Go Credits ({formatNaira(unitPrice)} / credit)
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {[25, 50, 100, 250].map((q) => (
                <TouchableOpacity
                  key={q}
                  onPress={() => setCreditsQty(String(q))}
                  style={[
                    styles.bundleChip,
                    { flexGrow: 1, minWidth: '46%' },
                    Number(creditsQty) === q && styles.tabPillActive,
                  ]}
                >
                  <Text style={{ fontWeight: '700', color: COLORS.forest, fontSize: fs(13) }}>
                    {q} Credits
                  </Text>
                  <Text style={{ fontSize: fs(11), color: COLORS.slate }}>
                    {formatNaira(q * unitPrice)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <FormField
              label={`Credits to Purchase (Minimum ${minPurchase})`}
              value={creditsQty}
              onChangeText={setCreditsQty}
              keyboardType="numeric"
            />

            <PrimaryButton
              label={
                selectedProvBlocked
                  ? `${provider} Unconfigured`
                  : `Continue to ${provider} Checkout (${formatNaira(totalNgn)})`
              }
              disabled={selectedProvBlocked}
              onPress={handleOpenCreditCheckout}
            />
          </View>

          {/* Purchase History (with explicit TEST vs LIVE badge) */}
          <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>Credit Purchase History</Text>
          {(wallet?.purchases || []).length === 0 ? (
            <EmptyStateCard
              icon="credit-card"
              title="No Credit Purchases Yet"
              message="Your pay-as-you-go AI credit top-ups appear here."
            />
          ) : (
            (wallet?.purchases || []).map((p: any) => (
              <View key={p.id} style={styles.card}>
                <View style={styles.headerBetween}>
                  <Text style={{ fontWeight: '800', fontSize: fs(14.5) }}>
                    +{Number(p.creditsPurchased).toLocaleString()} Credits
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    <StatusBadge
                      label={p.actualProviderMode === 'LIVE' ? 'LIVE' : 'TEST'}
                      tone={p.actualProviderMode === 'LIVE' ? 'success' : 'warning'}
                    />
                    <StatusBadge
                      label={p.status}
                      tone={p.status === 'Verified' ? 'success' : 'warning'}
                    />
                  </View>
                </View>
                <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                  {formatNaira(p.amountPaidNgn)} · {p.paymentReference} ·{' '}
                  {formatShortDate(p.createdAtUtc)}
                </Text>
              </View>
            ))
          )}

          {/* Usage Debit History */}
          <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>AI Credit Usage History</Text>
          {(wallet?.usageLogs || []).length === 0 ? (
            <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
              No AI house-hunting credits used yet.
            </Text>
          ) : (
            (wallet?.usageLogs || []).slice(0, 20).map((u: any) => (
              <View key={u.id} style={styles.card}>
                <View style={styles.headerBetween}>
                  <Text style={{ flex: 1, fontWeight: '700', fontSize: fs(13.5) }} numberOfLines={2}>
                    {u.promptSummary || 'Property Discovery Search'}
                  </Text>
                  <Text style={{ fontWeight: '900', color: COLORS.forest, fontSize: fs(13.5) }}>
                    -{Number(u.creditsUsed || 0).toFixed(2)} cr
                  </Text>
                </View>
                <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>
                  {formatShortDate(u.createdAtUtc)}
                  {u.creditsBalanceAfter != null
                    ? ` · Balance after: ${Number(u.creditsBalanceAfter).toFixed(2)} credits`
                    : ''}
                </Text>
              </View>
            ))
          )}
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  headerBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  heading: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  tabPillActive: {
    backgroundColor: COLORS.lightMint,
    borderColor: COLORS.emerald,
  },
  heroCard: {
    padding: 16,
    gap: 8,
    ...FLAT_GLOSS.darkHero,
  },
  heroMicro: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.lightMint,
    letterSpacing: 0.4,
  },
  heroPlanTitle: {
    color: COLORS.white,
    fontWeight: '900',
  },
  quotaTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  quotaFill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.mintAccent,
  },
  card: {
    padding: 15,
    gap: 9,
    ...FLAT_GLOSS.card,
  },
  recoveryCard: {
    padding: 14,
    gap: 8,
    borderRadius: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1.5,
    borderColor: '#F59E0B',
  },
  testModeBox: {
    padding: 12,
    gap: 4,
    borderRadius: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  cardTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  priceBig: {
    fontWeight: '900',
    color: COLORS.forest,
  },
  bundleChip: {
    minWidth: 105,
    minHeight: 54,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
    ...FLAT_GLOSS.subCard,
  },
  msgBox: {
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
  },
  msgOk: {
    backgroundColor: COLORS.softMint,
    borderColor: COLORS.emerald,
  },
  msgErr: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.error,
  },
});
