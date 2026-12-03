import React, { useEffect, useRef, useState } from 'react';
import {
  Platform,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, FLAT_GLOSS, formatNaira, useResponsiveLayout } from '../theme/colors';
import {
  ACTIVE_ORG_ID_KEY,
  MobileUserSummary,
  loadCachedRead,
  mobileApiFetch,
  setSessionContext,
} from '../lib/api';
import { setSecureItem } from '../lib/storage';
import { UnreadNotificationsModal } from '../components/CommonUI';
import { usePreferences } from '../i18n/translations';
import { parseLandlordVoiceIntent } from '../voice/voiceService';
import {
  ActionTileCard,
  AppIcon,
  LanguageAndAccessibilityModal,
  MobileSubScreenHeader,
  OfflineOrErrorBanner,
  OgaHouseLogo,
  ReadAloudButton,
  StatusBadge,
  VoiceAssistantModal,
  VoiceMicBanner,
} from '../design-system/DesignSystem';
import { EstateHeroCard } from '../design-system/EstateHeroBackground';
import { LandlordPropertiesView } from '../features/landlord/LandlordPropertiesView';
import { LandlordTenantsAndVaultView } from '../features/landlord/LandlordTenantsAndVaultView';
import {
  LandlordActivityTrailView,
  LandlordAnnouncementsView,
  LandlordMaintenanceView,
  LandlordPaymentsView,
} from '../features/landlord/LandlordOpsAndPaymentsViews';
import { LandlordAnalyticsView } from '../features/landlord/LandlordAnalyticsView';
import { MessagingAndCommunityView } from '../features/shared/MessagingAndCommunityView';
import * as Linking from 'expo-linking';
import { LandlordSubscriptionAndStaffView } from '../features/shared/SubscriptionsAndCreditsViews';
import { parseAndValidateMobilePaymentDeepLink } from '../lib/mobilePayments';
import { LandlordAiWorkspaceView } from '../features/shared/AiAndDiscoveryViews';
import {
  LandlordReceivablesMobileView,
  MobileLandlordReceivablesData,
  PaidPaymentsHistoryMobileView,
} from '../features/shared/BillsAndReceivablesViews';

type LandlordMainTab = 'home' | 'properties' | 'tenants' | 'payments';
type LandlordMoreScreen =
  | null
  | 'analytics'
  | 'receivables'
  | 'payments_received'
  | 'ai'
  | 'messages'
  | 'maintenance'
  | 'announcements'
  | 'activity'
  | 'subscription';

export const LandlordMobileShell: React.FC<{
  user: MobileUserSummary;
  initialOrgId: string | null;
  onLogout: () => void;
}> = ({ user, initialOrgId, onLogout }) => {
  const { fs, t } = usePreferences();
  const { isUltraNarrow, contentMaxWidth } = useResponsiveLayout();
  const [mainTab, setMainTab] = useState<LandlordMainTab>('home');
  const [moreScreen, setMoreScreen] = useState<LandlordMoreScreen>(null);
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);
  const [orgModalOpen, setOrgModalOpen] = useState(false);
  const [langModalOpen, setLangModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [notifModalOpen, setNotifModalOpen] = useState(false);

  const [activeOrgId, setActiveOrgId] = useState<string | null>(
    initialOrgId || user.organisations?.[0]?.organisationId || null
  );
  const [refreshing, setRefreshing] = useState(false);
  const [netNotice, setNetNotice] = useState<{ text: string; isCached: boolean } | null>(null);

  // Authorised Organisation Scoped Data
  const [dashboard, setDashboard] = useState<any | null>(null);
  const [properties, setProperties] = useState<any[]>([]);
  const [tenancies, setTenancies] = useState<any[]>([]);
  const [tenantsData, setTenantsData] = useState<any>({ tenants: [], pendingInvitations: [] });
  const [maintenance, setMaintenance] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [receivablesSummary, setReceivablesSummary] =
    useState<MobileLandlordReceivablesData | null>(null);

  // Cross-Screen Signals
  const [addPropSignal, setAddPropSignal] = useState(0);
  const [deepLinkPaymentRef, setDeepLinkPaymentRef] = useState<string | null>(null);

  useEffect(() => {
    const handleIncomingPaymentUrl = async (url: string | null) => {
      if (!url) return;
      const validated = await parseAndValidateMobilePaymentDeepLink(url, user.id);
      if (validated.valid && validated.reference) {
        setDeepLinkPaymentRef(validated.reference);
        setMoreScreen('subscription');
      }
    };

    Linking.getInitialURL()
      .then(handleIncomingPaymentUrl)
      .catch(() => {});
    const sub = Linking.addEventListener('url', (ev) => {
      handleIncomingPaymentUrl(ev.url);
    });
    return () => {
      sub.remove();
    };
  }, [user.id]);
  const [rentOutSignal, setRentOutSignal] = useState<{
    propertyId: string;
    unitId: string;
    stamp: number;
  } | null>(null);
  const [paymentsFilter, setPaymentsFilter] = useState<
    'receivables' | 'all' | 'arrears' | 'receipts' | 'expenses'
  >('receivables');
  const [targetConvId, setTargetConvId] = useState<string | null>(null);
  const [aiPromptSignal, setAiPromptSignal] = useState<{ text: string; stamp: number } | null>(null);

  const loadPortfolio = async (orgId = activeOrgId) => {
    if (!orgId) return;
    setSessionContext(undefined, orgId);
    try {
      const [dash, props, tncs, tnts, mnt, notifs, recRes] = await Promise.all([
        mobileApiFetch<any>('/landlord/dashboard', {
          organisationId: orgId,
          cacheKey: `ll_dash_${orgId}`,
        }),
        mobileApiFetch<any[]>('/properties', {
          organisationId: orgId,
          cacheKey: `ll_props_${orgId}`,
        }),
        mobileApiFetch<any[]>('/tenancies', {
          organisationId: orgId,
          cacheKey: `ll_tncs_${orgId}`,
        }),
        mobileApiFetch<any>('/tenants', { organisationId: orgId }).catch(() => ({
          tenants: [],
          pendingInvitations: [],
        })),
        mobileApiFetch<any[]>('/maintenance', { organisationId: orgId }).catch(() => []),
        mobileApiFetch<any[]>('/notifications?includeRead=false', {
          organisationId: orgId,
        }).catch(() => []),
        mobileApiFetch<MobileLandlordReceivablesData>('/landlord/receivables', {
          organisationId: orgId,
        }).catch(() => null),
      ]);

      setDashboard(dash);
      setReceivablesSummary(recRes);
      setProperties(Array.isArray(props) ? props : []);
      setTenancies(Array.isArray(tncs) ? tncs : []);
      setTenantsData(tnts || { tenants: [], pendingInvitations: [] });
      setMaintenance(Array.isArray(mnt) ? mnt : []);
      setNotifications(Array.isArray(notifs) ? notifs.filter((n) => !n.isRead) : []);
      setNetNotice(null);
    } catch (err: any) {
      const [cDash, cProps, cTncs] = await Promise.all([
        loadCachedRead<any>(`ll_dash_${orgId}`),
        loadCachedRead<any[]>(`ll_props_${orgId}`),
        loadCachedRead<any[]>(`ll_tncs_${orgId}`),
      ]);
      if (cDash) setDashboard(cDash);
      if (cProps) setProperties(cProps);
      if (cTncs) setTenancies(cTncs);
      setNetNotice({
        text: cDash
          ? 'Showing your last saved portfolio summary while your connection recovers.'
          : err.message || 'Unable to load portfolio right now.',
        isCached: Boolean(cDash),
      });
    }
  };

  useEffect(() => {
    if (activeOrgId) {
      setSessionContext(undefined as any, activeOrgId);
      loadPortfolio(activeOrgId);
    }
  }, [activeOrgId]);

  const handleSelectOrganisation = async (orgId: string) => {
    setActiveOrgId(orgId);
    setSessionContext(undefined, orgId);
    await setSecureItem(ACTIVE_ORG_ID_KEY, orgId);
    setOrgModalOpen(false);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadPortfolio(activeOrgId);
    setRefreshing(false);
  };

  const refreshNotificationsOnly = async () => {
    const list = await mobileApiFetch<any[]>('/notifications?includeRead=false', {
      organisationId: activeOrgId,
    }).catch(() => []);
    setNotifications(Array.isArray(list) ? list.filter((n) => !n.isRead) : []);
  };

  const handleOpenNotification = async (n: any) => {
    try {
      await mobileApiFetch(`/notifications/${n.id}/read`, {
        method: 'POST',
        organisationId: activeOrgId,
      });
      await refreshNotificationsOnly();
      setNotifModalOpen(false);
      const ev = String(n.eventType || '').toLowerCase();
      const route = String(n.actionRoute || '').toLowerCase();
      if (
        route.includes('receivables') ||
        ev.includes('servicecharge') ||
        ev.includes('receivable') ||
        ev.includes('bill')
      ) {
        setMoreScreen('receivables');
      } else if (ev.includes('message') || ev.includes('chat')) {
        setMoreScreen('messages');
      } else if (ev.includes('maintenance')) {
        setMoreScreen('maintenance');
      }
    } catch {}
  };

  const handleMarkAllNotifsRead = async () => {
    await mobileApiFetch('/notifications/read-all', {
      method: 'POST',
      organisationId: activeOrgId,
    }).catch(() => {});
    setNotifications([]);
    setNotifModalOpen(false);
  };

  const [directChatRequest, setDirectChatRequest] = useState<{
    tenancyId: string;
    title?: string;
    stamp: number;
  } | null>(null);

  const handleOpenDirectChatForTenancy = async (tenancyId: string) => {
    const matched = tenancies.find((t) => t.id === tenancyId);
    const title = matched
      ? `${matched.tenantName || 'Tenant'}${matched.propertyName ? ` (${matched.propertyName})` : ''}`
      : 'Tenant Chat';
    setTargetConvId(null);
    setDirectChatRequest({ tenancyId, title, stamp: Date.now() });
    setMoreScreen('messages');
  };

  const handleVoiceUtterance = (utterance: string) => {
    const action = parseLandlordVoiceIntent(utterance);
    if (action.kind === 'navigate') {
      setMoreScreen(null);
      if (action.target === 'arrears') {
        setPaymentsFilter('arrears');
        setMainTab('payments');
      } else if (action.target === 'vacant') {
        setMainTab('properties');
      } else if (action.target === 'maintenance') {
        setMoreScreen('maintenance');
      } else if (action.target === 'rent_out') {
        setMainTab('tenants');
        setRentOutSignal({ propertyId: '', unitId: '', stamp: Date.now() });
      } else if (action.target === 'announcements') {
        setMoreScreen('announcements');
      }
    } else {
      setMoreScreen('ai');
      setAiPromptSignal({ text: action.prompt, stamp: Date.now() });
    }
  };

  const scrollRef = useRef<ScrollView | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [mainTab, moreScreen]);

  const activeOrg =
    user.organisations?.find((o) => o.organisationId === activeOrgId) ||
    user.organisations?.[0];

  const friendlyRole = (raw?: string) => {
    if (!raw) return 'Landlord';
    if (raw === 'OrganisationOwner') return 'Owner';
    if (raw === 'OrganisationAdministrator') return 'Admin';
    if (raw === 'PropertyManager') return 'Manager';
    return raw.replace(/([A-Z])/g, ' $1').trim();
  };

  // Derived Vacant Enabled Apartments count for BR-LLD-001
  const vacantEnabledCount = properties.reduce((acc, p) => {
    const units = Array.isArray(p.units) ? p.units : [];
    return acc + units.filter((u: any) => u.isEnabled !== false && !u.derivedOccupied).length;
  }, 0);

  const rentRoll = Number(dashboard?.contractedAnnualRentRoll ?? 0);
  const collected = Number(dashboard?.rentCollected ?? 0);
  const arrears = Number(dashboard?.outstandingArrears ?? 0);
  const collectionPct = rentRoll > 0 ? Math.min(100, Math.round((collected / rentRoll) * 100)) : 0;

  const containerCenterStyle = contentMaxWidth
    ? ({ width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' } as const)
    : undefined;

  if (moreScreen === 'messages' && !notifModalOpen && !voiceModalOpen && !moreDrawerOpen) {
    return (
      <MessagingAndCommunityView
        role="landlord"
        currentUserId={user.id}
        currentUserName={`${user.firstName} ${user.lastName}`}
        organisationId={activeOrgId}
        properties={properties}
        initialConversationId={targetConvId}
        directChatRequest={directChatRequest}
        onUnreadCleared={refreshNotificationsOnly}
        onCloseToDashboard={() => {
          setTargetConvId(null);
          setDirectChatRequest(null);
          setMoreScreen(null);
          setMainTab('home');
        }}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeRoot}>
      {/* A. Executive Gloss Forest-Green Application Header */}
      <View style={styles.topHeader}>
        <View style={[styles.topHeaderInner, containerCenterStyle]}>
          <TouchableOpacity
            accessible
            accessibilityRole="button"
            accessibilityLabel={`Current organisation: ${activeOrg?.organisationName || 'Portfolio'}. Tap to switch organisation.`}
            onPress={() => setOrgModalOpen(true)}
            activeOpacity={0.85}
            style={styles.orgSwitcherBtn}
          >
            <OgaHouseLogo size={30} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Text
                  style={[styles.orgNameText, { fontSize: fs(13), flexShrink: 1 }]}
                  numberOfLines={2}
                >
                  {activeOrg?.organisationName || 'My Portfolio'}
                </Text>
                <AppIcon name="chevron-down" size={14} color={COLORS.lightMint} />
              </View>
              <Text style={[styles.orgRoleText, { fontSize: fs(11) }]} numberOfLines={1}>
                {user.firstName} {user.lastName || ''} · {friendlyRole(activeOrg?.role)}
              </Text>
            </View>
          </TouchableOpacity>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <TouchableOpacity
              accessible
              accessibilityRole="button"
              accessibilityLabel="Voice Assistant"
              onPress={() => setVoiceModalOpen(true)}
              style={styles.headerIconBtn}
            >
              <AppIcon name="mic" size={16} color={COLORS.lightMint} />
            </TouchableOpacity>

            <TouchableOpacity
              accessible
              accessibilityRole="button"
              accessibilityLabel={`Unread notifications: ${notifications.length}`}
              onPress={() => setNotifModalOpen(true)}
              style={styles.headerIconBtn}
            >
              <AppIcon name="bell" size={16} color={COLORS.lightMint} />
              {notifications.length > 0 ? (
                <View style={styles.unreadBadge}>
                  <Text style={styles.unreadBadgeText}>
                    {notifications.length > 99 ? '99+' : notifications.length}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 28 }}
        keyboardShouldPersistTaps="always"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={COLORS.emerald}
          />
        }
      >
        {/* Full-Screen Subviews (Replaces Modal Popups on Mobile) */}
        {notifModalOpen ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <UnreadNotificationsModal
              visible
              notifications={notifications}
              onClose={() => setNotifModalOpen(false)}
              onSelectNotification={handleOpenNotification}
              onMarkAllRead={handleMarkAllNotifsRead}
            />
          </View>
        ) : voiceModalOpen ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <VoiceAssistantModal
              visible
              roleLabel="Landlord"
              suggestedPrompts={[
                'How much bills have my tenants paid in the last 6 months?',
                'Analyse my repairs and total repair costs.',
                'Who has not paid rent?',
                'Show me my vacant apartments.',
                'Which agreements expire in the next 60 days?',
              ]}
              onClose={() => setVoiceModalOpen(false)}
              onSubmitUtterance={handleVoiceUtterance}
            />
          </View>
        ) : langModalOpen ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <LanguageAndAccessibilityModal
              visible
              onClose={() => setLangModalOpen(false)}
            />
          </View>
        ) : orgModalOpen ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <MobileSubScreenHeader
              title="Switch Organisation Portfolio"
              subtitle="Select the active landlord or estate portfolio to manage"
              onBack={() => setOrgModalOpen(false)}
            />
            <View style={{ gap: 8 }}>
              {(user.organisations || []).map((org) => {
                const selected = org.organisationId === activeOrgId;
                return (
                  <TouchableOpacity
                    key={org.organisationId}
                    onPress={() => handleSelectOrganisation(org.organisationId)}
                    style={[
                      styles.drawerItem,
                      selected && { borderColor: COLORS.emerald, backgroundColor: COLORS.softMint },
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: fs(14), fontWeight: '700', color: COLORS.charcoal }}>
                        {org.organisationName}
                      </Text>
                      <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                        Role: {friendlyRole(org.role)}
                      </Text>
                    </View>
                    {selected ? <StatusBadge label="Active" tone="success" /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : moreDrawerOpen ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <MobileSubScreenHeader
              title="More Landlord Tools"
              subtitle="Analytics, receivables, AI assistant, maintenance, notices & settings"
              onBack={() => setMoreDrawerOpen(false)}
            />
            <View style={{ gap: 8 }}>
              {[
                ['bar-chart-2', 'Portfolio Analytics', 'Charts & KPIs by period — bills, repairs, rent & occupancy', () => setMoreScreen('analytics')],
                ['credit-card', 'Upcoming Receivables', 'Per-tenant service bills, overdue & receipt confirmation', () => setMoreScreen('receivables')],
                ['check-circle', 'Payments Received', 'View all confirmed tenant payments & filter by date range', () => setMoreScreen('payments_received')],
                ['cpu', 'Landlord AI Assistant', 'Portfolio insights, charts & peer benchmarks', () => setMoreScreen('ai')],
                ['message-square', 'Messages & Community Rooms', 'Direct tenant chat & estate rooms', () => setMoreScreen('messages')],
                ['tool', 'Maintenance Triage', 'Assign contractors & resolve repair tickets', () => setMoreScreen('maintenance')],
                ['bell', 'Estate Announcements', 'Send generator, water & security notices', () => setMoreScreen('announcements')],
                ['clock', 'Activity Trail', 'Plain-English history of portfolio actions', () => setMoreScreen('activity')],
                ['award', 'Annual Subscription & Team', 'Starter / Growth / Enterprise & 6 staff roles', () => setMoreScreen('subscription')],
                ['globe', 'Language & Text Reading Size', 'English, Pidgin, Yorùbá, Igbo, Hausa', () => setLangModalOpen(true)],
              ].map(([icon, title, sub, handler]: any) => (
                <TouchableOpacity
                  key={title}
                  onPress={() => {
                    setMoreDrawerOpen(false);
                    handler();
                  }}
                  style={styles.drawerItem}
                >
                  <View style={styles.drawerIconBox}>
                    <AppIcon name={icon} size={17} color={COLORS.deepGreen} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: fs(13.5), fontWeight: '700', color: COLORS.charcoal }}>
                      {title}
                    </Text>
                    <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>{sub}</Text>
                  </View>
                  <AppIcon name="chevron-right" size={16} color={COLORS.slate} />
                </TouchableOpacity>
              ))}

              <TouchableOpacity
                onPress={() => {
                  setMoreDrawerOpen(false);
                  onLogout();
                }}
                style={[styles.drawerItem, { backgroundColor: COLORS.errorBg, borderColor: '#EBC2C2' }]}
              >
                <View style={[styles.drawerIconBox, { backgroundColor: '#FCE6E6', borderColor: '#EBC2C2' }]}>
                  <AppIcon name="log-out" size={16} color={COLORS.error} />
                </View>
                <Text style={{ flex: 1, fontSize: fs(13.5), fontWeight: '700', color: COLORS.error }}>
                  Sign Out Safely
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : moreScreen ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <TouchableOpacity
              onPress={() => setMoreScreen(null)}
              style={styles.backToMainBtn}
            >
              <AppIcon name="arrow-left" size={14} color={COLORS.deepGreen} />
              <Text style={{ fontWeight: '700', color: COLORS.deepGreen, fontSize: fs(12.5) }}>
                Back to {mainTab.charAt(0).toUpperCase() + mainTab.slice(1)}
              </Text>
            </TouchableOpacity>

            {moreScreen === 'analytics' ? (
              <LandlordAnalyticsView
                organisationId={activeOrgId}
                onOpenReceivables={() => setMoreScreen('receivables')}
                onOpenMaintenance={() => setMoreScreen('maintenance')}
                onAskAi={(q) => {
                  setAiPromptSignal({ text: q, stamp: Date.now() });
                  setMoreScreen('ai');
                }}
              />
            ) : moreScreen === 'receivables' ? (
              <LandlordReceivablesMobileView
                organisationId={activeOrgId}
                onOpenChatWithTenant={handleOpenDirectChatForTenancy}
              />
            ) : moreScreen === 'payments_received' ? (
              <PaidPaymentsHistoryMobileView
                mode="landlord"
                organisationId={activeOrgId}
              />
            ) : moreScreen === 'ai' ? (
              <LandlordAiWorkspaceView
                organisationId={activeOrgId}
                initialPrompt={aiPromptSignal}
              />
            ) : moreScreen === 'messages' ? (
              <MessagingAndCommunityView
                role="landlord"
                currentUserId={user.id}
                currentUserName={`${user.firstName} ${user.lastName}`}
                organisationId={activeOrgId}
                properties={properties}
                initialConversationId={targetConvId}
                directChatRequest={directChatRequest}
                onUnreadCleared={refreshNotificationsOnly}
                onCloseToDashboard={() => {
                  setTargetConvId(null);
                  setDirectChatRequest(null);
                  setMoreScreen(null);
                  setMainTab('home');
                }}
              />
            ) : moreScreen === 'maintenance' ? (
              <LandlordMaintenanceView
                organisationId={activeOrgId}
                tickets={maintenance}
                tenancies={tenancies}
                onRefresh={() => loadPortfolio(activeOrgId)}
              />
            ) : moreScreen === 'announcements' ? (
              <LandlordAnnouncementsView
                organisationId={activeOrgId}
                properties={properties}
              />
            ) : moreScreen === 'activity' ? (
              <LandlordActivityTrailView organisationId={activeOrgId} />
            ) : (
              <LandlordSubscriptionAndStaffView
                organisationId={activeOrgId}
                userId={user.id}
                initialRecoveryReference={deepLinkPaymentRef}
                onConsumedRecoveryReference={() => setDeepLinkPaymentRef(null)}
              />
            )}
          </View>
        ) : mainTab === 'home' ? (
          /* STEP 1 APPROVED LANDLORD HOME DASHBOARD (BR-LLD-001) */
          <View>
            {/* Prominent Hero Financials Section */}
            <View style={styles.heroWrap}>
              <EstateHeroCard style={[styles.heroCard, containerCenterStyle]}>
                <View style={styles.headerBetween}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.heroLabel}>
                      CONTRACTED ANNUAL RENT ROLL
                    </Text>
                    <Text style={[styles.heroAmount, { fontSize: fs(21) }]}>
                      {formatNaira(rentRoll)}
                    </Text>
                  </View>
                  <ReadAloudButton
                    lightOnDark
                    speechText={`Contracted annual rent roll is ${formatNaira(rentRoll)}. Recorded rent collections are ${formatNaira(collected)}. Outstanding arrears are ${formatNaira(arrears)}. You have ${vacantEnabledCount} vacant apartments and ${dashboard?.openMaintenanceCount ?? 0} open maintenance tickets.`}
                  />
                </View>

                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${collectionPct}%` }]} />
                </View>

                <View style={{ flexDirection: isUltraNarrow ? 'column' : 'row', gap: 8 }}>
                  <View style={styles.heroSubBox}>
                    <Text style={{ color: COLORS.lightMint, fontSize: fs(10.5), fontWeight: '600' }}>
                      Recorded Paid
                    </Text>
                    <Text style={{ color: COLORS.mintAccent, fontWeight: '800', fontSize: fs(14.5) }}>
                      {formatNaira(collected)}
                    </Text>
                  </View>
                  <View style={styles.heroSubBox}>
                    <Text style={{ color: '#FDE68A', fontSize: fs(10.5), fontWeight: '600' }}>
                      Unpaid Arrears
                    </Text>
                    <Text style={{ color: '#FCD34D', fontWeight: '800', fontSize: fs(14.5) }}>
                      {formatNaira(arrears)}
                    </Text>
                  </View>
                </View>
              </EstateHeroCard>
            </View>

            <View style={[styles.bodyPad, containerCenterStyle]}>
              {netNotice ? (
                <OfflineOrErrorBanner
                  message={netNotice.text}
                  isCachedFallback={netNotice.isCached}
                  onRetry={handleRefresh}
                />
              ) : null}

              {/* Prominent Voice Assistant Strip */}
              <VoiceMicBanner
                title={t('voiceCta')}
                subtitle={t('voiceSubLandlord')}
                onPress={() => setVoiceModalOpen(true)}
              />

              {/* Portfolio KPI Grid (2-col on standard mobile/tablet, 1-col on ultra-narrow 320px) */}
              <View style={styles.kpiGrid}>
                <View style={[styles.kpiCard, isUltraNarrow && { width: '100%' }]}>
                  <Text style={styles.kpiMicro}>PORTFOLIO SIZE</Text>
                  <Text style={[styles.kpiValue, { fontSize: fs(15) }]}>
                    {dashboard?.totalProperties ?? properties.length} Props ·{' '}
                    {dashboard?.totalUnits ?? 0} Flats
                  </Text>
                  <StatusBadge
                    label={`${dashboard?.occupiedUnits ?? 0} Occ · ${vacantEnabledCount} Vac`}
                    tone="success"
                    icon="home"
                  />
                </View>

                <View style={[styles.kpiCard, isUltraNarrow && { width: '100%' }]}>
                  <Text style={styles.kpiMicro}>OCCUPANCY RATE</Text>
                  <Text style={[styles.kpiValue, { fontSize: fs(17), color: COLORS.deepGreen }]}>
                    {Number(dashboard?.occupancyRatePercent ?? 0)}%
                  </Text>
                  <StatusBadge
                    label={`${vacantEnabledCount} Vacant`}
                    tone={vacantEnabledCount > 0 ? 'warning' : 'success'}
                    icon="key"
                  />
                </View>

                <TouchableOpacity
                  onPress={() => setMainTab('tenants')}
                  activeOpacity={0.86}
                  style={[styles.kpiCard, isUltraNarrow && { width: '100%' }]}
                >
                  <Text style={styles.kpiMicro}>EXPIRING IN 60 DAYS</Text>
                  <Text style={[styles.kpiValue, { fontSize: fs(15.5) }]}>
                    {dashboard?.expiringTenanciesCount ?? 0} Leases
                  </Text>
                  <StatusBadge
                    label={
                      (dashboard?.expiringTenanciesCount ?? 0) > 0
                        ? 'Due Soon'
                        : 'None Expiring'
                    }
                    tone={(dashboard?.expiringTenanciesCount ?? 0) > 0 ? 'warning' : 'neutral'}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setMoreScreen('maintenance')}
                  activeOpacity={0.86}
                  style={[styles.kpiCard, isUltraNarrow && { width: '100%' }]}
                >
                  <Text style={styles.kpiMicro}>OPEN MAINTENANCE</Text>
                  <Text style={[styles.kpiValue, { fontSize: fs(15.5) }]}>
                    {dashboard?.openMaintenanceCount ?? 0} Tickets
                  </Text>
                  <StatusBadge
                    label={
                      (dashboard?.openMaintenanceCount ?? 0) > 0 ? 'Needs Action' : 'All Clear'
                    }
                    tone={(dashboard?.openMaintenanceCount ?? 0) > 0 ? 'info' : 'success'}
                  />
                </TouchableOpacity>
              </View>

              {/* 6 Large Visual Quick-Action Tiles (BR-LLD-001) */}
              <Text style={[styles.sectionTitle, { fontSize: fs(16) }]}>
                {t('quickActions')}
              </Text>
              <View style={styles.tilesGrid}>
                <ActionTileCard
                  fullWidth
                  icon="bar-chart-2"
                  title="Portfolio Analytics"
                  subtitle="Charts & cards by period — tenant bills (separate from rent), repairs, costs & occupancy"
                  badgeText="Period Filter"
                  iconBg={COLORS.softMint}
                  onPress={() => setMoreScreen('analytics')}
                />
                <ActionTileCard
                  fullWidth
                  icon="credit-card"
                  title="Upcoming Receivables"
                  subtitle={`${
                    receivablesSummary?.overdueCount ?? 0
                  } overdue · ${
                    receivablesSummary?.pendingConfirmationCount ?? 0
                  } receipt(s) to confirm · ${formatNaira(
                    receivablesSummary?.totalReceivableNext10DaysOrOverdue ?? 0
                  )}`}
                  badgeText={
                    (receivablesSummary?.pendingConfirmationCount ?? 0) > 0
                      ? 'Review Receipts'
                      : (receivablesSummary?.overdueCount ?? 0) > 0
                      ? 'Overdue'
                      : 'Per Tenant'
                  }
                  iconBg={
                    (receivablesSummary?.overdueCount ?? 0) > 0
                      ? COLORS.errorBg
                      : COLORS.softMint
                  }
                  onPress={() => setMoreScreen('receivables')}
                />
                <ActionTileCard
                  icon="🔑"
                  title={t('rentOutApt')}
                  subtitle="Allocate vacant flat & upload agreement"
                  iconBg={COLORS.softMint}
                  onPress={() => {
                    setMainTab('tenants');
                    setRentOutSignal({ propertyId: '', unitId: '', stamp: Date.now() });
                  }}
                />
                <ActionTileCard
                  icon="🏗️"
                  title={t('addProperty')}
                  subtitle="Register across 36 States & 774 LGAs"
                  iconBg="#EEF4F1"
                  onPress={() => {
                    setMainTab('properties');
                    setAddPropSignal((n) => n + 1);
                  }}
                />
                <ActionTileCard
                  icon="👥"
                  title={t('viewTenants')}
                  subtitle="Active leases, renewals & vault"
                  iconBg={COLORS.softMint}
                  onPress={() => setMainTab('tenants')}
                />
                <ActionTileCard
                  icon="📒"
                  title={t('viewArrears')}
                  subtitle={`${formatNaira(arrears)} unpaid balance`}
                  iconBg={COLORS.warningBg}
                  onPress={() => {
                    setPaymentsFilter('arrears');
                    setMainTab('payments');
                  }}
                />
                <ActionTileCard
                  icon="🔧"
                  title={t('viewMaintenance')}
                  subtitle={`${dashboard?.openMaintenanceCount ?? 0} open repair tickets`}
                  iconBg={COLORS.infoBg}
                  onPress={() => setMoreScreen('maintenance')}
                />
                <ActionTileCard
                  icon="📢"
                  title={t('sendAnnouncement')}
                  subtitle="Generator, water or security notice"
                  iconBg="#EEF4F1"
                  onPress={() => setMoreScreen('announcements')}
                />
              </View>
            </View>
          </View>
        ) : mainTab === 'properties' ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <LandlordPropertiesView
              organisationId={activeOrgId}
              properties={properties}
              onRefreshPortfolio={() => loadPortfolio(activeOrgId)}
              openAddPropertySignal={addPropSignal}
              onStartRentOutForUnit={(propId, unit) => {
                setMainTab('tenants');
                setRentOutSignal({
                  propertyId: propId,
                  unitId: unit.id,
                  stamp: Date.now(),
                });
              }}
            />
          </View>
        ) : mainTab === 'tenants' ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <LandlordTenantsAndVaultView
              organisationId={activeOrgId}
              properties={properties}
              tenancies={tenancies}
              tenantsData={tenantsData}
              onRefreshPortfolio={() => loadPortfolio(activeOrgId)}
              onOpenDirectChatForTenancy={handleOpenDirectChatForTenancy}
              preselectedRentOut={rentOutSignal}
            />
          </View>
        ) : (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <LandlordPaymentsView
              organisationId={activeOrgId}
              properties={properties}
              tenancies={tenancies}
              initialFilter={paymentsFilter}
              onOpenChatWithTenant={handleOpenDirectChatForTenancy}
            />
          </View>
        )}
      </ScrollView>

      {/* MANDATORY LANDLORD 5-TAB BOTTOM NAVIGATION (Home · Properties · Tenants · Payments · More) */}
      <View style={styles.bottomBar}>
        {[
          { key: 'home', icon: 'home', label: t('navHome') },
          { key: 'properties', icon: 'layers', label: t('navProperties') },
          { key: 'tenants', icon: 'users', label: t('navTenants') },
          { key: 'payments', icon: 'credit-card', label: t('navPayments') },
        ].map((item) => {
          const active =
            !moreScreen &&
            !moreDrawerOpen &&
            !notifModalOpen &&
            !voiceModalOpen &&
            !langModalOpen &&
            !orgModalOpen &&
            mainTab === item.key;
          return (
            <TouchableOpacity
              key={item.key}
              accessible
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                setMoreDrawerOpen(false);
                setNotifModalOpen(false);
                setVoiceModalOpen(false);
                setLangModalOpen(false);
                setOrgModalOpen(false);
                setMoreScreen(null);
                if (item.key === 'payments') setPaymentsFilter('receivables');
                setMainTab(item.key as LandlordMainTab);
              }}
              style={[styles.navTabBtn, active && styles.navTabBtnActive]}
            >
              <AppIcon
                name={item.icon}
                size={17}
                color={active ? COLORS.deepGreen : COLORS.slate}
              />
              <Text
                style={[
                  styles.navTabLabel,
                  { fontSize: fs(10.5) },
                  active && styles.navTabLabelActive,
                ]}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}

        <TouchableOpacity
          accessible
          accessibilityRole="button"
          accessibilityLabel="More landlord tools"
          onPress={() => {
            setNotifModalOpen(false);
            setVoiceModalOpen(false);
            setLangModalOpen(false);
            setOrgModalOpen(false);
            setMoreDrawerOpen((prev) => !prev);
          }}
          style={[
            styles.navTabBtn,
            (Boolean(moreScreen) || moreDrawerOpen) && styles.navTabBtnActive,
          ]}
        >
          <AppIcon
            name="menu"
            size={17}
            color={Boolean(moreScreen) || moreDrawerOpen ? COLORS.deepGreen : COLORS.slate}
          />
          <Text
            style={[
              styles.navTabLabel,
              { fontSize: fs(10.5) },
              (Boolean(moreScreen) || moreDrawerOpen) && styles.navTabLabelActive,
            ]}
            numberOfLines={1}
          >
            {t('navMore')}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeRoot: {
    flex: 1,
    backgroundColor: COLORS.warmIvory,
  },
  topHeader: {
    backgroundColor: COLORS.forest,
    paddingHorizontal: 12,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 34) + 10 : 9,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#0B2921',
    ...(Platform.OS === 'web'
      ? ({
          backgroundImage:
            'linear-gradient(180deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0.01) 50%, rgba(0,0,0,0.06) 100%)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)',
        } as any)
      : {}),
  },
  topHeaderInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  orgSwitcherBtn: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    ...FLAT_GLOSS.darkHeaderPill,
  },
  orgNameText: {
    color: COLORS.white,
    fontWeight: '700',
    lineHeight: 17,
  },
  orgRoleText: {
    color: COLORS.lightMint,
    marginTop: 1,
    opacity: 0.9,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    ...FLAT_GLOSS.darkHeaderPill,
  },
  unreadBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 4,
    backgroundColor: COLORS.mutedGold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  unreadBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  heroWrap: {
    backgroundColor: COLORS.forest,
    paddingHorizontal: 12,
    paddingBottom: 14,
  },
  heroCard: {
    padding: 14,
    gap: 10,
  },
  headerBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.lightMint,
    letterSpacing: 0.4,
  },
  heroAmount: {
    color: COLORS.white,
    fontWeight: '800',
    marginTop: 2,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.mintAccent,
  },
  heroSubBox: {
    flex: 1,
    backgroundColor: 'rgba(9, 34, 27, 0.52)',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 10,
    gap: 2,
  },
  bodyPad: {
    padding: 14,
    gap: 14,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  kpiCard: {
    width: '48.4%',
    flexGrow: 1,
    padding: 12,
    gap: 6,
    ...FLAT_GLOSS.card,
  },
  kpiMicro: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.slate,
    letterSpacing: 0.3,
  },
  kpiValue: {
    fontWeight: '800',
    color: COLORS.charcoal,
  },
  sectionTitle: {
    fontWeight: '700',
    color: COLORS.charcoal,
    marginTop: 2,
  },
  tilesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  backToMainBtn: {
    minHeight: 38,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    ...FLAT_GLOSS.secondaryButton,
  },
  bottomBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: 6,
    paddingVertical: 5,
    gap: 4,
  },
  navTabBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  navTabBtnActive: {
    backgroundColor: COLORS.softMint,
    borderWidth: 1,
    borderColor: '#B7E1C9',
  },
  navTabLabel: {
    color: COLORS.slate,
    fontWeight: '600',
    marginTop: 2,
  },
  navTabLabelActive: {
    color: COLORS.deepGreen,
    fontWeight: '800',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 40, 33, 0.56)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 30 : 20,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 6,
    backgroundColor: COLORS.warmIvory,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerItem: {
    minHeight: 54,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    ...FLAT_GLOSS.subCard,
  },
  drawerIconBox: {
    width: 34,
    height: 34,
    borderRadius: 6,
    backgroundColor: COLORS.softMint,
    borderWidth: 1,
    borderColor: '#BBE3CC',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
