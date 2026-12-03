import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import * as signalR from '@microsoft/signalr';
import {
  ArrowLeft,
  ArrowUp,
  Bath,
  BedDouble,
  Bell,
  BellRing,
  Bot,
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  Coins,
  Compass,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Home,
  Images,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  MessageSquare,
  Paperclip,
  PanelLeft,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  UserCircle2,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { BrandLogo } from '@shared-ui/BrandLogo';
import { ActionButton } from '@shared-ui/ActionButton';
import { ImageSlideLightbox } from '@shared-ui/ImageSlideLightbox';
import { ChatGptMarkdownStream } from '@shared-ui/ChatGptMarkdownStream';
import {
  CHAT_ALLOWED_ACCEPT,
  ChatStagedAttachmentsTray,
  ChatTypingIndicatorBanner,
  WhatsAppConversationRow,
  WhatsAppMessageStream,
  getWhatsAppInitials,
  getWhatsAppSenderColor,
  revokeStagedChatFiles,
  StagedChatAttachment,
  uploadStagedChatAttachments,
  validateAndStageChatFiles,
} from '@shared-ui/ChatAttachmentWidgets';
import { ModalErrorAlert, StatusBanner, formatErrorMessage, parseApiErrorResponse } from '@shared-ui/StatusBanner';
import { useStyledPrompt, useWarningConfirm } from '@shared-ui/WarningConfirmDialog';
import { ValuationBadge, ConfidenceBadge } from '@shared-ui/ValuationBadges';
import { formatNaira } from '@shared-ui/tokens';
import {
  formatAgreementStatus,
  formatMaintenanceStatus,
  formatTenancyStatus,
  isTenancyOngoing,
} from '@shared-ui/humanise';
import { API_BASE, apiFetch, HUB_URL } from '../lib/api';
import { CheckoutInput, SupportedPaymentProvider, UnifiedCheckoutConfig } from '../lib/checkout';
import {
  HostedCheckoutConfirmDialog,
  UnifiedPaymentCheckoutBar,
} from '../components/UnifiedPaymentCheckoutBar';
import { useAuth } from '../context/AuthContext';
import { useRuntimeMode } from '../hooks/useRuntimeMode';
import { useNigeriaLocations } from '../hooks/useNigeriaLocations';
import {
  TenantUpcomingBillsModule,
  TenantUpcomingBillsPayload,
} from '../components/TenantUpcomingBillsModule';
import { PaidPaymentsHistoryModule } from '../components/PaidPaymentsHistoryModule';
import { hideRepairCost, isRepairCostOnlyUpdate } from '../lib/tenantPrivacy';
import { getAccessToken } from '../lib/tokenStore';

interface UploadedPhotoDraft {
  localId: string;
  file?: File;
  objectKey?: string;
  previewUrl: string;
  fileName: string;
}

type TenantSection =
  | 'dashboard'
  | 'my-tenancy'
  | 'activate-invitation'
  | 'agreements'
  | 'upcoming-bills'
  | 'paid-payments'
  | 'payments'
  | 'maintenance'
  | 'announcements'
  | 'chat-room'
  | 'messages'
  | 'notifications'
  | 'ai-assistant'
  | 'house-hunting'
  | 'credits';

interface TenantNavItem {
  id: TenantSection;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  pageTitle: string;
  requiresTenancy?: boolean;
}

interface TenantNavGroup {
  groupKey: string;
  groupLabel: string;
  parentIcon: React.ComponentType<{ className?: string }>;
  items: TenantNavItem[];
}

const TENANT_NAV_GROUPS: TenantNavGroup[] = [
  {
    groupKey: 'overview-tenancy',
    groupLabel: 'Overview & Tenancy',
    parentIcon: Home,
    items: [
      {
        id: 'dashboard',
        icon: Home,
        label: 'Dashboard',
        pageTitle: 'Tenant Dashboard',
      },
      {
        id: 'activate-invitation',
        icon: KeyRound,
        label: 'Activate Invitation Code',
        pageTitle: 'Activate Tenancy Invitation Code',
      },
      {
        id: 'my-tenancy',
        icon: Building2,
        label: 'My Tenancy & Property',
        pageTitle: 'My Tenancy & Apartment Details',
        requiresTenancy: true,
      },
      {
        id: 'agreements',
        icon: FileText,
        label: 'Tenancy Agreements',
        pageTitle: 'My Tenancy Agreements',
        requiresTenancy: true,
      },
    ],
  },
  {
    groupKey: 'payments-records',
    groupLabel: 'Payments & Records',
    parentIcon: CreditCard,
    items: [
      {
        id: 'upcoming-bills',
        icon: BellRing,
        label: 'Upcoming Bills',
        pageTitle: 'Upcoming Service Charges & Bills (Next 10 Days)',
        requiresTenancy: true,
      },
      {
        id: 'paid-payments',
        icon: CheckCircle2,
        label: 'Paid Payments',
        pageTitle: 'Paid Rent & Bill Payments',
        requiresTenancy: true,
      },
      {
        id: 'payments',
        icon: CreditCard,
        label: 'Payments & Receipts',
        pageTitle: 'Rent Schedule, Payment History & Official Receipts',
        requiresTenancy: true,
      },
    ],
  },
  {
    groupKey: 'community-support',
    groupLabel: 'Community & Operations',
    parentIcon: Users,
    items: [
      {
        id: 'maintenance',
        icon: Wrench,
        label: 'Maintenance Requests',
        pageTitle: 'Maintenance & Repair Requests',
        requiresTenancy: true,
      },
      {
        id: 'announcements',
        icon: Megaphone,
        label: 'Announcements',
        pageTitle: 'Property & Estate Announcements',
        requiresTenancy: true,
      },
      {
        id: 'chat-room',
        icon: Users,
        label: 'Property Chat Room',
        pageTitle: 'Property Residents & Management Chat Room',
        requiresTenancy: true,
      },
      {
        id: 'messages',
        icon: MessageSquare,
        label: 'Message Landlord',
        pageTitle: 'Direct Messages with Landlord / Manager',
        requiresTenancy: true,
      },
      {
        id: 'notifications',
        icon: Bell,
        label: 'Notifications',
        pageTitle: 'Notifications & Alert Preferences',
      },
    ],
  },
  {
    groupKey: 'ai-intelligence',
    groupLabel: 'AI & House Hunting',
    parentIcon: Sparkles,
    items: [
      {
        id: 'ai-assistant',
        icon: Bot,
        label: 'AI Assistant',
        pageTitle: 'AI House-Hunting Assistant',
      },
      {
        id: 'house-hunting',
        icon: Compass,
        label: 'House Hunting & Rent Check',
        pageTitle: 'Verified Rentals & Fair-Rent Check',
      },
      {
        id: 'credits',
        icon: Coins,
        label: 'AI Credits',
        pageTitle: 'AI Credits & Usage History',
      },
    ],
  },
];

interface TenantAiTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  domain?: 'Agreement' | 'HouseHunting';
  modelUsed?: string;
  toolsExecuted?: string[];
  recommendedAds?: any[];
  followUpPrompts?: string[];
  disclaimer?: string;
  creditsUsed?: number;
  remainingCreditBalance?: number;
  createdAt: string;
}

interface TenantAiThread {
  id: string;
  title: string;
  updatedAt: string;
  domain: 'Agreement' | 'HouseHunting';
  messages: TenantAiTurn[];
}

export const TenantPortalPage: React.FC = () => {
  const { user, loading, logout, refreshMe } = useAuth();
  const { isLiveMode } = useRuntimeMode();
  const { states: nigeriaStates, getLgasForState } = useNigeriaLocations();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = (searchParams.get('tab') as TenantSection) || 'dashboard';
  const [section, setSection] = useState<TenantSection>(
    TENANT_NAV_GROUPS.some((g) => g.items.some((i) => i.id === initialTab))
      ? initialTab
      : 'dashboard'
  );
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  // Notification & Profile Dropdowns in Top-Right Header
  const [tenantNotifOpen, setTenantNotifOpen] = useState<boolean>(false);
  const tenantNotifMenuRef = useRef<HTMLDivElement | null>(null);
  const [profileOpen, setProfileOpen] = useState<boolean>(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const [summary, setSummary] = useState<any | null>(null);
  const [summaryLoaded, setSummaryLoaded] = useState<boolean>(false);
  const [selectedTenancyId, setSelectedTenancyId] = useState<string>('');
  const [banner, setBanner] = useState<string | null>(null);
  const [upcomingBillsData, setUpcomingBillsData] = useState<TenantUpcomingBillsPayload | null>(
    null
  );
  const [upcomingBillsLoading, setUpcomingBillsLoading] = useState<boolean>(false);
  const [paidPaymentsRefreshKey, setPaidPaymentsRefreshKey] = useState<number>(0);

  // Credits & Top-Up State
  const [creditWallet, setCreditWallet] = useState<any | null>(null);
  const [creditConfig, setCreditConfig] = useState<any | null>(null);
  const [creditsToBuy, setCreditsToBuy] = useState<number>(50);
  const [buyingCredits, setBuyingCredits] = useState<boolean>(false);
  const [creditGatewayProvider, setCreditGatewayProvider] =
    useState<SupportedPaymentProvider>('Paystack');
  const [creditCheckoutCfg, setCreditCheckoutCfg] = useState<UnifiedCheckoutConfig | null>(null);
  const [pendingCreditCheckout, setPendingCreditCheckout] = useState<{
    title: string;
    input: CheckoutInput;
  } | null>(null);

  // Maintenance Form State
  const [mntTitle, setMntTitle] = useState('');
  const [mntDesc, setMntDesc] = useState('');
  const [mntCategory, setMntCategory] = useState('Plumbing');
  const [mntPhotos, setMntPhotos] = useState<UploadedPhotoDraft[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Communications: Direct Landlord Messaging & Property Chat Room
  const [conversations, setConversations] = useState<any[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [convMessages, setConvMessages] = useState<any[]>([]);
  const [msgText, setMsgText] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newInitialMsg, setNewInitialMsg] = useState('');
  const [newThreadOpen, setNewThreadOpen] = useState(false);

  const [chatRoomConv, setChatRoomConv] = useState<any | null>(null);
  const [chatRoomMessages, setChatRoomMessages] = useState<any[]>([]);
  const [chatRoomInput, setChatRoomInput] = useState('');
  const [chatRoomScope, setChatRoomScope] = useState<'Portfolio' | 'Property'>('Portfolio');
  const [joiningRoom, setJoiningRoom] = useState(false);
  const [fellowTenants, setFellowTenants] = useState<any[]>([]);
  const [loadingFellows, setLoadingFellows] = useState(false);
  const [startingPeerId, setStartingPeerId] = useState<string | null>(null);
  const selectedConvIdRef = useRef<string | null>(null);
  const chatRoomConvIdRef = useRef<string | null>(null);
  const tenantHubConnRef = useRef<signalR.HubConnection | null>(null);
  const directMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const roomMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const directFileInputRef = useRef<HTMLInputElement | null>(null);
  const roomFileInputRef = useRef<HTMLInputElement | null>(null);
  const [directStagedFiles, setDirectStagedFiles] = useState<StagedChatAttachment[]>([]);
  const [roomStagedFiles, setRoomStagedFiles] = useState<StagedChatAttachment[]>([]);
  const [sendingDirectMsg, setSendingDirectMsg] = useState(false);
  const [sendingRoomMsg, setSendingRoomMsg] = useState(false);
  const [tenantMobileThreadOpen, setTenantMobileThreadOpen] = useState(false);
  const [roomNeighborsOpen, setRoomNeighborsOpen] = useState(false);
  const [tenantChatSearch, setTenantChatSearch] = useState('');
  const [tenantChatFilter, setTenantChatFilter] = useState<'all' | 'unread'>('all');
  const [tenantTypingByConv, setTenantTypingByConv] = useState<
    Record<string, Record<string, { name: string; expiresAt: number }>>
  >({});
  const tenantLastTypingRef = useRef<Record<string, number>>({});
  const tenantTypingStopTimersRef = useRef<Record<string, number>>({});

  // Notifications & Preferences
  const [notifications, setNotifications] = useState<any[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<any>({
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    smsEnabled: false,
    whatsAppEnabled: false,
  });

  // Multi-Thread Tenant AI House-Hunting Assistant State
  const aiStorageKey = `ogl_tenant_portal_ai_threads_${user?.id || 'guest'}`;
  const [aiThreads, setAiThreads] = useState<TenantAiThread[]>(() => {
    try {
      const saved = localStorage.getItem(aiStorageKey);
      const parsed = saved ? JSON.parse(saved) : null;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((t: any) => ({ ...t, domain: 'HouseHunting' as const }));
      }
    } catch {
      // ignore
    }
    return [
      {
        id: `t-thread-${Date.now()}`,
        title: 'New conversation',
        updatedAt: 'Just now',
        domain: 'HouseHunting',
        messages: [],
      },
    ];
  });
  const [activeAiThreadId, setActiveAiThreadId] = useState<string>('');
  const [aiSidebarOpen, setAiSidebarOpen] = useState<boolean>(true);
  const [aiDomain, setAiDomain] = useState<'Agreement' | 'HouseHunting'>('HouseHunting');
  const [aiSelectedState, setAiSelectedState] = useState<string>(
    () => sessionStorage.getItem('ogl_tenant_ai_selected_state') || ''
  );
  const [aiInput, setAiInput] = useState<string>('');
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiStatusText, setAiStatusText] = useState<string>('Thinking…');
  const [typingBotId, setTypingBotId] = useState<string | null>(null);
  const [sseBotId, setSseBotId] = useState<string | null>(null);
  const { requestWarningConfirm, warningDialogNode } = useWarningConfirm();
  const { requestStyledPrompt, styledPromptNode } = useStyledPrompt();
  const aiEndRef = useRef<HTMLDivElement | null>(null);

  // House Hunting & Fair-Rent Check State (Consolidated into Tenant Portal)
  const [hhQuery, setHhQuery] = useState<string>(() => searchParams.get('query') || '');
  const [hhState, setHhState] = useState<string>(() => searchParams.get('state') || '');
  const [hhBedrooms, setHhBedrooms] = useState<string>(() => searchParams.get('bedrooms') || '');
  const [hhMaxRent, setHhMaxRent] = useState<string>('');
  const [hhListings, setHhListings] = useState<any[]>([]);
  const [hhTotalCount, setHhTotalCount] = useState<number>(0);
  const [hhSearching, setHhSearching] = useState<boolean>(false);

  const [evalState, setEvalState] = useState<string>('Lagos');
  const [evalCity, setEvalCity] = useState<string>('Eti-Osa');
  const [evalNeighbourhood, setEvalNeighbourhood] = useState<string>('Lekki Phase 1');
  const [evalBedrooms, setEvalBedrooms] = useState<number>(2);
  const [evalRent, setEvalRent] = useState<number>(3500000);
  const [evalResult, setEvalResult] = useState<any | null>(null);
  const [evalLoading, setEvalLoading] = useState<boolean>(false);

  const [lightbox, setLightbox] = useState<{
    open: boolean;
    images: string[];
    initialIndex: number;
    title: string;
    subtitle?: string;
    sourceUrl?: string;
  }>({ open: false, images: [], initialIndex: 0, title: '' });

  const switchSection = (next: TenantSection) => {
    setSection(next);
    setMobileMenuOpen(false);
    setSearchParams({ tab: next }, { replace: true });
    const parent = TENANT_NAV_GROUPS.find((g) => g.items.some((i) => i.id === next));
    if (parent && collapsedGroups[parent.groupKey]) {
      setCollapsedGroups((prev) => ({ ...prev, [parent.groupKey]: false }));
    }
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
      if (tenantNotifMenuRef.current && !tenantNotifMenuRef.current.contains(e.target as Node)) {
        setTenantNotifOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileOpen(false);
        setTenantNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(aiStorageKey, JSON.stringify(aiThreads.slice(0, 25)));
    } catch {
      // ignore
    }
  }, [aiThreads, aiStorageKey]);

  const loadAllTenantData = async () => {
    try {
      const [res, walletRes, cfgRes, convsRes, notifsRes, prefsRes] = await Promise.all([
        apiFetch<any>('/tenant-portal/summary'),
        apiFetch<any>('/ai-credits/my-wallet').catch(() => null),
        apiFetch<any>('/ai-credits/config').catch(() => ({
          pricePerCreditNgn: 50,
          minCreditPurchase: 10,
        })),
        apiFetch<any[]>('/conversations').catch(() => []),
        apiFetch<any[]>('/notifications').catch(() => []),
        apiFetch<any>('/notifications/preferences').catch(() => null),
      ]);
      setSummary(res);
      setSummaryLoaded(true);
      setCreditWallet(walletRes);
      setCreditConfig(cfgRes);
      const directConvs = (convsRes || []).filter(
        (c: any) =>
          c.conversationType !== 'GroupChatroom' &&
          c.conversationType !== 3 &&
          c.conversationType !== 'PropertyChatRoom'
      );
      setConversations(directConvs);
      if (directConvs.length > 0 && !selectedConvId) {
        setSelectedConvId(directConvs[0].id);
      }
      setNotifications(notifsRes || []);
      if (prefsRes) setNotifPrefs(prefsRes);

      const activeList = (res?.tenancies || []).filter(
        (t: any) =>
          (t.status === 'Active' || t.status === 'ExpiringSoon') &&
          (!t.endDateUtc || new Date(t.endDateUtc).getTime() >= Date.now())
      );
      if (activeList.length > 0 && !selectedTenancyId) {
        setSelectedTenancyId(activeList[0].id);
      } else if (activeList.length === 0) {
        setSelectedTenancyId('');
        setAiDomain('HouseHunting');
      }
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  useEffect(() => {
    if (loading) return;
    if (!user) {
      navigate('/login');
      return;
    }
    if (user.organisations && user.organisations.length > 0) {
      navigate('/landlord', { replace: true });
      return;
    }
    loadAllTenantData();
  }, [user, loading]);

  const allTenancies: any[] = summary?.tenancies || [];
  const ongoingTenancies: any[] = allTenancies.filter(
    (t) =>
      (t.status === 'Active' || t.status === 'ExpiringSoon') &&
      (!t.endDateUtc || new Date(t.endDateUtc).getTime() >= Date.now())
  );
  const hasActiveTenancy: boolean = summaryLoaded
    ? Boolean(summary?.hasActiveTenancy ?? ongoingTenancies.length > 0)
    : Boolean(user?.hasActiveTenancy);
  const pendingInvitations: any[] = summary?.pendingInvitations || [];
  const activeTenancy = hasActiveTenancy
    ? ongoingTenancies.find((t) => t.id === selectedTenancyId) || ongoingTenancies[0] || null
    : null;
  const hasBillsIn10DayWindow = Boolean(
    hasActiveTenancy &&
      (upcomingBillsData?.upcomingBills || []).some((b) => b.isWithin10Days || b.isOverdue)
  );
  const activeUnitBills: any[] = (summary?.unitBills || []).filter(
    (b: any) => activeTenancy && b.unitId === activeTenancy.unitId
  );

  useEffect(() => {
    if (!hasActiveTenancy && aiDomain === 'Agreement') {
      setAiDomain('HouseHunting');
    }
  }, [hasActiveTenancy, aiDomain]);

  useEffect(() => {
    if (section === 'upcoming-bills' && upcomingBillsData !== null && !hasBillsIn10DayWindow) {
      switchSection('dashboard');
    }
  }, [section, upcomingBillsData, hasBillsIn10DayWindow]);

  const [inviteCodeInput, setInviteCodeInput] = useState(
    () => sessionStorage.getItem('ogl_pending_invite_code') || ''
  );

  useEffect(() => {
    selectedConvIdRef.current = selectedConvId;
  }, [selectedConvId]);

  useEffect(() => {
    chatRoomConvIdRef.current = chatRoomConv?.id || null;
  }, [chatRoomConv?.id]);

  useEffect(() => {
    if (section === 'messages') {
      directMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [convMessages.length, section]);

  useEffect(() => {
    if (section === 'chat-room') {
      roomMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatRoomMessages.length, section]);

  const refreshDirectConversations = async () => {
    try {
      const convsRes = await apiFetch<any[]>('/conversations');
      const directConvs = (convsRes || []).filter(
        (c: any) =>
          c.conversationType !== 'GroupChatroom' &&
          c.conversationType !== 3 &&
          c.conversationType !== 'PropertyChatRoom'
      );
      setConversations(directConvs);
      if (directConvs.length > 0 && !selectedConvIdRef.current) {
        setSelectedConvId(directConvs[0].id);
      }
      return directConvs;
    } catch {
      return [];
    }
  };

  const loadFellowTenants = async (tenancyId: string) => {
    setLoadingFellows(true);
    try {
      const peers = await apiFetch<any[]>(
        `/tenant-portal/fellow-tenants?tenancyId=${encodeURIComponent(tenancyId)}`
      );
      setFellowTenants(Array.isArray(peers) ? peers : []);
    } catch {
      setFellowTenants([]);
    } finally {
      setLoadingFellows(false);
    }
  };

  const loadTenantUpcomingBills = async (tenancyIdOverride?: string) => {
    setUpcomingBillsLoading(true);
    try {
      const qs = tenancyIdOverride ? `?tenancyId=${encodeURIComponent(tenancyIdOverride)}` : '';
      const billsRes = await apiFetch<TenantUpcomingBillsPayload>(
        `/tenant-portal/upcoming-bills${qs}`
      );
      setUpcomingBillsData(billsRes);
    } catch {
      // Keep portal resilient if bills endpoint fails
    } finally {
      setUpcomingBillsLoading(false);
    }
  };

  useEffect(() => {
    if (activeTenancy?.id && hasActiveTenancy) {
      loadFellowTenants(activeTenancy.id);
      loadTenantUpcomingBills(activeTenancy.id);
    } else {
      setFellowTenants([]);
      setUpcomingBillsData(null);
    }
  }, [activeTenancy?.id, hasActiveTenancy]);

  // Unified Real-time SignalR for Tenant (Landlord Direct, Fellow Tenant 1-on-1, Community Rooms & Live Notifications)
  useEffect(() => {
    if (!user) return;
    const conn = new signalR.HubConnectionBuilder()
      .withUrl(HUB_URL, {
        accessTokenFactory: () => getAccessToken() || '',
      })
      .withAutomaticReconnect()
      .build();
    tenantHubConnRef.current = conn;

    const onIncoming = (msg: any) => {
      if (!msg?.id) return;
      if (msg.conversationId === selectedConvIdRef.current) {
        setConvMessages((prev) => (prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]));
      }
      if (msg.conversationId === chatRoomConvIdRef.current) {
        setChatRoomMessages((prev) => (prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]));
      }
      if (msg.conversationId && msg.senderUserId) {
        setTenantTypingByConv((prev) => {
          const convMap = prev[msg.conversationId];
          if (!convMap || !convMap[msg.senderUserId]) return prev;
          const nextConv = { ...convMap };
          delete nextConv[msg.senderUserId];
          return { ...prev, [msg.conversationId]: nextConv };
        });
      }
      if (msg.conversationId !== chatRoomConvIdRef.current) {
        refreshDirectConversations();
      }
    };

    const onUserTyping = (evt: any) => {
      const cId = evt?.conversationId;
      const sId = evt?.senderUserId;
      if (!cId || !sId || sId === user?.id) return;
      setTenantTypingByConv((prev) => {
        const nextConv = { ...(prev[cId] || {}) };
        if (evt.isTyping) {
          nextConv[sId] = {
            name: evt.senderName || 'Participant',
            expiresAt: Date.now() + 4500,
          };
        } else {
          delete nextConv[sId];
        }
        return { ...prev, [cId]: nextConv };
      });
    };

    const onReceiveNotification = (notif?: any) => {
      apiFetch<any[]>('/notifications')
        .then((list) => {
          if (Array.isArray(list)) setNotifications(list);
        })
        .catch(() => {});
      const ev = String(notif?.eventType || notif?.EventType || '').toLowerCase();
      if (hasActiveTenancy) {
        loadTenantUpcomingBills(activeTenancy?.id);
        setPaidPaymentsRefreshKey((k) => k + 1);
        apiFetch<any>('/tenant-portal/summary')
          .then((res) => {
            if (res) setSummary(res);
          })
          .catch(() => {});
        if (ev.includes('billconfirmed') || ev.includes('servicechargerentbillconfirmed')) {
          setBanner('Your bill payment was approved by your landlord and moved to Paid Payments.');
        }
      }
    };

    conn.on('ReceiveConversationMessage', onIncoming);
    conn.on('ReceiveMessage', onIncoming);
    conn.on('UserTyping', onUserTyping);
    conn.on('ReceiveNotification', onReceiveNotification);

    conn
      .start()
      .then(() => {
        if (hasActiveTenancy && selectedConvIdRef.current) {
          conn.invoke('JoinConversation', selectedConvIdRef.current).catch(() => {});
        }
        if (hasActiveTenancy && chatRoomConvIdRef.current) {
          conn.invoke('JoinConversation', chatRoomConvIdRef.current).catch(() => {});
        }
      })
      .catch(() => {});

    return () => {
      tenantHubConnRef.current = null;
      conn.stop();
    };
  }, [user?.id, hasActiveTenancy]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setTenantTypingByConv((prev) => {
        let changed = false;
        const next: typeof prev = {};
        for (const [cid, map] of Object.entries(prev)) {
          const kept: Record<string, { name: string; expiresAt: number }> = {};
          for (const [uidKey, entry] of Object.entries(map)) {
            if (entry.expiresAt > now) {
              kept[uidKey] = entry;
            } else {
              changed = true;
            }
          }
          if (Object.keys(kept).length > 0) next[cid] = kept;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const emitTenantTyping = (convId: string | null | undefined, isTyping: boolean) => {
    if (!convId || !hasActiveTenancy) return;
    const now = Date.now();
    if (isTyping && now - (tenantLastTypingRef.current[convId] || 0) < 1600) return;
    if (isTyping) tenantLastTypingRef.current[convId] = now;

    const myName =
      activeTenancy?.tenantName ||
      `${user?.firstName || ''} ${user?.lastName || ''}`.trim() ||
      'Tenant';

    if (tenantHubConnRef.current?.state === signalR.HubConnectionState.Connected) {
      tenantHubConnRef.current.invoke('SendTyping', convId, myName, isTyping).catch(() => {});
    } else {
      apiFetch(`/conversations/${convId}/typing`, {
        method: 'POST',
        body: JSON.stringify({ isTyping, senderName: myName }),
      }).catch(() => {});
    }
  };

  const handleOpenTenantChatAttachment = async (conversationId: string, att: any) => {
    try {
      if (att?.id) {
        const res = await apiFetch<any>(
          `/conversations/${conversationId}/attachments/${att.id}/url`
        ).catch(() => null);
        if (res?.url) {
          window.open(res.url, '_blank', 'noopener,noreferrer');
          return;
        }
      }
      const fallback = att?.viewUrl || att?.fileUrl;
      if (fallback) window.open(fallback, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      setBanner(err.message || 'Unable to open chat attachment.');
    }
  };

  useEffect(() => {
    if (!selectedConvId || !hasActiveTenancy) {
      setConvMessages([]);
      return;
    }
    if (tenantHubConnRef.current?.state === signalR.HubConnectionState.Connected) {
      tenantHubConnRef.current.invoke('JoinConversation', selectedConvId).catch(() => {});
    }
    // Only mark conversation read when Tenant is viewing the Direct Messages section
    if (section !== 'messages') return;

    apiFetch<any[]>(`/conversations/${selectedConvId}/messages`)
      .then((m) => {
        setConvMessages(m || []);
        setConversations((prev) =>
          prev.map((c) => (c.id === selectedConvId ? { ...c, hasUnread: false } : c))
        );
        apiFetch<any[]>('/notifications')
          .then((list) => {
            if (Array.isArray(list)) setNotifications(list);
          })
          .catch(() => {});
      })
      .catch(() => {});
  }, [selectedConvId, hasActiveTenancy, section]);

  // Auto-join Community Chat Room (Portfolio-wide across same Landlord OR Building-only)
  const ensurePropertyChatRoom = async (
    tenancyToJoin?: any,
    scopeOverride?: 'Portfolio' | 'Property'
  ) => {
    const target = tenancyToJoin || activeTenancy;
    const targetScope = scopeOverride || chatRoomScope;
    if (!target || !hasActiveTenancy) return;
    setJoiningRoom(true);
    try {
      const room = await apiFetch<any>('/tenant-portal/join-property-chatroom', {
        method: 'POST',
        body: JSON.stringify({ tenancyId: target.id, scope: targetScope }),
      });
      setChatRoomConv(room);
      const msgs = await apiFetch<any[]>(`/conversations/${room.id}/messages`).catch(() => []);
      setChatRoomMessages(msgs || []);
      apiFetch<any[]>('/notifications')
        .then((list) => {
          if (Array.isArray(list)) setNotifications(list);
        })
        .catch(() => {});
      if (tenantHubConnRef.current?.state === signalR.HubConnectionState.Connected) {
        tenantHubConnRef.current.invoke('JoinConversation', room.id).catch(() => {});
      }
    } catch (err: any) {
      setBanner(err.message);
    } finally {
      setJoiningRoom(false);
    }
  };

  useEffect(() => {
    if (section === 'chat-room' && activeTenancy && hasActiveTenancy) {
      ensurePropertyChatRoom(activeTenancy, chatRoomScope);
    }
  }, [section, activeTenancy?.id, chatRoomScope, hasActiveTenancy]);

  useEffect(() => {
    if (!hasActiveTenancy || (section !== 'messages' && section !== 'chat-room')) return;
    const timer = window.setInterval(() => {
      if (section === 'messages') {
        refreshDirectConversations();
        if (selectedConvIdRef.current) {
          apiFetch<any[]>(`/conversations/${selectedConvIdRef.current}/messages`)
            .then((m) => {
              if (Array.isArray(m)) setConvMessages(m);
            })
            .catch(() => {});
        }
      } else if (section === 'chat-room' && chatRoomConvIdRef.current) {
        apiFetch<any[]>(`/conversations/${chatRoomConvIdRef.current}/messages`)
          .then((m) => {
            if (Array.isArray(m)) setChatRoomMessages(m);
          })
          .catch(() => {});
      }
    }, 6000);
    return () => window.clearInterval(timer);
  }, [section, hasActiveTenancy]);

  const handleInlineAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCodeInput.trim()) return;
    try {
      await apiFetch('/tenant-invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ invitationToken: inviteCodeInput.trim() }),
      });
      sessionStorage.removeItem('ogl_pending_invite_code');
      setInviteCodeInput('');
      setBanner(
        `Tenancy invitation accepted! Your tenancy email has been updated to ${
          user?.email || 'your account email'
        }, and all tenancy features are now unlocked.`
      );
      await refreshMe().catch(() => {});
      await loadAllTenantData();
      if (section === 'activate-invitation') {
        switchSection('my-tenancy');
      }
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  const runHouseHuntingDirectorySearch = async () => {
    setHhSearching(true);
    try {
      const qs = new URLSearchParams();
      if (hhQuery.trim()) qs.set('query', hhQuery.trim());
      if (hhState) qs.set('state', hhState);
      if (hhBedrooms) qs.set('minBedrooms', hhBedrooms);
      if (hhMaxRent) qs.set('maxRent', hhMaxRent);
      qs.set('pageSize', '24');
      const res = await apiFetch<any>(`/listings?${qs.toString()}`);
      const items = Array.isArray(res?.items) ? res.items : Array.isArray(res) ? res : [];
      setHhListings(items);
      setHhTotalCount(Number(res?.totalCount ?? items.length));
    } catch (err: any) {
      setBanner(err.message || 'Unable to search verified rental listings.');
    } finally {
      setHhSearching(false);
    }
  };

  const handleEvaluateRentBenchmark = async (e: React.FormEvent) => {
    e.preventDefault();
    setEvalLoading(true);
    try {
      const res = await apiFetch<any>('/valuations/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          state: evalState,
          cityOrLga: evalCity,
          neighbourhood: evalNeighbourhood.trim(),
          propertyType: 'FlatApartment',
          bedrooms: Number(evalBedrooms),
          askingRent: Number(evalRent),
        }),
      });
      setEvalResult(res);
    } catch (err: any) {
      setBanner(err.message || 'Unable to evaluate rent benchmark.');
    } finally {
      setEvalLoading(false);
    }
  };

  useEffect(() => {
    if (section === 'house-hunting' && hhListings.length === 0) {
      runHouseHuntingDirectorySearch();
    }
  }, [section]);

  const handleOpenLandlordDirectChat = async () => {
    if (!activeTenancy) {
      setBanner('Link an active tenancy first to message your landlord directly.');
      return;
    }
    try {
      const conv = await apiFetch<any>('/tenant-portal/message-landlord', {
        method: 'POST',
        body: JSON.stringify({ tenancyId: activeTenancy.id }),
      });
      await refreshDirectConversations();
      setSelectedConvId(conv.id);
      setTenantMobileThreadOpen(true);
      setNewThreadOpen(false);
      const msgs = await apiFetch<any[]>(`/conversations/${conv.id}/messages`).catch(() => []);
      setConvMessages(msgs || []);
      switchSection('messages');
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  const handleStartPeerTenantChat = async (peerUserId: string) => {
    if (!activeTenancy) return;
    setStartingPeerId(peerUserId);
    try {
      const conv = await apiFetch<any>('/tenant-portal/message-peer-tenant', {
        method: 'POST',
        body: JSON.stringify({
          tenancyId: activeTenancy.id,
          targetTenantUserId: peerUserId,
        }),
      });
      await refreshDirectConversations();
      setSelectedConvId(conv.id);
      setTenantMobileThreadOpen(true);
      setNewThreadOpen(false);
      setRoomNeighborsOpen(false);
      const msgs = await apiFetch<any[]>(`/conversations/${conv.id}/messages`).catch(() => []);
      setConvMessages(msgs || []);
      switchSection('messages');
    } catch (err: any) {
      setBanner(err.message || 'Unable to open chat with fellow tenant.');
    } finally {
      setStartingPeerId(null);
    }
  };

  const [newThreadError, setNewThreadError] = useState<string | null>(null);

  const handleCreateNewLandlordThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenancy || !newInitialMsg.trim()) return;
    setNewThreadError(null);
    try {
      const conv = await apiFetch<any>('/tenant-portal/message-landlord', {
        method: 'POST',
        body: JSON.stringify({
          tenancyId: activeTenancy.id,
          subject: newSubject.trim() || null,
          initialMessage: newInitialMsg.trim(),
        }),
      });
      setNewSubject('');
      setNewInitialMsg('');
      setNewThreadError(null);
      setNewThreadOpen(false);
      await loadAllTenantData();
      setSelectedConvId(conv.id);
    } catch (err: any) {
      setNewThreadError(formatErrorMessage(err, 'Unable to start conversation with your landlord.'));
    }
  };

  const handleSendDirectMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !selectedConvId ||
      (!msgText.trim() && directStagedFiles.length === 0) ||
      sendingDirectMsg
    )
      return;
    const text = msgText.trim();
    const filesToSend = [...directStagedFiles];
    setMsgText('');
    setDirectStagedFiles([]);
    setSendingDirectMsg(true);
    if (tenantTypingStopTimersRef.current[selectedConvId]) {
      window.clearTimeout(tenantTypingStopTimersRef.current[selectedConvId]);
    }
    emitTenantTyping(selectedConvId, false);
    try {
      const token = getAccessToken() || '';
      const uploadedAtts =
        filesToSend.length > 0
          ? await uploadStagedChatAttachments(
              API_BASE,
              selectedConvId,
              filesToSend,
              { Authorization: `Bearer ${token}` },
              parseApiErrorResponse
            )
          : [];

      const sent = await apiFetch<any>(`/conversations/${selectedConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: text,
          attachments: uploadedAtts.length > 0 ? uploadedAtts : undefined,
        }),
      });
      revokeStagedChatFiles(filesToSend);
      setConvMessages((prev) =>
        prev.some((x) => x.id === sent.id) ? prev : [...prev, sent]
      );
      refreshDirectConversations();
    } catch (err: any) {
      setMsgText(text);
      setDirectStagedFiles(filesToSend);
      setBanner(err.message);
    } finally {
      setSendingDirectMsg(false);
    }
  };

  const handleSendChatRoomMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !chatRoomConv?.id ||
      (!chatRoomInput.trim() && roomStagedFiles.length === 0) ||
      sendingRoomMsg
    )
      return;
    const text = chatRoomInput.trim();
    const filesToSend = [...roomStagedFiles];
    const roomId = chatRoomConv.id;
    setChatRoomInput('');
    setRoomStagedFiles([]);
    setSendingRoomMsg(true);
    if (tenantTypingStopTimersRef.current[roomId]) {
      window.clearTimeout(tenantTypingStopTimersRef.current[roomId]);
    }
    emitTenantTyping(roomId, false);
    try {
      const token = getAccessToken() || '';
      const uploadedAtts =
        filesToSend.length > 0
          ? await uploadStagedChatAttachments(
              API_BASE,
              roomId,
              filesToSend,
              { Authorization: `Bearer ${token}` },
              parseApiErrorResponse
            )
          : [];

      const sent = await apiFetch<any>(`/conversations/${roomId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: text,
          attachments: uploadedAtts.length > 0 ? uploadedAtts : undefined,
        }),
      });
      revokeStagedChatFiles(filesToSend);
      setChatRoomMessages((prev) =>
        prev.some((x) => x.id === sent.id) ? prev : [...prev, sent]
      );
    } catch (err: any) {
      setChatRoomInput(text);
      setRoomStagedFiles(filesToSend);
      setBanner(err.message);
    } finally {
      setSendingRoomMsg(false);
    }
  };

  const handleDownloadReceipt = async (receiptId: string, receiptNumber: string) => {
    try {
      const token = getAccessToken() || '';
      const res = await fetch(`${API_BASE}/receipts/${receiptId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Unable to download receipt.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${receiptNumber || 'Official-Receipt'}.html`;
      a.click();
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  const handlePhotoFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !activeTenancy) return;

    const stagedBatch: UploadedPhotoDraft[] = files.map((file, idx) => ({
      localId: `mnt-draft-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      fileName: file.name,
    }));

    setMntPhotos((prev) => [...prev, ...stagedBatch]);
    setBanner(
      `Staged ${stagedBatch.length} photo(s) for local preview. They will be published to Google Cloud only when you submit your request.`
    );
    e.target.value = '';
  };

  const handleSubmitMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenancy) return;

    setUploadingPhoto(true);
    try {
      const token = getAccessToken() || '';
      const publishedObjectKeys: string[] = [];

      for (const draft of mntPhotos) {
        if (draft.objectKey) {
          publishedObjectKeys.push(draft.objectKey);
          continue;
        }
        if (!draft.file) continue;

        const fd = new FormData();
        fd.append('file', draft.file);
        const resp = await fetch(
          `${API_BASE}/maintenance/upload-photo?tenancyId=${activeTenancy.id}`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
            body: fd,
          }
        );
        const json = await resp.json().catch(() => null);
        if (!resp.ok || (json && json.success === false)) {
          throw new Error(
            parseApiErrorResponse(json, resp.status, `Could not publish image "${draft.fileName}".`)
          );
        }
        const d = json?.data ?? json;
        if (d?.objectKey) {
          publishedObjectKeys.push(d.objectKey);
        }
      }

      const res = await apiFetch<any>('/maintenance', {
        method: 'POST',
        body: JSON.stringify({
          tenancyId: activeTenancy.id,
          category: mntCategory,
          priority: 'Medium',
          title: mntTitle,
          description: mntDesc,
          photoUrls: publishedObjectKeys,
        }),
      });

      mntPhotos.forEach((p) => {
        if (p.file && p.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(p.previewUrl);
        }
      });
      setMntTitle('');
      setMntDesc('');
      setMntPhotos([]);
      setBanner(
        res.isSafetyCriticalEscalated
          ? `Urgent Safety Issue Reported: ${res.aiUrgencyRationale}`
          : `Maintenance request #${res.ticketNumber} published and submitted to your landlord.`
      );
      await loadAllTenantData();
    } catch (err: any) {
      setBanner(err.message || 'Unable to submit maintenance request.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleOpenAgreement = async (agreementId: string) => {
    try {
      const info = await apiFetch<any>(`/agreements/${agreementId}/file-url`);
      if (info?.isUploadedFile && info?.url) {
        window.open(info.url, '_blank', 'noopener,noreferrer');
        return;
      }
      const token = getAccessToken();
      const res = await fetch(`${API_BASE}/agreements/${agreementId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = info?.fileName || 'Tenancy-Agreement.md';
      a.click();
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  // --- ChatGPT-Style Tenant AI Assistant Handlers ---
  const currentAiThread =
    aiThreads.find((t) => t.id === activeAiThreadId) || aiThreads[0] || null;
  const currentAiMessages: TenantAiTurn[] = currentAiThread?.messages || [];

  useEffect(() => {
    if (section === 'ai-assistant') {
      aiEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [currentAiMessages.length, aiLoading, section]);

  const handleNewTenantAiThread = () => {
    if (aiLoading) return;
    if (currentAiThread && currentAiThread.messages.length === 0) {
      setActiveAiThreadId(currentAiThread.id);
      return;
    }
    const next: TenantAiThread = {
      id: `t-thread-${Date.now()}`,
      title: 'New conversation',
      updatedAt: 'Just now',
      domain: aiDomain,
      messages: [],
    };
    setAiThreads((prev) => [next, ...prev]);
    setActiveAiThreadId(next.id);
    setTypingBotId(null);
    setSseBotId(null);
  };

  const handleDeleteTenantAiThread = (threadId: string, threadTitle?: string) => {
    requestWarningConfirm({
      title: 'Delete AI Conversation',
      itemLabel: threadTitle || 'Conversation Thread',
      description: 'Are you sure you want to delete this AI Assistant conversation?',
      warningNote:
        'All messages and property recommendations in this conversation thread will be permanently removed.',
      confirmText: 'Delete Conversation',
      onConfirm: () => {
        setAiThreads((prev) => {
          const rem = prev.filter((t) => t.id !== threadId);
          if (rem.length === 0) {
            const fresh: TenantAiThread = {
              id: `t-thread-${Date.now()}`,
              title: 'New conversation',
              updatedAt: 'Just now',
              domain: aiDomain,
              messages: [],
            };
            setActiveAiThreadId(fresh.id);
            return [fresh];
          }
          if (activeAiThreadId === threadId) setActiveAiThreadId(rem[0].id);
          return rem;
        });
      },
    });
  };

  const handleSendTenantAiPrompt = async (
    overridePrompt?: string,
    _overrideDomain?: 'Agreement' | 'HouseHunting'
  ) => {
    const msg = (overridePrompt ?? aiInput).trim();
    if (!msg || aiLoading) return;

    const effectiveDomain: 'HouseHunting' = 'HouseHunting';
    const balance = Number(creditWallet?.balanceCredits ?? 0);
    if (balance <= 0) {
      setBanner('Please top up AI Credits first to use the AI Assistant.');
      switchSection('credits');
      return;
    }

    const threadId = currentAiThread?.id || `t-thread-${Date.now()}`;
    const historyPayload = currentAiMessages
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userTurn: TenantAiTurn = {
      id: `usr-${Date.now()}`,
      role: 'user',
      content: msg,
      domain: effectiveDomain,
      createdAt: nowTime,
    };

    setAiThreads((prev) => {
      const exists = prev.some((t) => t.id === threadId);
      if (!exists) {
        return [
          {
            id: threadId,
            title: msg.length > 42 ? `${msg.slice(0, 42)}…` : msg,
            updatedAt: nowTime,
            domain: effectiveDomain,
            messages: [userTurn],
          },
          ...prev,
        ];
      }
      return prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              title:
                t.messages.length === 0 ? (msg.length > 42 ? `${msg.slice(0, 42)}…` : msg) : t.title,
              updatedAt: nowTime,
              domain: effectiveDomain,
              messages: [...t.messages, userTurn],
            }
          : t
      );
    });

    if (!overridePrompt) setAiInput('');
    setAiLoading(true);
    setAiStatusText('Finding matching homes and checking local rents…');

    const botTurnId = `bot-${Date.now() + 1}`;
    const upsertBotTurn = (updater: (existing?: TenantAiTurn) => TenantAiTurn) => {
      setAiThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          const hasBot = t.messages.some((m) => m.id === botTurnId);
          const nextBot = updater(t.messages.find((m) => m.id === botTurnId));
          return {
            ...t,
            updatedAt: nextBot.createdAt,
            messages: hasBot
              ? t.messages.map((m) => (m.id === botTurnId ? nextBot : m))
              : [...t.messages, nextBot],
          };
        })
      );
    };

    try {
      const reqPayload = JSON.stringify({
        assistantDomain: effectiveDomain,
        message: msg,
        state: aiSelectedState || undefined,
        history: historyPayload,
      });

      const token = getAccessToken() || '';
      const streamResp = await fetch(`${API_BASE}/ai/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: reqPayload,
      });

      if (streamResp.ok && streamResp.body) {
        const reader = streamResp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let startedBot = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() || '';

          for (const evtChunk of events) {
            const dataLine = evtChunk.split('\n').find((l) => l.trim().startsWith('data:'));
            if (!dataLine) continue;
            const rawJson = dataLine.replace(/^data:\s*/, '').trim();
            if (!rawJson) continue;

            const parsed = JSON.parse(rawJson);
            if (parsed.type === 'status' && parsed.data?.message) {
              setAiStatusText(String(parsed.data.message));
            } else if (parsed.type === 'delta' && typeof parsed.data?.token === 'string') {
              if (!startedBot) {
                startedBot = true;
              }
              upsertBotTurn((existing) => ({
                id: botTurnId,
                role: 'assistant',
                content: (existing?.content || '') + parsed.data.token,
                domain: effectiveDomain,
                modelUsed: existing?.modelUsed,
                toolsExecuted: existing?.toolsExecuted || [],
                recommendedAds: existing?.recommendedAds || [],
                followUpPrompts: existing?.followUpPrompts || [],
                disclaimer: existing?.disclaimer,
                creditsUsed: existing?.creditsUsed,
                remainingCreditBalance: existing?.remainingCreditBalance,
                createdAt:
                  existing?.createdAt ||
                  new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              }));
            } else if (parsed.type === 'complete' && parsed.data) {
              const res = parsed.data;
              setSseBotId(null);
              upsertBotTurn((existing) => ({
                id: botTurnId,
                role: 'assistant',
                content: res.replyMarkdown || existing?.content || 'Response ready.',
                domain: effectiveDomain,
                modelUsed: res.modelUsed,
                toolsExecuted: res.toolsExecuted || [],
                recommendedAds: res.recommendedAds || [],
                followUpPrompts: Array.isArray(res.followUpPrompts) ? res.followUpPrompts : [],
                disclaimer: res.disclaimer,
                creditsUsed: res.creditsUsed,
                remainingCreditBalance: res.remainingCreditBalance,
                createdAt:
                  existing?.createdAt ||
                  new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              }));
            } else if (parsed.type === 'error') {
              throw new Error(parsed.data?.message || 'Unable to process AI request.');
            }
          }
        }
      } else {
        const endpoint =
          effectiveDomain === 'HouseHunting' ? '/house-hunting/ai-assistant/chat' : '/ai/chat';
        const res = await apiFetch<any>(endpoint, {
          method: 'POST',
          body: reqPayload,
        });

        upsertBotTurn(() => ({
          id: botTurnId,
          role: 'assistant',
          content: res.replyMarkdown || 'Response ready.',
          domain: effectiveDomain,
          modelUsed: res.modelUsed,
          toolsExecuted: res.toolsExecuted || [],
          recommendedAds: res.recommendedAds || [],
          followUpPrompts: Array.isArray(res.followUpPrompts) ? res.followUpPrompts : [],
          disclaimer: res.disclaimer,
          creditsUsed: res.creditsUsed,
          remainingCreditBalance: res.remainingCreditBalance,
          createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        }));
      }

      await loadAllTenantData();
    } catch (err: any) {
      setBanner(err.message || 'Unable to process AI request.');
      setSseBotId(null);
    } finally {
      setAiLoading(false);
    }
  };

  const handlePurchaseCredits = async (qtyOverride?: number) => {
    const qty = Number(qtyOverride ?? creditsToBuy);
    const minQty = Number(creditConfig?.minCreditPurchase ?? 10);
    const unitPrice = Number(creditConfig?.pricePerCreditNgn ?? 50);
    if (!Number.isFinite(qty) || qty < minQty) {
      setBanner(`Minimum purchase is ${minQty} credits.`);
      return;
    }
    const provInfo = creditCheckoutCfg?.providers?.[creditGatewayProvider];
    if (provInfo && !provInfo.canProceed) {
      setBanner(
        provInfo.configurationError ||
          `${creditGatewayProvider} checkout is unavailable because API credentials are not configured.`
      );
      return;
    }
    const totalAmount = Number((qty * unitPrice).toFixed(2));
    setPendingCreditCheckout({
      title: `${qty.toLocaleString()} Pay-As-You-Go AI Credits (${formatNaira(totalAmount)})`,
      input: {
        purpose: 'TenantAiCredits',
        amount: totalAmount,
        provider: creditGatewayProvider,
        creditsQuantity: qty,
      },
    });
  };

  const activeGroup = TENANT_NAV_GROUPS.find((g) => g.items.some((i) => i.id === section));
  const activeNavItem = activeGroup?.items.find((i) => i.id === section);
  const isCurrentSectionLocked = Boolean(activeNavItem?.requiresTenancy && !hasActiveTenancy);
  const unreadNotifications = notifications.filter((n) => !n.isRead);
  const unreadNotifCount = unreadNotifications.length;

  const extractTenantConvIdFromNotif = (n: any): string | null => {
    const key = String(n?.deduplicationKey || '');
    const m = key.match(/^(?:chat-conv|unanswered-chat-30m):([0-9a-f-]{36})/i);
    return m ? m[1] : null;
  };

  const handleTenantNotificationClick = async (n: any) => {
    setTenantNotifOpen(false);
    const ev = String(n.eventType || '').toLowerCase();
    const isChatNotif = ev.includes('message') || ev.includes('chat');

    // Immediately remove read notification so read alerts never linger under the notification icon
    setNotifications((prev) => prev.filter((x) => x.id !== n.id));
    apiFetch(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});

    const route = String(n.actionRoute || '').toLowerCase();
    if (
      hasActiveTenancy &&
      (route.includes('paid-payments') || ev.includes('billconfirmed'))
    ) {
      await loadTenantUpcomingBills(activeTenancy?.id);
      setPaidPaymentsRefreshKey((k) => k + 1);
      switchSection('paid-payments');
    } else if (
      hasBillsIn10DayWindow &&
      (route.includes('upcoming-bills') || ev.includes('servicecharge') || ev.includes('bill'))
    ) {
      await loadTenantUpcomingBills(activeTenancy?.id);
      switchSection('upcoming-bills');
    } else if (isChatNotif && hasActiveTenancy) {
      const convs = await refreshDirectConversations();
      const targetConvId = extractTenantConvIdFromNotif(n);
      if (targetConvId && chatRoomConv?.id === targetConvId) {
        switchSection('chat-room');
        return;
      }
      const matched =
        (targetConvId && convs.find((c: any) => c.id === targetConvId)) ||
        convs.find((c: any) => c.hasUnread) ||
        convs[0];
      if (matched) {
        setSelectedConvId(matched.id);
        setTenantMobileThreadOpen(true);
      }
      switchSection('messages');
    } else if ((ev.includes('maintenance') || ev.includes('repair')) && hasActiveTenancy) {
      switchSection('maintenance');
    } else if (ev.includes('agreement') && hasActiveTenancy) {
      switchSection('agreements');
    } else if (ev.includes('announcement') && hasActiveTenancy) {
      switchSection('announcements');
    } else if (ev.includes('tenancy') || ev.includes('invitation')) {
      switchSection(hasActiveTenancy ? 'my-tenancy' : 'activate-invitation');
    }
  };

  const handleMarkAllTenantNotifsRead = async () => {
    try {
      setNotifications([]);
      setConversations((prev) => prev.map((c) => ({ ...c, hasUnread: false })));
      await apiFetch('/notifications/read-all', { method: 'POST' });
    } catch (err: any) {
      setBanner(err.message || 'Unable to mark notifications read.');
    }
  };
  const openMaintenanceCount = (summary?.maintenanceRequests || []).filter(
    (m: any) => m.status !== 'Resolved' && m.status !== 'TenantConfirmation'
  ).length;
  const balanceCredits = Number(creditWallet?.balanceCredits ?? 0);
  const pricePerCreditNgn = Number(creditConfig?.pricePerCreditNgn ?? 50);
  const minCreditPurchase = Number(creditConfig?.minCreditPurchase ?? 10);

  const renderLockedTenancyGate = (featureLabel: string) => (
    <div className="bg-white rounded-3xl border border-amber-300 shadow-xs p-6 sm:p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-extrabold uppercase tracking-wider">
            <Lock className="w-3.5 h-3.5" /> Locked — No Active Tenancy on This Account
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#17211D]">
            {featureLabel} Is Locked Until a Tenancy Is Activated
          </h2>
          <p className="text-xs sm:text-sm text-[#4A5550] leading-relaxed">
            All tenancy-related features — <strong>My Tenancy &amp; Property</strong>,{' '}
            <strong>Tenancy Agreements</strong>, <strong>Payments &amp; Receipts</strong>,{' '}
            <strong>Maintenance Requests</strong>, <strong>Announcements</strong>,{' '}
            <strong>Property Chat Room</strong>, and <strong>Message Landlord</strong> — remain
            locked until you activate an invitation code from your landlord. When you activate your
            code, the tenant email created by your landlord is automatically updated to your signed-in
            email (<strong>{user?.email}</strong>).
          </p>
        </div>

        <button
          type="button"
          onClick={() => switchSection('activate-invitation')}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-xs font-bold cursor-pointer shrink-0"
        >
          <KeyRound className="w-4 h-4" /> Go to Activate Invitation Code →
        </button>
      </div>

      <form
        onSubmit={handleInlineAcceptInvite}
        className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-5 space-y-3"
      >
        <div className="text-xs font-bold text-[#123D32]">
          Have a Tenancy Invitation Code (<code className="font-mono">OGL-INV-...</code>)? Unlock
          Immediately:
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <input
            required
            placeholder="Enter OGL-INV-... from your landlord"
            value={inviteCodeInput}
            onChange={(e) => setInviteCodeInput(e.target.value)}
            className="flex-1 rounded-xl bg-white border border-[#D8DFDC] focus:border-[#16845B] outline-none px-4 py-2.5 text-xs sm:text-sm font-mono font-bold text-[#123D32]"
          />
          <ActionButton
            type="submit"
            variant="primary"
            size="md"
            disabled={!inviteCodeInput.trim()}
            loadingText="Activating & Unlocking…"
          >
            <KeyRound className="w-4 h-4 mr-1 inline" /> Activate &amp; Unlock Tenancy
          </ActionButton>
        </div>
        {pendingInvitations.length > 0 && (
          <div className="text-xs text-[#16845B] font-semibold">
            {pendingInvitations.length} pending invitation(s) detected for{' '}
            <strong>{user?.email}</strong> —{' '}
            <button
              type="button"
              onClick={() => switchSection('activate-invitation')}
              className="underline font-bold cursor-pointer"
            >
              view details
            </button>
            .
          </div>
        )}
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#F0F3F1] text-xs">
        <span className="text-[#65716B]">
          Looking for a new home instead? House Hunting, Fair-Rent Checks &amp; AI Search remain
          open:
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => switchSection('house-hunting')}
            className="px-3.5 py-2 rounded-xl border border-[#D8DFDC] hover:bg-[#F6F7F3] font-bold text-[#17211D] cursor-pointer"
          >
            House Hunting &amp; Rent Check
          </button>
          <button
            type="button"
            onClick={() => {
              setAiDomain('HouseHunting');
              switchSection('ai-assistant');
            }}
            className="px-3.5 py-2 rounded-xl bg-[#123D32] hover:bg-[#0E2F26] text-white font-bold cursor-pointer"
          >
            Open AI House-Hunting Assistant
          </button>
        </div>
      </div>
    </div>
  );

  const renderSidebarNav = () => (
    <nav
      aria-label="Tenant operational navigation"
      className="flex-1 min-h-0 p-3 space-y-2 text-xs font-medium overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.28)_transparent]"
    >
      {TENANT_NAV_GROUPS.map((group) => {
        const ParentIcon = group.parentIcon;
        const isCollapsed = Boolean(collapsedGroups[group.groupKey]);
        const hasActive = group.items.some((item) => item.id === section);
        return (
          <div
            key={group.groupKey}
            className={`rounded-2xl transition-colors ${hasActive ? 'bg-white/[0.06]' : ''}`}
          >
            <button
              type="button"
              onClick={() =>
                setCollapsedGroups((prev) => ({
                  ...prev,
                  [group.groupKey]: !prev[group.groupKey],
                }))
              }
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl font-bold cursor-pointer text-left transition-colors ${
                hasActive
                  ? 'text-white bg-white/10'
                  : 'text-emerald-100/90 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <ParentIcon
                  className={`w-4 h-4 shrink-0 ${
                    hasActive ? 'text-[#6EE7B7]' : 'text-emerald-200/80'
                  }`}
                />
                <span className="truncate">{group.groupLabel}</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
              />
            </button>

            {!isCollapsed && (
              <div className="ml-5 pl-2.5 pr-1.5 py-1.5 border-l border-white/15 space-y-1">
                {group.items
                  .filter((item) => item.id !== 'upcoming-bills' || hasBillsIn10DayWindow)
                  .map(({ id, icon: Icon, label, requiresTenancy }) => {
                  const isLockedItem = Boolean(requiresTenancy && !hasActiveTenancy);
                  return (
                    <button
                      key={id}
                      type="button"
                      title={
                        isLockedItem
                          ? `${label} — Locked until a tenancy is activated`
                          : label
                      }
                      onClick={() => switchSection(id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl cursor-pointer text-left transition-colors ${
                        section === id
                          ? isLockedItem
                            ? 'bg-amber-500/20 text-amber-100 font-semibold border border-amber-400/35'
                            : 'bg-[#16845B] text-white font-semibold shadow-xs'
                          : isLockedItem
                          ? 'text-emerald-100/45 hover:bg-white/5 hover:text-emerald-100/75'
                          : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{label}</span>
                      </span>
                      {isLockedItem ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/25 text-amber-300 text-[9.5px] font-extrabold uppercase tracking-wider shrink-0">
                          <Lock className="w-2.5 h-2.5" /> Locked
                        </span>
                      ) : (
                        <>
                          {id === 'upcoming-bills' && upcomingBillsData?.shouldBlink && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#C94B4B] text-white text-[10px] font-extrabold animate-pulse ring-2 ring-white/40 shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                              {upcomingBillsData.actionRequiredCount}
                            </span>
                          )}
                          {id === 'upcoming-bills' &&
                            !upcomingBillsData?.shouldBlink &&
                            (upcomingBillsData?.pendingConfirmationCount ?? 0) > 0 && (
                              <span className="px-1.5 py-0.5 rounded-full bg-[#6EE7B7] text-[#123D32] text-[10px] font-extrabold shrink-0">
                                {upcomingBillsData?.pendingConfirmationCount}
                              </span>
                            )}
                          {id === 'notifications' && unreadNotifCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#D9A441] text-[#17211D] text-[10px] font-extrabold">
                              {unreadNotifCount}
                            </span>
                          )}
                          {id === 'activate-invitation' && pendingInvitations.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#6EE7B7] text-[#123D32] text-[10px] font-extrabold">
                              {pendingInvitations.length}
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="h-screen overflow-hidden flex bg-[#F6F7F3]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex w-72 h-screen ogl-exec-sidebar text-white flex-col shrink-0 border-r border-white/10 overflow-hidden">
        <div className="p-5 border-b border-white/10 shrink-0 space-y-2.5">
          <Link to="/">
            <BrandLogo theme="dark" size="sm" />
          </Link>
          <div className="flex items-center justify-between gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-[#16845B] text-white text-[10px] font-extrabold uppercase tracking-wider">
              Free Tenant Portal (₦0)
            </span>
            <span className="font-mono text-[11px] text-[#6EE7B7] font-bold tabular-nums">
              {balanceCredits.toFixed(2)} cr
            </span>
          </div>
          {allTenancies.length > 1 && (
            <select
              value={activeTenancy?.id || ''}
              onChange={(e) => setSelectedTenancyId(e.target.value)}
              className="w-full rounded-lg bg-white/10 border border-white/15 px-2.5 py-1.5 text-xs text-white"
            >
              {allTenancies.map((t) => (
                <option key={t.id} value={t.id} className="text-black">
                  {t.propertyName} ({t.unitNumber})
                </option>
              ))}
            </select>
          )}
        </div>

        {renderSidebarNav()}

        <div className="p-4 border-t border-white/10 shrink-0 space-y-2 text-xs">
          <button
            type="button"
            onClick={() => switchSection('activate-invitation')}
            className={`w-full flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl font-bold transition-colors cursor-pointer ${
              !activeTenancy || pendingInvitations.length > 0
                ? 'bg-[#16845B] hover:bg-[#116B49] text-white'
                : 'bg-white/10 hover:bg-white/15 text-emerald-50'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" /> Activate Invitation Code
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 h-full bg-[#123D32] text-white flex flex-col overflow-hidden">
            <div className="p-4 border-b border-white/10 flex items-center justify-between">
              <BrandLogo theme="dark" size="sm" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 h-screen overflow-y-auto overflow-x-hidden p-3.5 sm:p-6 lg:p-8 space-y-5">
        {/* Top Header with Mobile Menu Button & Top-Right Profile Sign Out Dropdown */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DCE3DF]">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-[6px] bg-white border border-[#C5D2CC] text-[#17211D] cursor-pointer shrink-0 mt-0.5"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex-1">
              {activeGroup && (
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#16845B]">
                  {activeGroup.groupLabel}
                </div>
              )}
              <h1 className="text-lg sm:text-2xl font-bold text-[#17211D] leading-snug break-words">
                {activeNavItem?.pageTitle || 'Tenant Portal'}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => switchSection('credits')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] text-xs font-bold text-[#123D32] cursor-pointer tabular-nums"
            >
              <Coins className="w-3.5 h-3.5 text-[#16845B]" />
              <span>{balanceCredits.toFixed(2)} AI Credits</span>
            </button>

            <div ref={tenantNotifMenuRef} className="relative">
              <button
                type="button"
                aria-label="Tenant notifications"
                aria-expanded={tenantNotifOpen}
                onClick={() => {
                  setProfileOpen(false);
                  setTenantNotifOpen((open) => !open);
                }}
                className="relative p-2 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] hover:border-[#16845B] text-[#17211D] cursor-pointer transition-colors"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[#C94B4B] text-white text-[9.5px] font-extrabold flex items-center justify-center tabular-nums">
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </span>
                )}
              </button>

              {tenantNotifOpen && (
                <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96 rounded-2xl bg-white border border-[#E2E7E4] shadow-2xl z-50 overflow-hidden text-xs">
                  <div className="px-4 py-3 bg-[#FAFBF9] border-b border-[#E2E7E4] flex items-center justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-[#17211D]">
                        Alerts &amp; Notifications
                      </div>
                      <div className="text-[10.5px] text-[#65716B]">
                        {unreadNotifCount > 0
                          ? `${unreadNotifCount} unread alert(s)`
                          : 'All caught up'}
                      </div>
                    </div>
                    {unreadNotifCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllTenantNotifsRead}
                        className="px-2.5 py-1 rounded-lg bg-[#E9F6EE] hover:bg-[#D9F2E4] text-[#123D32] font-bold text-[11px] cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-[#F0F3F1]">
                    {unreadNotifications.length === 0 ? (
                      <div className="p-6 text-center text-[#65716B]">
                        You&apos;re all caught up — no unread notifications.
                      </div>
                    ) : (
                      unreadNotifications.slice(0, 25).map((n: any) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => handleTenantNotificationClick(n)}
                          className="w-full text-left px-4 py-3 bg-[#EAF6EE]/45 hover:bg-[#EAF6EE]/80 transition-colors cursor-pointer space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-bold text-[#17211D] truncate">
                              <span className="w-2 h-2 rounded-full bg-[#16845B] shrink-0" />
                              <span className="truncate">{n.title}</span>
                            </span>
                            <span className="text-[10px] text-[#65716B] shrink-0">
                              {n.createdAtUtc
                                ? new Date(n.createdAtUtc).toLocaleDateString()
                                : ''}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#4A5550] line-clamp-2 leading-snug">
                            {n.body || n.safePushPreviewText}
                          </p>
                        </button>
                      ))
                    )}
                  </div>

                  <div className="px-4 py-2.5 bg-[#FAFBF9] border-t border-[#E2E7E4] flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#65716B]">Only unread alerts are shown here</span>
                    <button
                      type="button"
                      onClick={() => {
                        setTenantNotifOpen(false);
                        switchSection('notifications');
                      }}
                      className="px-2 py-0.5 rounded-md font-bold cursor-pointer bg-white border border-[#D8DFDC] hover:border-[#16845B] text-[#123D32]"
                    >
                      Preferences
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Top-Right Profile Icon & Sign Out Dropdown */}
            <div ref={profileMenuRef} className="relative">
              <button
                type="button"
                aria-label="Tenant profile menu"
                aria-expanded={profileOpen}
                onClick={() => setProfileOpen((prev) => !prev)}
                className="inline-flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] hover:border-[#16845B] text-xs font-bold text-[#17211D] shadow-2xs cursor-pointer transition-colors"
              >
                <span className="w-7 h-7 rounded-full bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0">
                  <UserCircle2 className="w-4 h-4" />
                </span>
                <span className="hidden sm:inline max-w-36 truncate">
                  {user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'Tenant'}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#65716B] transition-transform ${
                    profileOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-68 rounded-2xl bg-white border border-[#E2E7E4] shadow-xl py-2 z-50 text-xs">
                  <div className="px-4 py-2.5 border-b border-[#F0F3F1]">
                    <div className="font-extrabold text-[#17211D] truncate">
                      {user?.firstName} {user?.lastName}
                    </div>
                    <div className="text-[11px] text-[#65716B] truncate">{user?.email}</div>
                    <span className="mt-1.5 inline-block px-2 py-0.5 rounded-md bg-[#E9F6EE] text-[#16845B] text-[10px] font-extrabold uppercase tracking-wider">
                      {activeTenancy
                        ? `${activeTenancy.propertyName} (${activeTenancy.unitNumber})`
                        : 'Tenant Account'}
                    </span>
                  </div>

                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        switchSection('my-tenancy');
                      }}
                      className="w-full flex items-center justify-between gap-2 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer text-left"
                    >
                      <span className="flex items-center gap-2.5">
                        <Building2 className="w-3.5 h-3.5 text-[#123D32]" />
                        <span>My Tenancy &amp; Apartment</span>
                      </span>
                      {!hasActiveTenancy && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                          <Lock className="w-2.5 h-2.5" /> Locked
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        switchSection('credits');
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer text-left"
                    >
                      <Coins className="w-3.5 h-3.5 text-[#16845B]" />
                      <span>AI Credits ({balanceCredits.toFixed(2)} cr)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        switchSection('activate-invitation');
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer text-left"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#16845B]" />
                      <span>Activate Invitation Code</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        switchSection('house-hunting');
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer text-left"
                    >
                      <Compass className="w-3.5 h-3.5 text-[#16845B]" />
                      <span>House Hunting &amp; Rent Check</span>
                    </button>
                  </div>

                  <div className="pt-1 mt-1 border-t border-[#F0F3F1] px-2">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        void logout();
                        navigate('/login', { replace: true });
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl font-bold text-[#C94B4B] hover:bg-red-50 cursor-pointer text-left"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Status Banner */}
        <StatusBanner message={banner} onDismiss={() => setBanner(null)} />

        {/* Pending Tenancy Invitation Banner */}
        {section !== 'activate-invitation' && (pendingInvitations.length > 0 || inviteCodeInput) && (
          <form
            onSubmit={handleInlineAcceptInvite}
            className="rounded-2xl bg-[#EAF6EE] border border-[#16845B] p-5 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#123D32] uppercase">
                <KeyRound className="w-3.5 h-3.5 text-[#16845B]" /> Pending Tenancy Invitation
              </div>
              <p className="text-xs text-[#17211D]">
                {pendingInvitations.length > 0 ? (
                  <>
                    <strong>{pendingInvitations[0].landlordName}</strong> invited you to{' '}
                    <strong>
                      {pendingInvitations[0].propertyName} ({pendingInvitations[0].unitNumber})
                    </strong>
                    . Enter your Invitation Code to link your tenancy:
                  </>
                ) : (
                  'Enter your Tenancy Invitation Code (OGL-INV-...) from your email:'
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <input
                required
                placeholder="OGL-INV-..."
                value={inviteCodeInput}
                onChange={(e) => setInviteCodeInput(e.target.value)}
                className="flex-1 sm:w-56 rounded-xl bg-white border border-[#123D32]/30 px-3 py-2 text-xs font-mono font-bold"
              />
              <ActionButton type="submit" variant="primary" size="sm" loadingText="Linking…">
                Accept Code
              </ActionButton>
            </div>
          </form>
        )}

        {/* =================================================================== */}
        {/* 1. DASHBOARD                                                        */}
        {/* =================================================================== */}
        {section === 'dashboard' && (
          <div className="space-y-6 tabular-nums">
            {hasBillsIn10DayWindow && upcomingBillsData?.shouldBlink && (
              <div className="rounded-3xl bg-[#FFFBEB] border-2 border-[#D97706] p-5 flex flex-wrap items-center justify-between gap-4 animate-pulse shadow-sm">
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-[#C94B4B] text-white flex items-center justify-center shrink-0">
                    <BellRing className="w-5 h-5 animate-bounce" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#991B1B]">
                      Upcoming Service Bills — Action Needed
                    </div>
                    <div className="text-base sm:text-lg font-extrabold text-[#17211D]">
                      {upcomingBillsData.actionRequiredCount} service bill
                      {upcomingBillsData.actionRequiredCount === 1 ? '' : 's'} (
                      {formatNaira(upcomingBillsData.actionRequiredTotalAmount)}) due within 10 days
                    </div>
                    <p className="text-xs text-[#4A5550]">
                      Select the bill(s) you have paid, attach your receipt, and tap Mark as Paid to stop this blinking alert.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => switchSection('upcoming-bills')}
                  className="min-h-11 px-5 py-2.5 rounded-2xl bg-[#123D32] hover:bg-[#0E2F26] text-white text-xs sm:text-sm font-extrabold cursor-pointer shrink-0"
                >
                  Open Upcoming Bills →
                </button>
              </div>
            )}

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#123D32] text-white rounded-2xl p-5 space-y-1">
                <div className="text-xs text-emerald-200">Active Apartment</div>
                <div className="text-lg font-extrabold truncate">
                  {activeTenancy
                    ? `${activeTenancy.propertyName} — ${activeTenancy.unitNumber}`
                    : 'No Linked Lease'}
                </div>
                <div className="text-[11px] text-emerald-100/85">
                  {activeTenancy
                    ? formatTenancyStatus(activeTenancy.status, activeTenancy.endDateUtc)
                    : 'Enter invitation code to link'}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-xs text-[#65716B]">Agreed Lease Rent</div>
                <div className="text-xl font-extrabold text-[#123D32]">
                  {activeTenancy ? formatNaira(activeTenancy.rentAmount) : '₦0'}
                </div>
                <div className="text-[11px] text-[#65716B]">
                  {activeTenancy
                    ? `${activeTenancy.rentFrequency} · Settled off-platform`
                    : 'No active lease'}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-xs text-[#65716B]">Open Repair Tickets</div>
                <div className="text-xl font-extrabold text-[#17211D]">
                  {hasActiveTenancy ? openMaintenanceCount : '—'}
                </div>
                {hasActiveTenancy ? (
                  <button
                    type="button"
                    onClick={() => switchSection('maintenance')}
                    className="text-[11px] font-bold text-[#16845B] hover:underline cursor-pointer"
                  >
                    Report or track repairs →
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800">
                    <Lock className="w-3 h-3" /> Locked until tenancy activated
                  </span>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-xs text-[#65716B]">AI Credit Balance</div>
                <div className="text-xl font-extrabold text-[#123D32]">
                  {balanceCredits.toFixed(2)} cr
                </div>
                <button
                  type="button"
                  onClick={() => switchSection('ai-assistant')}
                  className="text-[11px] font-bold text-[#16845B] hover:underline cursor-pointer"
                >
                  Open AI Assistant →
                </button>
              </div>
            </div>

            {activeTenancy ? (
              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-bold text-base text-[#17211D]">
                      Quick Tenancy &amp; Community Actions
                    </h2>
                    <span className="text-xs text-[#65716B]">
                      Landlord: <strong>{activeTenancy.landlordName}</strong>
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <button
                      type="button"
                      onClick={handleOpenLandlordDirectChat}
                      className="p-4 rounded-2xl bg-[#F6F7F3] hover:bg-[#EAF6EE] border border-[#E2E7E4] hover:border-[#16845B] text-left space-y-1 cursor-pointer transition-colors"
                    >
                      <div className="font-extrabold text-[#123D32] flex items-center gap-1.5">
                        <MessageSquare className="w-4 h-4 text-[#16845B]" /> Message My Landlord
                      </div>
                      <p className="text-[#65716B]">
                        Send a real-time message directly to {activeTenancy.landlordName}.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => switchSection('chat-room')}
                      className="p-4 rounded-2xl bg-[#F6F7F3] hover:bg-[#EAF6EE] border border-[#E2E7E4] hover:border-[#16845B] text-left space-y-1 cursor-pointer transition-colors"
                    >
                      <div className="font-extrabold text-[#123D32] flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-[#16845B]" /> Property Chat Room
                      </div>
                      <p className="text-[#65716B]">
                        Join the community chat room for {activeTenancy.propertyName}.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => switchSection('agreements')}
                      className="p-4 rounded-2xl bg-[#F6F7F3] hover:bg-[#EAF6EE] border border-[#E2E7E4] hover:border-[#16845B] text-left space-y-1 cursor-pointer transition-colors"
                    >
                      <div className="font-extrabold text-[#123D32] flex items-center gap-1.5">
                        <FileText className="w-4 h-4 text-[#16845B]" /> Review Lease Agreement
                      </div>
                      <p className="text-[#65716B]">
                        View, download, and confirm your tenancy agreement.
                      </p>
                    </button>

                    {hasBillsIn10DayWindow && (
                      <button
                        type="button"
                        onClick={() => switchSection('upcoming-bills')}
                        className={`p-4 rounded-2xl border text-left space-y-1 cursor-pointer transition-colors ${
                          upcomingBillsData?.shouldBlink
                            ? 'bg-[#FFFBEB] border-[#D97706] animate-pulse'
                            : 'bg-[#F6F7F3] hover:bg-[#EAF6EE] border-[#E2E7E4] hover:border-[#16845B]'
                        }`}
                      >
                        <div className="font-extrabold text-[#123D32] flex items-center gap-1.5">
                          <BellRing className="w-4 h-4 text-[#D97706]" /> Upcoming Bills (Next 10 Days)
                        </div>
                        <p className="text-[#65716B]">
                          {upcomingBillsData?.shouldBlink
                            ? `${upcomingBillsData.actionRequiredCount} bill(s) awaiting receipt upload.`
                            : 'Track service charges, upload receipts, and mark bills as paid.'}
                        </p>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => switchSection('payments')}
                      className="p-4 rounded-2xl bg-[#F6F7F3] hover:bg-[#EAF6EE] border border-[#E2E7E4] hover:border-[#16845B] text-left space-y-1 cursor-pointer transition-colors"
                    >
                      <div className="font-extrabold text-[#123D32] flex items-center gap-1.5">
                        <CreditCard className="w-4 h-4 text-[#16845B]" /> Payments &amp; Receipts
                      </div>
                      <p className="text-[#65716B]">
                        View rent schedule, caution deposit, and official receipts.
                      </p>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-base flex items-center gap-1.5">
                      <Megaphone className="w-4 h-4 text-[#16845B]" /> Latest Landlord Notices
                    </h2>
                    <button
                      type="button"
                      onClick={() => switchSection('announcements')}
                      className="text-xs font-bold text-[#16845B] hover:underline cursor-pointer"
                    >
                      View all
                    </button>
                  </div>

                  {(summary?.announcements || []).length === 0 ? (
                    <p className="text-xs text-[#65716B] bg-[#F6F7F3] rounded-xl p-4">
                      No recent announcements published for your property.
                    </p>
                  ) : (
                    (summary?.announcements || []).slice(0, 3).map((ann: any) => (
                      <div
                        key={ann.id}
                        className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3.5 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#17211D]">{ann.title}</span>
                          {ann.isUrgent && (
                            <span className="px-2 py-0.5 rounded-full bg-red-100 text-[#C94B4B] text-[10px] font-extrabold">
                              Urgent
                            </span>
                          )}
                        </div>
                        <p className="text-[#4A5550] line-clamp-2">{ann.body}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-3xl border border-[#E2E7E4] p-8 space-y-6">
                <div className="text-center space-y-3">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-extrabold uppercase tracking-wider">
                    <Lock className="w-3.5 h-3.5" /> Tenancy Features Locked
                  </div>
                  <h2 className="font-extrabold text-lg sm:text-xl text-[#17211D]">
                    No Active Tenancy Activated Yet
                  </h2>
                  <p className="text-xs sm:text-sm text-[#65716B] max-w-xl mx-auto leading-relaxed">
                    All tenancy-related modules are locked until you activate a Tenancy Invitation
                    Code (<code className="font-mono font-bold text-[#123D32]">OGL-INV-...</code>)
                    from your landlord. Upon activation, your tenancy record email is automatically
                    synced to <strong>{user?.email}</strong>.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => switchSection('activate-invitation')}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-xs font-bold cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" /> Activate Invitation Code
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAiDomain('HouseHunting');
                        switchSection('ai-assistant');
                      }}
                      className="px-4 py-2.5 rounded-xl bg-[#123D32] hover:bg-[#0E2F26] text-white text-xs font-bold cursor-pointer"
                    >
                      Open AI House-Hunting Assistant
                    </button>
                    <button
                      type="button"
                      onClick={() => switchSection('house-hunting')}
                      className="px-4 py-2.5 rounded-xl border border-[#D8DFDC] hover:bg-[#F6F7F3] text-[#17211D] text-xs font-bold cursor-pointer"
                    >
                      House Hunting &amp; Rent Check
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[#F0F3F1] text-xs">
                  {[
                    { title: 'My Tenancy & Property', desc: 'Apartment specs & utility bills' },
                    { title: 'Tenancy Agreements', desc: 'Signed lease & shared documents' },
                    { title: 'Payments & Receipts', desc: 'Rent schedule & official receipts' },
                    {
                      title: 'Maintenance & Landlord Chat',
                      desc: 'Repair tickets, notices & chat room',
                    },
                  ].map((item) => (
                    <div
                      key={item.title}
                      className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-3.5 space-y-1 opacity-80"
                    >
                      <div className="flex items-center justify-between gap-1.5 font-bold text-[#17211D]">
                        <span className="truncate">{item.title}</span>
                        <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      </div>
                      <p className="text-[11px] text-[#65716B]">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* LOCKED GATE FOR ANY TENANCY-REQUIRED SECTION WHEN NO ACTIVE TENANCY */}
        {/* =================================================================== */}
        {isCurrentSectionLocked && renderLockedTenancyGate(activeNavItem?.label || 'Tenancy Feature')}

        {/* =================================================================== */}
        {/* 2. MY TENANCY & PROPERTY DETAILS                                    */}
        {/* =================================================================== */}
        {!isCurrentSectionLocked && section === 'my-tenancy' && (
          <div className="space-y-6">
            {!activeTenancy ? (
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-8 text-center space-y-3 text-xs text-[#65716B]">
                <p>
                  No linked tenancy yet. Activate your landlord&apos;s invitation code to view your
                  apartment, lease terms, and utility schedule.
                </p>
                <div>
                  <button
                    type="button"
                    onClick={() => switchSection('activate-invitation')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white font-bold cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Activate Invitation Code →
                  </button>
                </div>
              </div>
            ) : (
              <>
                {allTenancies.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#65716B]">Switch Tenancy:</span>
                    {allTenancies.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedTenancyId(t.id)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                          activeTenancy.id === t.id
                            ? 'bg-[#123D32] text-white'
                            : 'bg-white border border-[#E2E7E4] text-[#17211D]'
                        }`}
                      >
                        {t.propertyName} ({t.unitNumber})
                      </button>
                    ))}
                  </div>
                )}

                <div className="ogl-estate-hero text-white rounded-3xl p-6 sm:p-7 grid md:grid-cols-4 gap-6 tabular-nums">
                  <div className="md:col-span-2 space-y-1.5">
                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#16845B] text-[11px] font-bold">
                      {formatTenancyStatus(activeTenancy.status, activeTenancy.endDateUtc)} · Term v
                      {activeTenancy.currentTermVersion || 1}
                    </span>
                    <h2 className="text-xl font-extrabold">
                      {activeTenancy.propertyName} — Unit {activeTenancy.unitNumber}
                    </h2>
                    <p className="text-xs text-emerald-100/85">{activeTenancy.propertyAddress}</p>
                    <p className="text-xs text-emerald-200 pt-1">
                      Landlord / Manager: <strong>{activeTenancy.landlordName}</strong> (
                      {activeTenancy.landlordPhone || activeTenancy.landlordEmail || 'Verified'})
                    </p>
                  </div>

                  <div>
                    <div className="text-xs text-emerald-200">Contracted Rent</div>
                    <div className="text-2xl font-extrabold mt-0.5">
                      {formatNaira(activeTenancy.rentAmount)}
                    </div>
                    <div className="text-xs text-emerald-100/80">
                      {activeTenancy.rentFrequency} Cycle
                    </div>
                  </div>

                  <div>
                    <div className="text-xs text-emerald-200">Lease Period</div>
                    <div className="text-sm font-bold mt-1">
                      {new Date(activeTenancy.startDateUtc).toLocaleDateString()} –{' '}
                      {new Date(activeTenancy.endDateUtc).toLocaleDateString()}
                    </div>
                    <div className="pt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleOpenLandlordDirectChat}
                        className="px-3 py-1.5 rounded-xl bg-white text-[#123D32] text-xs font-bold cursor-pointer"
                      >
                        Message Landlord
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid lg:grid-cols-2 gap-6 text-xs">
                  <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
                    <h3 className="font-bold text-base text-[#17211D]">
                      Apartment &amp; Building Specifications
                    </h3>
                    <div className="grid grid-cols-2 gap-3 tabular-nums">
                      <div className="rounded-xl bg-[#F6F7F3] p-3">
                        <div className="text-[#65716B]">Layout</div>
                        <div className="font-bold text-sm text-[#17211D] mt-0.5">
                          {activeTenancy.bedrooms} Bed · {activeTenancy.bathrooms} Bath
                          {activeTenancy.toilets ? ` · ${activeTenancy.toilets} Toilet` : ''}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#F6F7F3] p-3">
                        <div className="text-[#65716B]">Furnishing &amp; Size</div>
                        <div className="font-bold text-sm text-[#17211D] mt-0.5">
                          {activeTenancy.furnishing || 'Standard'}
                          {activeTenancy.floorAreaSqm ? ` · ${activeTenancy.floorAreaSqm} sqm` : ''}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#F6F7F3] p-3">
                        <div className="text-[#65716B]">Property Type &amp; Condition</div>
                        <div className="font-bold text-sm text-[#17211D] mt-0.5">
                          {activeTenancy.propertyType || 'Residential'} ·{' '}
                          {activeTenancy.propertyCondition || 'Good'}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#F6F7F3] p-3">
                        <div className="text-[#65716B]">Compound Facilities</div>
                        <div className="font-bold text-[#123D32] mt-0.5">
                          {[
                            activeTenancy.hasBoreholeWater && 'Borehole Water',
                            activeTenancy.has24HrSecurity && '24/7 Security',
                            activeTenancy.hasStandbyGenerator && 'Backup Power',
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Standard Estate Amenities'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
                    <h3 className="font-bold text-base text-[#17211D]">
                      Recurring Apartment Utility &amp; Service Bills
                    </h3>
                    {activeUnitBills.length === 0 ? (
                      <p className="text-[#65716B] bg-[#F6F7F3] rounded-xl p-4">
                        No separate recurring unit utility bills configured beyond your base service
                        charge ({formatNaira(activeTenancy.serviceChargeAmount || 0)}).
                      </p>
                    ) : (
                      <div className="space-y-2 tabular-nums">
                        {activeUnitBills.map((b: any) => (
                          <div
                            key={b.id}
                            className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] px-4 py-3 flex items-center justify-between"
                          >
                            <div>
                              <div className="font-bold text-[#17211D]">{b.name}</div>
                              <div className="text-[11px] text-[#65716B]">
                                {b.category} · {b.billingCycle}
                              </div>
                            </div>
                            <strong className="text-sm text-[#123D32]">
                              {formatNaira(b.amount)}
                            </strong>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* 2B. ACTIVATE INVITATION CODE                                        */}
        {/* =================================================================== */}
        {section === 'activate-invitation' && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-white rounded-3xl border border-[#E2E7E4] p-6 sm:p-8 space-y-6 shadow-2xs">
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF6EE] text-[#16845B] text-[11px] font-extrabold uppercase tracking-wider">
                  <KeyRound className="w-3.5 h-3.5" /> Consent-First Tenancy Onboarding
                </span>
                <h2 className="text-xl font-extrabold text-[#17211D]">
                  Activate Your Landlord Tenancy Invitation Code
                </h2>
                <p className="text-xs sm:text-sm text-[#65716B] leading-relaxed">
                  Enter the Tenancy Invitation Code (<code className="font-mono font-bold text-[#123D32]">OGL-INV-...</code>)
                  sent to <strong>{user?.email}</strong> when your landlord or property manager assigned
                  your apartment. Activating a code links your tenancy at <strong>₦0 cost</strong>.
                </p>
              </div>

              <form onSubmit={handleInlineAcceptInvite} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#17211D] mb-1.5">
                    Tenancy Invitation Code
                  </label>
                  <input
                    required
                    placeholder="OGL-INV-XXXX-XXXX"
                    value={inviteCodeInput}
                    onChange={(e) => setInviteCodeInput(e.target.value)}
                    className="w-full rounded-2xl border border-[#D8DFDC] focus:border-[#16845B] outline-none px-4 py-3 text-sm font-mono font-bold tracking-wide text-[#123D32] bg-[#FAFBF9]"
                  />
                </div>

                <div className="rounded-2xl bg-[#EAF6EE]/75 border border-[#16845B]/35 p-3.5 text-xs text-[#123D32] leading-relaxed">
                  <strong>Automatic Email Sync:</strong> When you activate your invitation code, the
                  email address recorded for you by your landlord is automatically updated to your
                  signed-in account email (<strong>{user?.email}</strong>).
                </div>

                <ActionButton
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={!inviteCodeInput.trim()}
                  loadingText="Activating Tenancy…"
                  className="w-full"
                >
                  <KeyRound className="w-4 h-4 mr-1.5 inline" /> Activate Invitation Code
                </ActionButton>
              </form>

              <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-2.5 text-xs">
                <div className="font-bold text-[#123D32]">What unlocks once activated:</div>
                <ul className="space-y-1.5 text-[#4A5550]">
                  <li>• <strong>My Tenancy &amp; Property:</strong> Apartment specs, contracted rent, and recurring utility schedules</li>
                  <li>• <strong>Tenancy Agreements:</strong> Download signed agreements &amp; other tenancy documents, or ask AI to explain clauses</li>
                  <li>• <strong>Payments &amp; Official Receipts:</strong> View rent schedules and download numbered landlord receipts</li>
                  <li>• <strong>Maintenance, Announcements &amp; Live Chat:</strong> Report repairs with photos, join the Property Chat Room, and message your landlord directly</li>
                </ul>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-5 text-xs">
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-sm text-[#17211D]">
                    Pending Invitations for Your Email
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-[#EAF6EE] text-[#16845B] font-extrabold">
                    {pendingInvitations.length}
                  </span>
                </div>

                {pendingInvitations.length === 0 ? (
                  <p className="text-[#65716B] bg-[#F6F7F3] rounded-xl p-4 leading-relaxed">
                    No pending invitations automatically matched <strong>{user?.email}</strong> right
                    now. If your landlord shared an <code className="font-mono">OGL-INV-...</code> code
                    with you, enter it on the left to activate immediately.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {pendingInvitations.map((inv: any, idx: number) => (
                      <div
                        key={inv.id || idx}
                        className="rounded-xl bg-[#EAF6EE]/70 border border-[#16845B]/40 p-4 space-y-1.5"
                      >
                        <div className="font-extrabold text-[#123D32] text-sm">
                          {inv.propertyName} ({inv.unitNumber})
                        </div>
                        <div className="text-[#4A5550]">
                          Invited by <strong>{inv.landlordName}</strong>
                        </div>
                        {inv.expiresAtUtc && (
                          <div className="text-[11px] text-[#65716B]">
                            Expires: {new Date(inv.expiresAtUtc).toLocaleDateString()}
                          </div>
                        )}
                        {inv.invitationToken && (
                          <button
                            type="button"
                            onClick={() => setInviteCodeInput(inv.invitationToken)}
                            className="mt-1 inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#16845B] text-white font-bold cursor-pointer"
                          >
                            Use Code ({inv.invitationToken})
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-sm text-[#17211D]">Already Linked Tenancies</h3>
                  <span className="px-2 py-0.5 rounded-full bg-[#F6F7F3] text-[#123D32] font-extrabold">
                    {allTenancies.length}
                  </span>
                </div>
                <p className="text-[11px] text-[#65716B] leading-relaxed">
                  Once an invitation code is activated, it is locked to that tenancy — only your
                  landlord can deactivate and regenerate a new invitation code for the property.
                </p>

                {allTenancies.length === 0 ? (
                  <p className="text-[#65716B] bg-[#F6F7F3] rounded-xl p-4">
                    No tenancies linked to your account yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {allTenancies.map((t: any) => (
                      <div
                        key={t.id}
                        className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#17211D] truncate">
                            {t.propertyName} — {t.unitNumber}
                          </div>
                          <div className="text-[11px] text-[#65716B] truncate">
                            {t.landlordName} · {formatTenancyStatus(t.status, t.endDateUtc)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTenancyId(t.id);
                            switchSection('my-tenancy');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-[#123D32] text-white font-bold shrink-0 cursor-pointer"
                        >
                          Open →
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* 3. TENANCY AGREEMENTS                                               */}
        {/* =================================================================== */}
        {!isCurrentSectionLocked && section === 'agreements' && (
          <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-base text-[#17211D]">My Tenancy Agreements</h2>
                <p className="text-xs text-[#65716B]">
                  View or download signed tenancy documents and confirm acknowledgement.
                </p>
              </div>
            </div>

            {(summary?.agreements || []).length === 0 ? (
              <p className="text-xs text-[#65716B] bg-[#F6F7F3] rounded-xl p-5">
                No tenancy agreement documents uploaded yet.
              </p>
            ) : (
              <div className="space-y-3">
                {(summary?.agreements || []).map((a: any) => (
                  <div
                    key={a.id}
                    className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-5 flex flex-wrap items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-bold text-sm text-[#17211D]">{a.title}</div>
                      <div className="text-[#65716B]">
                        {a.propertyName} ({a.unitNumber}) · Version v{a.currentVersion} ·{' '}
                        {formatAgreementStatus(a.status)}
                      </div>
                      {a.fileName && (
                        <div className="text-[11px] font-semibold text-[#123D32]">
                          File: {a.fileName}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {a.isConfirmedByMe && (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#E9F6EE] text-[#16845B] font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Confirmed by You
                        </span>
                      )}
                      <ActionButton
                        variant="outline"
                        size="xs"
                        loadingText="Opening…"
                        onClick={() => handleOpenAgreement(a.id)}
                      >
                        <Eye className="w-3.5 h-3.5 mr-1 inline" /> View / Download
                      </ActionButton>
                      {!a.isConfirmedByMe && (
                        <ActionButton
                          variant="forest"
                          size="xs"
                          loadingText="Confirming…"
                          onClick={async () => {
                            await apiFetch(`/agreements/${a.id}/acknowledge`, {
                              method: 'POST',
                              body: JSON.stringify({
                                signerFullName: `${user?.firstName} ${user?.lastName}`,
                              }),
                            });
                            setBanner('You have confirmed your tenancy agreement.');
                            await loadAllTenantData();
                          }}
                        >
                          Confirm Agreement
                        </ActionButton>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {Array.isArray(summary?.tenancyDocuments) && summary.tenancyDocuments.length > 0 && (
              <div className="pt-4 border-t border-[#E2E7E4] space-y-3">
                <div>
                  <h3 className="font-bold text-sm text-[#17211D]">
                    Additional Tenancy Documents Shared by Your Landlord (
                    {summary.tenancyDocuments.length})
                  </h3>
                  <p className="text-xs text-[#65716B]">
                    Inspection checklists, house rules, addendums, and supporting documents attached
                    to your tenancy.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-3 text-xs">
                  {summary.tenancyDocuments.map((doc: any) => (
                    <div
                      key={doc.id}
                      className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-bold text-[#17211D] truncate">{doc.title}</div>
                        <div className="text-[11px] text-[#65716B] truncate">
                          {doc.originalFileName} ·{' '}
                          {new Date(doc.createdAtUtc).toLocaleDateString()}
                        </div>
                        {doc.notes && <div className="text-[11px] text-[#4A5550]">{doc.notes}</div>}
                      </div>
                      <ActionButton
                        variant="outline"
                        size="xs"
                        onClick={async () => {
                          try {
                            const info = await apiFetch<any>(
                              `/tenancies/${doc.tenancyId}/documents/${doc.id}/file-url`
                            );
                            if (info?.isDirectUrl && info?.url) {
                              window.open(info.url, '_blank', 'noopener,noreferrer');
                              return;
                            }
                            const token = getAccessToken() || '';
                            const res = await fetch(
                              `${API_BASE}/tenancies/${doc.tenancyId}/documents/${doc.id}/download`,
                              { headers: { Authorization: `Bearer ${token}` } }
                            );
                            if (!res.ok) throw new Error('Unable to download document.');
                            const blob = await res.blob();
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = info?.fileName || doc.originalFileName || 'Document';
                            a.click();
                          } catch (err: any) {
                            setBanner(err.message);
                          }
                        }}
                      >
                        <Download className="w-3.5 h-3.5 mr-1 inline" /> Download
                      </ActionButton>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* 3B. UPCOMING SERVICE CHARGES & BILLS (NEXT 10 DAYS — RUNNING LEASE) */}
        {/* =================================================================== */}
        {!isCurrentSectionLocked && hasBillsIn10DayWindow && section === 'upcoming-bills' && (
          <TenantUpcomingBillsModule
            activeTenancyId={activeTenancy?.id}
            data={upcomingBillsData}
            loading={upcomingBillsLoading}
            onRefresh={async () => {
              await Promise.all([
                loadTenantUpcomingBills(activeTenancy?.id),
                loadAllTenantData(),
              ]);
              setPaidPaymentsRefreshKey((k) => k + 1);
            }}
            onBanner={(msg) => setBanner(msg)}
            onOpenLandlordChat={handleOpenLandlordDirectChat}
          />
        )}

        {/* =================================================================== */}
        {/* 3B. PAID RENT & BILL PAYMENTS (DATE RANGE FILTER)                   */}
        {/* =================================================================== */}
        {!isCurrentSectionLocked && section === 'paid-payments' && (
          <PaidPaymentsHistoryModule
            mode="tenant"
            refreshSignal={paidPaymentsRefreshKey}
            onBanner={(msg) => setBanner(msg)}
          />
        )}

        {/* =================================================================== */}
        {/* 4. PAYMENTS, RENT OBLIGATIONS & OFFICIAL RECEIPTS                   */}
        {/* =================================================================== */}
        {!isCurrentSectionLocked && section === 'payments' && (
          <div className="space-y-6 tabular-nums">
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-950 leading-relaxed">
              <strong>Portal Settlement Policy:</strong> Rent, service charges, caution deposits,
              and utility bills are settled directly off-platform between Tenant and Landlord. Your
              landlord records settlements and issues official numbered receipts here for full
              transparency. Only Pay-As-You-Go AI Credits are purchased online via OgaLandLord.
            </div>

            {activeTenancy && (
              <div className="grid sm:grid-cols-3 gap-4 text-xs">
                <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                  <div className="text-[#65716B]">Contracted {activeTenancy.rentFrequency} Rent</div>
                  <div className="text-xl font-extrabold text-[#123D32] mt-1">
                    {formatNaira(activeTenancy.rentAmount)}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                  <div className="text-[#65716B]">Service Charge</div>
                  <div className="text-xl font-extrabold text-[#17211D] mt-1">
                    {formatNaira(activeTenancy.serviceChargeAmount || 0)}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                  <div className="text-[#65716B]">Refundable Caution Deposit</div>
                  <div className="text-xl font-extrabold text-[#17211D] mt-1">
                    {formatNaira(activeTenancy.securityDepositAmount || 0)}
                  </div>
                </div>
              </div>
            )}

            {/* Rent Obligations Schedule */}
            <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
              <h2 className="font-bold text-base text-[#17211D]">
                Rent Obligations &amp; Due-Date Schedule
              </h2>
              {(summary?.obligations || []).length === 0 ? (
                <p className="text-xs text-[#65716B] bg-[#F6F7F3] rounded-xl p-4">
                  No open rent obligation balances recorded on your tenancy.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F6F7F3] text-[#65716B]">
                      <tr>
                        <th className="p-3">Title</th>
                        <th className="p-3">Due Date</th>
                        <th className="p-3 text-right">Total</th>
                        <th className="p-3 text-right">Paid</th>
                        <th className="p-3 text-right">Balance</th>
                        <th className="p-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E7E4]">
                      {(summary?.obligations || []).map((o: any) => (
                        <tr key={o.id}>
                          <td className="p-3 font-bold text-[#17211D]">{o.title}</td>
                          <td className="p-3 text-[#65716B]">
                            {new Date(o.dueDateUtc).toLocaleDateString()}
                          </td>
                          <td className="p-3 text-right">{formatNaira(o.totalAmount)}</td>
                          <td className="p-3 text-right text-[#16845B] font-semibold">
                            {formatNaira(o.amountPaid)}
                          </td>
                          <td className="p-3 text-right font-bold">
                            {formatNaira(o.balanceAmount)}
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-full bg-[#EAF6EE] text-[#123D32] text-[11px] font-bold">
                              {String(o.status)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Official Downloadable Receipts & Payment History */}
            <div className="grid lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                <h2 className="font-bold text-base text-[#17211D] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#16845B]" /> Official Receipts
                </h2>
                {(summary?.receipts || []).length === 0 ? (
                  <p className="text-xs text-[#65716B] bg-[#F6F7F3] rounded-xl p-4">
                    Official numbered receipts issued for your tenancy appear here for download.
                  </p>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    {(summary?.receipts || []).map((r: any) => (
                      <div
                        key={r.id}
                        className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3.5 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-bold text-[#17211D]">#{r.receiptNumber}</div>
                          <div className="text-[11px] text-[#65716B]">
                            {new Date(r.paymentDateUtc).toLocaleDateString()} · {r.paymentMethod}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <strong className="text-sm text-[#123D32]">{formatNaira(r.amount)}</strong>
                          <ActionButton
                            variant="outline"
                            size="xs"
                            onClick={() => handleDownloadReceipt(r.id, r.receiptNumber)}
                          >
                            <Download className="w-3.5 h-3.5" /> Receipt
                          </ActionButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                <h2 className="font-bold text-base text-[#17211D]">Payment History</h2>
                {(summary?.payments || []).length === 0 ? (
                  <p className="text-xs text-[#65716B] bg-[#F6F7F3] rounded-xl p-4">
                    No recorded payment transactions yet.
                  </p>
                ) : (
                  <div className="space-y-2.5 text-xs max-h-80 overflow-y-auto">
                    {(summary?.payments || []).map((p: any) => (
                      <div
                        key={p.id}
                        className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#17211D] truncate">
                            {p.purpose} · {p.paymentReference}
                          </div>
                          <div className="text-[11px] text-[#65716B]">
                            {new Date(p.paidAtUtc).toLocaleString()} · {p.status}
                          </div>
                        </div>
                        <strong className="text-sm text-[#123D32] shrink-0">
                          {formatNaira(p.amount)}
                        </strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* 5. MAINTENANCE REQUESTS                                             */}
        {/* =================================================================== */}
        {!isCurrentSectionLocked && section === 'maintenance' && (
          <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 grid lg:grid-cols-12 gap-6">
            <form onSubmit={handleSubmitMaintenance} className="lg:col-span-5 space-y-3.5">
              <div>
                <h2 className="font-bold text-base flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[#16845B]" /> Report a Repair / Maintenance Issue
                </h2>
                <p className="text-xs text-[#65716B] mt-0.5">
                  {activeTenancy
                    ? `Apartment: ${activeTenancy.propertyName} (${activeTenancy.unitNumber})`
                    : 'Link a tenancy first to submit an apartment repair ticket.'}
                </p>
              </div>

              <select
                value={mntCategory}
                onChange={(e) => setMntCategory(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
              >
                <option value="Plumbing">Plumbing &amp; Pipes</option>
                <option value="Electrical">Electrical &amp; Wiring</option>
                <option value="WaterSupply">Water / Borehole</option>
                <option value="PowerGenerator">Power / Generator</option>
                <option value="Structural">Walls, Doors &amp; Roof</option>
                <option value="General">General Repair</option>
              </select>

              <input
                required
                placeholder="Short summary (e.g. Kitchen sink pipe leaking)"
                value={mntTitle}
                onChange={(e) => setMntTitle(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
              />

              <textarea
                required
                rows={3}
                placeholder="Describe what happened and where in the apartment..."
                value={mntDesc}
                onChange={(e) => setMntDesc(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
              />

              <div className="rounded-2xl bg-[#F6F7F3] border border-dashed border-[#16845B]/50 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#123D32] flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-[#16845B]" /> Preview Photos of the Issue (Published on Submit)
                  </span>
                  {uploadingPhoto && (
                    <span className="text-[11px] font-semibold text-[#16845B]">Publishing to Cloud…</span>
                  )}
                </div>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={uploadingPhoto || !activeTenancy}
                  onChange={handlePhotoFilesSelected}
                  className="w-full text-xs cursor-pointer"
                />

                {mntPhotos.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {mntPhotos.map((ph, idx) => (
                      <div
                        key={ph.localId || ph.objectKey || idx}
                        className="relative w-16 h-16 rounded-xl overflow-hidden border border-amber-400"
                      >
                        <img
                          src={ph.previewUrl}
                          alt={ph.fileName}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            requestWarningConfirm({
                              title: 'Remove Staged Maintenance Photo',
                              itemLabel: ph.fileName,
                              description: `Remove "${ph.fileName}" from your local preview before publishing?`,
                              confirmText: 'Remove Photo',
                              onConfirm: () => {
                                if (ph.file && ph.previewUrl.startsWith('blob:')) {
                                  URL.revokeObjectURL(ph.previewUrl);
                                }
                                setMntPhotos((prev) => prev.filter((_, i) => i !== idx));
                              },
                            })
                          }
                          className="absolute top-0.5 right-0.5 bg-black/70 text-white rounded-full p-0.5 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <ActionButton
                type="submit"
                variant="primary"
                size="md"
                disabled={uploadingPhoto || !activeTenancy}
                loadingText="Submitting…"
                className="w-full"
              >
                Submit Maintenance Request
              </ActionButton>
            </form>

            <div className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-sm text-[#17211D]">
                  Apartment Repairs &amp; Live Progress
                </h3>
                <span className="text-[11px] text-[#65716B]">
                  Includes repairs reported by you &amp; scheduled by your landlord
                </span>
              </div>
              {(summary?.maintenanceRequests || []).length === 0 ? (
                <p className="text-xs text-[#65716B] bg-[#F6F7F3] rounded-xl p-4">
                  No repair or maintenance requests logged on your apartment yet.
                </p>
              ) : (
                (summary?.maintenanceRequests || []).map((m: any) => {
                  const isDone =
                    m.status === 'Resolved' || m.status === 'TenantConfirmation';
                  const stepIdx = isDone
                    ? 3
                    : m.status === 'InProgress'
                    ? 2
                    : m.status === 'Assigned'
                    ? 1
                    : 0;
                  const steps = ['Logged', 'Assigned', 'In Progress', 'Completed'];

                  return (
                    <div
                      key={m.id}
                      className="rounded-2xl bg-[#F6F7F3] p-4 border border-[#E2E7E4] space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap justify-between items-start gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-sm text-[#17211D]">{m.title}</span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold ${
                                m.initiatedBy === 'Landlord'
                                  ? 'bg-[#EAF6EE] text-[#123D32]'
                                  : 'bg-white text-[#4A5550] border border-[#E2E7E4]'
                              }`}
                            >
                              {m.initiatedBy === 'Landlord'
                                ? '🏢 Initiated by Landlord'
                                : '👤 Reported by You'}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#65716B] mt-0.5">
                            Ref #{m.ticketNumber} · {m.propertyName} ({m.unitNumber})
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-extrabold ${
                            isDone
                              ? 'bg-[#DCFCE7] text-[#166534] border border-[#86EFAC]'
                              : 'bg-white border border-[#E2E7E4] text-[#123D32]'
                          }`}
                        >
                          {formatMaintenanceStatus(m.status)}
                        </span>
                      </div>

                      {/* 4-Step Visual Progress Tracker */}
                      <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                        {steps.map((lbl, idx) => {
                          const reached = idx <= stepIdx;
                          return (
                            <div key={lbl} className="space-y-1">
                              <div
                                className={`h-1.5 rounded-full ${
                                  reached ? 'bg-[#16845B]' : 'bg-[#D8DFDC]'
                                }`}
                              />
                              <div
                                className={`text-[10.5px] font-bold truncate ${
                                  reached ? 'text-[#123D32]' : 'text-[#8C9A93]'
                                }`}
                              >
                                {lbl}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <p className="text-[#4A5550] leading-relaxed">{m.description}</p>

                      {m.assignedContractorOrStaffName && (
                        <div className="text-[11px] font-semibold text-[#123D32]">
                          👷 Assigned Technician: {m.assignedContractorOrStaffName}
                          {m.assignedContractorPhone ? ` (${m.assignedContractorPhone})` : ''}
                        </div>
                      )}

                      {isDone && m.resolutionNotes && (
                        <div className="rounded-xl bg-[#EAF6EE] border border-[#B7E4C7] px-3 py-2 text-[11.5px] text-[#123D32]">
                          <strong>✓ Completion Note:</strong> {hideRepairCost(m.resolutionNotes)}
                        </div>
                      )}

                      {m.photos?.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {m.photos.map((ph: any) => (
                            <img
                              key={ph.id}
                              src={ph.url}
                              alt={m.title}
                              onClick={() =>
                                setLightbox({
                                  open: true,
                                  images: m.photos.map((x: any) => x.url),
                                  initialIndex: 0,
                                  title: m.title,
                                  subtitle: `Ticket #${m.ticketNumber}`,
                                })
                              }
                              className="w-16 h-16 rounded-lg object-cover border border-[#E2E7E4] cursor-zoom-in"
                            />
                          ))}
                        </div>
                      )}

                      {Array.isArray(m.updates) && m.updates.length > 0 && (
                        <div className="pt-2 border-t border-[#E2E7E4] space-y-1">
                          {m.updates
                            .filter((up: any) => !isRepairCostOnlyUpdate(up.note))
                            .slice(-3)
                            .map((up: any) => (
                            <div
                              key={up.id}
                              className="flex items-center justify-between gap-2 text-[11px] text-[#65716B]"
                            >
                              <span className="truncate">• {hideRepairCost(up.note)}</span>
                              <span className="shrink-0">
                                {up.createdAtUtc
                                  ? new Date(up.createdAtUtc).toLocaleDateString()
                                  : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* 6. ANNOUNCEMENTS & PROPERTY NOTICES                                 */}
        {/* =================================================================== */}
        {!isCurrentSectionLocked && section === 'announcements' && (
          <div className="space-y-4">
            {(summary?.announcements || []).length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-8 text-center text-xs text-[#65716B]">
                No property announcements have been published by your landlord yet.
              </div>
            ) : (
              (summary?.announcements || []).map((ann: any) => (
                <div
                  key={ann.id}
                  className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Megaphone className="w-4 h-4 text-[#16845B]" />
                      <h3 className="font-bold text-base text-[#17211D]">{ann.title}</h3>
                      {ann.isUrgent && (
                        <span className="px-2.5 py-0.5 rounded-full bg-red-100 text-[#C94B4B] text-[10.5px] font-extrabold">
                          Urgent Notice
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-[#65716B]">
                      {new Date(ann.publishAtUtc || ann.createdAtUtc).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#4A5550] leading-relaxed whitespace-pre-line">
                    {ann.body}
                  </p>
                </div>
              ))
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* 7. WHATSAPP-STYLE COMMUNITY CHAT ROOM (PORTFOLIO & MY BUILDING)     */}
        {/* =================================================================== */}
        {!isCurrentSectionLocked && section === 'chat-room' && (
          <div className="bg-white rounded-2xl border border-[#D1D7DB] shadow-xs overflow-hidden flex flex-col h-[calc(100dvh-155px)] min-h-[520px]">
            {/* WhatsApp Group Chat Header */}
            <div className="px-4 py-2.5 bg-[#F0F2F5] border-b border-[#D1D7DB] flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#123D32] text-[#D9FDD3] flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-bold text-[14.5px] text-[#111B21] truncate">
                    {chatRoomConv?.subject ||
                      (activeTenancy
                        ? chatRoomScope === 'Portfolio'
                          ? `${activeTenancy.landlordName} — All Properties`
                          : `${activeTenancy.propertyName} — Building`
                        : 'Community Chatroom')}
                  </h2>
                  {(() => {
                    const rTyping = chatRoomConv?.id
                      ? Object.values(tenantTypingByConv[chatRoomConv.id] || {}).map((x) => x.name)
                      : [];
                    return rTyping.length > 0 ? (
                      <div className="text-[11.5px] font-semibold text-[#00A884] truncate">
                        {rTyping.length === 1
                          ? `${rTyping[0]} is typing…`
                          : `${rTyping.slice(0, 2).join(', ')} are typing…`}
                      </div>
                    ) : (
                      <div className="text-[11.5px] text-[#667781] truncate">
                        Management &amp; verified neighbours · {fellowTenants.length + 1} active members
                      </div>
                    );
                  })()}
                </div>
              </div>

              {activeTenancy && (
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-full bg-[#E9EDEF] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setChatRoomScope('Portfolio')}
                      className={`px-3 py-1 rounded-full font-semibold cursor-pointer transition-colors ${
                        chatRoomScope === 'Portfolio'
                          ? 'bg-[#00A884] text-white shadow-2xs'
                          : 'text-[#54656F] hover:text-[#111B21]'
                      }`}
                    >
                      All Properties
                    </button>
                    <button
                      type="button"
                      onClick={() => setChatRoomScope('Property')}
                      className={`px-3 py-1 rounded-full font-semibold cursor-pointer transition-colors ${
                        chatRoomScope === 'Property'
                          ? 'bg-[#00A884] text-white shadow-2xs'
                          : 'text-[#54656F] hover:text-[#111B21]'
                      }`}
                    >
                      My Building
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRoomNeighborsOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#D1D7DB] hover:bg-[#F5F6F6] text-xs font-semibold text-[#111B21] cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5 text-[#008069]" />
                    <span>Residents ({fellowTenants.length})</span>
                  </button>
                </div>
              )}
            </div>

            {!activeTenancy ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-xs text-[#667781] bg-[#F0F2F5]">
                <p>Link an active tenancy to join your landlord&apos;s community chat room.</p>
                <button
                  type="button"
                  onClick={() => switchSection('activate-invitation')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#00A884] hover:bg-[#008069] text-white font-bold cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" /> Activate Invitation Code →
                </button>
              </div>
            ) : (
              <div className="relative flex-1 min-h-0 flex flex-col bg-[#EFEAE2]">
                {/* Collapsible Residents Drawer */}
                {roomNeighborsOpen && (
                  <div className="p-3 bg-[#F8FAF9] border-b border-[#D1D7DB] space-y-2 text-xs max-h-56 overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="font-bold uppercase tracking-wider text-[10.5px] text-[#008069]">
                        Start a private 1-on-1 WhatsApp-style chat
                      </span>
                      <button
                        type="button"
                        onClick={() => setRoomNeighborsOpen(false)}
                        className="text-[#667781] hover:text-[#111B21] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={handleOpenLandlordDirectChat}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white hover:bg-[#E7FCE3]/60 border border-[#E2E7E4] text-left cursor-pointer"
                      >
                        <span className="font-semibold text-[#111B21] truncate">
                          {activeTenancy.landlordName} (Landlord)
                        </span>
                        <span className="text-[10.5px] font-bold text-[#008069] shrink-0">
                          Message
                        </span>
                      </button>
                      {fellowTenants.map((peer: any) => (
                        <button
                          key={peer.userId}
                          type="button"
                          disabled={startingPeerId === peer.userId}
                          onClick={() => handleStartPeerTenantChat(peer.userId)}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white hover:bg-[#E7FCE3]/60 border border-[#E2E7E4] text-left cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#111B21] truncate">
                              {peer.fullName}
                            </div>
                            <div className="text-[10.5px] text-[#667781] truncate">
                              {peer.propertyName} · {peer.unitNumber}
                            </div>
                          </div>
                          <span className="text-[10.5px] font-bold text-[#008069] shrink-0">
                            Message
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <WhatsAppMessageStream
                  messages={chatRoomMessages}
                  currentUserId={user?.id}
                  isGroup
                  emptyLabel="No messages in this room yet — say hello to your neighbours!"
                  onOpenAttachment={
                    chatRoomConv?.id
                      ? (att) => handleOpenTenantChatAttachment(chatRoomConv.id, att)
                      : undefined
                  }
                  endRef={roomMessagesEndRef}
                />

                {chatRoomConv?.id && (
                  <ChatTypingIndicatorBanner
                    typingNames={Object.values(tenantTypingByConv[chatRoomConv.id] || {}).map(
                      (x) => x.name
                    )}
                  />
                )}

                <ChatStagedAttachmentsTray
                  items={roomStagedFiles}
                  onRemove={(removeId) => {
                    setRoomStagedFiles((prev) => {
                      const target = prev.find((x) => x.id === removeId);
                      if (target) revokeStagedChatFiles([target]);
                      return prev.filter((x) => x.id !== removeId);
                    });
                  }}
                />

                <form
                  onSubmit={handleSendChatRoomMessage}
                  className="px-3 py-2.5 bg-[#F0F2F5] border-t border-[#D1D7DB] flex items-center gap-2.5"
                >
                  <input
                    ref={roomFileInputRef}
                    type="file"
                    multiple
                    accept={CHAT_ALLOWED_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                      if (!e.target.files?.length) return;
                      const { accepted, rejectedError } = validateAndStageChatFiles(e.target.files);
                      if (rejectedError) setBanner(rejectedError);
                      if (accepted.length > 0) {
                        setRoomStagedFiles((prev) => [...prev, ...accepted]);
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => roomFileInputRef.current?.click()}
                    title="Attach PDF or image (up to 15 MB)"
                    className="w-10 h-10 rounded-full text-[#54656F] hover:bg-black/5 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                  >
                    <Paperclip className="w-5 h-5" />
                  </button>
                  <input
                    type="text"
                    enterKeyHint="send"
                    value={chatRoomInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setChatRoomInput(val);
                      const rid = chatRoomConv?.id;
                      if (rid) {
                        if (val.trim()) {
                          emitTenantTyping(rid, true);
                          if (tenantTypingStopTimersRef.current[rid]) {
                            window.clearTimeout(tenantTypingStopTimersRef.current[rid]);
                          }
                          tenantTypingStopTimersRef.current[rid] = window.setTimeout(() => {
                            emitTenantTyping(rid, false);
                          }, 3200);
                        } else {
                          emitTenantTyping(rid, false);
                        }
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                    placeholder="Type a message to the community…"
                    className="flex-1 min-w-0 rounded-xl bg-white border border-transparent focus:border-[#00A884] outline-none px-4 py-2.5 text-sm text-[#111B21] placeholder:text-[#667781] shadow-[0_1px_0.5px_rgba(11,20,26,0.08)]"
                  />
                  <button
                    type="submit"
                    disabled={sendingRoomMsg || (!chatRoomInput.trim() && roomStagedFiles.length === 0)}
                    aria-label="Send message"
                    className="w-10 h-10 rounded-full bg-[#00A884] hover:bg-[#008069] disabled:bg-[#C5CDD0] text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors shadow-2xs"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* 8. WHATSAPP-STYLE DIRECT MESSAGES (LANDLORD & NEIGHBOURS)           */}
        {/* =================================================================== */}
        {!isCurrentSectionLocked &&
          section === 'messages' &&
          (() => {
            const activeConv = conversations.find((x) => x.id === selectedConvId) || null;
            const showMobileThread = Boolean(tenantMobileThreadOpen && activeConv);
            const directTypingNames = selectedConvId
              ? Object.values(tenantTypingByConv[selectedConvId] || {}).map((x) => x.name)
              : [];
            const filteredDirectConvs = conversations.filter((c) => {
              if (tenantChatFilter === 'unread' && !c.hasUnread) return false;
              if (tenantChatSearch.trim()) {
                const q = tenantChatSearch.trim().toLowerCase();
                const title = String(c.participantSummary || c.subject || '').toLowerCase();
                const prev = String(c.lastMessagePreview || '').toLowerCase();
                if (!title.includes(q) && !prev.includes(q)) return false;
              }
              return true;
            });

            return (
              <div className="bg-white rounded-2xl border border-[#D1D7DB] shadow-xs overflow-hidden flex h-[calc(100dvh-155px)] min-h-[520px]">
                {/* Left Pane: WhatsApp Direct Conversations Sidebar */}
                <div
                  className={`${
                    showMobileThread ? 'hidden lg:flex' : 'flex'
                  } w-full lg:w-[340px] shrink-0 lg:border-r border-[#D1D7DB] flex-col min-h-0 bg-white`}
                >
                  <div className="px-4 py-2.5 bg-[#F0F2F5] border-b border-[#E9EDEF] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-full bg-[#123D32] text-[#D9FDD3] flex items-center justify-center font-bold text-xs">
                        {getWhatsAppInitials(
                          `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'Tenant'
                        )}
                      </div>
                      <span className="font-bold text-[16px] text-[#111B21]">Chats</span>
                    </div>
                    {activeTenancy && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewThreadError(null);
                          setNewThreadOpen((v) => !v);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#00A884] hover:bg-[#008069] text-white text-xs font-bold cursor-pointer transition-colors shadow-2xs"
                      >
                        {newThreadOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                        <span>{newThreadOpen ? 'Close' : 'New Chat'}</span>
                      </button>
                    )}
                  </div>

                  {/* Search & Filter Bar */}
                  <div className="px-3 py-2 bg-white border-b border-[#F0F2F5] space-y-2">
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#F0F2F5]">
                      <Search className="w-3.5 h-3.5 text-[#54656F] shrink-0" />
                      <input
                        type="text"
                        value={tenantChatSearch}
                        onChange={(e) => setTenantChatSearch(e.target.value)}
                        placeholder="Search chats"
                        className="w-full bg-transparent outline-none text-xs text-[#111B21] placeholder:text-[#667781]"
                      />
                      {tenantChatSearch && (
                        <button
                          type="button"
                          onClick={() => setTenantChatSearch('')}
                          className="text-[#667781] hover:text-[#111B21] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          ['all', 'All'],
                          ['unread', 'Unread'],
                        ] as const
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setTenantChatFilter(k)}
                          className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors ${
                            tenantChatFilter === k
                              ? 'bg-[#E7FCE3] text-[#008069]'
                              : 'bg-[#F0F2F5] text-[#54656F] hover:bg-[#E9EDEF]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {newThreadOpen && activeTenancy && (
                    <div className="p-3 bg-[#F8FAF9] border-b border-[#E9EDEF] space-y-2 text-xs max-h-64 overflow-y-auto">
                      <button
                        type="button"
                        onClick={handleOpenLandlordDirectChat}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white hover:bg-[#E7FCE3]/60 border border-[#E2E7E4] text-left font-semibold text-[#111B21] cursor-pointer"
                      >
                        <span className="truncate">{activeTenancy.landlordName}</span>
                        <span className="text-[10.5px] font-bold text-[#008069] shrink-0">Landlord</span>
                      </button>

                      {fellowTenants.map((peer: any) => (
                        <button
                          key={peer.userId}
                          type="button"
                          disabled={startingPeerId === peer.userId}
                          onClick={() => handleStartPeerTenantChat(peer.userId)}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white hover:bg-[#E7FCE3]/60 border border-[#E2E7E4] text-left cursor-pointer"
                        >
                          <span className="font-semibold text-[#111B21] truncate">
                            {peer.fullName}
                          </span>
                          <span className="text-[10.5px] text-[#667781] shrink-0">
                            {peer.unitNumber}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex-1 overflow-y-auto">
                    {filteredDirectConvs.length === 0 ? (
                      <div className="p-8 text-center space-y-3 text-xs text-[#667781]">
                        <p>
                          {conversations.length === 0
                            ? 'No conversations yet.'
                            : 'No chats match your search.'}
                        </p>
                        {conversations.length === 0 && activeTenancy && (
                          <button
                            type="button"
                            onClick={handleOpenLandlordDirectChat}
                            className="px-4 py-2 rounded-full bg-[#00A884] text-white font-bold cursor-pointer"
                          >
                            Message {activeTenancy.landlordName}
                          </button>
                        )}
                      </div>
                    ) : (
                      filteredDirectConvs.map((c) => {
                        const cTyping = Object.values(tenantTypingByConv[c.id] || {}).map(
                          (x) => x.name
                        );
                        const isPeer = c.conversationType === 'PeerTenantChat';
                        const isRoom = c.conversationType === 'GroupChatroom' || c.conversationType === 3;
                        const displayTitle =
                          !isPeer && !isRoom
                            ? 'My Landlord'
                            : String(c.participantSummary || c.subject || 'Chat');
                        return (
                          <WhatsAppConversationRow
                            key={c.id}
                            id={c.id}
                            title={displayTitle}
                            subtitlePreview={String(c.lastMessagePreview || c.subject || '')}
                            lastMessageAtUtc={c.lastMessageAtUtc}
                            hasUnread={Boolean(c.hasUnread)}
                            isActive={selectedConvId === c.id}
                            typingNames={cTyping}
                            badgeTag={isPeer ? 'Neighbour' : 'Landlord'}
                            onClick={() => {
                              setSelectedConvId(c.id);
                              setTenantMobileThreadOpen(true);
                            }}
                          />
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right Pane: WhatsApp Direct Thread Stream */}
                <div
                  className={`${
                    showMobileThread ? 'flex' : 'hidden lg:flex'
                  } flex-1 min-w-0 flex-col min-h-0 bg-[#EFEAE2]`}
                >
                  {!selectedConvId || !activeConv ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#F0F2F5] border-b-4 border-[#00A884]">
                      <div className="w-16 h-16 rounded-full bg-[#E7FCE3] text-[#008069] flex items-center justify-center mb-4">
                        <MessageSquare className="w-8 h-8" />
                      </div>
                      <h3 className="text-lg font-bold text-[#111B21]">
                        Oga-Landlord Direct Messenger
                      </h3>
                      <p className="text-xs text-[#667781] max-w-sm mt-1.5 leading-relaxed">
                        Select a conversation on the left or click <strong>New Chat</strong> to
                        message your landlord, property manager, or verified neighbours.
                      </p>
                      <span className="mt-5 text-[11px] text-[#8696A0]">
                        🔒 Private 1-on-1 chat · PDF &amp; images up to 15 MB
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="px-3.5 sm:px-4 py-2.5 bg-[#F0F2F5] border-b border-[#D1D7DB] flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setTenantMobileThreadOpen(false)}
                          aria-label="Back to conversations"
                          className="lg:hidden p-1.5 -ml-1 rounded-full hover:bg-black/5 text-[#54656F] cursor-pointer shrink-0"
                        >
                          <ArrowLeft className="w-5 h-5" />
                        </button>
                        <div
                          className="w-10 h-10 rounded-full text-white font-bold text-xs flex items-center justify-center shrink-0"
                          style={{ backgroundColor: getWhatsAppSenderColor(activeConv.id) }}
                        >
                          {getWhatsAppInitials(
                            activeConv.conversationType !== 'PeerTenantChat' &&
                              activeConv.conversationType !== 'GroupChatroom' &&
                              activeConv.conversationType !== 3
                              ? 'My Landlord'
                              : activeConv.participantSummary || activeConv.subject
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-[14.5px] text-[#111B21] truncate">
                            {activeConv.conversationType !== 'PeerTenantChat' &&
                            activeConv.conversationType !== 'GroupChatroom' &&
                            activeConv.conversationType !== 3
                              ? 'My Landlord'
                              : activeConv.participantSummary || activeConv.subject}
                          </div>
                          {directTypingNames.length > 0 ? (
                            <div className="text-[11.5px] font-semibold text-[#00A884] truncate">
                              typing…
                            </div>
                          ) : (
                            <div className="text-[11.5px] text-[#667781] truncate">
                              {activeConv.conversationType === 'PeerTenantChat'
                                ? 'Verified neighbour · Direct chat'
                                : 'Landlord / Property Management · Direct chat'}
                            </div>
                          )}
                        </div>
                      </div>

                      <WhatsAppMessageStream
                        messages={convMessages}
                        currentUserId={user?.id}
                        isGroup={false}
                        onOpenAttachment={(att) =>
                          handleOpenTenantChatAttachment(selectedConvId, att)
                        }
                        endRef={directMessagesEndRef}
                      />

                      <ChatTypingIndicatorBanner typingNames={directTypingNames} />

                      <ChatStagedAttachmentsTray
                        items={directStagedFiles}
                        onRemove={(removeId) => {
                          setDirectStagedFiles((prev) => {
                            const target = prev.find((x) => x.id === removeId);
                            if (target) revokeStagedChatFiles([target]);
                            return prev.filter((x) => x.id !== removeId);
                          });
                        }}
                      />

                      <form
                        onSubmit={handleSendDirectMessage}
                        className="px-3 py-2.5 bg-[#F0F2F5] border-t border-[#D1D7DB] flex items-center gap-2.5"
                      >
                        <input
                          ref={directFileInputRef}
                          type="file"
                          multiple
                          accept={CHAT_ALLOWED_ACCEPT}
                          className="hidden"
                          onChange={(e) => {
                            if (!e.target.files?.length) return;
                            const { accepted, rejectedError } = validateAndStageChatFiles(
                              e.target.files
                            );
                            if (rejectedError) setBanner(rejectedError);
                            if (accepted.length > 0) {
                              setDirectStagedFiles((prev) => [...prev, ...accepted]);
                            }
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => directFileInputRef.current?.click()}
                          title="Attach PDF or image (up to 15 MB)"
                          className="w-10 h-10 rounded-full text-[#54656F] hover:bg-black/5 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                        >
                          <Paperclip className="w-5 h-5" />
                        </button>
                        <input
                          type="text"
                          enterKeyHint="send"
                          value={msgText}
                          onChange={(e) => {
                            const val = e.target.value;
                            setMsgText(val);
                            if (val.trim()) {
                              emitTenantTyping(selectedConvId, true);
                              if (tenantTypingStopTimersRef.current[selectedConvId]) {
                                window.clearTimeout(
                                  tenantTypingStopTimersRef.current[selectedConvId]
                                );
                              }
                              tenantTypingStopTimersRef.current[selectedConvId] = window.setTimeout(
                                () => {
                                  emitTenantTyping(selectedConvId, false);
                                },
                                3200
                              );
                            } else {
                              emitTenantTyping(selectedConvId, false);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Enter' &&
                              !e.shiftKey &&
                              !e.nativeEvent.isComposing
                            ) {
                              e.preventDefault();
                              e.currentTarget.form?.requestSubmit();
                            }
                          }}
                          placeholder="Type a message"
                          className="flex-1 min-w-0 rounded-xl bg-white border border-transparent focus:border-[#00A884] outline-none px-4 py-2.5 text-sm text-[#111B21] placeholder:text-[#667781] shadow-[0_1px_0.5px_rgba(11,20,26,0.08)]"
                        />
                        <button
                          type="submit"
                          disabled={
                            sendingDirectMsg || (!msgText.trim() && directStagedFiles.length === 0)
                          }
                          aria-label="Send message"
                          className="w-10 h-10 rounded-full bg-[#00A884] hover:bg-[#008069] disabled:bg-[#C5CDD0] text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors shadow-2xs"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      </form>
                    </>
                  )}
                </div>
              </div>
            );
          })()}

        {/* =================================================================== */}
        {/* 9. NOTIFICATIONS & DELIVERY PREFERENCES                             */}
        {/* =================================================================== */}
        {section === 'notifications' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white rounded-2xl border border-[#E2E7E4] p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold text-base text-[#17211D]">
                    Unread Alerts &amp; Notifications
                  </h2>
                  <p className="text-[11px] text-[#65716B]">
                    Only unread notifications appear here and clear automatically once read.
                  </p>
                </div>
                {unreadNotifCount > 0 && (
                  <ActionButton
                    variant="outline"
                    size="xs"
                    onClick={handleMarkAllTenantNotifsRead}
                  >
                    Mark All Read
                  </ActionButton>
                )}
              </div>
              {unreadNotifications.length === 0 ? (
                <p className="text-xs text-[#65716B] bg-[#F6F7F3] rounded-xl p-4">
                  You&apos;re all caught up — no unread notifications.
                </p>
              ) : (
                unreadNotifications.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-xl border border-[#16845B]/40 bg-[#EAF6EE]/60 p-4 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-bold text-[#17211D]">{n.title}</div>
                      <p className="text-[#4A5550]">{n.body}</p>
                      <div className="text-[10.5px] text-[#65716B]">
                        {new Date(n.createdAtUtc).toLocaleString()}
                      </div>
                    </div>
                    <ActionButton
                      variant="outline"
                      size="xs"
                      onClick={async () => {
                        setNotifications((prev) => prev.filter((x) => x.id !== n.id));
                        await apiFetch(`/notifications/${n.id}/read`, { method: 'POST' });
                      }}
                    >
                      Mark Read
                    </ActionButton>
                  </div>
                ))
              )}
            </div>

            <div className="lg:col-span-4 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4 text-xs">
              <h3 className="font-bold text-base text-[#17211D]">Delivery Channels</h3>
              {(
                [
                  ['inAppEnabled', 'In-App Portal Alerts'],
                  ['emailEnabled', 'Email Reminders & Notices'],
                  ['pushEnabled', 'Mobile Push Notifications'],
                  ['smsEnabled', 'SMS Alerts'],
                  ['whatsAppEnabled', 'WhatsApp Alerts'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#F6F7F3] cursor-pointer font-semibold"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(notifPrefs[key])}
                    onChange={(e) =>
                      setNotifPrefs((prev: any) => ({ ...prev, [key]: e.target.checked }))
                    }
                    className="accent-[#16845B] w-4 h-4"
                  />
                </label>
              ))}
              <ActionButton
                variant="primary"
                size="sm"
                className="w-full"
                onClick={async () => {
                  await apiFetch('/notifications/preferences', {
                    method: 'PUT',
                    body: JSON.stringify(notifPrefs),
                  });
                  setBanner('Notification preferences saved.');
                }}
              >
                Save Preferences
              </ActionButton>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* 10. CHATGPT-STYLE TENANT AI ASSISTANT (CONTEXT MEMORY + THREADS)    */}
        {/* =================================================================== */}
        {section === 'ai-assistant' && (
          <div
            className={`bg-white rounded-3xl border border-[#E2E7E4] overflow-hidden shadow-xs flex min-h-[560px] transition-all duration-200 ${
              aiSidebarOpen ? 'h-[calc(100vh-175px)]' : 'h-[calc(100vh-140px)]'
            }`}
          >
            {aiSidebarOpen && (
              <div className="w-64 bg-[#F7F9F7] border-r border-[#E2E7E4] flex flex-col shrink-0">
                <div className="p-3.5 border-b border-[#E2E7E4] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleNewTenantAiThread}
                    disabled={aiLoading}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#123D32] hover:bg-[#0E2F26] text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> New Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiSidebarOpen(false)}
                    title="Collapse chat history & maximize view"
                    className="p-2 rounded-xl hover:bg-[#E2E7E4]/60 text-[#4A5550] cursor-pointer"
                  >
                    <PanelLeft className="w-4 h-4" />
                  </button>
                </div>

                <div className="px-3.5 pt-3 pb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#65716B]">
                  Saved Conversations ({aiThreads.length})
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-3 space-y-1">
                  {aiThreads.map((t) => {
                    const selected = t.id === currentAiThread?.id;
                    return (
                      <div
                        key={t.id}
                        onClick={() => setActiveAiThreadId(t.id)}
                        className={`group flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl text-xs cursor-pointer ${
                          selected
                            ? 'bg-[#E9F6EE] text-[#123D32] font-bold'
                            : 'text-[#4A5550] hover:bg-[#EEF2EF]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{t.title}</div>
                          <div className="text-[10px] text-[#65716B] font-normal">
                            House Hunting · {t.updatedAt}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteTenantAiThread(t.id, t.title);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-red-50 text-[#65716B] hover:text-[#C94B4B] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="p-3 border-t border-[#E2E7E4] bg-white text-[11px] flex items-center justify-between tabular-nums">
                  <span className="text-[#65716B]">AI Credits</span>
                  <button
                    type="button"
                    onClick={() => switchSection('credits')}
                    className="font-extrabold text-[#16845B] hover:underline cursor-pointer"
                  >
                    {balanceCredits.toFixed(2)} cr (+ Top up)
                  </button>
                </div>
              </div>
            )}

            <div className="flex-1 min-w-0 flex flex-col bg-white">
              <div className="px-4 sm:px-6 py-3 border-b border-[#F0F3F1] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {!aiSidebarOpen && (
                    <div className="inline-flex items-center gap-1 mr-1">
                      <button
                        type="button"
                        onClick={() => setAiSidebarOpen(true)}
                        title="Open chat history"
                        className="p-2 rounded-xl hover:bg-[#F0F3F1] text-[#4A5550] hover:text-[#123D32] cursor-pointer transition-colors"
                      >
                        <PanelLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleNewTenantAiThread}
                        disabled={aiLoading}
                        title="New chat"
                        className="p-2 rounded-xl hover:bg-[#F0F3F1] text-[#4A5550] hover:text-[#123D32] cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                  <span className="w-7 h-7 rounded-xl bg-[#123D32] text-[#6EE7B7] flex items-center justify-center">
                    <Bot className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-sm font-extrabold text-[#17211D]">AI Assistant</div>
                    <div className="text-[11px] text-[#65716B]">
                      Search rentals &amp; check local prices · {balanceCredits.toFixed(2)} AI
                      credits available
                    </div>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8DFDC] bg-[#FAFBF9] px-2.5 py-1 text-xs">
                  <MapPin className="w-3.5 h-3.5 text-[#16845B] shrink-0" />
                  <select
                    value={aiSelectedState}
                    disabled={aiLoading}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAiSelectedState(val);
                      sessionStorage.setItem('ogl_tenant_ai_selected_state', val);
                    }}
                    aria-label="Header Nigerian State filter"
                    className="bg-transparent font-bold text-[#123D32] outline-none cursor-pointer"
                  >
                    <option value="">All States (Auto)</option>
                    {nigeriaStates.map((st) => (
                      <option key={st.name} value={st.name}>
                        {st.name === 'FCT' ? 'FCT (Abuja)' : `${st.name} State`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6">
                <div
                  className={`mx-auto w-full space-y-6 transition-all duration-300 ${
                    aiSidebarOpen ? 'max-w-3xl' : 'max-w-4xl'
                  }`}
                >
                  {currentAiMessages.length === 0 && !aiLoading && (
                    <div className="py-10 text-center space-y-6">
                      <div className="w-12 h-12 rounded-2xl bg-[#123D32] text-[#6EE7B7] flex items-center justify-center mx-auto">
                        <Bot className="w-6 h-6" />
                      </div>
                      <div className="space-y-1.5 max-w-lg mx-auto">
                        <h3 className="text-xl font-extrabold text-[#17211D]">
                          What kind of home are you looking for?
                        </h3>
                        <p className="text-xs sm:text-sm text-[#65716B]">
                          Describe your ideal home in plain English to search verified rentals, or
                          ask whether a quoted yearly rent is fair for the area.
                        </p>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3 text-left max-w-2xl mx-auto">
                        {[
                          {
                            tag: 'Lagos Rentals',
                            prompt:
                              'Show newly built 2 bedroom flats in Lekki Phase 1 under ₦6m',
                          },
                          {
                            tag: 'Rent Fairness Check',
                            prompt: 'Is ₦3.5m fair for a 2 bedroom flat in Yaba, Lagos?',
                          },
                          {
                            tag: 'Serviced Apartments',
                            prompt:
                              'Find 3 bedroom serviced apartments with 24hr power in Victoria Island or Ikoyi',
                          },
                          {
                            tag: 'Abuja Homes',
                            prompt:
                              'Show 2 bedroom flats in Wuse 2 or Gwarinpa, Abuja under ₦5m',
                          },
                        ].map((c) => (
                          <button
                            key={c.prompt}
                            type="button"
                            onClick={() => handleSendTenantAiPrompt(c.prompt, 'HouseHunting')}
                            className="p-4 rounded-2xl border border-[#E2E7E4] hover:border-[#16845B] hover:bg-[#FAFBF9] cursor-pointer text-left space-y-1 transition-all"
                          >
                            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#16845B]">
                              {c.tag}
                            </span>
                            <div className="text-xs font-semibold text-[#17211D]">{c.prompt}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {currentAiMessages.map((turn) =>
                    turn.role === 'user' ? (
                      <div key={turn.id} className="flex justify-end">
                        <div className="max-w-[82%] rounded-3xl bg-[#F0F3F1] text-[#17211D] px-5 py-3 text-xs sm:text-sm font-medium">
                          {turn.content}
                        </div>
                      </div>
                    ) : (
                      <div key={turn.id} className="flex items-start gap-3.5">
                        <div className="w-8 h-8 rounded-full bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0 mt-0.5">
                          <Bot className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0 space-y-3">
                          <ChatGptMarkdownStream
                            content={(turn.content || '').replace(
                              /\*\*Deterministic(?:\s+Direct)?\s+Answer:\*\*\s*/gi,
                              ''
                            )}
                            animate={false}
                            forceCursor={false}
                          />

                          {Array.isArray(turn.recommendedAds) &&
                            turn.recommendedAds.length > 0 && (
                            <div className="grid md:grid-cols-2 gap-3 pt-1">
                              {turn.recommendedAds.map((ad: any) => {
                                const imgs: string[] =
                                  Array.isArray(ad.mediaUrls) && ad.mediaUrls.length > 0
                                    ? ad.mediaUrls
                                    : ad.coverImageUrl
                                    ? [ad.coverImageUrl]
                                    : [];
                                return (
                                  <div
                                    key={ad.id}
                                    className="rounded-2xl border border-[#E2E7E4] overflow-hidden bg-white text-xs"
                                  >
                                    {imgs[0] && (
                                      <div className="relative h-40 bg-slate-100">
                                        <img
                                          src={imgs[0]}
                                          alt={ad.title}
                                          referrerPolicy="no-referrer"
                                          onClick={() =>
                                            setLightbox({
                                              open: true,
                                              images: imgs,
                                              initialIndex: 0,
                                              title: ad.title,
                                              subtitle: `${formatNaira(ad.askingRent)}/yr · ${ad.location}`,
                                              sourceUrl: ad.evidenceUrl,
                                            })
                                          }
                                          className="w-full h-full object-cover cursor-zoom-in"
                                        />
                                        <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-[#16845B] text-white text-[10px] font-extrabold">
                                          <Target className="w-3 h-3 inline mr-0.5" />
                                          {ad.matchScorePercent}% Match
                                        </span>
                                      </div>
                                    )}
                                    <div className="p-3.5 space-y-1.5">
                                      <div className="font-bold text-[#17211D] line-clamp-1">
                                        {ad.title}
                                      </div>
                                      <div className="font-extrabold text-[#123D32]">
                                        {formatNaira(ad.askingRent)}/yr · {ad.bedrooms} Bed
                                      </div>
                                      <div className="flex items-center justify-between pt-1">
                                        {imgs.length > 0 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setLightbox({
                                                open: true,
                                                images: imgs,
                                                initialIndex: 0,
                                                title: ad.title,
                                                subtitle: ad.location,
                                                sourceUrl: ad.evidenceUrl,
                                              })
                                            }
                                            className="inline-flex items-center gap-1 font-bold text-[#123D32] cursor-pointer"
                                          >
                                            <Images className="w-3 h-3" /> {imgs.length} Photos
                                          </button>
                                        )}
                                        {ad.evidenceUrl && (
                                          <a
                                            href={ad.evidenceUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 font-bold text-[#16845B] hover:underline"
                                          >
                                            Source <ExternalLink className="w-3 h-3" />
                                          </a>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {Array.isArray(turn.followUpPrompts) &&
                            turn.followUpPrompts.length > 0 && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 min-w-0 max-w-full">
                                {turn.followUpPrompts.map((rawFp) => {
                                  const fp = String(rawFp || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
                                  return (
                                    <button
                                      key={fp}
                                      type="button"
                                      disabled={aiLoading}
                                      onClick={() => handleSendTenantAiPrompt(fp, turn.domain)}
                                      className="flex items-start gap-2 w-full max-w-full min-w-0 px-3 py-2 rounded-[6px] bg-[#EEF8F2] hover:bg-[#D9F2E4] border border-[#BFE6D0] hover:border-[#16845B] text-xs font-semibold text-[#075B3D] cursor-pointer text-left whitespace-normal break-words leading-snug"
                                    >
                                      <span className="shrink-0 mt-0.5">↳</span>
                                      <span className="flex-1 min-w-0 whitespace-normal break-words">{fp}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                        </div>
                      </div>
                    )
                  )}

                  {aiLoading && !sseBotId && (
                    <div className="text-xs font-medium text-[#5B6862]">
                      {aiStatusText}
                    </div>
                  )}
                  <div ref={aiEndRef} />
                </div>
              </div>

              <div className="px-4 sm:px-6 pb-3.5 pt-2 bg-white">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendTenantAiPrompt();
                  }}
                  className={`mx-auto w-full rounded-3xl border border-[#D8DFDC] focus-within:border-[#16845B] bg-[#FAFBF9] p-3 flex flex-col gap-2 transition-all duration-300 ${
                    aiSidebarOpen ? 'max-w-3xl' : 'max-w-4xl'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2 border-b border-[#E7ECE9]">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#123D32]">
                      <MapPin className="w-3.5 h-3.5 text-[#16845B] shrink-0" />
                      <span>State:</span>
                      <select
                        value={aiSelectedState}
                        disabled={aiLoading}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAiSelectedState(val);
                          sessionStorage.setItem('ogl_tenant_ai_selected_state', val);
                        }}
                        aria-label="Select Nigerian State for AI rental search"
                        className="rounded-xl border border-[#CED8D3] bg-white px-2.5 py-1 text-xs font-bold text-[#17211D] outline-none focus:border-[#16845B] cursor-pointer"
                      >
                        <option value="">All States (Auto-Detect)</option>
                        {nigeriaStates.map((st) => (
                          <option key={st.name} value={st.name}>
                            {st.name === 'FCT' ? 'FCT (Abuja)' : `${st.name} State`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <span className="text-[10.5px] font-medium text-[#65716B]">
                      {aiSelectedState
                        ? `Locked to ${aiSelectedState === 'FCT' ? 'FCT (Abuja)' : `${aiSelectedState} State`} only`
                        : 'Pick a state to restrict search results'}
                    </span>
                  </div>
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={aiInput}
                      disabled={aiLoading}
                      onChange={(e) => setAiInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendTenantAiPrompt();
                        }
                      }}
                      placeholder={
                        aiSelectedState
                          ? `Describe your ideal home in ${aiSelectedState === 'FCT' ? 'Abuja (FCT)' : `${aiSelectedState} State`} (bedrooms, house type, estate, budget)…`
                          : 'Describe your ideal rental home (bedrooms, house type, estate, area, budget) or ask if a rent is fair…'
                      }
                      className="flex-1 resize-none bg-transparent outline-none px-2 py-1 text-xs sm:text-sm"
                    />
                    <button
                      type="submit"
                      disabled={aiLoading || !aiInput.trim()}
                      className="w-9 h-9 rounded-full bg-[#123D32] hover:bg-[#16845B] disabled:bg-[#D8DFDC] text-white flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* 10B. HOUSE HUNTING DIRECTORY & FAIR-RENT BENCHMARK CHECKER          */}
        {/* =================================================================== */}
        {section === 'house-hunting' && (
          <div className="space-y-6 tabular-nums">
            <div className="bg-[#123D32] text-white rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 max-w-2xl">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#16845B] text-[11px] font-bold">
                  <Sparkles className="w-3.5 h-3.5" /> Unified Inside Tenant Portal
                </span>
                <h2 className="text-lg sm:text-xl font-extrabold">
                  Browse Verified Rentals, Check Fair Rents &amp; Search with AI
                </h2>
                <p className="text-xs text-emerald-100/85">
                  Browse verified homes across all 36 States &amp; FCT, check whether an asking rent
                  is fair for the area, or ask the AI Assistant to find matching rentals for you.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAiDomain('HouseHunting');
                  switchSection('ai-assistant');
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#16845B] hover:bg-[#199969] text-white text-xs font-bold cursor-pointer shrink-0"
              >
                <Bot className="w-4 h-4" /> Open AI House-Hunting Chat →
              </button>
            </div>

            {/* Fair-Rent Evaluator Card */}
            <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 grid lg:grid-cols-12 gap-6 items-start">
              <form onSubmit={handleEvaluateRentBenchmark} className="lg:col-span-6 space-y-3 text-xs">
                <div>
                  <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
                    <Scale className="w-4 h-4 text-[#16845B]" /> Instant Fair-Rent Checker
                  </h3>
                  <p className="text-[#65716B] mt-0.5">
                    Check how any quoted yearly rent compares with similar homes nearby.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#65716B] mb-1">State</label>
                    <select
                      value={evalState}
                      onChange={(e) => {
                        const nextState = e.target.value;
                        setEvalState(nextState);
                        const lgas = getLgasForState(nextState);
                        if (lgas.length > 0) setEvalCity(lgas[0].name);
                      }}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                    >
                      {nigeriaStates.map((st) => (
                        <option key={st.name} value={st.name}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-[#65716B] mb-1">City / LGA</label>
                    <select
                      value={evalCity}
                      onChange={(e) => setEvalCity(e.target.value)}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                    >
                      {getLgasForState(evalState).map((lga) => (
                        <option key={lga.name} value={lga.name}>
                          {lga.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-1">
                    <label className="block font-semibold text-[#65716B] mb-1">Neighbourhood</label>
                    <input
                      required
                      value={evalNeighbourhood}
                      onChange={(e) => setEvalNeighbourhood(e.target.value)}
                      placeholder="e.g. Lekki Phase 1"
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#65716B] mb-1">Bedrooms</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={evalBedrooms}
                      onChange={(e) => setEvalBedrooms(Number(e.target.value) || 1)}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#65716B] mb-1">Quoted Rent (₦)</label>
                    <input
                      type="number"
                      min={50000}
                      step={50000}
                      value={evalRent}
                      onChange={(e) => setEvalRent(Number(e.target.value) || 0)}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs font-bold"
                    />
                  </div>
                </div>

                <ActionButton
                  type="submit"
                  variant="forest"
                  size="sm"
                  loading={evalLoading}
                  loadingText="Checking Benchmark…"
                >
                  Evaluate Asking Rent
                </ActionButton>
              </form>

              <div className="lg:col-span-6 rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-5 space-y-3 text-xs">
                {!evalResult ? (
                  <p className="text-[#65716B] py-6 text-center">
                    Enter a neighbourhood, bedroom count, and quoted annual rent on the left to see
                    its Low / Moderate / High market rating.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <ValuationBadge classification={evalResult.classification} />
                      <ConfidenceBadge confidence={evalResult.confidenceLevel} />
                    </div>
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div className="rounded-xl bg-white p-3 border border-[#E2E7E4]">
                        <div className="text-[#65716B]">Quoted Rent</div>
                        <div className="text-base font-extrabold text-[#17211D]">
                          {formatNaira(evalRent)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-white p-3 border border-[#E2E7E4]">
                        <div className="text-[#65716B]">Area Median Benchmark</div>
                        <div className="text-base font-extrabold text-[#123D32]">
                          {evalResult.benchmarkMedianRent
                            ? formatNaira(evalResult.benchmarkMedianRent)
                            : 'Insufficient Data'}
                        </div>
                      </div>
                    </div>
                    {evalResult.explanation && (
                      <p className="text-[#4A5550] leading-relaxed">{evalResult.explanation}</p>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Verified Rental Directory */}
            <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runHouseHuntingDirectorySearch();
                }}
                className="grid sm:grid-cols-12 gap-3 items-end text-xs"
              >
                <div className="sm:col-span-4">
                  <label className="block font-semibold text-[#65716B] mb-1">
                    Keyword / Neighbourhood
                  </label>
                  <input
                    value={hhQuery}
                    onChange={(e) => setHhQuery(e.target.value)}
                    placeholder="e.g. Lekki, Yaba, Wuse 2, Duplex…"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold text-[#65716B] mb-1">State</label>
                  <select
                    value={hhState}
                    onChange={(e) => setHhState(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                  >
                    <option value="">All States &amp; FCT</option>
                    {nigeriaStates.map((st) => (
                      <option key={st.name} value={st.name}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#65716B] mb-1">Min Beds</label>
                  <select
                    value={hhBedrooms}
                    onChange={(e) => setHhBedrooms(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                  >
                    <option value="">Any</option>
                    {[1, 2, 3, 4, 5].map((b) => (
                      <option key={b} value={String(b)}>
                        {b}+ Bed
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3 flex gap-2">
                  <input
                    type="number"
                    value={hhMaxRent}
                    onChange={(e) => setHhMaxRent(e.target.value)}
                    placeholder="Max Rent (₦)"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                  />
                  <ActionButton
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={hhSearching}
                    className="shrink-0"
                  >
                    <Search className="w-3.5 h-3.5" /> Search
                  </ActionButton>
                </div>
              </form>

              <div className="flex items-center justify-between text-xs text-[#65716B]">
                <span>
                  Showing <strong>{hhListings.length}</strong> of <strong>{hhTotalCount}</strong>{' '}
                  verified rental listings
                </span>
              </div>

              {hhListings.length === 0 ? (
                <div className="rounded-2xl bg-[#F6F7F3] p-8 text-center text-xs text-[#65716B] space-y-2">
                  <p>No listings matched those exact filters in the local directory.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setAiDomain('HouseHunting');
                      switchSection('ai-assistant');
                    }}
                    className="px-4 py-2 rounded-xl bg-[#16845B] text-white font-bold cursor-pointer"
                  >
                    Search Live Portals with AI Assistant →
                  </button>
                </div>
              ) : (
                <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 text-xs">
                  {hhListings.map((item: any) => {
                    const photos: string[] = Array.isArray(item.mediaUrls)
                      ? item.mediaUrls
                      : item.coverImageUrl
                      ? [item.coverImageUrl]
                      : [];
                    return (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-[#E2E7E4] overflow-hidden bg-white flex flex-col justify-between hover:border-[#16845B] transition-colors"
                      >
                        <div>
                          {photos[0] && (
                            <div className="relative h-44 bg-slate-100">
                              <img
                                src={photos[0]}
                                alt={item.title}
                                onClick={() =>
                                  setLightbox({
                                    open: true,
                                    images: photos,
                                    initialIndex: 0,
                                    title: item.title,
                                    subtitle: `${item.neighbourhood}, ${item.cityOrLga}, ${item.state}`,
                                  })
                                }
                                className="w-full h-full object-cover cursor-zoom-in"
                              />
                              {item.valuationClassification && (
                                <div className="absolute top-2.5 left-2.5">
                                  <ValuationBadge classification={item.valuationClassification} />
                                </div>
                              )}
                            </div>
                          )}
                          <div className="p-4 space-y-2">
                            <div className="font-bold text-sm text-[#17211D] line-clamp-1">
                              {item.title}
                            </div>
                            <div className="text-[#65716B] flex items-center gap-1 truncate">
                              <MapPin className="w-3.5 h-3.5 text-[#16845B] shrink-0" />
                              <span className="truncate">
                                {item.neighbourhood}, {item.cityOrLga}, {item.state}
                              </span>
                            </div>
                            <div className="text-base font-extrabold text-[#123D32]">
                              {formatNaira(item.askingRent)}
                              <span className="text-[11px] font-normal text-[#65716B]"> / yr</span>
                            </div>
                            <div className="flex items-center gap-3 text-[#4A5550]">
                              <span className="inline-flex items-center gap-1">
                                <BedDouble className="w-3.5 h-3.5" /> {item.bedrooms} Bed
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Bath className="w-3.5 h-3.5" /> {item.bathrooms} Bath
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="px-4 pb-4 pt-2 border-t border-[#F0F3F1] flex items-center justify-between gap-2">
                          {item.slug ? (
                            <Link
                              to={`/marketplace/${item.slug}`}
                              className="font-bold text-[#16845B] hover:underline"
                            >
                              View Full Details →
                            </Link>
                          ) : (
                            <span />
                          )}
                          {photos.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setLightbox({
                                  open: true,
                                  images: photos,
                                  initialIndex: 0,
                                  title: item.title,
                                  subtitle: `${formatNaira(item.askingRent)}/yr`,
                                })
                              }
                              className="inline-flex items-center gap-1 text-[#123D32] font-bold cursor-pointer"
                            >
                              <Images className="w-3.5 h-3.5" /> {photos.length}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* 11. PAY-AS-YOU-GO AI CREDITS & USAGE LEDGER                         */}
        {/* =================================================================== */}
        {section === 'credits' && (
          <div className="space-y-6 tabular-nums">
            <div className="grid sm:grid-cols-3 gap-4 text-xs">
              <div className="bg-[#123D32] text-white rounded-2xl p-5 space-y-1">
                <div className="text-emerald-200 flex items-center justify-between">
                  <span>Available Balance</span>
                  <Wallet className="w-4 h-4 text-[#34D399]" />
                </div>
                <div className="text-2xl font-extrabold">{balanceCredits.toFixed(4)} cr</div>
                <div className="text-[11px] text-emerald-100">
                  {formatNaira(pricePerCreditNgn)} / credit · Never expires
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-[#65716B]">Total Credits Purchased</div>
                <div className="text-2xl font-extrabold text-[#17211D]">
                  {Number(creditWallet?.totalCreditsPurchased ?? 0).toFixed(2)} cr
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-[#65716B]">Total Credits Consumed</div>
                <div className="text-2xl font-extrabold text-[#17211D]">
                  {Number(creditWallet?.totalCreditsUsed ?? 0).toFixed(4)} cr
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
              <div>
                <h2 className="font-bold text-base text-[#17211D]">
                  Purchase Pay-As-You-Go AI Credits
                </h2>
                <p className="text-xs text-[#65716B]">
                  Top up AI credits anytime at <strong>{formatNaira(pricePerCreditNgn)}/credit</strong>{' '}
                  — credits never expire and no subscription is required.
                </p>
              </div>

              <UnifiedPaymentCheckoutBar
                selectedProvider={creditGatewayProvider}
                onSelectProvider={setCreditGatewayProvider}
                onConfigLoaded={setCreditCheckoutCfg}
              />

              <div className="grid sm:grid-cols-4 gap-3 text-xs">
                {[25, 50, 100, 250].map((pack) => {
                  const provBlocked =
                    creditCheckoutCfg?.providers?.[creditGatewayProvider] != null &&
                    !creditCheckoutCfg.providers[creditGatewayProvider].canProceed;
                  return (
                    <button
                      key={pack}
                      type="button"
                      disabled={buyingCredits || provBlocked}
                      onClick={() => {
                        setCreditsToBuy(pack);
                        handlePurchaseCredits(pack);
                      }}
                      className="p-4 rounded-2xl border border-[#E2E7E4] hover:border-[#16845B] bg-[#F6F7F3] hover:bg-[#EAF6EE] text-left space-y-1 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <div className="font-extrabold text-sm text-[#123D32]">{pack} Credits</div>
                      <div className="font-bold text-[#16845B]">
                        {formatNaira(pack * pricePerCreditNgn)}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-end gap-3 pt-2 text-xs">
                <div>
                  <label className="block font-semibold text-[#65716B] mb-1">
                    Custom Credit Quantity (Min {minCreditPurchase})
                  </label>
                  <input
                    type="number"
                    min={minCreditPurchase}
                    value={creditsToBuy}
                    onChange={(e) => setCreditsToBuy(Number(e.target.value) || minCreditPurchase)}
                    className="rounded-xl border border-[#D8DFDC] px-3.5 py-2 text-sm font-bold w-44"
                  />
                </div>
                <ActionButton
                  variant="primary"
                  size="md"
                  disabled={
                    creditCheckoutCfg?.providers?.[creditGatewayProvider] != null &&
                    !creditCheckoutCfg.providers[creditGatewayProvider].canProceed
                  }
                  loading={buyingCredits}
                  loadingText="Preparing Checkout…"
                  onClick={() => handlePurchaseCredits()}
                >
                  Buy {creditsToBuy} Credits via {creditGatewayProvider} ({formatNaira(creditsToBuy * pricePerCreditNgn)})
                </ActionButton>
              </div>

              <HostedCheckoutConfirmDialog
                open={pendingCreditCheckout !== null}
                itemTitle={pendingCreditCheckout?.title || ''}
                input={pendingCreditCheckout?.input || null}
                onClose={() => setPendingCreditCheckout(null)}
                onError={(msg) => setBanner(msg)}
              />
            </div>

            {Array.isArray(creditWallet?.purchases) && creditWallet.purchases.length > 0 && (
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                <h3 className="font-bold text-base text-[#17211D]">Credit Purchase History</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F6F7F3] text-[#65716B]">
                      <tr>
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5">Reference</th>
                        <th className="p-2.5">Mode</th>
                        <th className="p-2.5 text-right">Credits</th>
                        <th className="p-2.5 text-right">Amount</th>
                        <th className="p-2.5 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E7E4]">
                      {creditWallet.purchases.map((p: any) => (
                        <tr key={p.id}>
                          <td className="p-2.5 text-[#65716B]">
                            {new Date(p.createdAtUtc).toLocaleDateString()}
                          </td>
                          <td className="p-2.5 font-mono font-bold text-[#123D32]">
                            {p.paymentReference}
                          </td>
                          <td className="p-2.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                                p.actualProviderMode === 'LIVE'
                                  ? 'bg-[#E9F6EE] text-[#075B3D]'
                                  : 'bg-amber-100 text-amber-900 border border-amber-300'
                              }`}
                            >
                              {p.actualProviderMode === 'LIVE' ? 'LIVE' : 'TEST'}
                            </span>
                          </td>
                          <td className="p-2.5 text-right font-bold text-[#17211D]">
                            +{Number(p.creditsPurchased || 0).toLocaleString()} cr
                          </td>
                          <td className="p-2.5 text-right font-extrabold text-[#123D32]">
                            {formatNaira(p.amountPaidNgn)}
                          </td>
                          <td className="p-2.5 text-right font-semibold text-[#16845B]">
                            {p.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {Array.isArray(creditWallet?.usageLogs) && creditWallet.usageLogs.length > 0 && (
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                <h3 className="font-bold text-base text-[#17211D]">AI Credit Usage History</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F6F7F3] text-[#65716B]">
                      <tr>
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5">Feature</th>
                        <th className="p-2.5 text-right">Credits Used</th>
                        <th className="p-2.5 text-right">Balance After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E7E4]">
                      {creditWallet.usageLogs.map((u: any) => (
                        <tr key={u.id}>
                          <td className="p-2.5 text-[#65716B]">
                            {new Date(u.createdAtUtc).toLocaleString()}
                          </td>
                          <td className="p-2.5 font-semibold text-[#123D32]">
                            {u.assistantDomain === 'HouseHunting'
                              ? 'House Hunting'
                              : u.assistantDomain === 'PropertyComparison'
                              ? 'Property Comparison'
                              : 'AI Search'}
                          </td>
                          <td className="p-2.5 text-right font-bold text-[#C94B4B]">
                            -{Number(u.creditsUsed).toFixed(2)} cr
                          </td>
                          <td className="p-2.5 text-right font-bold text-[#16845B]">
                            {Number(u.creditsBalanceAfter).toFixed(2)} cr
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      <ImageSlideLightbox
        open={lightbox.open}
        images={lightbox.images}
        initialIndex={lightbox.initialIndex}
        title={lightbox.title}
        subtitle={lightbox.subtitle}
        sourceUrl={lightbox.sourceUrl}
        onClose={() => setLightbox((prev) => ({ ...prev, open: false }))}
      />
      {warningDialogNode}
      {styledPromptNode}
    </div>
  );
};
