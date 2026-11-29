import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, formatNaira, formatShortDate } from '../../theme/colors';
import { STAFF_ROLE_OPTIONS } from '../../constants/domainCatalogs';
import { mobileApiFetch, performMobilePlatformCheckout } from '../../lib/api';
import { usePreferences } from '../../i18n/translations';
import {
  EmptyStateCard,
  FormField,
  PickerModalField,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
} from '../../design-system/DesignSystem';

/**
 * 1. LANDLORD ANNUAL SUBSCRIPTION & TEAM STAFF MANAGEMENT (BR-LLD-011)
 * Plans: Starter, Growth, Enterprise · 6 Staff Roles · Quota Progress Bars
 */
export const LandlordSubscriptionAndStaffView: React.FC<{
  organisationId: string | null;
}> = ({ organisationId }) => {
  const { fs } = usePreferences();
  const [subTab, setSubTab] = useState<'plan' | 'staff'>('plan');
  const [loading, setLoading] = useState(false);
  const [entitlements, setEntitlements] = useState<any | null>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [staffList, setStaffList] = useState<any[]>([]);
  const [pendingStaffInvites, setPendingStaffInvites] = useState<any[]>([]);
  const [gatewayProvider, setGatewayProvider] = useState<'Paystack' | 'Flutterwave'>('Paystack');
  const [checkingOutId, setCheckingOutId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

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
      const [curSub, allPlans, staffRes] = await Promise.all([
        mobileApiFetch<any>('/subscriptions/current', { organisationId }).catch(() => null),
        mobileApiFetch<any[]>('/subscriptions/plans?audience=Landlord').catch(() => []),
        mobileApiFetch<any>(`/organisations/${organisationId}/staff`, { organisationId }).catch(
          () => ({ staff: [], pendingInvitations: [] })
        ),
      ]);
      setEntitlements(curSub?.resolved || null);
      setPlans(Array.isArray(allPlans) ? allPlans : []);
      setStaffList(Array.isArray(staffRes?.staff) ? staffRes.staff : []);
      setPendingStaffInvites(
        Array.isArray(staffRes?.pendingInvitations) ? staffRes.pendingInvitations : []
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [organisationId]);

  const handleCheckoutPlan = async (plan: any) => {
    if (!organisationId) return;
    setCheckingOutId(plan.id);
    setFeedback(null);
    try {
      if (plan.isFreemium || Number(plan.annualPrice || 0) <= 0) {
        await mobileApiFetch(`/subscriptions/activate-freemium?planId=${plan.id}`, {
          method: 'POST',
          organisationId,
        });
        setFeedback({ ok: true, text: `Activated ${plan.name} package.` });
      } else {
        const res = await performMobilePlatformCheckout({
          purpose: 'LandlordSubscription',
          amount: Number(plan.annualPrice),
          provider: gatewayProvider,
          organisationId,
          subscriptionPlanId: plan.id,
        });
        setFeedback({
          ok: true,
          text: res.redirectedToLiveGateway
            ? `Opened ${gatewayProvider} secure checkout (${res.reference}).`
            : `Annual ${plan.name} subscription verified (${res.reference})!`,
        });
      }
      await loadData();
    } catch (err: any) {
      setFeedback({ ok: false, text: err.message || 'Could not complete plan upgrade.' });
    } finally {
      setCheckingOutId(null);
    }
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

  const limits = entitlements?.limits || {};
  const usage = entitlements?.usage || {};

  return (
    <View style={{ gap: 14 }}>
      <Text style={[styles.heading, { fontSize: fs(17) }]}>💳 Subscription &amp; Team</Text>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity
          onPress={() => setSubTab('plan')}
          style={[styles.tabPill, subTab === 'plan' && styles.tabPillActive]}
        >
          <Text style={styles.tabPillText} numberOfLines={1} adjustsFontSizeToFit>
            📦 Plans &amp; Quotas
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setSubTab('staff')}
          style={[styles.tabPill, subTab === 'staff' && styles.tabPillActive]}
        >
          <Text style={styles.tabPillText} numberOfLines={1} adjustsFontSizeToFit>
            👥 Team ({staffList.length})
          </Text>
        </TouchableOpacity>
      </View>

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
                <View>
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

              {/* 5 Quota Progress Bars */}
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
                const pct = Math.min(100, Math.round((Number(used) / Math.max(1, Number(max))) * 100));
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

          <PickerModalField
            label="Payment Gateway for Annual Subscription"
            value={gatewayProvider}
            options={[
              { value: 'Paystack', label: 'Paystack (Card, Bank Transfer, USSD)' },
              { value: 'Flutterwave', label: 'Flutterwave (Card, Bank Transfer)' },
            ]}
            onSelect={(v) => setGatewayProvider(v as any)}
          />

          {plans.map((pl) => (
            <View key={pl.id} style={styles.card}>
              <View style={styles.headerBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { fontSize: fs(16) }]}>{pl.name}</Text>
                  <Text style={{ fontSize: fs(12), color: COLORS.slate }}>{pl.description}</Text>
                </View>
                <Text style={[styles.priceBig, { fontSize: fs(17) }]}>
                  {Number(pl.annualPrice || 0) <= 0
                    ? 'Free'
                    : `${formatNaira(pl.annualPrice)}/yr`}
                </Text>
              </View>
              <Text style={{ fontSize: fs(12), color: COLORS.charcoal }}>
                ✓ Up to {pl.maxProperties} Properties · {pl.maxUnits} Apartments ·{' '}
                {pl.maxStaffAccounts} Staff · {pl.monthlyAiRequestsAllowance} AI Queries/mo
              </Text>
              <PrimaryButton
                label={
                  Number(pl.annualPrice || 0) <= 0
                    ? `Activate ${pl.name}`
                    : `Subscribe Annually (${formatNaira(pl.annualPrice)})`
                }
                loading={checkingOutId === pl.id}
                onPress={() => handleCheckoutPlan(pl)}
              />
            </View>
          ))}
        </>
      ) : (
        /* TEAM & 6 STAFF ROLES */
        <>
          <View style={styles.card}>
            <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>
              ＋ Invite Staff Member
            </Text>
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
                  <StatusBadge label={st.role} tone="info" icon="👤" />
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
 * CRITICAL CONFIDENTIALITY RULE: Shows ONLY credit price, credits purchased, credits used & remaining balance!
 */
export const TenantAiCreditsView: React.FC = () => {
  const { fs } = usePreferences();
  const [wallet, setWallet] = useState<any | null>(null);
  const [config, setConfig] = useState<any | null>(null);
  const [creditsQty, setCreditsQty] = useState('50');
  const [provider, setProvider] = useState<'Paystack' | 'Flutterwave'>('Paystack');
  const [loading, setLoading] = useState(false);
  const [buying, setBuying] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const loadWallet = async () => {
    setLoading(true);
    try {
      const [cfg, myW] = await Promise.all([
        mobileApiFetch<any>('/ai-credits/config', { skipAuth: true }).catch(() => null),
        mobileApiFetch<any>('/ai-credits/my-wallet').catch(() => null),
      ]);
      setConfig(cfg);
      setWallet(myW);
      if (cfg?.minCreditPurchase && Number(creditsQty) < Number(cfg.minCreditPurchase)) {
        setCreditsQty(String(cfg.minCreditPurchase));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWallet();
  }, []);

  const unitPrice = Number(wallet?.pricePerCreditNgn ?? config?.pricePerCreditNgn ?? 20);
  const minPurchase = Number(wallet?.minCreditPurchase ?? config?.minCreditPurchase ?? 10);
  const qtyNum = Math.max(minPurchase, Number(creditsQty) || minPurchase);
  const totalNgn = Math.round(qtyNum * unitPrice);

  const handleBuyCredits = async () => {
    setBuying(true);
    setNotice(null);
    try {
      const res = await performMobilePlatformCheckout({
        purpose: 'TenantAiCredits',
        amount: totalNgn,
        provider,
        creditsQuantity: qtyNum,
      });
      setNotice({
        ok: true,
        text: res.redirectedToLiveGateway
          ? `Opened ${provider} checkout for ${qtyNum} non-expiring credits.`
          : `Added ${qtyNum} non-expiring AI credits to your wallet!`,
      });
      await loadWallet();
    } catch (err: any) {
      setNotice({ ok: false, text: err.message || 'Could not complete credit purchase.' });
    } finally {
      setBuying(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      <Text style={[styles.heading, { fontSize: fs(19) }]}>🪙 AI House-Hunting Credits</Text>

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

          <View style={styles.card}>
            <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>
              Top Up Pay-As-You-Go Credits ({formatNaira(unitPrice)} / credit)
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {[25, 50, 100, 250].map((q) => (
                <TouchableOpacity
                  key={q}
                  onPress={() => setCreditsQty(String(q))}
                  style={[
                    styles.bundleChip,
                    Number(creditsQty) === q && styles.tabPillActive,
                  ]}
                >
                  <Text style={{ fontWeight: '800', color: COLORS.forest, fontSize: fs(13) }}>
                    {q} Credits
                  </Text>
                  <Text style={{ fontSize: fs(11), color: COLORS.slate }}>
                    {formatNaira(q * unitPrice)}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <FormField
              label={`Credits to Purchase (Minimum ${minPurchase})`}
              value={creditsQty}
              onChangeText={setCreditsQty}
              keyboardType="numeric"
            />

            <PickerModalField
              label="Checkout Gateway"
              value={provider}
              options={[
                { value: 'Paystack', label: 'Paystack' },
                { value: 'Flutterwave', label: 'Flutterwave' },
              ]}
              onSelect={(v) => setProvider(v as any)}
            />

            <PrimaryButton
              label={`Buy ${qtyNum} Credits (${formatNaira(totalNgn)}) →`}
              loading={buying}
              onPress={handleBuyCredits}
            />
          </View>

          {/* Purchase History */}
          <Text style={[styles.cardTitle, { fontSize: fs(15.5) }]}>Credit Purchase History</Text>
          {(wallet?.purchases || []).length === 0 ? (
            <EmptyStateCard
              icon="🧾"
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
                  <StatusBadge
                    label={p.status}
                    tone={p.status === 'Verified' ? 'success' : 'warning'}
                  />
                </View>
                <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                  {formatNaira(p.amountPaidNgn)} · {formatShortDate(p.createdAtUtc)}
                </Text>
              </View>
            ))
          )}

          {/* Usage Debit History (Strictly Confidential: Zero tokens, models, FX, or margins!) */}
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
    gap: 8,
  },
  heading: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  tabPill: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabPillActive: {
    backgroundColor: COLORS.lightMint,
    borderColor: COLORS.emerald,
  },
  tabPillText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.forest,
  },
  heroCard: {
    backgroundColor: COLORS.forest,
    borderRadius: 22,
    padding: 16,
    gap: 8,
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
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  quotaFill: {
    height: 8,
    borderRadius: 999,
    backgroundColor: COLORS.mintAccent,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 15,
    gap: 9,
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
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: COLORS.warmIvory,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  msgBox: {
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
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
