import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, formatNaira } from '../theme/colors';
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
  LanguageAndAccessibilityModal,
  OfflineOrErrorBanner,
  OgaHouseLogo,
  ReadAloudButton,
  StatusBadge,
  VoiceAssistantModal,
  VoiceMicBanner,
} from '../design-system/DesignSystem';
import { LandlordPropertiesView } from '../features/landlord/LandlordPropertiesView';
import { LandlordTenantsAndVaultView } from '../features/landlord/LandlordTenantsAndVaultView';
import {
  LandlordActivityTrailView,
  LandlordAnnouncementsView,
  LandlordMaintenanceView,
  LandlordPaymentsView,
} from '../features/landlord/LandlordOpsAndPaymentsViews';
import { MessagingAndCommunityView } from '../features/shared/MessagingAndCommunityView';
import { LandlordSubscriptionAndStaffView } from '../features/shared/SubscriptionsAndCreditsViews';
import { LandlordAiWorkspaceView } from '../features/shared/AiAndDiscoveryViews';
import {
  LandlordReceivablesMobileView,
  MobileLandlordReceivablesData,
} from '../features/shared/BillsAndReceivablesViews';

type LandlordMainTab = 'home' | 'properties' | 'tenants' | 'payments';
type LandlordMoreScreen =
  | null
  | 'receivables'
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

  const handleOpenDirectChatForTenancy = async (tenancyId: string) => {
    try {
      const conv = await mobileApiFetch<any>('/landlord/message-tenant', {
        method: 'POST',
        organisationId: activeOrgId,
        body: { tenancyId },
      });
      setTargetConvId(conv?.id || null);
      setMoreScreen('messages');
    } catch {}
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

  return (
    <SafeAreaView style={styles.safeRoot}>
      {/* Forest Green Top Bar with Multi-Organisation Switcher & Unread-Only Bell */}
      <View style={styles.topHeader}>
        <TouchableOpacity
          accessible
          accessibilityRole="button"
          accessibilityLabel={`Current organisation: ${activeOrg?.organisationName || 'Portfolio'}. Tap to switch organisation.`}
          onPress={() => setOrgModalOpen(true)}
          activeOpacity={0.85}
          style={styles.orgSwitcherBtn}
        >
          <OgaHouseLogo size={38} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={[styles.orgNameText, { fontSize: fs(14), flexShrink: 1 }]} numberOfLines={1}>
                {activeOrg?.organisationName || 'My Portfolio'}
              </Text>
              <Text style={{ color: COLORS.lightMint, fontWeight: '800', fontSize: fs(12) }}>▾</Text>
            </View>
            <Text style={[styles.orgRoleText, { fontSize: fs(11.5) }]} numberOfLines={1}>
              Hi, {user.firstName} · {friendlyRole(activeOrg?.role)}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          accessible
          accessibilityRole="button"
          accessibilityLabel="Speak a request"
          onPress={() => setVoiceModalOpen(true)}
          style={styles.headerIconBtn}
        >
          <Text style={{ fontSize: 18 }}>🎙️</Text>
        </TouchableOpacity>

        <TouchableOpacity
          accessible
          accessibilityRole="button"
          accessibilityLabel={`Unread notifications: ${notifications.length}`}
          onPress={() => setNotifModalOpen(true)}
          style={styles.headerIconBtn}
        >
          <Text style={{ fontSize: 18 }}>🔔</Text>
          {notifications.length > 0 ? (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>
                {notifications.length > 99 ? '99+' : notifications.length}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 26 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={COLORS.emerald}
          />
        }
      >
        {/* Active Sub-Screen from "More" Drawer */}
        {moreScreen ? (
          <View style={styles.bodyPad}>
            <TouchableOpacity
              onPress={() => setMoreScreen(null)}
              style={styles.backToMainBtn}
            >
              <Text style={{ fontWeight: '800', color: COLORS.forest, fontSize: fs(13) }}>
                ← Back to {mainTab.charAt(0).toUpperCase() + mainTab.slice(1)}
              </Text>
            </TouchableOpacity>

            {moreScreen === 'receivables' ? (
              <LandlordReceivablesMobileView
                organisationId={activeOrgId}
                onOpenChatWithTenant={handleOpenDirectChatForTenancy}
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
                onUnreadCleared={refreshNotificationsOnly}
              />
            ) : moreScreen === 'maintenance' ? (
              <LandlordMaintenanceView
                organisationId={activeOrgId}
                tickets={maintenance}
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
              <LandlordSubscriptionAndStaffView organisationId={activeOrgId} />
            )}
          </View>
        ) : mainTab === 'home' ? (
          /* STEP 1 APPROVED LANDLORD HOME DASHBOARD (BR-LLD-001) */
          <View>
            {/* Prominent Hero Financials Section */}
            <View style={styles.heroWrap}>
              <View style={styles.heroCard}>
                <View style={styles.headerBetween}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.heroLabel} numberOfLines={1}>
                      CONTRACTED ANNUAL RENT ROLL
                    </Text>
                    <Text
                      style={[styles.heroAmount, { fontSize: fs(22) }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.72}
                    >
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

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={styles.heroSubBox}>
                    <Text style={{ color: COLORS.lightMint, fontSize: fs(10.5) }} numberOfLines={1}>
                      ✓ Recorded Paid
                    </Text>
                    <Text
                      style={{ color: COLORS.mintAccent, fontWeight: '900', fontSize: fs(14) }}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.76}
                    >
                      {formatNaira(collected)}
                    </Text>
                  </View>
                  <View style={styles.heroSubBox}>
                    <Text style={{ color: '#FDE68A', fontSize: fs(10.5) }} numberOfLines={1}>
                      ⚠ Unpaid Arrears
                    </Text>
                    <Text
                      style={{ color: '#FCD34D', fontWeight: '900', fontSize: fs(14) }}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.76}
                    >
                      {formatNaira(arrears)}
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            <View style={styles.bodyPad}>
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

              {/* Clean 2x2 Portfolio KPI Grid (All 10 Mandatory BR-LLD-001 Figures) */}
              <View style={styles.kpiGrid}>
                <View style={styles.kpiCard}>
                  <Text style={styles.kpiMicro} numberOfLines={1}>
                    PORTFOLIO SIZE
                  </Text>
                  <Text
                    style={[styles.kpiValue, { fontSize: fs(15.5) }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                  >
                    {dashboard?.totalProperties ?? properties.length} Props ·{' '}
                    {dashboard?.totalUnits ?? 0} Flats
                  </Text>
                  <StatusBadge
                    label={`${dashboard?.occupiedUnits ?? 0} Occ · ${vacantEnabledCount} Vac`}
                    tone="success"
                    icon="🏘️"
                  />
                </View>

                <View style={styles.kpiCard}>
                  <Text style={styles.kpiMicro} numberOfLines={1}>
                    OCCUPANCY RATE
                  </Text>
                  <Text
                    style={[styles.kpiValue, { fontSize: fs(18), color: COLORS.deepGreen }]}
                    numberOfLines={1}
                  >
                    {Number(dashboard?.occupancyRatePercent ?? 0)}%
                  </Text>
                  <StatusBadge
                    label={`${vacantEnabledCount} Vacant`}
                    tone={vacantEnabledCount > 0 ? 'warning' : 'success'}
                    icon="🔑"
                  />
                </View>

                <TouchableOpacity
                  onPress={() => setMainTab('tenants')}
                  activeOpacity={0.86}
                  style={styles.kpiCard}
                >
                  <Text style={styles.kpiMicro} numberOfLines={1}>
                    EXPIRING IN 60 DAYS
                  </Text>
                  <Text
                    style={[styles.kpiValue, { fontSize: fs(16) }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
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
                  style={styles.kpiCard}
                >
                  <Text style={styles.kpiMicro} numberOfLines={1}>
                    OPEN MAINTENANCE
                  </Text>
                  <Text
                    style={[styles.kpiValue, { fontSize: fs(16) }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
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
                  icon="💰"
                  title="Receivables (Next 10 Days & Overdue)"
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
          <View style={styles.bodyPad}>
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
          <View style={styles.bodyPad}>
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
          <View style={styles.bodyPad}>
            <LandlordPaymentsView
              organisationId={activeOrgId}
              properties={properties}
              initialFilter={paymentsFilter}
              onOpenChatWithTenant={handleOpenDirectChatForTenancy}
            />
          </View>
        )}
      </ScrollView>

      {/* MANDATORY LANDLORD 5-TAB BOTTOM NAVIGATION (Home · Properties · Tenants · Payments · More) */}
      <View style={styles.bottomBar}>
        {[
          { key: 'home', icon: '🏠', label: t('navHome') },
          { key: 'properties', icon: '🏢', label: t('navProperties') },
          { key: 'tenants', icon: '👥', label: t('navTenants') },
          { key: 'payments', icon: '📒', label: t('navPayments') },
        ].map((item) => {
          const active = !moreScreen && mainTab === item.key;
          return (
            <TouchableOpacity
              key={item.key}
              accessible
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                setMoreScreen(null);
                if (item.key === 'payments') setPaymentsFilter('receivables');
                setMainTab(item.key as LandlordMainTab);
              }}
              style={[styles.navTabBtn, active && styles.navTabBtnActive]}
            >
              <Text style={{ fontSize: 18 }}>{item.icon}</Text>
              <Text
                style={[
                  styles.navTabLabel,
                  { fontSize: fs(10) },
                  active && styles.navTabLabelActive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                maxFontSizeMultiplier={1.06}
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
          onPress={() => setMoreDrawerOpen(true)}
          style={[styles.navTabBtn, Boolean(moreScreen) && styles.navTabBtnActive]}
        >
          <Text style={{ fontSize: 18 }}>☰</Text>
          <Text
            style={[
              styles.navTabLabel,
              { fontSize: fs(10) },
              Boolean(moreScreen) && styles.navTabLabelActive,
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            maxFontSizeMultiplier={1.06}
          >
            {t('navMore')}
          </Text>
        </TouchableOpacity>
      </View>

      {/* LANDLORD "MORE" HUB SHEET */}
      <Modal
        visible={moreDrawerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setMoreDrawerOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheetCard}>
            <View style={styles.headerBetween}>
              <Text style={{ fontSize: fs(17), fontWeight: '800', color: COLORS.forest }}>
                More Landlord Tools
              </Text>
              <TouchableOpacity
                onPress={() => setMoreDrawerOpen(false)}
                style={styles.closeBtn}
              >
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 460, marginTop: 10 }} contentContainerStyle={{ gap: 8 }}>
              {[
                ['💰', 'Receivables (Next 10 Days)', 'Per-tenant service bills, overdue & receipt confirmation', () => setMoreScreen('receivables')],
                ['🤖', 'Landlord AI Assistant', 'Portfolio insights, charts & peer benchmarks', () => setMoreScreen('ai')],
                ['💬', 'Messages & Community Rooms', 'Direct tenant chat & estate rooms', () => setMoreScreen('messages')],
                ['🔧', 'Maintenance Triage', 'Assign contractors & resolve repair tickets', () => setMoreScreen('maintenance')],
                ['📢', 'Estate Announcements', 'Send generator, water & security notices', () => setMoreScreen('announcements')],
                ['🕒', 'Activity Trail', 'Plain-English history of portfolio actions', () => setMoreScreen('activity')],
                ['💳', 'Annual Subscription & Team', 'Starter / Growth / Enterprise & 6 staff roles', () => setMoreScreen('subscription')],
                ['🌐', 'Language & Text Reading Size', 'English, Pidgin, Yorùbá, Igbo, Hausa', () => setLangModalOpen(true)],
              ].map(([icon, title, sub, handler]: any) => (
                <TouchableOpacity
                  key={title}
                  onPress={() => {
                    setMoreDrawerOpen(false);
                    handler();
                  }}
                  style={styles.drawerItem}
                >
                  <Text style={{ fontSize: 21 }}>{icon}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: fs(14), fontWeight: '800', color: COLORS.charcoal }}>
                      {title}
                    </Text>
                    <Text style={{ fontSize: fs(11.5), color: COLORS.slate }}>{sub}</Text>
                  </View>
                  <Text style={{ fontWeight: '800', color: COLORS.deepGreen, fontSize: 16 }}>›</Text>
                </TouchableOpacity>
              ))}

              <TouchableOpacity
                onPress={() => {
                  setMoreDrawerOpen(false);
                  onLogout();
                }}
                style={[styles.drawerItem, { backgroundColor: COLORS.errorBg }]}
              >
                <Text style={{ fontSize: 20 }}>🚪</Text>
                <Text style={{ flex: 1, fontSize: fs(14), fontWeight: '800', color: COLORS.error }}>
                  Sign Out Safely
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MULTI-ORGANISATION SWITCHER SHEET */}
      <Modal
        visible={orgModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setOrgModalOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheetCard}>
            <View style={styles.headerBetween}>
              <Text style={{ fontSize: fs(17), fontWeight: '800', color: COLORS.forest }}>
                Switch Organisation Portfolio
              </Text>
              <TouchableOpacity onPress={() => setOrgModalOpen(false)} style={styles.closeBtn}>
                <Text style={{ fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>
            <View style={{ gap: 8, marginTop: 12 }}>
              {(user.organisations || []).map((org) => {
                const selected = org.organisationId === activeOrgId;
                return (
                  <TouchableOpacity
                    key={org.organisationId}
                    onPress={() => handleSelectOrganisation(org.organisationId)}
                    style={[
                      styles.drawerItem,
                      selected && { borderColor: COLORS.emerald, borderWidth: 2 },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: fs(14.5), fontWeight: '800', color: COLORS.charcoal }}>
                        {org.organisationName}
                      </Text>
                      <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                        Role: {org.role}
                      </Text>
                    </View>
                    {selected ? (
                      <Text style={{ color: COLORS.emerald, fontWeight: '900' }}>✓ Active</Text>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>

      <UnreadNotificationsModal
        visible={notifModalOpen}
        notifications={notifications}
        onClose={() => setNotifModalOpen(false)}
        onSelectNotification={handleOpenNotification}
        onMarkAllRead={handleMarkAllNotifsRead}
      />

      <VoiceAssistantModal
        visible={voiceModalOpen}
        roleLabel="Landlord"
        suggestedPrompts={[
          'Who has not paid rent?',
          'Show me my vacant apartments.',
          'Which agreements expire in the next 60 days?',
          'Show me my maintenance requests.',
          'Compare my rent and occupancy with peer landlords.',
        ]}
        onClose={() => setVoiceModalOpen(false)}
        onSubmitUtterance={handleVoiceUtterance}
      />

      <LanguageAndAccessibilityModal
        visible={langModalOpen}
        onClose={() => setLangModalOpen(false)}
      />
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
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'android' ? 14 : 10,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orgSwitcherBtn: {
    flex: 1,
    minHeight: 50,
    backgroundColor: COLORS.deepGreen,
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(217,242,228,0.22)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  orgNameText: {
    color: COLORS.white,
    fontWeight: '800',
  },
  orgRoleText: {
    color: COLORS.lightMint,
    marginTop: 1,
  },
  headerIconBtn: {
    width: 48,
    height: 48,
    borderRadius: 15,
    backgroundColor: COLORS.deepGreen,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  unreadBadge: {
    position: 'absolute',
    top: 3,
    right: 3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.mutedGold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  unreadBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: COLORS.charcoal,
  },
  heroWrap: {
    backgroundColor: COLORS.forest,
    paddingHorizontal: 14,
    paddingBottom: 18,
  },
  heroCard: {
    backgroundColor: COLORS.deepGreen,
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    borderColor: 'rgba(217,242,228,0.2)',
    gap: 11,
  },
  headerBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.lightMint,
    letterSpacing: 0.4,
  },
  heroAmount: {
    color: COLORS.white,
    fontWeight: '900',
    marginTop: 2,
  },
  progressTrack: {
    height: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  progressFill: {
    height: 9,
    borderRadius: 999,
    backgroundColor: COLORS.mintAccent,
  },
  heroSubBox: {
    flex: 1,
    backgroundColor: 'rgba(18, 61, 50, 0.68)',
    borderRadius: 13,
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
    width: '48.2%',
    backgroundColor: COLORS.white,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 13,
    gap: 6,
  },
  kpiMicro: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.slate,
    letterSpacing: 0.3,
  },
  kpiValue: {
    fontWeight: '900',
    color: COLORS.charcoal,
  },
  sectionTitle: {
    fontWeight: '800',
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
    minHeight: 44,
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: 'center',
  },
  bottomBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: 6,
    paddingVertical: 6,
    gap: 4,
  },
  navTabBtn: {
    flex: 1,
    minHeight: 52,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTabBtnActive: {
    backgroundColor: COLORS.lightMint,
  },
  navTabLabel: {
    color: COLORS.slate,
    fontWeight: '700',
    marginTop: 2,
  },
  navTabLabelActive: {
    color: COLORS.deepGreen,
    fontWeight: '800',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 61, 50, 0.54)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 18,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
  },
  closeBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: COLORS.warmIvory,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerItem: {
    minHeight: 58,
    backgroundColor: COLORS.warmIvory,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
