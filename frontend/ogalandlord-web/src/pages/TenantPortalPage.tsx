import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import * as signalR from '@microsoft/signalr';
import {
  ArrowUp,
  Bell,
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
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  PanelLeft,
  Plus,
  RefreshCw,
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
import { formatNaira } from '@shared-ui/tokens';
import {
  formatAgreementStatus,
  formatMaintenanceStatus,
  formatTenancyStatus,
  isTenancyOngoing,
} from '@shared-ui/humanise';
import { API_BASE, apiFetch, HUB_URL } from '../lib/api';
import { performPlatformCheckout } from '../lib/checkout';
import { useAuth } from '../context/AuthContext';
import { useRuntimeMode } from '../hooks/useRuntimeMode';

interface UploadedPhotoDraft {
  objectKey: string;
  previewUrl: string;
  fileName: string;
}

type TenantSection =
  | 'dashboard'
  | 'my-tenancy'
  | 'agreements'
  | 'payments'
  | 'maintenance'
  | 'announcements'
  | 'chat-room'
  | 'messages'
  | 'notifications'
  | 'ai-assistant'
  | 'credits';

interface TenantNavItem {
  id: TenantSection;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  pageTitle: string;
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
        id: 'my-tenancy',
        icon: Building2,
        label: 'My Tenancy & Property',
        pageTitle: 'My Tenancy & Apartment Details',
      },
      {
        id: 'agreements',
        icon: FileText,
        label: 'Tenancy Agreements',
        pageTitle: 'My Tenancy Agreements',
      },
    ],
  },
  {
    groupKey: 'payments-records',
    groupLabel: 'Payments & Records',
    parentIcon: CreditCard,
    items: [
      {
        id: 'payments',
        icon: CreditCard,
        label: 'Payments & Receipts',
        pageTitle: 'Rent Schedule, Payment History & Official Receipts',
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
      },
      {
        id: 'announcements',
        icon: Megaphone,
        label: 'Announcements',
        pageTitle: 'Property & Estate Announcements',
      },
      {
        id: 'chat-room',
        icon: Users,
        label: 'Property Chat Room',
        pageTitle: 'Property Residents & Management Chat Room',
      },
      {
        id: 'messages',
        icon: MessageSquare,
        label: 'Message Landlord',
        pageTitle: 'Direct Messages with Landlord / Manager',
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
        pageTitle: 'AI Assistant (Lease Guidance & House Hunting)',
      },
      {
        id: 'credits',
        icon: Coins,
        label: 'AI Credits & Usage',
        pageTitle: 'Pay-As-You-Go AI Credits & Token Ledger',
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
  const { user, logout } = useAuth();
  const { isLiveMode } = useRuntimeMode();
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

  // Profile Dropdown in Top-Right Header
  const [profileOpen, setProfileOpen] = useState<boolean>(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const [summary, setSummary] = useState<any | null>(null);
  const [selectedTenancyId, setSelectedTenancyId] = useState<string>('');
  const [banner, setBanner] = useState<string | null>(null);

  // Credits & Top-Up State
  const [creditWallet, setCreditWallet] = useState<any | null>(null);
  const [creditConfig, setCreditConfig] = useState<any | null>(null);
  const [creditsToBuy, setCreditsToBuy] = useState<number>(50);
  const [buyingCredits, setBuyingCredits] = useState<boolean>(false);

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
  const [joiningRoom, setJoiningRoom] = useState(false);

  // Notifications & Preferences
  const [notifications, setNotifications] = useState<any[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<any>({
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    smsEnabled: false,
    whatsAppEnabled: false,
  });

  // ChatGPT-Style Multi-Thread Tenant AI Assistant State
  const aiStorageKey = `ogl_tenant_portal_ai_threads_${user?.id || 'guest'}`;
  const [aiThreads, setAiThreads] = useState<TenantAiThread[]>(() => {
    try {
      const saved = localStorage.getItem(aiStorageKey);
      const parsed = saved ? JSON.parse(saved) : null;
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // ignore
    }
    return [
      {
        id: `t-thread-${Date.now()}`,
        title: 'New conversation',
        updatedAt: 'Just now',
        domain: 'Agreement',
        messages: [],
      },
    ];
  });
  const [activeAiThreadId, setActiveAiThreadId] = useState<string>('');
  const [aiSidebarOpen, setAiSidebarOpen] = useState<boolean>(true);
  const [aiDomain, setAiDomain] = useState<'Agreement' | 'HouseHunting'>('Agreement');
  const [aiInput, setAiInput] = useState<string>('');
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const aiEndRef = useRef<HTMLDivElement | null>(null);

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
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileOpen(false);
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

      if (res?.tenancies?.length > 0 && !selectedTenancyId) {
        const ongoing = res.tenancies.find((t: any) =>
          isTenancyOngoing(t.status, t.endDateUtc)
        );
        setSelectedTenancyId((ongoing || res.tenancies[0]).id);
      }
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  useEffect(() => {
    if (!user) {
      navigate(isLiveMode ? '/login' : '/login?demo=tenant');
      return;
    }
    loadAllTenantData();
  }, [user, isLiveMode]);

  const allTenancies: any[] = summary?.tenancies || [];
  const pendingInvitations: any[] = summary?.pendingInvitations || [];
  const activeTenancy =
    allTenancies.find((t) => t.id === selectedTenancyId) || allTenancies[0] || null;
  const activeUnitBills: any[] = (summary?.unitBills || []).filter(
    (b: any) => activeTenancy && b.unitId === activeTenancy.unitId
  );

  const [inviteCodeInput, setInviteCodeInput] = useState(
    () => sessionStorage.getItem('ogl_pending_invite_code') || ''
  );

  // Real-time SignalR for Direct Landlord Conversations
  useEffect(() => {
    if (!selectedConvId) return;
    apiFetch<any[]>(`/conversations/${selectedConvId}/messages`)
      .then((m) => setConvMessages(m || []))
      .catch(() => {});

    const token = localStorage.getItem('ogl_access_token') || '';
    const conn = new signalR.HubConnectionBuilder()
      .withUrl(HUB_URL, { accessTokenFactory: () => token })
      .withAutomaticReconnect()
      .build();

    conn.on('ReceiveConversationMessage', (msg: any) => {
      if (msg.conversationId === selectedConvId) {
        setConvMessages((prev) =>
          prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]
        );
      }
    });

    conn
      .start()
      .then(() => conn.invoke('JoinConversation', selectedConvId))
      .catch(() => {});

    return () => {
      conn.stop();
    };
  }, [selectedConvId]);

  // Auto-join Property Residents Chat Room when opening chat-room section
  const ensurePropertyChatRoom = async (tenancyToJoin?: any) => {
    const target = tenancyToJoin || activeTenancy;
    if (!target) return;
    setJoiningRoom(true);
    try {
      const room = await apiFetch<any>('/tenant-portal/join-property-chatroom', {
        method: 'POST',
        body: JSON.stringify({ tenancyId: target.id }),
      });
      setChatRoomConv(room);
      const msgs = await apiFetch<any[]>(`/conversations/${room.id}/messages`).catch(() => []);
      setChatRoomMessages(msgs || []);
    } catch (err: any) {
      setBanner(err.message);
    } finally {
      setJoiningRoom(false);
    }
  };

  useEffect(() => {
    if (section === 'chat-room' && activeTenancy) {
      ensurePropertyChatRoom(activeTenancy);
    }
  }, [section, activeTenancy?.id]);

  // Real-time SignalR for Property Chat Room
  useEffect(() => {
    if (!chatRoomConv?.id) return;
    const token = localStorage.getItem('ogl_access_token') || '';
    const conn = new signalR.HubConnectionBuilder()
      .withUrl(HUB_URL, { accessTokenFactory: () => token })
      .withAutomaticReconnect()
      .build();

    conn.on('ReceiveConversationMessage', (msg: any) => {
      if (msg.conversationId === chatRoomConv.id) {
        setChatRoomMessages((prev) =>
          prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]
        );
      }
    });

    conn
      .start()
      .then(() => conn.invoke('JoinConversation', chatRoomConv.id))
      .catch(() => {});

    return () => {
      conn.stop();
    };
  }, [chatRoomConv?.id]);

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
      setBanner('Tenancy invitation accepted! Your apartment and agreement are now active.');
      await loadAllTenantData();
    } catch (err: any) {
      setBanner(err.message);
    }
  };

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
      await loadAllTenantData();
      setSelectedConvId(conv.id);
      switchSection('messages');
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  const handleCreateNewLandlordThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenancy || !newInitialMsg.trim()) return;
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
      setNewThreadOpen(false);
      await loadAllTenantData();
      setSelectedConvId(conv.id);
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  const handleSendDirectMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConvId || !msgText.trim()) return;
    const text = msgText.trim();
    setMsgText('');
    try {
      const sent = await apiFetch<any>(`/conversations/${selectedConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: text }),
      });
      setConvMessages((prev) =>
        prev.some((x) => x.id === sent.id) ? prev : [...prev, sent]
      );
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  const handleSendChatRoomMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatRoomConv?.id || !chatRoomInput.trim()) return;
    const text = chatRoomInput.trim();
    setChatRoomInput('');
    try {
      const sent = await apiFetch<any>(`/conversations/${chatRoomConv.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: text }),
      });
      setChatRoomMessages((prev) =>
        prev.some((x) => x.id === sent.id) ? prev : [...prev, sent]
      );
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  const handleDownloadReceipt = async (receiptId: string, receiptNumber: string) => {
    try {
      const token = localStorage.getItem('ogl_access_token') || '';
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

  const handlePhotoFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !activeTenancy) return;

    setUploadingPhoto(true);
    try {
      const token = localStorage.getItem('ogl_access_token') || '';
      const uploadedBatch: UploadedPhotoDraft[] = [];

      for (const file of files) {
        const fd = new FormData();
        fd.append('file', file);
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
          throw new Error(json?.message || 'Could not upload image.');
        }
        const d = json?.data ?? json;
        uploadedBatch.push({
          objectKey: d.objectKey,
          previewUrl: d.previewUrl,
          fileName: d.fileName,
        });
      }

      setMntPhotos((prev) => [...prev, ...uploadedBatch]);
    } catch (err: any) {
      setBanner(err.message);
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmitMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenancy) return;
    const res = await apiFetch<any>('/maintenance', {
      method: 'POST',
      body: JSON.stringify({
        tenancyId: activeTenancy.id,
        category: mntCategory,
        priority: 'Medium',
        title: mntTitle,
        description: mntDesc,
        photoUrls: mntPhotos.map((p) => p.objectKey),
      }),
    });
    setMntTitle('');
    setMntDesc('');
    setMntPhotos([]);
    setBanner(
      res.isSafetyCriticalEscalated
        ? `Urgent Safety Issue Reported: ${res.aiUrgencyRationale}`
        : `Maintenance request #${res.ticketNumber} submitted to your landlord.`
    );
    await loadAllTenantData();
  };

  const handleOpenAgreement = async (agreementId: string) => {
    try {
      const info = await apiFetch<any>(`/agreements/${agreementId}/file-url`);
      if (info?.isUploadedFile && info?.url) {
        window.open(info.url, '_blank', 'noopener,noreferrer');
        return;
      }
      const token = localStorage.getItem('ogl_access_token');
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
  };

  const handleDeleteTenantAiThread = (threadId: string) => {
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
  };

  const handleSendTenantAiPrompt = async (
    overridePrompt?: string,
    overrideDomain?: 'Agreement' | 'HouseHunting'
  ) => {
    const msg = (overridePrompt ?? aiInput).trim();
    if (!msg || aiLoading) return;

    const effectiveDomain = overrideDomain ?? aiDomain;
    const balance = Number(creditWallet?.balanceCredits ?? 0);
    if (effectiveDomain === 'HouseHunting' && balance <= 0) {
      setBanner('Please top up AI Credits first to run AI House-Hunting searches.');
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

    try {
      const endpoint =
        effectiveDomain === 'HouseHunting' ? '/house-hunting/ai-assistant/chat' : '/ai/chat';
      const res = await apiFetch<any>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          assistantDomain: effectiveDomain,
          message: msg,
          history: historyPayload,
        }),
      });

      const botTurn: TenantAiTurn = {
        id: `bot-${Date.now()}`,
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
      };

      setAiThreads((prev) =>
        prev.map((t) =>
          t.id === threadId ? { ...t, updatedAt: botTurn.createdAt, messages: [...t.messages, botTurn] } : t
        )
      );
      await loadAllTenantData();
    } catch (err: any) {
      setBanner(err.message || 'Unable to process AI request.');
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
    setBuyingCredits(true);
    try {
      const totalAmount = Number((qty * unitPrice).toFixed(2));
      const out = await performPlatformCheckout({
        purpose: 'TenantAiCredits',
        amount: totalAmount,
        creditsQuantity: qty,
      });
      if (out.redirectedToLiveGateway) return;
      await loadAllTenantData();
      setBanner(
        `Successfully added ${qty.toLocaleString()} AI credits (${formatNaira(totalAmount)}) to your wallet!`
      );
    } catch (err: any) {
      setBanner(err.message || 'Unable to complete credit purchase.');
    } finally {
      setBuyingCredits(false);
    }
  };

  const activeGroup = TENANT_NAV_GROUPS.find((g) => g.items.some((i) => i.id === section));
  const activeNavItem = activeGroup?.items.find((i) => i.id === section);
  const unreadNotifCount = notifications.filter((n) => !n.isRead).length;
  const openMaintenanceCount = (summary?.maintenanceRequests || []).filter(
    (m: any) => m.status !== 'Resolved' && m.status !== 'TenantConfirmation'
  ).length;
  const balanceCredits = Number(creditWallet?.balanceCredits ?? 0);
  const pricePerCreditNgn = Number(creditConfig?.pricePerCreditNgn ?? 50);
  const minCreditPurchase = Number(creditConfig?.minCreditPurchase ?? 10);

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
                {group.items.map(({ id, icon: Icon, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => switchSection(id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl cursor-pointer text-left transition-colors ${
                      section === id
                        ? 'bg-[#16845B] text-white font-semibold shadow-xs'
                        : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </span>
                    {id === 'notifications' && unreadNotifCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#D9A441] text-[#17211D] text-[10px] font-extrabold">
                        {unreadNotifCount}
                      </span>
                    )}
                  </button>
                ))}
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
      <aside className="hidden lg:flex w-72 h-screen bg-[#123D32] text-white flex-col shrink-0 border-r border-white/10 overflow-hidden">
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
          <Link
            to="/house-hunting"
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white font-bold transition-colors"
          >
            <Compass className="w-3.5 h-3.5" /> Open House Hunting →
          </Link>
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
      <main className="flex-1 min-w-0 h-screen overflow-y-auto p-5 sm:p-6 lg:p-8 space-y-6">
        {/* Top Header with Mobile Menu Button & Top-Right Profile Sign Out Dropdown */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-white border border-[#D8DFDC] text-[#17211D] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              {activeGroup && (
                <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#16845B]">
                  {activeGroup.groupLabel}
                </div>
              )}
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#17211D]">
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

            <button
              type="button"
              onClick={() => switchSection('notifications')}
              className="relative p-2 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] text-[#17211D] cursor-pointer"
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#C94B4B] text-white text-[9.5px] font-extrabold flex items-center justify-center">
                  {unreadNotifCount}
                </span>
              )}
            </button>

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
                      className="w-full flex items-center gap-2.5 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer text-left"
                    >
                      <Building2 className="w-3.5 h-3.5 text-[#123D32]" />
                      <span>My Tenancy &amp; Apartment</span>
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
                    <Link
                      to="/house-hunting"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3]"
                    >
                      <Compass className="w-3.5 h-3.5 text-[#16845B]" />
                      <span>House-Hunting Marketplace</span>
                    </Link>
                  </div>

                  <div className="pt-1 mt-1 border-t border-[#F0F3F1] px-2">
                    <button
                      type="button"
                      onClick={async () => {
                        setProfileOpen(false);
                        await logout();
                        navigate('/');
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
        {banner && (
          <div className="rounded-2xl bg-[#E9F6EE] border border-[#16845B] px-4 py-3 text-xs font-semibold text-[#123D32] flex justify-between items-center">
            <span>{banner}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="underline ml-3 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Pending Tenancy Invitation Banner */}
        {(pendingInvitations.length > 0 || inviteCodeInput) && (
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
                <div className="text-xl font-extrabold text-[#17211D]">{openMaintenanceCount}</div>
                <button
                  type="button"
                  onClick={() => switchSection('maintenance')}
                  className="text-[11px] font-bold text-[#16845B] hover:underline cursor-pointer"
                >
                  Report or track repairs →
                </button>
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
                        Download your agreement or ask AI to explain clauses.
                      </p>
                    </button>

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
              <div className="bg-white rounded-3xl border border-[#E2E7E4] p-8 text-center space-y-3">
                <h2 className="font-extrabold text-lg text-[#17211D]">
                  No Apartment Tenancy Linked Yet
                </h2>
                <p className="text-xs text-[#65716B] max-w-lg mx-auto">
                  Enter an Invitation Code from your landlord to unlock My Tenancy, Agreements,
                  Property Chat Room, and Direct Landlord Messaging — or use the AI Assistant &amp;
                  House-Hunting Marketplace right away.
                </p>
                <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                  <Link
                    to="/accept-invitation"
                    className="px-4 py-2.5 rounded-xl bg-[#16845B] text-white text-xs font-bold"
                  >
                    Enter Invitation Code
                  </Link>
                  <button
                    type="button"
                    onClick={() => switchSection('ai-assistant')}
                    className="px-4 py-2.5 rounded-xl bg-[#123D32] text-white text-xs font-bold cursor-pointer"
                  >
                    Open AI Assistant
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* 2. MY TENANCY & PROPERTY DETAILS                                    */}
        {/* =================================================================== */}
        {section === 'my-tenancy' && (
          <div className="space-y-6">
            {!activeTenancy ? (
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-8 text-center text-xs text-[#65716B]">
                No linked tenancy yet. Accept your landlord&apos;s invitation code above to view
                your apartment and lease details.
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

                <div className="bg-[#123D32] text-white rounded-3xl p-6 sm:p-7 grid md:grid-cols-4 gap-6 tabular-nums">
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
        {/* 3. TENANCY AGREEMENTS                                               */}
        {/* =================================================================== */}
        {section === 'agreements' && (
          <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-base text-[#17211D]">My Tenancy Agreements</h2>
                <p className="text-xs text-[#65716B]">
                  Download signed tenancy documents, confirm acknowledgement, or open in AI
                  Assistant for plain-English clause explanations.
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
                      <ActionButton
                        variant="mint"
                        size="xs"
                        onClick={() => {
                          setAiDomain('Agreement');
                          switchSection('ai-assistant');
                          handleSendTenantAiPrompt(
                            `Explain the rent, service charge, and refundable caution deposit terms for ${a.title} in plain English.`,
                            'Agreement'
                          );
                        }}
                      >
                        <Bot className="w-3.5 h-3.5 mr-1 inline" /> Ask AI to Explain
                      </ActionButton>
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
                            const token = localStorage.getItem('ogl_access_token') || '';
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
        {/* 4. PAYMENTS, RENT OBLIGATIONS & OFFICIAL RECEIPTS                   */}
        {/* =================================================================== */}
        {section === 'payments' && (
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
        {section === 'maintenance' && (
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
                    <Camera className="w-4 h-4 text-[#16845B]" /> Upload Photos of the Issue
                  </span>
                  {uploadingPhoto && (
                    <span className="text-[11px] font-semibold text-[#16845B]">Uploading…</span>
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
                        key={ph.objectKey}
                        className="relative w-16 h-16 rounded-xl overflow-hidden border border-[#E2E7E4]"
                      >
                        <img
                          src={ph.previewUrl}
                          alt={ph.fileName}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setMntPhotos((prev) => prev.filter((_, i) => i !== idx))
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
              <h3 className="font-bold text-sm">My Submitted Maintenance Tickets</h3>
              {(summary?.maintenanceRequests || []).length === 0 ? (
                <p className="text-xs text-[#65716B] bg-[#F6F7F3] rounded-xl p-4">
                  You have not reported any maintenance issues yet.
                </p>
              ) : (
                (summary?.maintenanceRequests || []).map((m: any) => (
                  <div
                    key={m.id}
                    className="rounded-xl bg-[#F6F7F3] p-4 border border-[#E2E7E4] space-y-2.5 text-xs"
                  >
                    <div className="flex flex-wrap justify-between items-start gap-2">
                      <div>
                        <span className="font-bold text-sm text-[#17211D]">{m.title}</span>
                        <div className="text-[11px] text-[#65716B]">
                          Ref #{m.ticketNumber} · {m.propertyName} ({m.unitNumber})
                        </div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#E2E7E4] font-semibold text-[#123D32]">
                        {formatMaintenanceStatus(m.status)}
                      </span>
                    </div>

                    <p className="text-[#4A5550]">{m.description}</p>

                    {m.assignedContractorOrStaffName && (
                      <div className="text-[11px] font-semibold text-[#123D32]">
                        Assigned Technician: {m.assignedContractorOrStaffName}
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

                    {m.status === 'Resolved' && (
                      <div className="flex gap-2 pt-1">
                        <ActionButton
                          variant="primary"
                          size="xs"
                          onClick={async () => {
                            await apiFetch(`/maintenance/${m.id}/tenant-feedback`, {
                              method: 'POST',
                              body: JSON.stringify({ confirmed: true }),
                            });
                            await loadAllTenantData();
                          }}
                        >
                          Confirm Repair Fixed
                        </ActionButton>
                        <ActionButton
                          variant="danger"
                          size="xs"
                          onClick={async () => {
                            const reason = window.prompt(
                              'Please tell your landlord what still needs attention:'
                            );
                            if (!reason) return;
                            await apiFetch(`/maintenance/${m.id}/tenant-feedback`, {
                              method: 'POST',
                              body: JSON.stringify({
                                confirmed: false,
                                disputeOrReopenReason: reason,
                              }),
                            });
                            await loadAllTenantData();
                          }}
                        >
                          Still Needs Attention
                        </ActionButton>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* 6. ANNOUNCEMENTS & PROPERTY NOTICES                                 */}
        {/* =================================================================== */}
        {section === 'announcements' && (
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
        {/* 7. PROPERTY RESIDENTS & MANAGEMENT CHAT ROOM                        */}
        {/* =================================================================== */}
        {section === 'chat-room' && (
          <div className="bg-white rounded-3xl border border-[#E2E7E4] overflow-hidden flex flex-col h-[calc(100vh-180px)] min-h-[520px]">
            <div className="px-5 py-4 bg-[#123D32] text-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#6EE7B7] flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" /> Live SignalR Residents &amp; Management Room
                </div>
                <h2 className="font-extrabold text-base mt-0.5">
                  {chatRoomConv?.subject ||
                    (activeTenancy
                      ? `${activeTenancy.propertyName} — Residents Chat Room`
                      : 'Property Chat Room')}
                </h2>
              </div>
              {activeTenancy && (
                <ActionButton
                  variant="mint"
                  size="xs"
                  loading={joiningRoom}
                  onClick={() => ensurePropertyChatRoom(activeTenancy)}
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Sync Room
                </ActionButton>
              )}
            </div>

            {!activeTenancy ? (
              <div className="flex-1 flex items-center justify-center p-8 text-xs text-[#65716B]">
                Link an active tenancy to join your property&apos;s community chat room.
              </div>
            ) : (
              <>
                <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3 bg-[#FAFBF9]">
                  {chatRoomMessages.length === 0 ? (
                    <div className="text-center py-12 text-xs text-[#65716B]">
                      Welcome to the {activeTenancy.propertyName} chat room! Say hello or share a
                      building update with fellow residents and property management.
                    </div>
                  ) : (
                    chatRoomMessages.map((m) => {
                      const isMine = m.senderUserId === user?.id;
                      return (
                        <div
                          key={m.id}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-lg rounded-2xl px-4 py-2.5 text-xs space-y-1 ${
                              isMine
                                ? 'bg-[#123D32] text-white rounded-tr-xs'
                                : 'bg-white border border-[#E2E7E4] text-[#17211D] rounded-tl-xs'
                            }`}
                          >
                            <div
                              className={`text-[10px] font-bold ${
                                isMine ? 'text-emerald-200' : 'text-[#16845B]'
                              }`}
                            >
                              {isMine ? 'You' : m.senderName} ·{' '}
                              {new Date(m.createdAtUtc).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                            <div className="leading-relaxed">{m.body}</div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form
                  onSubmit={handleSendChatRoomMessage}
                  className="p-4 bg-white border-t border-[#E2E7E4] flex items-center gap-2.5"
                >
                  <input
                    value={chatRoomInput}
                    onChange={(e) => setChatRoomInput(e.target.value)}
                    placeholder={`Post a message in ${activeTenancy.propertyName} chat room…`}
                    className="flex-1 rounded-2xl border border-[#D8DFDC] focus:border-[#16845B] outline-none px-4 py-2.5 text-xs sm:text-sm"
                  />
                  <ActionButton
                    type="submit"
                    variant="forest"
                    disabled={!chatRoomInput.trim()}
                    className="rounded-2xl px-4 py-2.5"
                  >
                    <Send className="w-4 h-4" /> Send
                  </ActionButton>
                </form>
              </>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* 8. DIRECT MESSAGING WITH LANDLORD / PROPERTY MANAGER                */}
        {/* =================================================================== */}
        {section === 'messages' && (
          <div className="bg-white rounded-3xl border border-[#E2E7E4] overflow-hidden grid lg:grid-cols-12 h-[calc(100vh-180px)] min-h-[520px]">
            <div className="lg:col-span-4 border-r border-[#E2E7E4] bg-[#F7F9F7] flex flex-col">
              <div className="p-4 border-b border-[#E2E7E4] flex items-center justify-between gap-2">
                <span className="font-bold text-xs text-[#17211D]">Landlord Conversations</span>
                {activeTenancy && (
                  <button
                    type="button"
                    onClick={() => setNewThreadOpen((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#123D32] text-white text-[11px] font-bold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> New Topic
                  </button>
                )}
              </div>

              {newThreadOpen && activeTenancy && (
                <form
                  onSubmit={handleCreateNewLandlordThread}
                  className="p-3 bg-white border-b border-[#E2E7E4] space-y-2 text-xs"
                >
                  <input
                    placeholder="Subject (e.g. Gate pass request)"
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-1.5"
                  />
                  <textarea
                    required
                    rows={2}
                    placeholder="Write your message to your landlord…"
                    value={newInitialMsg}
                    onChange={(e) => setNewInitialMsg(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-1.5"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNewThreadOpen(false)}
                      className="px-2.5 py-1 rounded-lg text-[#65716B] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-3 py-1 rounded-lg bg-[#16845B] text-white font-bold cursor-pointer"
                    >
                      Start Chat
                    </button>
                  </div>
                </form>
              )}

              <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
                {conversations.length === 0 ? (
                  <div className="p-4 text-center space-y-2 text-xs text-[#65716B]">
                    <p>No direct threads yet.</p>
                    {activeTenancy && (
                      <button
                        type="button"
                        onClick={handleOpenLandlordDirectChat}
                        className="px-3 py-1.5 rounded-xl bg-[#16845B] text-white font-bold cursor-pointer"
                      >
                        Message {activeTenancy.landlordName}
                      </button>
                    )}
                  </div>
                ) : (
                  conversations.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedConvId(c.id)}
                      className={`w-full text-left p-3 rounded-xl text-xs cursor-pointer transition-colors ${
                        selectedConvId === c.id
                          ? 'bg-[#E9F6EE] text-[#123D32] font-bold'
                          : 'hover:bg-[#EEF2EF] text-[#17211D]'
                      }`}
                    >
                      <div className="truncate">{c.subject}</div>
                      <div className="text-[10px] text-[#65716B] mt-0.5">
                        {new Date(c.lastMessageAtUtc).toLocaleDateString()}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="lg:col-span-8 flex flex-col min-h-0">
              {!selectedConvId ? (
                <div className="flex-1 flex items-center justify-center p-8 text-xs text-[#65716B]">
                  Select a conversation on the left or click &ldquo;New Topic&rdquo; to message your
                  landlord.
                </div>
              ) : (
                <>
                  <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3 bg-[#FAFBF9]">
                    {convMessages.map((m) => {
                      const isMine = m.senderUserId === user?.id;
                      return (
                        <div
                          key={m.id}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-lg rounded-2xl px-4 py-2.5 text-xs space-y-1 ${
                              isMine
                                ? 'bg-[#123D32] text-white rounded-tr-xs'
                                : 'bg-white border border-[#E2E7E4] text-[#17211D] rounded-tl-xs'
                            }`}
                          >
                            <div
                              className={`text-[10px] font-bold ${
                                isMine ? 'text-emerald-200' : 'text-[#16845B]'
                              }`}
                            >
                              {isMine ? 'You' : m.senderName} ·{' '}
                              {new Date(m.createdAtUtc).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                            <div className="leading-relaxed">{m.body}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <form
                    onSubmit={handleSendDirectMessage}
                    className="p-4 bg-white border-t border-[#E2E7E4] flex items-center gap-2.5"
                  >
                    <input
                      value={msgText}
                      onChange={(e) => setMsgText(e.target.value)}
                      placeholder="Write a message to your landlord or property manager…"
                      className="flex-1 rounded-2xl border border-[#D8DFDC] focus:border-[#16845B] outline-none px-4 py-2.5 text-xs sm:text-sm"
                    />
                    <ActionButton
                      type="submit"
                      variant="forest"
                      disabled={!msgText.trim()}
                      className="rounded-2xl px-4 py-2.5"
                    >
                      <Send className="w-4 h-4" /> Send
                    </ActionButton>
                  </form>
                </>
              )}
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* 9. NOTIFICATIONS & DELIVERY PREFERENCES                             */}
        {/* =================================================================== */}
        {section === 'notifications' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
              <h2 className="font-bold text-base text-[#17211D]">My Alerts &amp; Notifications</h2>
              {notifications.length === 0 ? (
                <p className="text-xs text-[#65716B] bg-[#F6F7F3] rounded-xl p-4">
                  You&apos;re all caught up — no notifications yet.
                </p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-4 flex items-start justify-between gap-3 text-xs ${
                      n.isRead
                        ? 'bg-[#F6F7F3] border-[#E2E7E4]'
                        : 'bg-[#EAF6EE]/60 border-[#16845B]/40'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="font-bold text-[#17211D]">{n.title}</div>
                      <p className="text-[#4A5550]">{n.body}</p>
                      <div className="text-[10.5px] text-[#65716B]">
                        {new Date(n.createdAtUtc).toLocaleString()}
                      </div>
                    </div>
                    {!n.isRead && (
                      <ActionButton
                        variant="outline"
                        size="xs"
                        onClick={async () => {
                          await apiFetch(`/notifications/${n.id}/read`, { method: 'POST' });
                          await loadAllTenantData();
                        }}
                      >
                        Mark Read
                      </ActionButton>
                    )}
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
          <div className="bg-white rounded-3xl border border-[#E2E7E4] overflow-hidden shadow-xs flex h-[calc(100vh-175px)] min-h-[560px]">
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
                            {t.domain === 'HouseHunting' ? 'House Hunting' : 'Lease Guide'} ·{' '}
                            {t.updatedAt}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteTenantAiThread(t.id);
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
                <div className="flex items-center gap-2.5">
                  {!aiSidebarOpen && (
                    <button
                      type="button"
                      onClick={() => setAiSidebarOpen(true)}
                      className="p-2 rounded-xl border border-[#E2E7E4] hover:bg-[#F6F7F3] text-[#123D32] cursor-pointer"
                    >
                      <PanelLeft className="w-4 h-4" />
                    </button>
                  )}
                  <span className="w-7 h-7 rounded-xl bg-[#123D32] text-[#6EE7B7] flex items-center justify-center">
                    <Bot className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-sm font-extrabold text-[#17211D]">Tenant AI Assistant</div>
                    <div className="text-[11px] text-[#65716B]">
                      Remembers conversation context · {balanceCredits.toFixed(2)} AI credits
                      available
                    </div>
                  </div>
                </div>

                <div className="inline-flex rounded-full bg-[#F6F7F3] p-0.5 border border-[#E2E7E4] text-xs">
                  <button
                    type="button"
                    onClick={() => setAiDomain('Agreement')}
                    className={`px-3 py-1 rounded-full font-bold cursor-pointer ${
                      aiDomain === 'Agreement'
                        ? 'bg-[#123D32] text-white'
                        : 'text-[#4A5550] hover:text-[#123D32]'
                    }`}
                  >
                    My Tenancy &amp; Lease
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiDomain('HouseHunting')}
                    className={`px-3 py-1 rounded-full font-bold cursor-pointer ${
                      aiDomain === 'HouseHunting'
                        ? 'bg-[#16845B] text-white'
                        : 'text-[#4A5550] hover:text-[#123D32]'
                    }`}
                  >
                    House Hunting &amp; Rents
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6">
                <div className="max-w-3xl mx-auto w-full space-y-6">
                  {currentAiMessages.length === 0 && !aiLoading && (
                    <div className="py-10 text-center space-y-6">
                      <div className="w-12 h-12 rounded-2xl bg-[#123D32] text-[#6EE7B7] flex items-center justify-center mx-auto">
                        <Bot className="w-6 h-6" />
                      </div>
                      <div className="space-y-1.5 max-w-lg mx-auto">
                        <h3 className="text-xl font-extrabold text-[#17211D]">
                          How can I assist you today?
                        </h3>
                        <p className="text-xs sm:text-sm text-[#65716B]">
                          Ask questions about your active tenancy agreement &amp; charges, or switch
                          to <strong>House Hunting &amp; Rents</strong> to search verified rentals
                          and benchmark asking prices.
                        </p>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3 text-left max-w-2xl mx-auto">
                        {[
                          {
                            domain: 'Agreement' as const,
                            tag: 'Lease & Charges',
                            prompt:
                              'Explain my rent, service charge, and refundable caution deposit in simple terms',
                          },
                          {
                            domain: 'Agreement' as const,
                            tag: 'Tenancy Status',
                            prompt:
                              'Show my current tenancy start date, end date, and any open balance',
                          },
                          {
                            domain: 'HouseHunting' as const,
                            tag: 'AI House Hunting',
                            prompt:
                              'Show newly built 2 bedroom flats in Lekki Phase 1 under ₦6m',
                          },
                          {
                            domain: 'HouseHunting' as const,
                            tag: 'Fair-Rent Benchmark',
                            prompt: 'Is ₦3.5m fair for a 2 bedroom flat in Yaba, Lagos?',
                          },
                        ].map((c) => (
                          <button
                            key={c.prompt}
                            type="button"
                            onClick={() => {
                              setAiDomain(c.domain);
                              handleSendTenantAiPrompt(c.prompt, c.domain);
                            }}
                            className="p-4 rounded-2xl border border-[#E2E7E4] hover:border-[#16845B] hover:bg-[#FAFBF9] text-left space-y-1 cursor-pointer transition-all"
                          >
                            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#16845B]">
                              {c.tag}
                            </div>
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
                          {turn.creditsUsed !== undefined && (
                            <div className="flex flex-wrap items-center gap-2 text-[10.5px] tabular-nums">
                              <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                                -{Number(turn.creditsUsed).toFixed(4)} cr
                                {turn.remainingCreditBalance !== undefined
                                  ? ` · Bal: ${Number(turn.remainingCreditBalance).toFixed(2)} cr`
                                  : ''}
                              </span>
                              {turn.modelUsed && (
                                <span className="font-mono text-[#65716B]">{turn.modelUsed}</span>
                              )}
                            </div>
                          )}

                          <div className="text-xs sm:text-sm text-[#17211D] leading-relaxed whitespace-pre-line">
                            {turn.content}
                          </div>

                          {Array.isArray(turn.recommendedAds) && turn.recommendedAds.length > 0 && (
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
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {turn.followUpPrompts.map((fp) => (
                                  <button
                                    key={fp}
                                    type="button"
                                    disabled={aiLoading}
                                    onClick={() => handleSendTenantAiPrompt(fp, turn.domain)}
                                    className="px-3 py-1.5 rounded-full bg-[#F6F7F3] hover:bg-[#EAF6EE] border border-[#E2E7E4] hover:border-[#16845B] text-xs font-medium text-[#17211D] cursor-pointer"
                                  >
                                    {fp}
                                  </button>
                                ))}
                              </div>
                            )}
                        </div>
                      </div>
                    )
                  )}

                  {aiLoading && (
                    <div className="flex items-center gap-3 text-xs font-semibold text-[#65716B]">
                      <span className="w-8 h-8 rounded-full bg-[#123D32] text-[#6EE7B7] flex items-center justify-center">
                        <Bot className="w-4 h-4 animate-pulse" />
                      </span>
                      <span>Thinking…</span>
                    </div>
                  )}
                  <div ref={aiEndRef} />
                </div>
              </div>

              <div className="px-4 sm:px-6 pb-4 pt-2 bg-white">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendTenantAiPrompt();
                  }}
                  className="max-w-3xl mx-auto rounded-3xl border border-[#D8DFDC] focus-within:border-[#16845B] bg-[#FAFBF9] p-3 flex items-end gap-2"
                >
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
                      aiDomain === 'Agreement'
                        ? 'Message AI Assistant about your lease agreement, charges, or tenancy…'
                        : 'Message AI Assistant to search rentals or benchmark asking rents…'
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
                </form>
              </div>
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
                  1 Credit = 1,000 input tokens or 250 output tokens (4:1 output weight) at{' '}
                  <strong>{formatNaira(pricePerCreditNgn)}/credit</strong>. No subscription
                  packages.
                </p>
              </div>

              <div className="grid sm:grid-cols-4 gap-3 text-xs">
                {[25, 50, 100, 250].map((pack) => (
                  <button
                    key={pack}
                    type="button"
                    disabled={buyingCredits}
                    onClick={() => {
                      setCreditsToBuy(pack);
                      handlePurchaseCredits(pack);
                    }}
                    className="p-4 rounded-2xl border border-[#E2E7E4] hover:border-[#16845B] bg-[#F6F7F3] hover:bg-[#EAF6EE] text-left space-y-1 cursor-pointer transition-colors"
                  >
                    <div className="font-extrabold text-sm text-[#123D32]">{pack} Credits</div>
                    <div className="font-bold text-[#16845B]">
                      {formatNaira(pack * pricePerCreditNgn)}
                    </div>
                  </button>
                ))}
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
                  loading={buyingCredits}
                  loadingText="Processing…"
                  onClick={() => handlePurchaseCredits()}
                >
                  Buy {creditsToBuy} Credits ({formatNaira(creditsToBuy * pricePerCreditNgn)})
                </ActionButton>
              </div>
            </div>

            {Array.isArray(creditWallet?.usageLogs) && creditWallet.usageLogs.length > 0 && (
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                <h3 className="font-bold text-base text-[#17211D]">AI Token &amp; Credit Ledger</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F6F7F3] text-[#65716B]">
                      <tr>
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5">AI Feature</th>
                        <th className="p-2.5 text-right">Tokens (In / Out)</th>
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
                          <td className="p-2.5 font-semibold text-[#123D32]">{u.assistantDomain}</td>
                          <td className="p-2.5 text-right">
                            {u.promptTokens} / {u.completionTokens}
                          </td>
                          <td className="p-2.5 text-right font-bold text-[#C94B4B]">
                            -{Number(u.creditsUsed).toFixed(4)} cr
                          </td>
                          <td className="p-2.5 text-right font-bold text-[#16845B]">
                            {Number(u.creditsBalanceAfter).toFixed(4)} cr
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
    </div>
  );

  function handleNewTenantAiChatWrapper() {
    handleNewTenantAiThread();
  }
};
