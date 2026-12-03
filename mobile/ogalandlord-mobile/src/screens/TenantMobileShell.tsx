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
import { COLORS, FLAT_GLOSS, formatNaira, formatShortDate, useResponsiveLayout } from '../theme/colors';
import {
  MobileUserSummary,
  loadCachedRead,
  mobileApiFetch,
} from '../lib/api';
import { UnreadNotificationsModal } from '../components/CommonUI';
import { usePreferences } from '../i18n/translations';
import { parseTenantVoiceIntent } from '../voice/voiceService';
import {
  ActionTileCard,
  AppIcon,
  ComplianceCalloutBanner,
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
import {
  TenantHelpAndRepairsView,
  TenantInvitationActivationView,
  TenantMyHomeAndDocsView,
  TenantMyRentView,
} from '../features/tenant/TenantCoreViews';
import { MessagingAndCommunityView } from '../features/shared/MessagingAndCommunityView';
import * as Linking from 'expo-linking';
import { TenantAiCreditsView } from '../features/shared/SubscriptionsAndCreditsViews';
import { parseAndValidateMobilePaymentDeepLink } from '../lib/mobilePayments';
import {
  TenantAiHouseHuntingView,
  TenantDirectoryAndFairRentView,
} from '../features/shared/AiAndDiscoveryViews';
import * as Notifications from 'expo-notifications';
import {
  BlinkingUpcomingBillsBanner,
  MobileTenantUpcomingBillsData,
  PaidPaymentsHistoryMobileView,
  TenantUpcomingBillsMobileView,
} from '../features/shared/BillsAndReceivablesViews';

type ExistingTenantTab = 'home' | 'my_rent' | 'my_home' | 'help';
type HouseSeekerTab = 'home' | 'ai_search' | 'rentals' | 'fair_rent';
type TenantMoreScreen =
  | null
  | 'upcoming_bills'
  | 'paid_payments'
  | 'activate_invite'
  | 'messages'
  | 'ai_search'
  | 'rentals'
  | 'fair_rent'
  | 'credits';

export const TenantMobileShell: React.FC<{
  user: MobileUserSummary;
  onLogout: () => void;
}> = ({ user, onLogout }) => {
  const { fs, t } = usePreferences();
  const { isUltraNarrow, contentMaxWidth } = useResponsiveLayout();
  const containerCenterStyle = contentMaxWidth
    ? ({ width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' } as const)
    : undefined;

  const [existingTab, setExistingTab] = useState<ExistingTenantTab>('home');
  const [seekerTab, setSeekerTab] = useState<HouseSeekerTab>('home');
  const [moreScreen, setMoreScreen] = useState<TenantMoreScreen>(null);
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);
  const [tenancySwitcherOpen, setTenancySwitcherOpen] = useState(false);
  const [langModalOpen, setLangModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [notifModalOpen, setNotifModalOpen] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  const [netNotice, setNetNotice] = useState<{ text: string; isCached: boolean } | null>(null);
  const [summary, setSummary] = useState<any | null>(null);
  const [selectedTenancyId, setSelectedTenancyId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [upcomingBills, setUpcomingBills] = useState<MobileTenantUpcomingBillsData | null>(null);
  const [paidPaymentsRefreshKey, setPaidPaymentsRefreshKey] = useState(0);
  const [directChatRequest, setDirectChatRequest] = useState<{
    tenancyId: string;
    title?: string;
    stamp: number;
  } | null>(null);

  // Cross-Screen Voice & Action Signals
  const [deepLinkPaymentRef, setDeepLinkPaymentRef] = useState<string | null>(null);

  useEffect(() => {
    const handleIncomingPaymentUrl = async (url: string | null) => {
      if (!url) return;
      const validated = await parseAndValidateMobilePaymentDeepLink(url, user.id);
      if (validated.valid && validated.reference) {
        setDeepLinkPaymentRef(validated.reference);
        setMoreScreen('credits');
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
  const [prefilledDefect, setPrefilledDefect] = useState<{
    category: string;
    description: string;
    stamp: number;
  } | null>(null);
  const [aiSearchSignal, setAiSearchSignal] = useState<{
    text: string;
    stamp: number;
  } | null>(null);

  const loadTenantSummary = async () => {
    try {
      const [sum, notifs] = await Promise.all([
        mobileApiFetch<any>('/tenant-portal/summary', {
          cacheKey: `tn_sum_${user.id}`,
        }),
        mobileApiFetch<any[]>('/notifications?includeRead=false').catch(() => []),
      ]);
      setSummary(sum);
      const tList = Array.isArray(sum?.tenancies) ? sum.tenancies : [];
      let chosenTenancyId = selectedTenancyId;
      if (tList.length > 0 && (!chosenTenancyId || !tList.some((x: any) => x.id === chosenTenancyId))) {
        chosenTenancyId = tList[0].id;
        setSelectedTenancyId(chosenTenancyId);
      }
      if (sum?.hasActiveTenancy && tList.length > 0) {
        const qs = chosenTenancyId ? `?tenancyId=${encodeURIComponent(chosenTenancyId)}` : '';
        mobileApiFetch<MobileTenantUpcomingBillsData>(`/tenant-portal/upcoming-bills${qs}`)
          .then((bRes) => setUpcomingBills(bRes))
          .catch(() => {});
      } else {
        setUpcomingBills(null);
      }
      setNotifications(Array.isArray(notifs) ? notifs.filter((n) => !n.isRead) : []);
      setNetNotice(null);
    } catch (err: any) {
      const cached = await loadCachedRead<any>(`tn_sum_${user.id}`);
      if (cached) setSummary(cached);
      setNetNotice({
        text: cached
          ? 'Showing your last saved tenancy summary while offline.'
          : err.message || 'Unable to load your workspace right now.',
        isCached: Boolean(cached),
      });
    }
  };

  useEffect(() => {
    loadTenantSummary();
  }, [user.id]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadTenantSummary();
    setRefreshing(false);
  };

  const refreshNotificationsOnly = async () => {
    const notifs = await mobileApiFetch<any[]>('/notifications?includeRead=false').catch(
      () => []
    );
    setNotifications(Array.isArray(notifs) ? notifs.filter((n) => !n.isRead) : []);
  };

  // Auto-refresh upcoming bills & move approved bills into Paid Payments bucket when push notification arrives
  useEffect(() => {
    const handleBillNotifPayload = (data: any, openBucket: boolean) => {
      const route = String(data?.actionRoute || data?.route || '').toLowerCase();
      const ev = String(data?.eventType || '').toLowerCase();
      const title = String(data?.title || '').toLowerCase();
      const isBillEvent =
        route.includes('paid-payments') ||
        route.includes('upcoming-bills') ||
        ev.includes('bill') ||
        ev.includes('servicecharge') ||
        title.includes('bill');
      if (isBillEvent) {
        void loadTenantSummary();
        setPaidPaymentsRefreshKey((k) => k + 1);
        if (openBucket && (route.includes('paid-payments') || ev.includes('billconfirmed') || title.includes('approved'))) {
          setMoreScreen('paid_payments');
        }
      } else {
        void refreshNotificationsOnly();
      }
    };

    const recvSub = Notifications.addNotificationReceivedListener((notification) => {
      const content = notification?.request?.content;
      handleBillNotifPayload(
        { ...(content?.data || {}), title: content?.title },
        false
      );
    });

    const respSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const content = response?.notification?.request?.content;
      handleBillNotifPayload(
        { ...(content?.data || {}), title: content?.title },
        true
      );
    });

    return () => {
      recvSub.remove();
      respSub.remove();
    };
  }, [selectedTenancyId]);

  const handleSelectNotification = async (n: any) => {
    await mobileApiFetch(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
    await refreshNotificationsOnly();
    setNotifModalOpen(false);
    const ev = String(n.eventType || '').toLowerCase();
    const route = String(n.actionRoute || '').toLowerCase();
    if (
      hasActiveTenancy &&
      (route.includes('paid-payments') || ev.includes('billconfirmed'))
    ) {
      void loadTenantSummary();
      setPaidPaymentsRefreshKey((k) => k + 1);
      setMoreScreen('paid_payments');
    } else if (
      hasActiveTenancy &&
      (route.includes('upcoming-bills') || ev.includes('servicecharge') || ev.includes('bill'))
    ) {
      if ((upcomingBills?.upcomingBills?.length ?? 0) > 0) {
        setMoreScreen('upcoming_bills');
      } else {
        setMoreScreen(null);
        setExistingTab('my_rent');
      }
    } else if (ev.includes('message') || ev.includes('chat')) {
      setMoreScreen('messages');
    } else if (hasActiveTenancy) {
      setMoreScreen(null);
      setExistingTab('help');
    }
  };

  const handleMarkAllRead = async () => {
    await mobileApiFetch('/notifications/read-all', { method: 'POST' }).catch(() => {});
    setNotifications([]);
    setNotifModalOpen(false);
  };

  const tenancies: any[] = Array.isArray(summary?.tenancies) ? summary.tenancies : [];
  const hasActiveTenancy = Boolean(summary?.hasActiveTenancy && tenancies.length > 0);
  const activeTenancy =
    tenancies.find((t) => t.id === selectedTenancyId) || tenancies[0] || null;
  const billsIn10DayWindow = (upcomingBills?.upcomingBills || []).filter(
    (b) => b.isWithin10Days || b.isOverdue
  );
  const hasUpcomingBills = Boolean(hasActiveTenancy && billsIn10DayWindow.length > 0);

  useEffect(() => {
    if (!hasActiveTenancy || !activeTenancy?.id) {
      setUpcomingBills(null);
      if (moreScreen === 'upcoming_bills') setMoreScreen(null);
      return;
    }
    mobileApiFetch<MobileTenantUpcomingBillsData>(
      `/tenant-portal/upcoming-bills?tenancyId=${encodeURIComponent(activeTenancy.id)}`
    )
      .then((bRes) => {
        setUpcomingBills(bRes);
        const windowCount = (bRes?.upcomingBills || []).filter(
          (b) => b.isWithin10Days || b.isOverdue
        ).length;
        if (moreScreen === 'upcoming_bills' && windowCount === 0) {
          setMoreScreen(null);
        }
      })
      .catch(() => {});
  }, [hasActiveTenancy, activeTenancy?.id]);

  const obligations: any[] = Array.isArray(summary?.obligations) ? summary.obligations : [];
  const openBalance = obligations
    .filter((o) => !activeTenancy || o.tenancyId === activeTenancy.id)
    .reduce((acc, o) => acc + Math.max(0, Number(o.balanceAmount || 0)), 0);

  const openTickets = (Array.isArray(summary?.maintenanceRequests)
    ? summary.maintenanceRequests
    : []
  ).filter(
    (m: any) =>
      (!activeTenancy || m.tenancyId === activeTenancy.id) &&
      m.status !== 'TenantConfirmation' &&
      m.status !== 'Resolved'
  );

  const announcements: any[] = Array.isArray(summary?.announcements)
    ? summary.announcements
    : [];

  const handleVoiceUtterance = (utterance: string) => {
    const action = parseTenantVoiceIntent(utterance, hasActiveTenancy);
    if (action.kind === 'report_defect' && hasActiveTenancy) {
      setMoreScreen(null);
      setExistingTab('help');
      setPrefilledDefect({
        category: action.category,
        description: action.description,
        stamp: Date.now(),
      });
    } else if (action.kind === 'navigate' && hasActiveTenancy) {
      setMoreScreen(null);
      if (action.target === 'rent_due' || action.target === 'receipts') {
        setExistingTab('my_rent');
      } else if (action.target === 'agreement') {
        setExistingTab('my_home');
      } else if (action.target === 'chat_landlord') {
        setMoreScreen('messages');
      }
    } else {
      const text = action.kind === 'house_search' ? action.prompt : utterance;
      if (hasActiveTenancy) {
        setMoreScreen('ai_search');
      } else {
        setMoreScreen(null);
        setSeekerTab('ai_search');
      }
      setAiSearchSignal({ text, stamp: Date.now() });
    }
  };

  const scrollRef = useRef<ScrollView | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [existingTab, seekerTab, moreScreen]);

  const handleOpenDirectLandlordChat = () => {
    if (activeTenancy?.id) {
      setDirectChatRequest({
        tenancyId: activeTenancy.id,
        title: 'My Landlord',
        stamp: Date.now(),
      });
    }
    setMoreScreen('messages');
  };

  if (moreScreen === 'messages' && !notifModalOpen && !voiceModalOpen && !moreDrawerOpen) {
    return (
      <MessagingAndCommunityView
        role="tenant"
        currentUserId={user.id}
        currentUserName={`${user.firstName} ${user.lastName}`}
        activeTenancy={activeTenancy}
        directChatRequest={directChatRequest}
        onUnreadCleared={refreshNotificationsOnly}
        onCloseToDashboard={() => {
          setDirectChatRequest(null);
          setMoreScreen(null);
          setExistingTab('home');
        }}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeRoot}>
      {/* Executive Gloss Forest-Green Header */}
      <View style={styles.topHeader}>
        <View style={[styles.topHeaderInner, containerCenterStyle]}>
          {hasActiveTenancy && activeTenancy ? (
            <TouchableOpacity
              accessible
              accessibilityRole="button"
              accessibilityLabel={`Active home: ${activeTenancy.propertyName} ${activeTenancy.unitNumber}`}
              onPress={() => {
                if (tenancies.length > 1) setTenancySwitcherOpen(true);
              }}
              activeOpacity={0.85}
              style={styles.headerMainBtn}
            >
              <OgaHouseLogo size={30} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Text style={[styles.headerTitle, { fontSize: fs(13), flexShrink: 1 }]} numberOfLines={2}>
                    {activeTenancy.unitNumber} · {activeTenancy.propertyName}
                  </Text>
                  {tenancies.length > 1 ? (
                    <AppIcon name="chevron-down" size={14} color={COLORS.lightMint} />
                  ) : null}
                </View>
                <Text style={[styles.headerSub, { fontSize: fs(11) }]} numberOfLines={1}>
                  {activeTenancy.landlordName}
                </Text>
              </View>
            </TouchableOpacity>
          ) : (
            <View style={styles.headerMainBtn}>
              <OgaHouseLogo size={30} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.headerTitle, { fontSize: fs(13.5) }]} numberOfLines={1}>
                  {user.firstName} {user.lastName || ''}
                </Text>
                <Text style={[styles.headerSub, { fontSize: fs(11) }]} numberOfLines={1}>
                  Tenant &amp; House-Hunting Portal
                </Text>
              </View>
            </View>
          )}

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
        {/* FULL-SCREEN SUBVIEWS (REPLACES MODAL POPUPS ON MOBILE) */}
        {notifModalOpen ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <UnreadNotificationsModal
              visible
              notifications={notifications}
              onClose={() => setNotifModalOpen(false)}
              onSelectNotification={handleSelectNotification}
              onMarkAllRead={handleMarkAllRead}
            />
          </View>
        ) : voiceModalOpen ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <VoiceAssistantModal
              visible
              roleLabel="Tenant"
              suggestedPrompts={
                hasActiveTenancy
                  ? [
                      'When is my rent due?',
                      'I want to report a leaking roof.',
                      'Show my official rent receipts.',
                      'Message my landlord.',
                      'Find a two-bedroom apartment in Ikeja under ₦3 million annually.',
                    ]
                  : [
                      'Find a two-bedroom apartment in Ikeja under ₦3 million annually.',
                      'Show me three-bedroom houses around Lekki Phase 1.',
                      'I need a self-contained apartment close to a major road in Abuja.',
                    ]
              }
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
        ) : tenancySwitcherOpen ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <MobileSubScreenHeader
              title="Switch Active Apartment"
              subtitle="Choose which linked tenancy to view"
              onBack={() => setTenancySwitcherOpen(false)}
            />
            <View style={{ gap: 8 }}>
              {tenancies.map((tn) => {
                const active = tn.id === activeTenancy?.id;
                return (
                  <TouchableOpacity
                    key={tn.id}
                    onPress={() => {
                      setSelectedTenancyId(tn.id);
                      setTenancySwitcherOpen(false);
                    }}
                    style={[
                      styles.drawerItem,
                      active && { borderColor: COLORS.emerald, borderWidth: 1.5 },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: fs(14), fontWeight: '800', color: COLORS.charcoal }}>
                        {tn.propertyName} — {tn.unitNumber}
                      </Text>
                      <Text style={{ fontSize: fs(12), color: COLORS.slate }}>
                        {tn.landlordName} · {formatNaira(tn.rentAmount)}
                      </Text>
                    </View>
                    {active ? <StatusBadge label="Selected" tone="success" /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : moreDrawerOpen ? (
          <View style={[styles.bodyPad, containerCenterStyle]}>
            <MobileSubScreenHeader
              title="More Tools & Settings"
              subtitle="Bills, invitations, AI search, fair-rent checker & preferences"
              onBack={() => setMoreDrawerOpen(false)}
            />
            <View style={{ gap: 8 }}>
              {[
                ...(hasUpcomingBills
                  ? [
                      [
                        'bell',
                        'Upcoming Service Bills',
                        'Select paid bills, upload receipt & mark as paid',
                        () => setMoreScreen('upcoming_bills'),
                      ],
                    ]
                  : []),
                ...(hasActiveTenancy
                  ? [
                      [
                        'check-circle',
                        'Paid Rent & Bill Payments',
                        'View all paid rent-related payments & filter by date range',
                        () => setMoreScreen('paid_payments'),
                      ],
                      [
                        'message-square',
                        'Messages, Community & Neighbours',
                        'Chat with management, building room & fellow tenants',
                        () => setMoreScreen('messages'),
                      ],
                    ]
                  : []),
                [
                  'key',
                  'Activate Landlord Invitation Code',
                  'Link a new apartment to your free tenant portal',
                  () => setMoreScreen('activate_invite'),
                ],
                [
                  'cpu',
                  'AI House Hunting',
                  'State-locked natural-language property search',
                  () => setMoreScreen('ai_search'),
                ],
                [
                  'compass',
                  'Verified Rentals Directory',
                  'Filter verified homes across Nigeria',
                  () => setMoreScreen('rentals'),
                ],
                [
                  'bar-chart-2',
                  'Standalone Fair-Rent Checker',
                  'Check if a quoted rent is Fair or High',
                  () => setMoreScreen('fair_rent'),
                ],
                [
                  'credit-card',
                  'AI Credits Wallet',
                  'Non-expiring pay-as-you-go house-hunting credits',
                  () => setMoreScreen('credits'),
                ],
                [
                  'globe',
                  'Language & Reading Size',
                  'English, Pidgin, Yorùbá, Igbo, Hausa & Large Text',
                  () => setLangModalOpen(true),
                ],
              ].map(([ic, title, sub, handler]: any) => (
                <TouchableOpacity
                  key={title}
                  onPress={() => {
                    setMoreDrawerOpen(false);
                    handler();
                  }}
                  style={styles.drawerItem}
                >
                  <View style={styles.drawerIconBox}>
                    <AppIcon name={ic} size={17} color={COLORS.deepGreen} />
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
              style={styles.backPill}
            >
              <AppIcon name="arrow-left" size={14} color={COLORS.deepGreen} />
              <Text style={{ fontWeight: '700', color: COLORS.deepGreen, fontSize: fs(12.5) }}>
                Back to Home
              </Text>
            </TouchableOpacity>

            {moreScreen === 'upcoming_bills' && hasUpcomingBills ? (
              <TenantUpcomingBillsMobileView
                activeTenancyId={activeTenancy?.id}
                initialData={upcomingBills}
                onDataUpdated={(next) => {
                  setUpcomingBills(next);
                  const nextWindowCount = (next?.upcomingBills || []).filter(
                    (b) => b.isWithin10Days || b.isOverdue
                  ).length;
                  if (nextWindowCount === 0) {
                    setMoreScreen(null);
                  }
                }}
                onOpenLandlordChat={handleOpenDirectLandlordChat}
              />
            ) : moreScreen === 'paid_payments' ? (
              <PaidPaymentsHistoryMobileView
                mode="tenant"
                refreshSignal={paidPaymentsRefreshKey}
              />
            ) : moreScreen === 'activate_invite' ? (
              <TenantInvitationActivationView
                pendingInvitations={summary?.pendingInvitations || []}
                onActivated={async () => {
                  setMoreScreen(null);
                  setExistingTab('home');
                  await loadTenantSummary();
                }}
              />
            ) : moreScreen === 'messages' ? (
              <MessagingAndCommunityView
                role="tenant"
                currentUserId={user.id}
                currentUserName={`${user.firstName} ${user.lastName}`}
                activeTenancy={activeTenancy}
                onUnreadCleared={refreshNotificationsOnly}
                onCloseToDashboard={() => {
                  setMoreScreen(null);
                  setExistingTab('home');
                }}
              />
            ) : moreScreen === 'ai_search' ? (
              <TenantAiHouseHuntingView
                userId={user.id}
                initialSearchPrompt={aiSearchSignal}
                onOpenCredits={() => setMoreScreen('credits')}
              />
            ) : moreScreen === 'rentals' ? (
              <TenantDirectoryAndFairRentView initialMode="directory" />
            ) : moreScreen === 'fair_rent' ? (
              <TenantDirectoryAndFairRentView initialMode="fair_rent" />
            ) : (
              <TenantAiCreditsView
                userId={user.id}
                initialRecoveryReference={deepLinkPaymentRef}
                onConsumedRecoveryReference={() => setDeepLinkPaymentRef(null)}
              />
            )}
          </View>
        ) : hasActiveTenancy ? (
          /* =====================================================================
             STATE A: EXISTING TENANT WITH ACTIVE LEASE (BR-TNT-001)
             ===================================================================== */
          existingTab === 'home' ? (
            <View>
              {/* Active Lease & Rent Summary Hero */}
              <View style={styles.heroWrap}>
                <EstateHeroCard style={[styles.heroCard, containerCenterStyle]}>
                  <View style={[styles.headerBetween, { flexWrap: 'wrap' }]}>
                    <View style={{ flex: 1, minWidth: 160 }}>
                      <StatusBadge
                        label={`Active · Ends ${formatShortDate(activeTenancy?.endDateUtc)}`}
                        tone="success"
                      />
                    </View>
                    <ReadAloudButton
                      lightOnDark
                      speechText={`Your apartment is ${activeTenancy?.unitNumber} at ${activeTenancy?.propertyName}. Contracted rent is ${formatNaira(activeTenancy?.rentAmount)}. Service charge is ${formatNaira(activeTenancy?.serviceChargeAmount)}. Open balance is ${formatNaira(openBalance)}.`}
                    />
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                    <View style={[styles.heroMetricBox, { minWidth: isUltraNarrow ? '100%' : '46%' }]}>
                      <Text style={styles.heroMicro}>CONTRACTED RENT</Text>
                      <Text style={[styles.heroVal, { fontSize: fs(14.5) }]}>
                        {formatNaira(activeTenancy?.rentAmount)}
                      </Text>
                    </View>
                    <View style={[styles.heroMetricBox, { minWidth: isUltraNarrow ? '100%' : '46%' }]}>
                      <Text style={styles.heroMicro}>SERVICE CHARGE</Text>
                      <Text style={[styles.heroVal, { fontSize: fs(14.5) }]}>
                        {formatNaira(activeTenancy?.serviceChargeAmount)}
                      </Text>
                    </View>
                    <View style={[styles.heroMetricBox, { minWidth: '100%' }]}>
                      <Text style={[styles.heroMicro, { color: '#FDE68A' }]}>
                        OPEN BALANCE (SETTLED DIRECTLY WITH LANDLORD)
                      </Text>
                      <Text
                        style={[
                          styles.heroVal,
                          {
                            fontSize: fs(15),
                            color: openBalance <= 0 ? COLORS.mintAccent : '#FCD34D',
                          },
                        ]}
                      >
                        {formatNaira(openBalance)}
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

                {/* Blinking Service Bills Banner (<= 10 Days — Only Shown When Upcoming Bills Exist & Blink!) */}
                {hasUpcomingBills ? (
                  <BlinkingUpcomingBillsBanner
                    data={upcomingBills}
                    onPressOpen={() => setMoreScreen('upcoming_bills')}
                  />
                ) : null}

                {/* Direct-Settlement Commercial Rule Banner */}
                <ComplianceCalloutBanner message={t('directSettlementRule')} icon="shield" />

                <VoiceMicBanner
                  title={t('voiceCta')}
                  subtitle={t('voiceSubTenant')}
                  onPress={() => setVoiceModalOpen(true)}
                />

                {/* Big Illustrated Action Tiles for Existing Tenants */}
                <View style={styles.tilesGrid}>
                  {hasUpcomingBills ? (
                    <ActionTileCard
                      fullWidth
                      icon="🔔"
                      title="Upcoming Service Bills (≤ 10 Days)"
                      subtitle={
                        upcomingBills?.shouldBlink
                          ? `${upcomingBills.actionRequiredCount} bill(s) due — select, upload receipt & mark paid`
                          : `${upcomingBills?.upcomingBills?.length ?? 0} bill(s) awaiting landlord confirmation`
                      }
                      badgeText={upcomingBills?.shouldBlink ? 'Action Needed' : 'Pending Review'}
                      iconBg={upcomingBills?.shouldBlink ? COLORS.warningBg : COLORS.softMint}
                      onPress={() => setMoreScreen('upcoming_bills')}
                    />
                  ) : null}
                  <ActionTileCard
                    icon="🛠️"
                    title={t('reportProblem')}
                    subtitle="Snap photo or speak defect"
                    iconBg={COLORS.warningBg}
                    onPress={() => setExistingTab('help')}
                  />
                  <ActionTileCard
                    icon="🧾"
                    title={t('rentAndReceipts')}
                    subtitle="Rent schedule & PDF receipts"
                    iconBg={COLORS.softMint}
                    onPress={() => setExistingTab('my_rent')}
                  />
                  <ActionTileCard
                    icon="💬"
                    title={t('messageLandlord')}
                    subtitle="Direct chat & compound room"
                    iconBg={COLORS.infoBg}
                    onPress={handleOpenDirectLandlordChat}
                  />
                  <ActionTileCard
                    icon="📄"
                    title={t('myAgreement')}
                    subtitle="View, download & acknowledge"
                    iconBg="#EEF4F1"
                    onPress={() => setExistingTab('my_home')}
                  />
                </View>

                {/* Open Repair Tickets Summary */}
                <View style={styles.infoCard}>
                  <View style={styles.headerBetween}>
                    <Text style={{ fontWeight: '800', fontSize: fs(13.5), color: COLORS.charcoal }}>
                      🛠️ Open Repair Tickets ({openTickets.length})
                    </Text>
                    <TouchableOpacity onPress={() => setExistingTab('help')}>
                      <Text style={{ fontWeight: '800', color: COLORS.deepGreen, fontSize: fs(12.5) }}>
                        Open ›
                      </Text>
                    </TouchableOpacity>
                  </View>
                  {openTickets.length === 0 ? (
                    <Text style={{ fontSize: fs(12.5), color: COLORS.slate }}>
                      No open repair tickets on this apartment.
                    </Text>
                  ) : (
                    openTickets.slice(0, 2).map((tk: any) => (
                      <Text key={tk.id} style={{ fontSize: fs(13), fontWeight: '700', color: COLORS.forest }}>
                        • #{tk.ticketNumber}: {tk.title} ({tk.status})
                      </Text>
                    ))
                  )}
                </View>

                {/* Recent Announcements Summary */}
                {announcements.length > 0 ? (
                  <View style={styles.infoCard}>
                    <View style={styles.headerBetween}>
                      <Text style={{ fontWeight: '800', fontSize: fs(13.5), color: COLORS.deepGreen }}>
                        📢 Recent Building Notice
                      </Text>
                      <TouchableOpacity onPress={() => setExistingTab('help')}>
                        <Text style={{ fontWeight: '800', color: COLORS.deepGreen, fontSize: fs(12.5) }}>
                          All Notices ›
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={{ fontSize: fs(14), fontWeight: '800', color: COLORS.charcoal }}>
                      {announcements[0].title}
                    </Text>
                    <Text style={{ fontSize: fs(12.5), color: COLORS.slate }} numberOfLines={2}>
                      {announcements[0].body}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          ) : existingTab === 'my_rent' ? (
            <View style={styles.bodyPad}>
              {hasUpcomingBills ? (
                <TouchableOpacity
                  onPress={() => setMoreScreen('upcoming_bills')}
                  activeOpacity={0.86}
                  style={[
                    styles.infoCard,
                    {
                      borderColor: upcomingBills?.shouldBlink ? '#D97706' : COLORS.emerald,
                      borderWidth: 1.5,
                      backgroundColor: upcomingBills?.shouldBlink ? '#FFFBEB' : COLORS.softMint,
                    },
                  ]}
                >
                  <View style={styles.headerBetween}>
                    <Text
                      style={{ fontWeight: '900', fontSize: fs(14), color: COLORS.forest, flex: 1 }}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      🔔 Upcoming Service Bills (Next 10 Days)
                    </Text>
                    <Text style={{ fontWeight: '900', color: COLORS.deepGreen, fontSize: fs(12.5) }}>
                      Open ›
                    </Text>
                  </View>
                  <Text style={{ fontSize: fs(12), color: COLORS.charcoal }}>
                    {upcomingBills?.shouldBlink
                      ? `${upcomingBills.actionRequiredCount} bill(s) (${formatNaira(
                          upcomingBills.actionRequiredTotalAmount
                        )}) awaiting receipt upload & Mark as Paid.`
                      : `${upcomingBills?.upcomingBills?.length ?? 0} submitted bill(s) awaiting landlord confirmation.`}
                  </Text>
                </TouchableOpacity>
              ) : null}

              <TenantMyRentView
                activeTenancy={activeTenancy}
                obligations={obligations}
                payments={summary?.payments || []}
                receipts={summary?.receipts || []}
              />
            </View>
          ) : existingTab === 'my_home' ? (
            <View style={styles.bodyPad}>
              <TenantMyHomeAndDocsView
                activeTenancy={activeTenancy}
                unitBills={summary?.unitBills || []}
                agreements={summary?.agreements || []}
                sharedDocuments={summary?.tenancyDocuments || []}
                userFullName={`${user.firstName} ${user.lastName}`}
                onRefresh={loadTenantSummary}
              />
            </View>
          ) : (
            <View style={styles.bodyPad}>
              <TenantHelpAndRepairsView
                activeTenancy={activeTenancy}
                maintenanceRequests={summary?.maintenanceRequests || []}
                announcements={announcements}
                prefilledDefect={prefilledDefect}
                onRefresh={loadTenantSummary}
                onMessageLandlord={handleOpenDirectLandlordChat}
              />
            </View>
          )
        ) : (
          /* =====================================================================
             STATE B: PROSPECTIVE TENANT / HOUSE SEEKER (NO ACTIVE TENANCY)
             Lease-only tabs (`My Rent`, `My Home`) are strictly hidden! (BR-TNT-001)
             ===================================================================== */
          seekerTab === 'home' ? (
            <View style={styles.bodyPad}>
              {netNotice ? (
                <OfflineOrErrorBanner
                  message={netNotice.text}
                  isCachedFallback={netNotice.isCached}
                  onRetry={handleRefresh}
                />
              ) : null}

              <VoiceMicBanner
                title="Tap Mic to Search Homes by Voice"
                subtitle='Say "Find a 2-bedroom flat in Ikeja under ₦3 million"'
                onPress={() => setVoiceModalOpen(true)}
              />

              {/* 4 Mandatory Prospective Tenant Cards (BR-TNT-001) */}
              <View style={{ gap: 10 }}>
                <ActionTileCard
                  fullWidth
                  icon="🤖"
                  title="AI House Hunting"
                  subtitle="Natural-language property discovery with strict Nigerian State filtering & match scores"
                  badgeText="Pay-As-You-Go"
                  iconBg={COLORS.softMint}
                  onPress={() => setSeekerTab('ai_search')}
                />
                <ActionTileCard
                  fullWidth
                  icon="🏘️"
                  title="Verified Rentals"
                  subtitle="Browse verified Oga-Landlord apartments with 5-photo galleries & clear charges"
                  badgeText="Free"
                  iconBg={COLORS.infoBg}
                  onPress={() => setSeekerTab('rentals')}
                />
                <ActionTileCard
                  fullWidth
                  icon="⚖️"
                  title="Fair-Rent Check"
                  subtitle="Check whether a quoted rent in any State, LGA or neighbourhood is Low, Fair or High"
                  badgeText="Instant"
                  iconBg={COLORS.warningBg}
                  onPress={() => setSeekerTab('fair_rent')}
                />
                <ActionTileCard
                  fullWidth
                  icon="🔑"
                  title="Activate Invitation Code"
                  subtitle="Have a code from your landlord? Enter it here to unlock your 100% free tenant portal"
                  badgeText="100% Free"
                  iconBg={COLORS.softMint}
                  onPress={() => setMoreScreen('activate_invite')}
                />
              </View>
            </View>
          ) : seekerTab === 'ai_search' ? (
            <View style={styles.bodyPad}>
              <TenantAiHouseHuntingView
                userId={user.id}
                initialSearchPrompt={aiSearchSignal}
                onOpenCredits={() => setMoreScreen('credits')}
              />
            </View>
          ) : seekerTab === 'rentals' ? (
            <View style={styles.bodyPad}>
              <TenantDirectoryAndFairRentView initialMode="directory" />
            </View>
          ) : (
            <View style={styles.bodyPad}>
              <TenantDirectoryAndFairRentView initialMode="fair_rent" />
            </View>
          )
        )}
      </ScrollView>

      {/* ADAPTIVE BOTTOM NAVIGATION BAR */}
      <View style={styles.bottomBar}>
        {(hasActiveTenancy
          ? [
              { key: 'home', icon: 'home', label: t('navHome') },
              { key: 'my_rent', icon: 'file-text', label: t('navMyRent') },
              { key: 'my_home', icon: 'key', label: t('navMyHome') },
              { key: 'help', icon: 'tool', label: t('navHelp') },
            ]
          : [
              { key: 'home', icon: 'home', label: t('navHome') },
              { key: 'ai_search', icon: 'cpu', label: t('navAiSearch') },
              { key: 'rentals', icon: 'compass', label: t('navRentals') },
              { key: 'fair_rent', icon: 'bar-chart-2', label: t('navFairRent') },
            ]
        ).map((item) => {
          const active =
            !moreScreen &&
            (hasActiveTenancy ? existingTab === item.key : seekerTab === item.key);
          return (
            <TouchableOpacity
              key={item.key}
              accessible
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                setMoreScreen(null);
                if (hasActiveTenancy) setExistingTab(item.key as ExistingTenantTab);
                else setSeekerTab(item.key as HouseSeekerTab);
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
          accessibilityLabel="More options"
          onPress={() => {
            setNotifModalOpen(false);
            setVoiceModalOpen(false);
            setLangModalOpen(false);
            setTenancySwitcherOpen(false);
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
  headerMainBtn: {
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
  headerTitle: {
    color: COLORS.white,
    fontWeight: '700',
    lineHeight: 17,
  },
  headerSub: {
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
  heroMetricBox: {
    flex: 1,
    backgroundColor: 'rgba(9, 34, 27, 0.52)',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 10,
    gap: 2,
  },
  heroMicro: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.lightMint,
  },
  heroVal: {
    color: COLORS.white,
    fontWeight: '800',
  },
  bodyPad: {
    padding: 14,
    gap: 13,
  },
  directBanner: {
    backgroundColor: COLORS.warningBg,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E6D7B8',
    padding: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tilesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  infoCard: {
    padding: 14,
    gap: 6,
    ...FLAT_GLOSS.card,
  },
  backPill: {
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
