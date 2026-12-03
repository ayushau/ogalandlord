import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import * as signalR from '@microsoft/signalr';
import {
  Home,
  Bell,
  Menu,
  Building2,
  FileText,
  Wrench,
  MessageSquare,
  Megaphone,
  Paperclip,
  Bot,
  Settings,
  Plus,
  Download,
  AlertTriangle,
  LogOut,
  Send,
  Upload,
  History,
  CheckCircle2,
  Eye,
  X,
  KeyRound,
  RefreshCw,
  Lock,
  Copy,
  ShieldCheck,
  BarChart3,
  Sparkles,
  Zap,
  UserCircle2,
  Users,
  ChevronDown,
  Trash2,
  ArrowUp,
  ArrowLeft,
  FolderOpen,
  PanelLeft,
  Wallet,
  Pencil,
} from 'lucide-react';
import { BrandLogo } from '@shared-ui/BrandLogo';
import { ActionButton } from '@shared-ui/ActionButton';
import { PaginationBar } from '@shared-ui/PaginationBar';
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
import { formatCompactNaira, formatNaira } from '@shared-ui/tokens';
import {
  formatAgreementStatus,
  formatMaintenanceStatus,
  formatRoleLabel,
} from '@shared-ui/humanise';
import { API_BASE, apiFetch, HUB_URL } from '../lib/api';
import { CheckoutInput, SupportedPaymentProvider, UnifiedCheckoutConfig } from '../lib/checkout';
import {
  HostedCheckoutConfirmDialog,
  UnifiedPaymentCheckoutBar,
} from '../components/UnifiedPaymentCheckoutBar';
import { useAuth } from '../context/AuthContext';
import { PropertyApartmentManager } from '../components/PropertyApartmentManager';
import {
  LandlordReceivablesModule,
  LandlordReceivablesPayload,
} from '../components/LandlordReceivablesModule';
import { LandlordMaintenanceModule } from '../components/LandlordMaintenanceModule';
import { LandlordAnalyticsModule } from '../components/LandlordAnalyticsModule';
import { PaidPaymentsHistoryModule } from '../components/PaidPaymentsHistoryModule';
import { getAccessToken } from '../lib/tokenStore';

type LandlordTab =
  | 'overview'
  | 'analytics'
  | 'properties'
  | 'tenancies'
  | 'receivables'
  | 'payments-received'
  | 'maintenance'
  | 'messages'
  | 'announcements'
  | 'ai'
  | 'activity'
  | 'settings';

const VALID_LANDLORD_TABS: LandlordTab[] = [
  'overview',
  'analytics',
  'properties',
  'tenancies',
  'receivables',
  'payments-received',
  'maintenance',
  'messages',
  'announcements',
  'ai',
  'activity',
  'settings',
];

type TenancySubView = 'ongoing' | 'expired' | 'all' | 'tenants';

export const LandlordPortalPage: React.FC = () => {
  const { user, loading, activeOrgId, setActiveOrgId, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialQueryTab = searchParams.get('tab') as LandlordTab | null;
  const [tab, setTab] = useState<LandlordTab>(
    initialQueryTab && VALID_LANDLORD_TABS.includes(initialQueryTab)
      ? initialQueryTab
      : 'overview'
  );
  const [analyticsLens, setAnalyticsLens] = useState<'all' | 'bills' | 'repairs' | 'portfolio'>('all');
  const [banner, setBanner] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<any | null>(null);
  const [receivablesData, setReceivablesData] = useState<LandlordReceivablesPayload | null>(null);
  const [receivablesLoading, setReceivablesLoading] = useState<boolean>(false);
  const [properties, setProperties] = useState<any[]>([]);
  const [tenancies, setTenancies] = useState<any[]>([]);
  const [tenancySubView, setTenancySubView] = useState<TenancySubView>('ongoing');
  const [tenantsData, setTenantsData] = useState<any>({ tenants: [], pendingInvitations: [] });
  const [selectedTenancyOverviewId, setSelectedTenancyOverviewId] = useState<string | null>(null);
  const [tenancyOverview, setTenancyOverview] = useState<any | null>(null);
  const [tenancyOverviewLoading, setTenancyOverviewLoading] = useState<boolean>(false);
  const [maintenance, setMaintenance] = useState<any[]>([]);
  const [conversations, setConversations] = useState<any[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [msgText, setMsgText] = useState('');
  const [llStagedFiles, setLlStagedFiles] = useState<StagedChatAttachment[]>([]);
  const [llTypingByConv, setLlTypingByConv] = useState<
    Record<string, Record<string, { name: string; expiresAt: number }>>
  >({});
  const [sendingChatMsg, setSendingChatMsg] = useState(false);
  const [startingChatId, setStartingChatId] = useState<string | null>(null);
  const selectedConvIdRef = useRef<string | null>(null);
  const chatConnRef = useRef<signalR.HubConnection | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const llChatFileInputRef = useRef<HTMLInputElement | null>(null);
  const llLastTypingSentRef = useRef<number>(0);
  const llTypingStopTimerRef = useRef<number | null>(null);

  const [llNotifications, setLlNotifications] = useState<any[]>([]);
  const [llNotifOpen, setLlNotifOpen] = useState<boolean>(false);
  const [llMobileMenuOpen, setLlMobileMenuOpen] = useState<boolean>(false);
  const [llMobileThreadOpen, setLlMobileThreadOpen] = useState<boolean>(false);
  const [llNewChatOpen, setLlNewChatOpen] = useState<boolean>(false);
  const [llChatSearch, setLlChatSearch] = useState<string>('');
  const [llChatFilter, setLlChatFilter] = useState<'all' | 'unread' | 'groups'>('all');
  const [llNotifPrefs, setLlNotifPrefs] = useState<any>({
    inAppEnabled: true,
    emailEnabled: true,
    pushEnabled: true,
    smsEnabled: false,
    whatsAppEnabled: false,
  });
  const llNotifMenuRef = useRef<HTMLDivElement | null>(null);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [subscriptionInfo, setSubscriptionInfo] = useState<any | null>(null);
  const [myEntitlements, setMyEntitlements] = useState<any | null>(null);
  const [availablePlans, setAvailablePlans] = useState<any[]>([]);
  const [staffData, setStaffData] = useState<any>({ staff: [], pendingInvitations: [] });

  // Readable Activity Trail Paginated State
  const [activityTrail, setActivityTrail] = useState<any>({
    items: [],
    page: 1,
    pageSize: 15,
    totalCount: 0,
    totalPages: 1,
  });

  // Rent Out Apartment (Create Tenancy) Modal State
  const [rentOutOpen, setRentOutOpen] = useState(false);
  const [roUnitId, setRoUnitId] = useState('');
  const [roName, setRoName] = useState('');
  const [roEmail, setRoEmail] = useState('');
  const [roPhone, setRoPhone] = useState('+234');
  const [roStart, setRoStart] = useState(() => new Date().toISOString().split('T')[0]);
  const [roEnd, setRoEnd] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().split('T')[0];
  });
  const [roRent, setRoRent] = useState(3100000);
  const [roFreq, setRoFreq] = useState('Annual');
  const [roDeposit, setRoDeposit] = useState(300000);
  const [roService, setRoService] = useState(450000);
  const [roAgreementFile, setRoAgreementFile] = useState<File | null>(null);
  const [roConfirmPaid, setRoConfirmPaid] = useState(false);
  const [roSubmitting, setRoSubmitting] = useState(false);

  // Renew Tenancy Modal State
  const [renewTenancyTarget, setRenewTenancyTarget] = useState<any | null>(null);
  const [rnStart, setRnStart] = useState('');
  const [rnEnd, setRnEnd] = useState('');
  const [rnRent, setRnRent] = useState(0);
  const [rnService, setRnService] = useState(0);

  // Upload Tenancy Agreement Modal State
  const [uploadAgrModalOpen, setUploadAgrModalOpen] = useState(false);
  const [uploadAgrTenancyId, setUploadAgrTenancyId] = useState('');
  const [uploadAgrTitle, setUploadAgrTitle] = useState('');
  const [uploadAgrNotes, setUploadAgrNotes] = useState('');
  const [uploadAgrFile, setUploadAgrFile] = useState<File | null>(null);
  const [uploadingAgr, setUploadingAgr] = useState(false);

  // Upload Other Tenancy-Related Document Modal State (from Tenancy Overview Page)
  const [uploadDocModalOpen, setUploadDocModalOpen] = useState(false);
  const [uploadDocTenancyId, setUploadDocTenancyId] = useState('');
  const [uploadDocTitle, setUploadDocTitle] = useState('');
  const [uploadDocCategory, setUploadDocCategory] = useState('MoveInInspection');
  const [uploadDocNotes, setUploadDocNotes] = useState('');
  const [uploadDocShareWithTenant, setUploadDocShareWithTenant] = useState(true);
  const [uploadDocFile, setUploadDocFile] = useState<File | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Edit Tenant Information Modal & Resend Invitation Code State
  const [editTenantTarget, setEditTenantTarget] = useState<{
    tenantId: string;
    tenancyId?: string | null;
    portalConsentAccepted?: boolean;
    propertyUnitLabel?: string;
  } | null>(null);
  const [etFullName, setEtFullName] = useState('');
  const [etEmail, setEtEmail] = useState('');
  const [etPhone, setEtPhone] = useState('');
  const [etOccupation, setEtOccupation] = useState('');
  const [etEmergencyName, setEtEmergencyName] = useState('');
  const [etEmergencyPhone, setEtEmergencyPhone] = useState('');
  const [etResendAfterSave, setEtResendAfterSave] = useState(false);
  const [savingEditTenant, setSavingEditTenant] = useState(false);
  const [resendingInviteTenancyId, setResendingInviteTenancyId] = useState<string | null>(null);

  useEffect(() => {
    setModalError(null);
  }, [rentOutOpen, uploadAgrModalOpen, uploadDocModalOpen, renewTenancyTarget, editTenantTarget]);

  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

  type AiPendingTenantMessage = {
    approvalId: string;
    organisationId: string;
    tenantId: string;
    tenantUserId?: string | null;
    tenantName: string;
    tenantEmail: string;
    tenantPhone?: string | null;
    propertyName?: string | null;
    apartment?: string | null;
    channels: string[];
    subject: string;
    body: string;
    status: string; // 'PendingApproval' | 'ApprovedAndSent' | 'Rejected'
    createdAtUtc?: string;
  };

  // ChatGPT-Style Multi-Thread AI Assistant State (Persistent Context Memory + Typing Output + Peer Benchmarks)
  type LandlordAiTurn = {
    id: string;
    question: string;
    reply: string;
    note: string;
    modelUsed?: string;
    toolsExecuted?: string[];
    responseStyle?: 'simple' | 'analysis';
    followUpPrompts?: string[];
    webSearchEnabled?: boolean;
    pendingApprovals?: AiPendingTenantMessage[];
    charts?: {
      id: string;
      title: string;
      subtitle: string;
      chartType: 'donut' | 'bar';
      valueUnit: 'count' | 'naira' | 'percent';
      data: { label: string; value: number; formattedValue: string; color?: string }[];
    }[];
    askedAt?: string;
  };

  const [approvalDraftState, setApprovalDraftState] = useState<
    Record<
      string,
      {
        subject: string;
        body: string;
        channels: string[];
        status: string;
        submitting?: boolean;
        error?: string | null;
        results?: { channel: string; delivered: boolean; detail: string }[];
      }
    >
  >({});

  const getApprovalState = (draft: AiPendingTenantMessage) =>
    approvalDraftState[draft.approvalId] || {
      subject: draft.subject,
      body: draft.body,
      channels: Array.isArray(draft.channels) && draft.channels.length > 0 ? draft.channels : ['Email', 'DirectChat', 'Notification'],
      status: draft.status || 'PendingApproval',
      submitting: false,
      error: null,
      results: [],
    };

  const updateApprovalDraft = (
    draft: AiPendingTenantMessage,
    patch: Partial<{
      subject: string;
      body: string;
      channels: string[];
      status: string;
      submitting: boolean;
      error: string | null;
      results: { channel: string; delivered: boolean; detail: string }[];
    }>
  ) => {
    setApprovalDraftState((prev) => ({
      ...prev,
      [draft.approvalId]: {
        ...(prev[draft.approvalId] || {
          subject: draft.subject,
          body: draft.body,
          channels: draft.channels || ['Email', 'DirectChat', 'Notification'],
          status: draft.status || 'PendingApproval',
        }),
        ...patch,
      },
    }));
  };

  const handleApproveTenantMessage = async (draft: AiPendingTenantMessage) => {
    const cur = getApprovalState(draft);
    if (!cur.channels.length) {
      updateApprovalDraft(draft, { error: 'Select at least one channel (Email, DirectChat, or Notification).' });
      return;
    }
    if (!cur.body.trim()) {
      updateApprovalDraft(draft, { error: 'Message body cannot be empty.' });
      return;
    }
    updateApprovalDraft(draft, { submitting: true, error: null });
    try {
      const res = await apiFetch<any>(`/ai/approvals/${draft.approvalId}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          subject: cur.subject.trim(),
          body: cur.body.trim(),
          channels: cur.channels,
          organisationId: draft.organisationId,
          tenantId: draft.tenantId,
        }),
      });
      updateApprovalDraft(draft, {
        submitting: false,
        status: res?.status || 'ApprovedAndSent',
        results: Array.isArray(res?.results) ? res.results : [],
        error: null,
      });
      setBanner(`Approved and dispatched message to ${draft.tenantName}.`);
    } catch (err: any) {
      updateApprovalDraft(draft, {
        submitting: false,
        error: err?.message || 'Failed to send approved message.',
      });
    }
  };

  const handleRejectTenantMessage = async (draft: AiPendingTenantMessage) => {
    updateApprovalDraft(draft, { submitting: true, error: null });
    try {
      await apiFetch<any>(`/ai/approvals/${draft.approvalId}/reject`, {
        method: 'POST',
        body: JSON.stringify({
          organisationId: draft.organisationId,
          tenantId: draft.tenantId,
        }),
      });
      updateApprovalDraft(draft, {
        submitting: false,
        status: 'Rejected',
        error: null,
      });
    } catch (err: any) {
      updateApprovalDraft(draft, {
        submitting: false,
        error: err?.message || 'Failed to cancel draft message.',
      });
    }
  };

  type LandlordAiThread = {
    id: string;
    title: string;
    updatedAt: string;
    messages: LandlordAiTurn[];
  };

  const orgStorageKey = `ogl_landlord_ai_threads_${
    activeOrgId || user?.organisations?.[0]?.organisationId || 'default'
  }`;

  const [aiThreads, setAiThreads] = useState<LandlordAiThread[]>(() => {
    try {
      const saved = localStorage.getItem(orgStorageKey);
      const parsed = saved ? JSON.parse(saved) : null;
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // ignore storage error
    }
    return [
      {
        id: `thread-${Date.now()}`,
        title: 'New conversation',
        updatedAt: 'Just now',
        messages: [],
      },
    ];
  });
  const [activeAiThreadId, setActiveAiThreadId] = useState<string>('');
  const [aiSidebarOpen, setAiSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [llProfileOpen, setLlProfileOpen] = useState<boolean>(false);
  const llProfileMenuRef = useRef<HTMLDivElement | null>(null);

  const [aiQuestion, setAiQuestion] = useState('');
  const [pendingAiQuestion, setPendingAiQuestion] = useState<string | null>(null);
  const [aiResponseStyle, setAiResponseStyle] = useState<'simple' | 'analysis'>('simple');
  const [aiIncludeCharts, setAiIncludeCharts] = useState<boolean>(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStatusMessage, setAiStatusMessage] = useState<string>(
    'Analyzing portfolio & benchmarks…'
  );
  const [typingEntryId, setTypingEntryId] = useState<string | null>(null);
  const [sseStreamingEntryId, setSseStreamingEntryId] = useState<string | null>(null);
  const { requestWarningConfirm, warningDialogNode } = useWarningConfirm();
  const { requestStyledPrompt, styledPromptNode } = useStyledPrompt();
  const llChatEndRef = useRef<HTMLDivElement | null>(null);

  // Sync threads per active organisation & persist context memory
  useEffect(() => {
    try {
      const saved = localStorage.getItem(orgStorageKey);
      const parsed = saved ? JSON.parse(saved) : null;
      if (Array.isArray(parsed) && parsed.length > 0) {
        setAiThreads(parsed);
        setActiveAiThreadId(parsed[0].id);
        return;
      }
    } catch {
      // ignore
    }
    const freshId = `thread-${Date.now()}`;
    setAiThreads([{ id: freshId, title: 'New conversation', updatedAt: 'Just now', messages: [] }]);
    setActiveAiThreadId(freshId);
  }, [orgStorageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(orgStorageKey, JSON.stringify(aiThreads.slice(0, 25)));
    } catch {
      // ignore quota
    }
  }, [aiThreads, orgStorageKey]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (llProfileMenuRef.current && !llProfileMenuRef.current.contains(e.target as Node)) {
        setLlProfileOpen(false);
      }
      if (llNotifMenuRef.current && !llNotifMenuRef.current.contains(e.target as Node)) {
        setLlNotifOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLlProfileOpen(false);
        setLlNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const currentAiThread =
    aiThreads.find((t) => t.id === activeAiThreadId) || aiThreads[0] || null;
  const aiHistory: LandlordAiTurn[] = currentAiThread?.messages || [];

  const [subGatewayProvider, setSubGatewayProvider] =
    useState<SupportedPaymentProvider>('Paystack');
  const [subCheckoutCfg, setSubCheckoutCfg] = useState<UnifiedCheckoutConfig | null>(null);
  const [pendingSubCheckout, setPendingSubCheckout] = useState<{
    title: string;
    input: CheckoutInput;
  } | null>(null);

  const handleStartNewAiChat = () => {
    if (aiLoading) return;
    if (currentAiThread && currentAiThread.messages.length === 0) {
      setActiveAiThreadId(currentAiThread.id);
      return;
    }
    const newThread: LandlordAiThread = {
      id: `thread-${Date.now()}`,
      title: 'New conversation',
      updatedAt: 'Just now',
      messages: [],
    };
    setAiThreads((prev) => [newThread, ...prev]);
    setActiveAiThreadId(newThread.id);
    setTypingEntryId(null);
    setSseStreamingEntryId(null);
  };

  const handleDeleteAiThread = (threadId: string, threadTitle?: string) => {
    requestWarningConfirm({
      title: 'Delete AI Conversation',
      itemLabel: threadTitle || 'Conversation Thread',
      description: 'Are you sure you want to delete this AI Assistant conversation?',
      warningNote:
        'All messages, charts, and comparative analyses in this thread will be permanently deleted.',
      confirmText: 'Delete Conversation',
      onConfirm: () => {
        setAiThreads((prev) => {
          const remaining = prev.filter((t) => t.id !== threadId);
          if (remaining.length === 0) {
            const fresh: LandlordAiThread = {
              id: `thread-${Date.now()}`,
              title: 'New conversation',
              updatedAt: 'Just now',
              messages: [],
            };
            setActiveAiThreadId(fresh.id);
            return [fresh];
          }
          if (activeAiThreadId === threadId) {
            setActiveAiThreadId(remaining[0].id);
          }
          return remaining;
        });
      },
    });
  };

  useEffect(() => {
    if (tab === 'ai') {
      llChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [aiHistory.length, aiLoading, typingEntryId, tab]);

  const getOrgHeader = () => {
    const orgId = activeOrgId || user?.organisations?.[0]?.organisationId;
    return orgId ? { 'X-Organisation-Id': orgId } : {};
  };

  const [activityModuleFilter, setActivityModuleFilter] = useState<string>('');
  const [activityUserFilter, setActivityUserFilter] = useState<string>('');
  const [activityFromDate, setActivityFromDate] = useState<string>('');
  const [activityToDate, setActivityToDate] = useState<string>('');

  const loadActivityTrail = async (
    page = activityTrail.page,
    pageSize = activityTrail.pageSize,
    overrides?: { module?: string; user?: string; fromDate?: string; toDate?: string }
  ) => {
    try {
      const mod = overrides?.module !== undefined ? overrides.module : activityModuleFilter;
      const usr = overrides?.user !== undefined ? overrides.user : activityUserFilter;
      const from = overrides?.fromDate !== undefined ? overrides.fromDate : activityFromDate;
      const to = overrides?.toDate !== undefined ? overrides.toDate : activityToDate;

      const q = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (mod) q.set('module', mod);
      if (usr) q.set('user', usr);
      if (from) q.set('fromUtc', from);
      if (to) q.set('toUtc', to);

      const res = await apiFetch(`/landlord/activity-trail?${q.toString()}`);
      setActivityTrail(res);
    } catch {
      // ignore
    }
  };

  const loadLandlordReceivables = async () => {
    setReceivablesLoading(true);
    try {
      const rec = await apiFetch<LandlordReceivablesPayload>('/landlord/receivables');
      setReceivablesData(rec);
    } catch {
      // Keep portal resilient if receivables endpoint fails
    } finally {
      setReceivablesLoading(false);
    }
  };

  const loadAll = async () => {
    try {
      const orgToFetch = activeOrgId || user?.organisations?.[0]?.organisationId;
      const [
        dash,
        props,
        tens,
        tData,
        mnt,
        convs,
        anns,
        sub,
        entData,
        plansList,
        notifsList,
        notifPrefsData,
        recRes,
      ] = await Promise.all([
        apiFetch('/landlord/dashboard'),
        apiFetch<any[]>('/properties'),
        apiFetch<any[]>('/tenancies'),
        apiFetch('/tenants'),
        apiFetch<any[]>('/maintenance'),
        apiFetch<any[]>('/conversations'),
        apiFetch<any[]>('/announcements'),
        apiFetch('/subscriptions/current'),
        apiFetch(
          `/subscriptions/my-entitlements${orgToFetch ? `?organisationId=${orgToFetch}` : ''}`
        ).catch(() => null),
        apiFetch<any[]>('/subscriptions/plans?audience=Landlord').catch(() => []),
        apiFetch<any[]>('/notifications').catch(() => []),
        apiFetch<any>('/notifications/preferences').catch(() => null),
        apiFetch<LandlordReceivablesPayload>('/landlord/receivables').catch(() => null),
      ]);
      setDashboard(dash);
      setReceivablesData(recRes);
      setProperties(props || []);
      setTenancies(tens || []);
      setTenantsData(tData || { tenants: [], pendingInvitations: [] });
      setMaintenance(mnt || []);
      setConversations(convs || []);
      setAnnouncements(anns || []);
      setSubscriptionInfo(sub);
      setMyEntitlements(entData);
      setAvailablePlans(plansList || []);
      setLlNotifications(notifsList || []);
      if (notifPrefsData) setLlNotifPrefs(notifPrefsData);
      if (convs?.length > 0 && !selectedConvId) setSelectedConvId(convs[0].id);

      await loadActivityTrail(1, activityTrail.pageSize);

      if (orgToFetch) {
        const s = await apiFetch(`/organisations/${orgToFetch}/staff`);
        setStaffData(s);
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
    if (!user.organisations || user.organisations.length === 0) {
      navigate('/tenant', { replace: true });
      return;
    }
    loadAll();
  }, [user, loading, activeOrgId]);

  useEffect(() => {
    selectedConvIdRef.current = selectedConvId;
  }, [selectedConvId]);

  useEffect(() => {
    if (tab === 'messages') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, tab]);

  const refreshLandlordConversations = async () => {
    try {
      const convs = await apiFetch<any[]>('/conversations');
      setConversations(convs || []);
      if (convs?.length > 0 && !selectedConvIdRef.current) {
        setSelectedConvId(convs[0].id);
      }
      return convs || [];
    } catch {
      return [];
    }
  };

  // Persistent Live Messaging Connection (User-level + Conversation-level SignalR + fallback poll)
  useEffect(() => {
    if (!user) return;
    const conn = new signalR.HubConnectionBuilder()
      .withUrl(HUB_URL, {
        accessTokenFactory: () => getAccessToken() || '',
      })
      .withAutomaticReconnect()
      .build();
    chatConnRef.current = conn;

    const onIncomingMessage = (msg: any) => {
      if (!msg?.id) return;
      if (msg.conversationId === selectedConvIdRef.current) {
        setMessages((prev) => (prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]));
      }
      if (msg.conversationId && msg.senderUserId) {
        setLlTypingByConv((prev) => {
          const convMap = prev[msg.conversationId];
          if (!convMap || !convMap[msg.senderUserId]) return prev;
          const nextConv = { ...convMap };
          delete nextConv[msg.senderUserId];
          return { ...prev, [msg.conversationId]: nextConv };
        });
      }
      refreshLandlordConversations();
    };

    const onUserTyping = (evt: any) => {
      const cId = evt?.conversationId;
      const sId = evt?.senderUserId;
      if (!cId || !sId || sId === user?.id) return;
      setLlTypingByConv((prev) => {
        const nextConv = { ...(prev[cId] || {}) };
        if (evt.isTyping) {
          nextConv[sId] = {
            name: evt.senderName || 'Tenant',
            expiresAt: Date.now() + 4500,
          };
        } else {
          delete nextConv[sId];
        }
        return { ...prev, [cId]: nextConv };
      });
    };

    const onIncomingNotification = () => {
      apiFetch<any[]>('/notifications')
        .then((list) => {
          if (Array.isArray(list)) setLlNotifications(list);
        })
        .catch(() => {});
      apiFetch<any[]>('/maintenance')
        .then((list) => {
          if (Array.isArray(list)) setMaintenance(list);
        })
        .catch(() => {});
      loadLandlordReceivables();
    };

    conn.on('ReceiveConversationMessage', onIncomingMessage);
    conn.on('ReceiveMessage', onIncomingMessage);
    conn.on('UserTyping', onUserTyping);
    conn.on('ReceiveNotification', onIncomingNotification);

    conn
      .start()
      .then(() => {
        if (selectedConvIdRef.current) {
          conn.invoke('JoinConversation', selectedConvIdRef.current).catch(() => {});
        }
      })
      .catch(() => {});

    return () => {
      chatConnRef.current = null;
      conn.stop();
    };
  }, [user?.id, activeOrgId]);

  useEffect(() => {
    if (!selectedConvId) {
      setMessages([]);
      return;
    }
    if (chatConnRef.current?.state === signalR.HubConnectionState.Connected) {
      chatConnRef.current.invoke('JoinConversation', selectedConvId).catch(() => {});
    }
    // Only mark conversation read when Landlord is actually viewing the Messages tab
    if (tab !== 'messages') return;

    apiFetch<any[]>(`/conversations/${selectedConvId}/messages`)
      .then((m) => {
        setMessages(m || []);
        setConversations((prev) =>
          prev.map((c) => (c.id === selectedConvId ? { ...c, hasUnread: false } : c))
        );
        apiFetch<any[]>('/notifications')
          .then((list) => {
            if (Array.isArray(list)) setLlNotifications(list);
          })
          .catch(() => {});
      })
      .catch(() => {});
  }, [selectedConvId, tab]);

  // Auto-expire stale typing indicators after 4.5s
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setLlTypingByConv((prev) => {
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

  const emitLandlordTyping = (convId: string | null, isTyping: boolean) => {
    if (!convId) return;
    const now = Date.now();
    if (isTyping && now - llLastTypingSentRef.current < 1600) return;
    if (isTyping) llLastTypingSentRef.current = now;

    const myName =
      user?.organisations?.find(
        (o) => o.organisationId === (activeOrgId || user?.organisations?.[0]?.organisationId)
      )?.organisationName ||
      `${user?.firstName || ''} ${user?.lastName || ''}`.trim() ||
      'Landlord';

    if (chatConnRef.current?.state === signalR.HubConnectionState.Connected) {
      chatConnRef.current.invoke('SendTyping', convId, myName, isTyping).catch(() => {});
    } else {
      apiFetch(`/conversations/${convId}/typing`, {
        method: 'POST',
        body: JSON.stringify({ isTyping, senderName: myName }),
      }).catch(() => {});
    }
  };

  const handleOpenChatAttachment = async (conversationId: string, att: any) => {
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

  const unreadLlNotifications = llNotifications.filter((n) => !n.isRead);
  const unreadLlNotifCount = unreadLlNotifications.length;

  const extractConvIdFromNotif = (n: any): string | null => {
    const key = String(n?.deduplicationKey || '');
    const m = key.match(/^(?:chat-conv|unanswered-chat-30m):([0-9a-f-]{36})/i);
    return m ? m[1] : null;
  };

  const handleLandlordNotificationClick = async (n: any) => {
    setLlNotifOpen(false);
    const ev = String(n.eventType || '').toLowerCase();
    const isChatNotif = ev.includes('message') || ev.includes('chat');

    // Immediately remove read notification so read alerts never linger under the notification icon
    setLlNotifications((prev) => prev.filter((x) => x.id !== n.id));
    apiFetch(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});

    const route = String(n.actionRoute || '').toLowerCase();
    if (
      route.includes('receivables') ||
      ev.includes('servicecharge') ||
      ev.includes('receivable') ||
      ev.includes('bill')
    ) {
      await loadLandlordReceivables();
      setTab('receivables');
    } else if (isChatNotif) {
      const convs = await refreshLandlordConversations();
      const targetConvId = extractConvIdFromNotif(n);
      const matched =
        (targetConvId && convs.find((c: any) => c.id === targetConvId)) ||
        convs.find((c: any) => c.hasUnread) ||
        convs[0];
      if (matched) {
        setSelectedConvId(matched.id);
        setLlMobileThreadOpen(true);
      }
      setTab('messages');
    } else if (ev.includes('maintenance') || ev.includes('repair')) {
      setTab('maintenance');
    } else if (ev.includes('tenancy') || ev.includes('invitation') || ev.includes('agreement')) {
      setTab('tenancies');
    } else if (ev.includes('announcement')) {
      setTab('announcements');
    }
  };

  const handleMarkAllLandlordNotifsRead = async () => {
    try {
      setLlNotifications([]);
      setConversations((prev) => prev.map((c) => ({ ...c, hasUnread: false })));
      await apiFetch('/notifications/read-all', { method: 'POST' });
    } catch (err: any) {
      setBanner(err.message || 'Unable to mark notifications read.');
    }
  };

  useEffect(() => {
    if (tab !== 'messages' || !user) return;
    const timer = window.setInterval(() => {
      refreshLandlordConversations();
      if (selectedConvIdRef.current) {
        apiFetch<any[]>(`/conversations/${selectedConvIdRef.current}/messages`)
          .then((m) => {
            if (Array.isArray(m)) setMessages(m);
          })
          .catch(() => {});
      }
    }, 6000);
    return () => window.clearInterval(timer);
  }, [tab, user?.id, activeOrgId]);

  const handleStartChatWithTenant = async (tenancyId: string) => {
    setStartingChatId(tenancyId);
    try {
      const conv = await apiFetch<any>('/landlord/message-tenant', {
        method: 'POST',
        body: JSON.stringify({ tenancyId }),
      });
      await refreshLandlordConversations();
      setSelectedConvId(conv.id);
      setLlNewChatOpen(false);
      setLlMobileThreadOpen(true);
      const msgs = await apiFetch<any[]>(`/conversations/${conv.id}/messages`).catch(() => []);
      setMessages(msgs || []);
      setTab('messages');
    } catch (err: any) {
      setBanner(err.message || 'Unable to open chat with tenant.');
    } finally {
      setStartingChatId(null);
    }
  };

  const handleOpenLandlordCommunityRoom = async (propertyId: string | null = null) => {
    const key = propertyId || 'portfolio';
    setStartingChatId(key);
    try {
      const room = await apiFetch<any>('/landlord/join-community-chatroom', {
        method: 'POST',
        body: JSON.stringify({ propertyId }),
      });
      await refreshLandlordConversations();
      setSelectedConvId(room.id);
      setLlNewChatOpen(false);
      setLlMobileThreadOpen(true);
      const msgs = await apiFetch<any[]>(`/conversations/${room.id}/messages`).catch(() => []);
      setMessages(msgs || []);
      setTab('messages');
    } catch (err: any) {
      setBanner(err.message || 'Unable to open community chat room.');
    } finally {
      setStartingChatId(null);
    }
  };

  const allUnitsFlat = properties.flatMap((p) =>
    (p.units || []).map((u: any) => ({ ...u, propertyId: p.id, propertyName: p.name }))
  );

  // Free (enabled & unoccupied) apartments available to let right now
  const freeUnitsToLet = allUnitsFlat.filter(
    (u) => !u.derivedOccupied && u.isEnabled !== false
  );

  const landlordEnt = myEntitlements?.landlord || subscriptionInfo?.resolved || null;
  const hasLandlordFeature = (featureKey: string): boolean => {
    if (!landlordEnt?.featureFlags) return true;
    return landlordEnt.featureFlags[featureKey] !== false;
  };
  const canShowRentOutButton =
    hasLandlordFeature('rent_out_tenancy') && freeUnitsToLet.length > 0;

  const openRentOutModal = (preselectedUnit?: any) => {
    if (!hasLandlordFeature('rent_out_tenancy')) {
      setBanner('Rent Out & Tenancy creation is disabled on your current package. Please upgrade.');
      setTab('settings');
      return;
    }
    if (freeUnitsToLet.length === 0) {
      setBanner('You currently have no free (vacant & enabled) apartments available to let.');
      return;
    }
    const chosen =
      preselectedUnit && !preselectedUnit.derivedOccupied && preselectedUnit.isEnabled !== false
        ? preselectedUnit
        : freeUnitsToLet[0];
    if (chosen) {
      setRoUnitId(chosen.id);
      setRoRent(chosen.standardRentAmount || 3100000);
      setRoFreq(chosen.rentFrequency || 'Annual');
      setRoDeposit(chosen.cautionDepositAmount || 250000);
      setRoService(chosen.annualServiceCharge || 350000);
    }
    setRoName('');
    setRoEmail('');
    setRoPhone('+234');
    setRoAgreementFile(null);
    setRoConfirmPaid(false);
    setModalError(null);
    setRentOutOpen(true);
  };

  const handleRentOutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    const chosen = allUnitsFlat.find((u) => u.id === roUnitId);
    if (!chosen) {
      setModalError('Please select a vacant apartment first before creating a tenancy.');
      return;
    }
    if (!roConfirmPaid) {
      setModalError(
        'Please confirm that rent, service charge, and all other applicable charges have been paid before creating this tenancy.'
      );
      return;
    }
    if (!roAgreementFile) {
      setModalError('Please upload the Tenancy Agreement document before creating the tenancy.');
      return;
    }

    setRoSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('propertyId', chosen.propertyId);
      fd.append('unitId', chosen.id);
      fd.append('tenantFullName', roName.trim());
      fd.append('tenantEmail', roEmail.trim());
      fd.append('tenantPhone', roPhone.trim());
      fd.append('startDateUtc', new Date(`${roStart}T00:00:00Z`).toISOString());
      fd.append('endDateUtc', new Date(`${roEnd}T23:59:59Z`).toISOString());
      fd.append('rentAmount', String(Number(roRent)));
      fd.append('rentFrequency', roFreq);
      fd.append('securityDepositAmount', String(Number(roDeposit)));
      fd.append('serviceChargeAmount', String(Number(roService)));
      fd.append('confirmChargesPaid', 'true');
      fd.append('agreementFile', roAgreementFile);

      const token = getAccessToken() || '';
      const resp = await fetch(`${API_BASE}/tenancies/rent-out-with-agreement`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, ...getOrgHeader() } as Record<string, string>,
        body: fd,
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || (json && json.success === false)) {
        throw new Error(
          parseApiErrorResponse(
            json,
            resp.status,
            'Unable to create tenancy. Please verify the tenant details, dates, and uploaded agreement.'
          )
        );
      }

      const payload = json?.data ?? json;
      const inviteCode = payload?.invitationCode || '';

      setModalError(null);
      setRentOutOpen(false);
      setTab('tenancies');
      setTenancySubView('ongoing');
      setBanner(
        `Tenancy created for ${roName} at ${chosen.propertyName} (${chosen.unitNumber}). Email dispatched to ${roEmail} with Invitation Code ${inviteCode} and link to "${roAgreementFile.name}".`
      );
      await loadAll();
    } catch (err: any) {
      setModalError(
        formatErrorMessage(
          err,
          'Unable to create tenancy. Please check the form details and try again.'
        )
      );
    } finally {
      setRoSubmitting(false);
    }
  };

  const loadTenancyOverview = async (tenancyId: string) => {
    setTenancyOverviewLoading(true);
    try {
      const ov = await apiFetch<any>(`/tenancies/${tenancyId}/overview`);
      setTenancyOverview(ov);
    } catch (err: any) {
      setBanner(err.message || 'Unable to load tenancy overview.');
    } finally {
      setTenancyOverviewLoading(false);
    }
  };

  const openTenancyOverview = (tenancyId: string) => {
    setTab('tenancies');
    setSelectedTenancyOverviewId(tenancyId);
    loadTenancyOverview(tenancyId);
  };

  const openEditTenantModal = (input: {
    tenantId: string;
    tenancyId?: string | null;
    fullName?: string;
    email?: string;
    phoneNumber?: string;
    employerOrOccupation?: string | null;
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    portalConsentAccepted?: boolean;
    propertyUnitLabel?: string;
  }) => {
    setModalError(null);
    setEditTenantTarget({
      tenantId: input.tenantId,
      tenancyId: input.tenancyId ?? null,
      portalConsentAccepted: Boolean(input.portalConsentAccepted),
      propertyUnitLabel: input.propertyUnitLabel,
    });
    setEtFullName(input.fullName || '');
    setEtEmail(input.email || '');
    setEtPhone(input.phoneNumber || '');
    setEtOccupation(input.employerOrOccupation || '');
    setEtEmergencyName(input.emergencyContactName || '');
    setEtEmergencyPhone(input.emergencyContactPhone || '');
    setEtResendAfterSave(false);
  };

  const handleResendTenancyInvite = async (
    tenancyId: string,
    propertyLabel?: string,
    fallbackEmail?: string
  ) => {
    setResendingInviteTenancyId(tenancyId);
    try {
      const res = await apiFetch<any>(`/tenancies/${tenancyId}/invitation/resend`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Resent by landlord' }),
      });
      setBanner(
        `Invitation code (${res?.invitationCode || 'sent'}) resent to ${res?.tenantEmail || fallbackEmail || 'tenant'}${propertyLabel ? ` for ${propertyLabel}` : ''}.`
      );
      await loadAll();
      if (selectedTenancyOverviewId === tenancyId) {
        await loadTenancyOverview(tenancyId);
      }
    } catch (err: any) {
      setBanner(formatErrorMessage(err, 'Unable to resend invitation code.'));
    } finally {
      setResendingInviteTenancyId(null);
    }
  };

  const handleSaveEditTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTenantTarget) return;
    setSavingEditTenant(true);
    setModalError(null);
    try {
      const updated = await apiFetch<any>(`/tenants/${editTenantTarget.tenantId}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName: etFullName.trim(),
          email: etEmail.trim().toLowerCase(),
          phoneNumber: etPhone.trim(),
          employerOrOccupation: etOccupation.trim() || null,
          emergencyContactName: etEmergencyName.trim() || null,
          emergencyContactPhone: etEmergencyPhone.trim() || null,
        }),
      });

      let msg = `Tenant information updated for ${updated?.fullName || etFullName.trim()}.`;

      if (
        etResendAfterSave &&
        !editTenantTarget.portalConsentAccepted &&
        editTenantTarget.tenancyId
      ) {
        const resendRes = await apiFetch<any>(
          `/tenancies/${editTenantTarget.tenancyId}/invitation/resend`,
          {
            method: 'POST',
            body: JSON.stringify({ reason: 'Resent after updating tenant information' }),
          }
        );
        msg = `Tenant information updated and invitation code (${resendRes?.invitationCode || 'sent'}) resent to ${resendRes?.tenantEmail || etEmail.trim()}.`;
      }

      const refreshTenancyId = selectedTenancyOverviewId || editTenantTarget.tenancyId;
      setEditTenantTarget(null);
      setBanner(msg);
      await loadAll();
      if (selectedTenancyOverviewId && refreshTenancyId === selectedTenancyOverviewId) {
        await loadTenancyOverview(selectedTenancyOverviewId);
      }
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Unable to update tenant information.'));
    } finally {
      setSavingEditTenant(false);
    }
  };

  const formatDocCategoryLabel = (cat: string) => {
    const map: Record<string, string> = {
      MoveInInspection: 'Move-In Inspection Report',
      GuarantorForm: 'Guarantor Form',
      TenantKycId: 'Tenant ID / KYC',
      PaymentEvidence: 'Off-Platform Payment Proof',
      HouseRules: 'Signed House Rules',
      AddendumNotice: 'Addendum / Notice',
      MoveOutChecklist: 'Move-Out Checklist',
      OtherTenancyDocument: 'Other Tenancy Document',
    };
    return map[cat] || cat || 'Tenancy Document';
  };

  const formatBytes = (bytes?: number | null) => {
    const b = Number(bytes || 0);
    if (b <= 0) return '';
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  };

  const openUploadAgreementModal = (tenancy: any) => {
    const tid = tenancy.id || tenancy.tenancyId;
    const pName = tenancy.propertyName || tenancyOverview?.propertyAndApartment?.propertyName || 'Property';
    const uNum = tenancy.unitNumber || tenancyOverview?.propertyAndApartment?.unitNumber || 'Apartment';
    setUploadAgrTenancyId(tid);
    setUploadAgrTitle(`Tenancy Agreement — ${pName} (${uNum})`);
    setUploadAgrNotes('');
    setUploadAgrFile(null);
    setModalError(null);
    setUploadAgrModalOpen(true);
  };

  const handleUploadAgreementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!uploadAgrFile || !uploadAgrTenancyId) {
      setModalError('Please choose an agreement file to upload.');
      return;
    }

    setUploadingAgr(true);
    try {
      const fd = new FormData();
      fd.append('tenancyId', uploadAgrTenancyId);
      fd.append('file', uploadAgrFile);
      if (uploadAgrTitle.trim()) fd.append('title', uploadAgrTitle.trim());
      if (uploadAgrNotes.trim()) fd.append('notes', uploadAgrNotes.trim());

      const token = getAccessToken() || '';
      const resp = await fetch(`${API_BASE}/agreements/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, ...getOrgHeader() } as Record<string, string>,
        body: fd,
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || (json && json.success === false)) {
        throw new Error(
          parseApiErrorResponse(json, resp.status, 'Could not upload tenancy agreement.')
        );
      }

      setModalError(null);
      setUploadAgrModalOpen(false);
      setBanner(`Tenancy agreement "${uploadAgrFile.name}" uploaded and shared with your tenant.`);
      await loadAll();
      if (selectedTenancyOverviewId === uploadAgrTenancyId) {
        await loadTenancyOverview(uploadAgrTenancyId);
      }
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Could not upload tenancy agreement.'));
    } finally {
      setUploadingAgr(false);
    }
  };

  const openUploadTenancyDocModal = (tenancyId: string) => {
    setUploadDocTenancyId(tenancyId);
    setUploadDocTitle('');
    setUploadDocCategory('MoveInInspection');
    setUploadDocNotes('');
    setUploadDocShareWithTenant(true);
    setUploadDocFile(null);
    setModalError(null);
    setUploadDocModalOpen(true);
  };

  const handleUploadTenancyDocSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!uploadDocFile || !uploadDocTenancyId) {
      setModalError('Please select a tenancy document file to upload.');
      return;
    }

    setUploadingDoc(true);
    try {
      const fd = new FormData();
      fd.append('file', uploadDocFile);
      if (uploadDocTitle.trim()) fd.append('title', uploadDocTitle.trim());
      fd.append('documentCategory', uploadDocCategory);
      if (uploadDocNotes.trim()) fd.append('notes', uploadDocNotes.trim());
      fd.append('isSharedWithTenant', String(uploadDocShareWithTenant));

      const token = getAccessToken() || '';
      const resp = await fetch(`${API_BASE}/tenancies/${uploadDocTenancyId}/documents`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, ...getOrgHeader() } as Record<string, string>,
        body: fd,
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || (json && json.success === false)) {
        throw new Error(
          parseApiErrorResponse(json, resp.status, 'Could not upload tenancy document.')
        );
      }

      setModalError(null);
      setUploadDocModalOpen(false);
      setBanner(`Uploaded "${uploadDocTitle.trim() || uploadDocFile.name}" to this tenancy.`);
      await loadAll();
      if (selectedTenancyOverviewId === uploadDocTenancyId) {
        await loadTenancyOverview(uploadDocTenancyId);
      }
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Could not upload tenancy document.'));
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleOpenOrDownloadTenancyDoc = async (
    tenancyId: string,
    docId: string,
    fallbackFileName?: string
  ) => {
    try {
      const info = await apiFetch<any>(`/tenancies/${tenancyId}/documents/${docId}/file-url`);
      if (info?.isDirectUrl && info?.url) {
        window.open(info.url, '_blank', 'noopener,noreferrer');
        return;
      }
      const token = getAccessToken() || '';
      const res = await fetch(`${API_BASE}/tenancies/${tenancyId}/documents/${docId}/download`, {
        headers: { Authorization: `Bearer ${token}`, ...getOrgHeader() } as Record<string, string>,
      });
      if (!res.ok) throw new Error('Unable to download document.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = info?.fileName || fallbackFileName || 'Tenancy-Document';
      a.click();
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  const handleDeleteTenancyDoc = (tenancyId: string, docId: string, docTitle: string) => {
    requestWarningConfirm({
      title: 'Remove Tenancy Document',
      itemLabel: docTitle,
      description: `Are you sure you want to remove "${docTitle}" from this tenancy record?`,
      warningNote:
        'This document will be permanently removed and will no longer be visible to you or the tenant.',
      confirmText: 'Remove Document',
      onConfirm: async () => {
        try {
          await apiFetch(`/tenancies/${tenancyId}/documents/${docId}`, { method: 'DELETE' });
          setBanner(`Removed document "${docTitle}".`);
          await loadAll();
          if (selectedTenancyOverviewId === tenancyId) {
            await loadTenancyOverview(tenancyId);
          }
        } catch (err: any) {
          setBanner(err.message);
        }
      },
    });
  };

  const handleOpenOrDownloadAgreement = async (agreementId: string) => {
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

  const askPortfolioAssistant = async (promptOverride?: string) => {
    const q = (promptOverride ?? aiQuestion).trim();
    if (!q || aiLoading) return;
    const targetThreadId = currentAiThread?.id || `thread-${Date.now()}`;
    const entryId = `ll-ai-${Date.now()}`;
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    setAiLoading(true);
    setPendingAiQuestion(q);
    setAiStatusMessage('Analyzing portfolio & comparative benchmarks…');
    if (!promptOverride) setAiQuestion('');

    const upsertTurnInThread = (updater: (existing?: LandlordAiTurn) => LandlordAiTurn) => {
      setAiThreads((prev) => {
        const exists = prev.some((t) => t.id === targetThreadId);
        if (!exists) {
          return [
            {
              id: targetThreadId,
              title: q.length > 42 ? `${q.slice(0, 42)}…` : q,
              updatedAt: nowTime,
              messages: [updater(undefined)],
            },
            ...prev,
          ];
        }
        return prev.map((t) => {
          if (t.id !== targetThreadId) return t;
          const nextTitle =
            t.messages.length === 0 ? (q.length > 42 ? `${q.slice(0, 42)}…` : q) : t.title;
          const hasTurn = t.messages.some((m) => m.id === entryId);
          return {
            ...t,
            title: nextTitle,
            updatedAt: nowTime,
            messages: hasTurn
              ? t.messages.map((m) => (m.id === entryId ? updater(m) : m))
              : [...t.messages, updater(undefined)],
          };
        });
      });
    };

    try {
      const orgId = activeOrgId || user?.organisations?.[0]?.organisationId;
      const priorTurns = aiHistory
        .slice(-8)
        .flatMap((h) => [
          { role: 'user', content: h.question },
          { role: 'assistant', content: h.reply },
        ]);

      const payloadBody = JSON.stringify({
        assistantDomain: 'Landlord',
        message: q,
        organisationId: orgId,
        history: priorTurns,
        responseStyle: aiResponseStyle,
        includeCharts: aiIncludeCharts,
      });

      const token = getAccessToken() || '';
      const streamResp = await fetch(`${API_BASE}/ai/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(orgId ? { 'X-Organisation-Id': orgId } : {}),
        },
        body: payloadBody,
      });

      if (streamResp.ok && streamResp.body) {
        const reader = streamResp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let createdEntry = false;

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
              setAiStatusMessage(String(parsed.data.message));
            } else if (parsed.type === 'delta' && typeof parsed.data?.token === 'string') {
              const deltaToken = parsed.data.token;
              if (!createdEntry) {
                createdEntry = true;
                setPendingAiQuestion(null);
              }
              upsertTurnInThread((existing) => ({
                id: entryId,
                question: q,
                reply: (existing?.reply || '') + deltaToken,
                note: existing?.note || '',
                modelUsed: existing?.modelUsed,
                toolsExecuted: existing?.toolsExecuted || [],
                responseStyle: aiResponseStyle,
                followUpPrompts: existing?.followUpPrompts || [],
                webSearchEnabled: existing?.webSearchEnabled,
                pendingApprovals: existing?.pendingApprovals || [],
                charts: existing?.charts || [],
                askedAt: nowTime,
              }));
            } else if (parsed.type === 'complete' && parsed.data) {
              const res = parsed.data;
              setPendingAiQuestion(null);
              setSseStreamingEntryId(null);
              upsertTurnInThread((existing) => ({
                id: entryId,
                question: q,
                reply: res.replyMarkdown || existing?.reply || '',
                note: res.disclaimer || '',
                modelUsed: res.modelUsed,
                toolsExecuted: res.toolsExecuted || [],
                responseStyle: aiResponseStyle,
                followUpPrompts: Array.isArray(res.followUpPrompts) ? res.followUpPrompts : [],
                webSearchEnabled: Boolean(res.webSearchEnabled),
                pendingApprovals: Array.isArray(res.pendingApprovals) ? res.pendingApprovals : [],
                charts: Array.isArray(res.charts) ? res.charts : [],
                askedAt: nowTime,
              }));
            } else if (parsed.type === 'error') {
              throw new Error(parsed.data?.message || 'Unable to stream AI response.');
            }
          }
        }
      } else {
        const res = await apiFetch<any>('/ai/chat', {
          method: 'POST',
          body: payloadBody,
        });
        setPendingAiQuestion(null);
        upsertTurnInThread(() => ({
          id: entryId,
          question: q,
          reply: res.replyMarkdown || '',
          note: res.disclaimer || '',
          modelUsed: res.modelUsed,
          toolsExecuted: res.toolsExecuted || [],
          responseStyle: aiResponseStyle,
          followUpPrompts: Array.isArray(res.followUpPrompts) ? res.followUpPrompts : [],
          webSearchEnabled: Boolean(res.webSearchEnabled),
          pendingApprovals: Array.isArray(res.pendingApprovals) ? res.pendingApprovals : [],
          charts: Array.isArray(res.charts) ? res.charts : [],
          askedAt: nowTime,
        }));
      }
    } catch (err: any) {
      setBanner(err.message || 'Unable to reach Landlord AI Assistant.');
      setSseStreamingEntryId(null);
    } finally {
      setPendingAiQuestion(null);
      setAiLoading(false);
    }
  };

  const ongoingTenancies = tenancies.filter((t) => t.isOngoing);
  const expiredTenancies = tenancies.filter((t) => !t.isOngoing);
  const displayedTenancies =
    tenancySubView === 'ongoing'
      ? ongoingTenancies
      : tenancySubView === 'expired'
      ? expiredTenancies
      : tenancies;

  const tabTitles: Record<LandlordTab, string> = {
    overview: 'Portfolio Overview',
    analytics: 'Portfolio Analytics',
    properties: 'Properties & Apartments',
    tenancies: selectedTenancyOverviewId ? 'Tenancy Overview & Documents' : 'Tenancies & Tenants',
    receivables: 'Upcoming Receivables',
    'payments-received': 'Payments Received',
    maintenance: 'Apartment Maintenance Requests',
    messages: 'Tenant Messages',
    announcements: 'Notices & Announcements',
    ai: 'AI Assistant',
    activity: 'Portfolio Activity Trail',
    settings: 'Annual Subscription & Team (Portal Billing)',
  };

  const unreadConversationsCount = conversations.filter((c) => c.hasUnread).length;
  const receivablesAttentionCount =
    Number(receivablesData?.overdueCount ?? 0) +
    Number(receivablesData?.pendingConfirmationCount ?? 0);

  const landlordNavItems = [
    ['overview', Home, 'Overview', null],
    ['analytics', BarChart3, 'Analytics', null],
    ['properties', Building2, 'Properties & Apartments', 'property_management'],
    ['tenancies', KeyRound, 'Tenancies & Tenants', 'rent_out_tenancy'],
    ['receivables', Wallet, 'Upcoming Receivables', 'rent_out_tenancy'],
    ['payments-received', CheckCircle2, 'Payments Received', 'rent_out_tenancy'],
    ['maintenance', Wrench, 'Maintenance', 'maintenance_management'],
    ['messages', MessageSquare, 'Messages', 'tenant_messaging'],
    ['announcements', Megaphone, 'Announcements', 'estate_announcements'],
    ['ai', Bot, 'AI Assistant', 'landlord_ai_assistant'],
    ['activity', History, 'Activity Trail', null],
    ['settings', Settings, 'Subscription & Team', null],
  ] as const;

  const renderLandlordSidebarContent = (onAfterSelect?: () => void) => (
    <>
      <div className="p-5 border-b border-white/10">
        <div className="flex items-center justify-between gap-2">
          <Link to="/" onClick={onAfterSelect}>
            <BrandLogo theme="dark" size="md" />
          </Link>
          {onAfterSelect && (
            <button
              type="button"
              onClick={onAfterSelect}
              aria-label="Close navigation menu"
              className="lg:hidden p-1.5 rounded-lg text-emerald-100 hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
        {user && user.organisations.length > 0 && (
          <select
            value={activeOrgId || user.organisations[0].organisationId}
            onChange={(e) => {
              setActiveOrgId(e.target.value);
              if (onAfterSelect) onAfterSelect();
            }}
            className="mt-3 w-full rounded-lg bg-white/10 border border-white/15 px-2.5 py-1.5 text-xs text-white"
          >
            {user.organisations.map((o) => (
              <option key={o.organisationId} value={o.organisationId} className="text-black">
                {o.organisationName} ({formatRoleLabel(o.role)})
              </option>
            ))}
          </select>
        )}
      </div>

      <nav className="flex-1 p-3 space-y-1 text-sm overflow-y-auto">
        {landlordNavItems.map(([id, Icon, label, featKey]) => {
          const locked = Boolean(featKey && !hasLandlordFeature(featKey));
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                if (id === 'tenancies') setSelectedTenancyOverviewId(null);
                if (id === 'messages') setLlMobileThreadOpen(false);
                if (onAfterSelect) onAfterSelect();
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[6px] font-medium transition-colors cursor-pointer ${
                tab === id
                  ? 'ogl-gloss-primary text-white'
                  : 'text-emerald-100/80 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 truncate">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </span>
              {locked ? (
                <Lock className="w-3.5 h-3.5 text-[#FCD34D] shrink-0" />
              ) : id === 'receivables' && receivablesAttentionCount > 0 ? (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${
                    (receivablesData?.overdueCount ?? 0) > 0
                      ? 'bg-[#C94B4B] text-white'
                      : 'bg-[#FCD34D] text-[#17211D]'
                  }`}
                >
                  {receivablesAttentionCount}
                </span>
              ) : id === 'messages' && unreadConversationsCount > 0 ? (
                <span className="px-1.5 py-0.5 rounded-full bg-[#6EE7B7] text-[#123D32] text-[10px] font-extrabold tabular-nums">
                  {unreadConversationsCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
    </>
  );

  return (
    <div className="min-h-screen w-full overflow-x-hidden flex flex-col lg:flex-row bg-[#F6F7F3]">
      {/* Desktop Brand Sidebar */}
      <aside className="hidden lg:flex w-64 ogl-exec-sidebar text-white flex-col shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {renderLandlordSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {llMobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-2xs"
            onClick={() => setLlMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[86vw] h-full ogl-exec-sidebar text-white flex flex-col shadow-2xl">
            {renderLandlordSidebarContent(() => setLlMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-3.5 sm:p-6 lg:p-8 overflow-x-hidden space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#DCE3DF]">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setLlMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-[6px] bg-white border border-[#C5D2CC] text-[#123D32] hover:bg-[#EAF6EE] cursor-pointer shrink-0 mt-0.5"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-lg sm:text-2xl font-bold text-[#17211D] leading-snug break-words">
                {tabTitles[tab]}
              </h1>
              <p className="text-xs text-[#5B6862] leading-snug break-words mt-0.5">
                {user?.organisations?.find(
                  (o) =>
                    o.organisationId === (activeOrgId || user?.organisations?.[0]?.organisationId)
                )?.organisationName || 'Landlord Workspace'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {landlordEnt && (
              <button
                type="button"
                onClick={() => setTab('settings')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#D8DFDC] hover:border-[#16845B] text-xs font-bold text-[#123D32] cursor-pointer tabular-nums"
              >
                <span>{landlordEnt.planName}</span>
                <span className="text-[#65716B] font-normal">
                  · {landlordEnt.usage?.usedProperties ?? 0}/{landlordEnt.limits?.maxProperties ?? 0} Props
                </span>
              </button>
            )}
            {canShowRentOutButton && (
              <ActionButton variant="primary" size="sm" onClick={() => openRentOutModal()}>
                <KeyRound className="w-3.5 h-3.5 mr-1 inline" /> Rent ({freeUnitsToLet.length}{' '}
                <span className="hidden sm:inline">Vacant</span>)
              </ActionButton>
            )}

            {/* Top-Right Notification Bell Icon & Live Dropdown */}
            <div ref={llNotifMenuRef} className="relative">
              <button
                type="button"
                aria-label="Landlord notifications"
                aria-expanded={llNotifOpen}
                onClick={() => {
                  setLlProfileOpen(false);
                  setLlNotifOpen((open) => !open);
                }}
                title="Notifications"
                className="relative p-2 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] hover:border-[#16845B] text-[#17211D] shadow-2xs cursor-pointer transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadLlNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[#C94B4B] text-white text-[9.5px] font-extrabold flex items-center justify-center tabular-nums">
                    {unreadLlNotifCount > 99 ? '99+' : unreadLlNotifCount}
                  </span>
                )}
              </button>

              {llNotifOpen && (
                <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96 rounded-2xl bg-white border border-[#E2E7E4] shadow-2xl z-50 overflow-hidden text-xs">
                  <div className="px-4 py-3 bg-[#FAFBF9] border-b border-[#E2E7E4] flex items-center justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-[#17211D]">
                        Alerts &amp; Notifications
                      </div>
                      <div className="text-[10.5px] text-[#65716B]">
                        {unreadLlNotifCount > 0
                          ? `${unreadLlNotifCount} unread alert(s)`
                          : 'All caught up'}
                      </div>
                    </div>
                    {unreadLlNotifCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllLandlordNotifsRead}
                        className="px-2.5 py-1 rounded-lg bg-[#E9F6EE] hover:bg-[#D9F2E4] text-[#123D32] font-bold text-[11px] cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-[#F0F3F1]">
                    {unreadLlNotifications.length === 0 ? (
                      <div className="p-6 text-center text-[#65716B]">
                        You&apos;re all caught up — no unread notifications.
                      </div>
                    ) : (
                      unreadLlNotifications.slice(0, 25).map((n: any) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => handleLandlordNotificationClick(n)}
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
                    <span className="text-[#65716B]">
                      Chat emails send only if unanswered 30m
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = {
                          ...llNotifPrefs,
                          emailEnabled: !llNotifPrefs.emailEnabled,
                        };
                        setLlNotifPrefs(next);
                        await apiFetch('/notifications/preferences', {
                          method: 'PUT',
                          body: JSON.stringify(next),
                        }).catch(() => {});
                      }}
                      className={`px-2 py-0.5 rounded-md font-bold cursor-pointer border ${
                        llNotifPrefs.emailEnabled
                          ? 'bg-[#E9F6EE] border-[#B7E4C7] text-[#123D32]'
                          : 'bg-white border-[#D8DFDC] text-[#65716B]'
                      }`}
                    >
                      Email: {llNotifPrefs.emailEnabled ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Top-Right Profile Icon & Sign Out Dropdown */}
            <div ref={llProfileMenuRef} className="relative">
              <button
                type="button"
                aria-label="Landlord profile menu"
                aria-expanded={llProfileOpen}
                onClick={() => setLlProfileOpen((open) => !open)}
                className="inline-flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] hover:border-[#16845B] text-xs font-bold text-[#17211D] shadow-2xs cursor-pointer transition-colors"
              >
                <span className="w-7 h-7 rounded-full bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0">
                  <UserCircle2 className="w-4 h-4" />
                </span>
                <span className="hidden sm:inline max-w-36 truncate">
                  {user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'Profile'}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#65716B] transition-transform ${
                    llProfileOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {llProfileOpen && (
                <div className="absolute right-0 mt-2 w-68 rounded-2xl bg-white border border-[#E2E7E4] shadow-xl py-2 z-50 text-xs">
                  <div className="px-4 py-2.5 border-b border-[#F0F3F1]">
                    <div className="font-extrabold text-[#17211D] truncate">
                      {user?.firstName} {user?.lastName}
                    </div>
                    <div className="text-[11px] text-[#65716B] truncate">{user?.email}</div>
                    <span className="mt-1.5 inline-block px-2 py-0.5 rounded-md bg-[#E9F6EE] text-[#123D32] text-[10px] font-extrabold uppercase tracking-wider">
                      Landlord Workspace
                    </span>
                  </div>

                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        setLlProfileOpen(false);
                        setTab('settings');
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer text-left"
                    >
                      <Settings className="w-3.5 h-3.5 text-[#123D32]" />
                      <span>Subscription &amp; Team</span>
                    </button>
                  </div>

                  <div className="pt-1 mt-1 border-t border-[#F0F3F1] px-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLlProfileOpen(false);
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

        <StatusBanner message={banner} onDismiss={() => setBanner(null)} />

        {/* Package Feature Lock Notice if Current Tab Feature is Unchecked on Active Package */}
        {(() => {
          const tabFeatureMap: Partial<Record<LandlordTab, string>> = {
            properties: 'property_management',
            tenancies: 'rent_out_tenancy',
            receivables: 'rent_out_tenancy',
            'payments-received': 'rent_out_tenancy',
            maintenance: 'maintenance_management',
            messages: 'tenant_messaging',
            announcements: 'estate_announcements',
            ai: 'landlord_ai_assistant',
          };
          const requiredFeat = tabFeatureMap[tab];
          if (requiredFeat && !hasLandlordFeature(requiredFeat)) {
            return (
              <div className="rounded-2xl bg-amber-50 border border-amber-300 p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 uppercase tracking-wider">
                    <Lock className="w-3.5 h-3.5" /> Feature Not Included in {landlordEnt?.planName || 'Current Package'}
                  </div>
                  <p className="text-xs text-amber-950">
                    This module is disabled on your active subscription package. Upgrade your
                    package to unlock full access across Web and Mobile.
                  </p>
                </div>
                <ActionButton variant="forest" size="sm" onClick={() => setTab('settings')}>
                  View &amp; Upgrade Package →
                </ActionButton>
              </div>
            );
          }
          return null;
        })()}

        {/* ================================================================= */}
        {/* TAB 1B: PORTFOLIO ANALYTICS (CHARTS, CARDS & PERIOD SELECTOR)     */}
        {/* ================================================================= */}
        {tab === 'analytics' && (
          <LandlordAnalyticsModule
            organisationId={activeOrgId}
            initialLens={analyticsLens}
            onNavigateTab={(targetTab) => setTab(targetTab)}
            onAskAi={(q) => {
              setTab('ai');
              setTimeout(() => {
                void askPortfolioAssistant(q);
              }, 60);
            }}
          />
        )}

        {/* ================================================================= */}
        {/* TAB 1: PORTFOLIO OVERVIEW                                         */}
        {/* ================================================================= */}
        {tab === 'overview' && dashboard && (
          <div className="space-y-6">
            <div className="ogl-estate-hero text-white rounded-2xl px-5 py-6 sm:py-7 flex flex-col sm:flex-row sm:items-end justify-between gap-4 overflow-hidden">
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-extrabold text-white flex items-center gap-1.5">
                  <BarChart3 className="w-4 h-4 text-[#6EE7B7]" />
                  Executive Portfolio Analytics &amp; Period Insights
                </div>
                <p className="text-xs text-emerald-100/90 mt-1">
                  Explore charts and breakdowns for Tenant Bills Payments (separate from rent), Repairs &amp; Costs, and Occupancy by period.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <ActionButton
                  variant="primary"
                  size="xs"
                  onClick={() => {
                    setAnalyticsLens('all');
                    setTab('analytics');
                  }}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Open Analytics</span>
                </ActionButton>
                <ActionButton
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setAnalyticsLens('bills');
                    setTab('analytics');
                  }}
                >
                  <span>Analyse Tenant Bills</span>
                </ActionButton>
                <ActionButton
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setAnalyticsLens('repairs');
                    setTab('analytics');
                  }}
                >
                  <span>Analyse Repairs &amp; Costs</span>
                </ActionButton>
              </div>
            </div>

            <div className="ogl-panel overflow-hidden tabular-nums">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E6ECE8]">
                <div className="p-5 min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">Properties Managed</div>
                  <div className="text-2xl sm:text-3xl font-extrabold text-[#17211D] mt-1">
                    {dashboard.totalProperties}
                  </div>
                  <div className="text-xs text-[#075B3D] font-medium mt-1">
                    {dashboard.totalUnits} total apartments
                  </div>
                </div>
                <div className="p-5 min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">Occupied Apartments</div>
                  <div className="text-2xl sm:text-3xl font-extrabold text-[#17211D] mt-1">
                    {dashboard.occupiedUnits}
                  </div>
                  <div className="text-xs text-[#5B6862] mt-1">
                    {dashboard.occupancyRatePercent}% occupied ({dashboard.vacantUnits} vacant)
                  </div>
                </div>
                <div className="p-5 min-w-0 sm:border-t lg:border-t-0 border-[#E6ECE8] bg-[#FAFBF9]">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#075B3D]">Contracted Rent Roll</div>
                  <div className="text-2xl font-extrabold text-[#123D32] mt-1 break-words">
                    {formatCompactNaira(dashboard.contractedAnnualRentRoll ?? 0)}
                  </div>
                  <div className="text-xs text-[#5B6862] mt-1">
                    Settled off-platform prior to tenancy
                  </div>
                </div>
                <div className="p-5 min-w-0 sm:border-t lg:border-t-0 border-[#E6ECE8]">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">Open Maintenance &amp; Renewals</div>
                  <div className="text-2xl font-extrabold text-[#123D32] mt-1">
                    {dashboard.openMaintenanceCount} Open Repair(s)
                  </div>
                  <div className="text-xs text-[#5B6862] mt-1">
                    {dashboard.expiringTenanciesCount} tenancy(ies) expiring within 60 days
                  </div>
                </div>
              </div>
            </div>

            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#16845B]" />
                  <h3 className="font-bold text-sm text-[#17211D]">
                    Tenancy &amp; Portal Payment Policy
                  </h3>
                </div>
                <p className="text-xs text-[#4A5550] leading-relaxed">
                  Oga-Landlord is strictly for property management, AI market intelligence, and{' '}
                  <strong>platform subscription billing</strong>. Rent, service charges, caution
                  deposits, and utility bills are settled directly between you and your tenant
                  before creating a tenancy.
                </p>
                <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-2 text-xs text-[#17211D]">
                  <div className="font-bold text-[#123D32]">How the Rent Workflow Works:</div>
                  <ol className="list-decimal list-inside space-y-1 text-[#4A5550]">
                    <li>
                      Click <strong>Rent</strong> on any vacant apartment (or use{' '}
                      <strong>Clone</strong> inside a property to quickly add similar apartments).
                    </li>
                    <li>
                      Confirm rent &amp; charges have been paid off-platform, enter tenant details,
                      and upload the Tenancy Agreement.
                    </li>
                    <li>
                      Your tenant immediately receives an email with their{' '}
                      <strong>Tenancy Invitation Code</strong> and a direct{' '}
                      <strong>Link to the Agreement</strong>.
                    </li>
                  </ol>
                </div>
                <div className="flex flex-wrap gap-2.5 pt-1">
                  <ActionButton variant="forest" size="sm" onClick={() => setTab('properties')}>
                    Manage Properties &amp; Clone Apartments
                  </ActionButton>
                  <ActionButton variant="outline" size="sm" onClick={() => setTab('receivables')}>
                    <Wallet className="w-3.5 h-3.5 mr-1 inline" /> Open Receivables (
                    {formatCompactNaira(receivablesData?.totalReceivableNext10DaysOrOverdue ?? 0)})
                  </ActionButton>
                  {canShowRentOutButton && (
                    <ActionButton variant="primary" size="sm" onClick={() => openRentOutModal()}>
                      <KeyRound className="w-3.5 h-3.5 mr-1 inline" /> Rent Vacant Apartment
                    </ActionButton>
                  )}
                </div>
              </div>

              {/* Readable Recent Portfolio Activity */}
              <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-[#17211D]">Recent Portfolio Activity</h3>
                  <button
                    onClick={() => setTab('activity')}
                    className="text-xs font-bold text-[#16845B] hover:underline cursor-pointer"
                  >
                    View Full Trail →
                  </button>
                </div>
                {(dashboard.recentActivities || []).length === 0 ? (
                  <p className="text-xs text-[#65716B]">
                    Your property, tenancy, agreement, and payment updates will appear here.
                  </p>
                ) : (
                  (dashboard.recentActivities || []).slice(0, 7).map((a: any) => (
                    <div
                      key={a.id}
                      className="py-2.5 border-b border-[#E2E7E4] last:border-none space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-[#E9F6EE] text-[#123D32] text-[10px] font-bold">
                          {a.category}
                        </span>
                        <span className="text-[11px] text-[#65716B]">
                          {new Date(a.createdAtUtc).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="font-medium text-[#17211D]">{a.summary}</div>
                      {a.actorName && (
                        <div className="text-[11px] text-[#65716B]">By {a.actorName}</div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: PROPERTIES & APARTMENTS MANAGEMENT                         */}
        {/* ================================================================= */}
        {tab === 'properties' && (
          <PropertyApartmentManager
            properties={properties}
            onRefresh={loadAll}
            onBanner={(msg) => setBanner(msg)}
            onRentOutUnit={
              hasLandlordFeature('rent_out_tenancy')
                ? (prop, unit) =>
                    openRentOutModal({ ...unit, propertyId: prop.id, propertyName: prop.name })
                : undefined
            }
            canManageProperties={hasLandlordFeature('property_management')}
            canRentOut={hasLandlordFeature('rent_out_tenancy')}
            canManageBills={hasLandlordFeature('recurring_utility_bills')}
            canPublishMarketplace={hasLandlordFeature('marketplace_publishing')}
            packageSummary={
              landlordEnt
                ? {
                    planName: landlordEnt.planName,
                    isFreemium: Boolean(landlordEnt.isFreemium),
                    usedProperties: landlordEnt.usage?.usedProperties ?? properties.length,
                    maxProperties: landlordEnt.limits?.maxProperties ?? 5,
                    usedUnits: landlordEnt.usage?.usedUnits ?? allUnitsFlat.length,
                    maxUnits: landlordEnt.limits?.maxUnits ?? 20,
                  }
                : null
            }
            onUpgradeClick={() => setTab('settings')}
          />
        )}

        {/* ================================================================= */}
        {/* TAB 3: TENANCIES & TENANTS + FULL TENANCY ENTITY OVERVIEW PAGE    */}
        {/* ================================================================= */}
        {tab === 'tenancies' && (
          <div className="space-y-5">
            {selectedTenancyOverviewId ? (
              /* =============================================================== */
              /* DEDICATED TENANCY ENTITY OVERVIEW PAGE                          */
              /* =============================================================== */
              <div className="space-y-6 tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTenancyOverviewId(null);
                      setTenancyOverview(null);
                    }}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] text-xs font-bold text-[#123D32] cursor-pointer transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back to Tenancies &amp; Tenants
                  </button>

                  {tenancyOverview?.tenancy && (
                    <div className="flex flex-wrap items-center gap-2">
                      <ActionButton
                        variant="outline"
                        size="xs"
                        onClick={() =>
                          openUploadAgreementModal({
                            id: tenancyOverview.tenancy.id,
                            propertyName: tenancyOverview.propertyAndApartment?.propertyName,
                            unitNumber: tenancyOverview.propertyAndApartment?.unitNumber,
                          })
                        }
                      >
                        <Upload className="w-3.5 h-3.5 mr-1 inline" />
                        {tenancyOverview.primaryAgreement
                          ? 'Upload New Agreement Version'
                          : 'Upload Agreement'}
                      </ActionButton>

                      <ActionButton
                        variant="forest"
                        size="xs"
                        onClick={() => openUploadTenancyDocModal(tenancyOverview.tenancy.id)}
                      >
                        <Plus className="w-3.5 h-3.5 mr-1 inline" /> Upload Tenancy Document
                      </ActionButton>

                      <ActionButton
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          const tnc = tenancyOverview.tenancy;
                          const nextStart = new Date(tnc.endDateUtc);
                          nextStart.setDate(nextStart.getDate() + 1);
                          const nextEnd = new Date(nextStart);
                          nextEnd.setFullYear(nextEnd.getFullYear() + 1);
                          setRenewTenancyTarget({
                            id: tnc.id,
                            tenantName: tenancyOverview.tenant?.fullName || 'Tenant',
                          });
                          setRnStart(nextStart.toISOString().split('T')[0]);
                          setRnEnd(nextEnd.toISOString().split('T')[0]);
                          setRnRent(tnc.rentAmount);
                          setRnService(tnc.serviceChargeAmount || 0);
                        }}
                      >
                        <RefreshCw className="w-3.5 h-3.5 mr-1 inline" /> Renew Tenancy
                      </ActionButton>

                      {tenancyOverview.tenancy.isOngoing && (
                        <ActionButton
                          variant="danger"
                          size="xs"
                          onClick={() => {
                            requestStyledPrompt({
                              title: 'End Active Tenancy',
                              description: `Close the active lease for ${tenancyOverview.tenant?.fullName} and mark ${tenancyOverview.propertyAndApartment?.unitNumber} as vacant.`,
                              badgeLabel: 'Tenancy Closure',
                              tone: 'danger',
                              confirmText: 'End Tenancy',
                              fields: [
                                {
                                  key: 'reason',
                                  label: 'Reason for ending this tenancy',
                                  defaultValue: 'Tenancy period ended / tenant vacated apartment',
                                  placeholder: 'e.g. Tenant moved out on lease expiry',
                                  type: 'textarea',
                                },
                              ],
                              onSubmit: async ({ reason }) => {
                                await apiFetch(`/tenancies/${tenancyOverview.tenancy.id}/end`, {
                                  method: 'POST',
                                  body: JSON.stringify({ reason }),
                                });
                                setBanner(
                                  `Ended tenancy for ${tenancyOverview.tenant?.fullName} and marked ${tenancyOverview.propertyAndApartment?.unitNumber} vacant.`
                                );
                                await loadAll();
                                await loadTenancyOverview(tenancyOverview.tenancy.id);
                              },
                            });
                          }}
                        >
                          End Tenancy
                        </ActionButton>
                      )}
                    </div>
                  )}
                </div>

                {tenancyOverviewLoading && !tenancyOverview ? (
                  <div className="bg-white rounded-3xl border border-[#E2E7E4] p-12 text-center text-xs text-[#65716B]">
                    Loading full tenancy overview, tenant profile, agreements, and documents…
                  </div>
                ) : !tenancyOverview ? (
                  <div className="bg-white rounded-3xl border border-[#E2E7E4] p-12 text-center text-xs text-[#65716B]">
                    Tenancy overview could not be loaded.
                  </div>
                ) : (
                  (() => {
                    const tnc = tenancyOverview.tenancy;
                    const apt = tenancyOverview.propertyAndApartment;
                    const tn = tenancyOverview.tenant;
                    const agrs: any[] = tenancyOverview.agreements || [];
                    const primaryAgr = tenancyOverview.primaryAgreement || agrs[0] || null;
                    const otherDocs: any[] = tenancyOverview.documents || [];
                    const tncReceipts: any[] = tenancyOverview.receipts || [];
                    const tncMaint: any[] = tenancyOverview.maintenanceRequests || [];

                    return (
                      <>
                        {/* Hero Summary Card */}
                        <div className="ogl-estate-hero text-white rounded-3xl p-6 sm:p-7 grid md:grid-cols-12 gap-6 items-center">
                          <div className="md:col-span-6 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`px-3 py-0.5 rounded-full text-[11px] font-extrabold ${
                                  tnc.isOngoing
                                    ? 'bg-[#16845B] text-white'
                                    : 'bg-white/20 text-emerald-100'
                                }`}
                              >
                                {tnc.displayStatus}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] font-semibold text-emerald-100">
                                Term v{tnc.currentTermVersion || 1}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] font-semibold text-emerald-100">
                                {(agrs.length > 0 ? 1 : 0) + otherDocs.length} Document(s) on File
                              </span>
                            </div>
                            <h2 className="text-xl sm:text-2xl font-extrabold">
                              {apt.propertyName} — {apt.unitNumber}
                            </h2>
                            <p className="text-xs text-emerald-100/85">
                              {apt.streetAddress}, {apt.neighbourhood}, {apt.cityOrLga}, {apt.state}
                            </p>
                            <p className="text-xs text-emerald-200 pt-0.5">
                              Resident Tenant: <strong>{tn.fullName}</strong> ({tn.email} ·{' '}
                              {tn.phoneNumber})
                            </p>
                          </div>

                          <div className="md:col-span-3 bg-white/10 rounded-2xl p-4 space-y-1">
                            <div className="text-[11px] text-emerald-200">Agreed Lease Rent</div>
                            <div className="text-2xl font-extrabold">
                              {formatNaira(tnc.rentAmount)}
                            </div>
                            <div className="text-[11px] text-emerald-100/85">
                              {tnc.rentFrequency} · Settled off-platform
                            </div>
                          </div>

                          <div className="md:col-span-3 bg-white/10 rounded-2xl p-4 space-y-1">
                            <div className="text-[11px] text-emerald-200">Tenancy Period</div>
                            <div className="text-sm font-extrabold">
                              {new Date(tnc.startDateUtc).toLocaleDateString()} –{' '}
                              {new Date(tnc.endDateUtc).toLocaleDateString()}
                            </div>
                            <div className="text-[11px] text-emerald-100/85">
                              {tnc.isOngoing
                                ? `${tnc.daysRemaining} day(s) remaining`
                                : tnc.terminatedAtUtc
                                ? `Ended ${new Date(tnc.terminatedAtUtc).toLocaleDateString()}`
                                : 'Term completed'}
                            </div>
                          </div>
                        </div>

                        {/* Two-Column Core Details: Tenancy/Apartment Specs & Tenant Information */}
                        <div className="grid lg:grid-cols-12 gap-6 text-xs">
                          {/* Full Tenancy & Apartment Breakdown */}
                          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
                            <div className="flex items-center justify-between">
                              <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
                                <Building2 className="w-4 h-4 text-[#16845B]" /> Tenancy &amp;
                                Apartment Details
                              </h3>
                              <span className="text-[11px] text-[#65716B]">
                                Property Code: <strong>{apt.propertyCode || '—'}</strong>
                              </span>
                            </div>

                            <div className="grid sm:grid-cols-3 gap-3">
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5">
                                <div className="text-[#65716B]">Contracted Rent</div>
                                <div className="font-extrabold text-sm text-[#123D32] mt-0.5">
                                  {formatNaira(tnc.rentAmount)} / {tnc.rentFrequency}
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5">
                                <div className="text-[#65716B]">Service Charge</div>
                                <div className="font-extrabold text-sm text-[#17211D] mt-0.5">
                                  {formatNaira(tnc.serviceChargeAmount || 0)}
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5">
                                <div className="text-[#65716B]">Caution / Security Deposit</div>
                                <div className="font-extrabold text-sm text-[#17211D] mt-0.5">
                                  {formatNaira(tnc.securityDepositAmount || 0)}
                                </div>
                              </div>
                            </div>

                            <div className="grid sm:grid-cols-3 gap-3">
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5">
                                <div className="text-[#65716B]">Apartment Layout</div>
                                <div className="font-bold text-[#17211D] mt-0.5">
                                  {apt.bedrooms} Bed · {apt.bathrooms} Bath · {apt.toilets} Toilet
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5">
                                <div className="text-[#65716B]">Type &amp; Furnishing</div>
                                <div className="font-bold text-[#17211D] mt-0.5">
                                  {apt.unitType} · {apt.furnishing}
                                </div>
                              </div>
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5">
                                <div className="text-[#65716B]">Floor Area &amp; Condition</div>
                                <div className="font-bold text-[#17211D] mt-0.5">
                                  {apt.floorAreaSqm ? `${apt.floorAreaSqm} sqm · ` : ''}
                                  {apt.propertyCondition}
                                </div>
                              </div>
                            </div>

                            {tnc.specialConditions && (
                              <div className="rounded-xl bg-[#EAF6EE]/60 border border-[#16845B]/30 p-3.5">
                                <div className="font-bold text-[#123D32] mb-0.5">
                                  Special Lease Conditions
                                </div>
                                <p className="text-[#17211D] leading-relaxed">
                                  {tnc.specialConditions}
                                </p>
                              </div>
                            )}

                            {tnc.terminationReason && (
                              <div className="rounded-xl bg-red-50 border border-red-200 p-3.5">
                                <div className="font-bold text-[#991B1B] mb-0.5">
                                  Tenancy Closure Note
                                </div>
                                <p className="text-[#991B1B]">{tnc.terminationReason}</p>
                              </div>
                            )}

                            {Array.isArray(apt.unitBills) && apt.unitBills.length > 0 && (
                              <div className="space-y-2 pt-1">
                                <div className="font-bold text-[#17211D]">
                                  Recurring Apartment Utility Bills ({apt.unitBills.length})
                                </div>
                                <div className="grid sm:grid-cols-2 gap-2">
                                  {apt.unitBills.map((b: any) => (
                                    <div
                                      key={b.id}
                                      className="rounded-xl bg-[#F6F7F3] px-3 py-2 flex items-center justify-between"
                                    >
                                      <span>
                                        <strong>{b.name}</strong> ({b.cycle})
                                      </span>
                                      <span className="font-bold text-[#123D32]">
                                        {formatNaira(b.amount)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {Array.isArray(tnc.renewals) && tnc.renewals.length > 0 && (
                              <div className="space-y-2 pt-2 border-t border-[#E2E7E4]">
                                <div className="font-bold text-[#17211D]">
                                  Renewal History ({tnc.renewals.length})
                                </div>
                                {tnc.renewals.map((rn: any) => (
                                  <div
                                    key={rn.id}
                                    className="rounded-xl bg-[#F6F7F3] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                                  >
                                    <span>
                                      Term v{rn.previousVersion} → <strong>v{rn.newVersion}</strong>{' '}
                                      ({new Date(rn.newStartDateUtc).toLocaleDateString()} –{' '}
                                      {new Date(rn.newEndDateUtc).toLocaleDateString()})
                                    </span>
                                    <span className="font-bold text-[#16845B]">
                                      {formatNaira(rn.previousRentAmount)} →{' '}
                                      {formatNaira(rn.newRentAmount)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Full Tenant Information Card */}
                          <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
                                <UserCircle2 className="w-4 h-4 text-[#16845B]" /> Tenant
                                Information
                              </h3>
                              <div className="flex items-center gap-2">
                                <ActionButton
                                  variant="outline"
                                  size="xs"
                                  onClick={() =>
                                    openEditTenantModal({
                                      tenantId: tn.id,
                                      tenancyId: tnc.id,
                                      fullName: tn.fullName,
                                      email: tn.email,
                                      phoneNumber: tn.phoneNumber,
                                      employerOrOccupation: tn.employerOrOccupation,
                                      emergencyContactName: tn.emergencyContactName,
                                      emergencyContactPhone: tn.emergencyContactPhone,
                                      portalConsentAccepted: tn.portalConsentAccepted,
                                      propertyUnitLabel: `${apt.propertyName} (${apt.unitNumber})`,
                                    })
                                  }
                                >
                                  <Pencil className="w-3 h-3 mr-1 inline" /> Edit
                                </ActionButton>
                                <span
                                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                    tn.portalConsentAccepted
                                      ? 'bg-[#E9F6EE] text-[#16845B]'
                                      : tn.invitationDeactivated
                                      ? 'bg-red-50 text-[#C94B4B] border border-red-200'
                                      : 'bg-amber-50 text-amber-900 border border-amber-200'
                                  }`}
                                >
                                  {tn.portalConsentAccepted
                                    ? '✓ Invitation Activated'
                                    : tn.invitationDeactivated
                                    ? 'Invitation Deactivated'
                                    : 'Awaiting Invitation Link'}
                                </span>
                              </div>
                            </div>

                            <div className="space-y-2.5">
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5 flex justify-between gap-2">
                                <span className="text-[#65716B]">Full Name</span>
                                <strong className="text-[#17211D]">{tn.fullName}</strong>
                              </div>
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5 flex justify-between gap-2">
                                <span className="text-[#65716B]">Email Address</span>
                                <strong className="text-[#17211D] break-all">{tn.email}</strong>
                              </div>
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5 flex justify-between gap-2">
                                <span className="text-[#65716B]">Phone Number</span>
                                <strong className="text-[#17211D]">{tn.phoneNumber}</strong>
                              </div>
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5 flex justify-between gap-2">
                                <span className="text-[#65716B]">Occupation / Employer</span>
                                <strong className="text-[#17211D]">
                                  {tn.employerOrOccupation || 'Not provided'}
                                </strong>
                              </div>
                              <div className="rounded-xl bg-[#F6F7F3] p-3.5 flex justify-between gap-2">
                                <span className="text-[#65716B]">Emergency Contact</span>
                                <strong className="text-[#17211D]">
                                  {tn.emergencyContactName
                                    ? `${tn.emergencyContactName} (${tn.emergencyContactPhone || ''})`
                                    : 'Not provided'}
                                </strong>
                              </div>
                            </div>

                            {/* Landlord-Only Invitation Code Management (Activate / Deactivate / Regenerate) */}
                            <div className="rounded-2xl bg-[#FAFBF9] border border-[#E2E7E4] p-4 space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-[#123D32] flex items-center gap-1.5">
                                  <KeyRound className="w-3.5 h-3.5 text-[#16845B]" /> Landlord
                                  Invitation Code Control
                                </span>
                              </div>

                              {!tn.portalConsentAccepted && tn.invitationCode && (
                                <div className="space-y-2">
                                  <p className="text-[11px] text-[#4A5550]">
                                    Share this code with <strong>{tn.fullName}</strong> (also emailed
                                    with Play Store &amp; App Store links):
                                  </p>
                                  <div className="flex items-center justify-between gap-2 bg-amber-50 rounded-xl border border-amber-300 px-3 py-2">
                                    <span className="font-mono font-extrabold text-amber-950">
                                      {tn.invitationCode}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        navigator.clipboard?.writeText(tn.invitationCode);
                                        setBanner(`Copied Invitation Code ${tn.invitationCode}`);
                                      }}
                                      className="inline-flex items-center gap-1 text-xs font-bold text-[#16845B] hover:underline cursor-pointer"
                                    >
                                      <Copy className="w-3.5 h-3.5" /> Copy
                                    </button>
                                  </div>
                                </div>
                              )}

                              {tn.portalConsentAccepted && (
                                <p className="text-[11px] text-[#4A5550] leading-relaxed">
                                  Activated by tenant
                                  {tn.portalConsentAcceptedAtUtc
                                    ? ` on ${new Date(tn.portalConsentAcceptedAtUtc).toLocaleDateString()}`
                                    : ''}
                                  . Once activated, <strong>only you (the Landlord)</strong> can
                                  deactivate or regenerate the invitation code for this property.
                                </p>
                              )}

                              {!tn.portalConsentAccepted && tn.invitationDeactivated && (
                                <p className="text-[11px] text-[#C94B4B] font-medium leading-relaxed">
                                  The previous invitation code for this tenancy was deactivated. Click{' '}
                                  <strong>Regenerate &amp; Email Code</strong> below to issue a new
                                  code.
                                </p>
                              )}

                              <div className="flex flex-wrap gap-2 pt-1">
                                {!tn.portalConsentAccepted && (
                                  <ActionButton
                                    variant="primary"
                                    size="xs"
                                    loading={resendingInviteTenancyId === tnc.id}
                                    loadingText="Resending…"
                                    onClick={() =>
                                      handleResendTenancyInvite(
                                        tnc.id,
                                        `${apt.propertyName} (${apt.unitNumber})`,
                                        tn.email
                                      )
                                    }
                                  >
                                    <Send className="w-3 h-3 mr-1 inline" />
                                    Resend Code
                                  </ActionButton>
                                )}

                                {(tn.portalConsentAccepted || tn.invitationCode) && (
                                  <ActionButton
                                    variant="danger"
                                    size="xs"
                                    loadingText="Deactivating…"
                                    onClick={() => {
                                      requestWarningConfirm({
                                        title: 'Deactivate Tenancy Invitation Code',
                                        itemLabel: `${apt.propertyName} (${apt.unitNumber})`,
                                        description: `Deactivate the current invitation code for ${apt.propertyName} (${apt.unitNumber})?`,
                                        warningNote:
                                          'Tenant portal activation with that invitation code will be revoked immediately until you regenerate a new code.',
                                        tone: 'warning',
                                        confirmText: 'Deactivate Code',
                                        onConfirm: async () => {
                                          await apiFetch(
                                            `/tenancies/${tnc.id}/invitation/deactivate`,
                                            {
                                              method: 'POST',
                                              body: JSON.stringify({
                                                reason:
                                                  'Deactivated by landlord from Tenancy Overview',
                                              }),
                                            }
                                          );
                                          setBanner(
                                            `Deactivated invitation code for ${apt.propertyName} (${apt.unitNumber}).`
                                          );
                                          await loadAll();
                                          await loadTenancyOverview(tnc.id);
                                        },
                                      });
                                    }}
                                  >
                                    Deactivate Code
                                  </ActionButton>
                                )}

                                <ActionButton
                                  variant="forest"
                                  size="xs"
                                  loadingText="Regenerating…"
                                  onClick={async () => {
                                    const res = await apiFetch<any>(
                                      `/tenancies/${tnc.id}/invitation/regenerate`,
                                      {
                                        method: 'POST',
                                        body: JSON.stringify({
                                          reason: 'Regenerated by landlord from Tenancy Overview',
                                        }),
                                      }
                                    );
                                    setBanner(
                                      `Regenerated new Invitation Code (${res.invitationCode}) for ${apt.propertyName} (${apt.unitNumber}) and emailed ${tn.email}.`
                                    );
                                    await loadAll();
                                    await loadTenancyOverview(tnc.id);
                                  }}
                                >
                                  <RefreshCw className="w-3 h-3 mr-1 inline" />
                                  {tn.portalConsentAccepted
                                    ? 'Deactivate & Regenerate Code'
                                    : 'Regenerate & Email Code'}
                                </ActionButton>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Section 3: Tenancy Agreements (Primary Lease + Version History + Upload) */}
                        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
                                <FileText className="w-4 h-4 text-[#16845B]" /> Tenancy Agreement
                              </h3>
                              <p className="text-[#65716B] mt-0.5">
                                Signed or prepared lease agreement shared directly with the tenant
                                for review and confirmation.
                              </p>
                            </div>

                            <ActionButton
                              variant={primaryAgr ? 'outline' : 'primary'}
                              size="xs"
                              onClick={() =>
                                openUploadAgreementModal({
                                  id: tnc.id,
                                  propertyName: apt.propertyName,
                                  unitNumber: apt.unitNumber,
                                })
                              }
                            >
                              <Upload className="w-3.5 h-3.5 mr-1 inline" />
                              {primaryAgr ? 'Upload New Agreement Version' : 'Upload Agreement'}
                            </ActionButton>
                          </div>

                          {!primaryAgr ? (
                            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-5 flex flex-wrap items-center justify-between gap-3 text-amber-950">
                              <span>
                                No tenancy agreement has been uploaded for this tenancy yet.
                              </span>
                              <ActionButton
                                variant="primary"
                                size="xs"
                                onClick={() =>
                                  openUploadAgreementModal({
                                    id: tnc.id,
                                    propertyName: apt.propertyName,
                                    unitNumber: apt.unitNumber,
                                  })
                                }
                              >
                                <Upload className="w-3.5 h-3.5 mr-1 inline" /> Upload Agreement Now
                              </ActionButton>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-5 flex flex-wrap items-center justify-between gap-4">
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-sm text-[#17211D]">
                                      {primaryAgr.fileName || primaryAgr.title}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-white border border-[#E2E7E4] text-[11px] font-bold text-[#123D32]">
                                      Version v{primaryAgr.currentVersion}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-[#EAF6EE] text-[#16845B] text-[11px] font-bold">
                                      {formatAgreementStatus(primaryAgr.status)}
                                    </span>
                                  </div>
                                  <div className="text-[#65716B]">
                                    {primaryAgr.title}
                                    {primaryAgr.fileSizeBytes
                                      ? ` · ${formatBytes(primaryAgr.fileSizeBytes)}`
                                      : ''}
                                    {primaryAgr.notes ? ` · ${primaryAgr.notes}` : ''}
                                  </div>

                                  {Array.isArray(primaryAgr.acknowledgements) &&
                                    primaryAgr.acknowledgements.length > 0 && (
                                      <div className="flex flex-wrap gap-2 pt-1">
                                        {primaryAgr.acknowledgements.map((ack: any) => (
                                          <span
                                            key={ack.id}
                                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#E9F6EE] text-[#16845B] text-[11px] font-bold"
                                          >
                                            <CheckCircle2 className="w-3 h-3" /> {ack.signerRole}{' '}
                                            Confirmed: {ack.signerFullName} (v{ack.versionNumber} ·{' '}
                                            {new Date(ack.acknowledgedAtUtc).toLocaleDateString()})
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <ActionButton
                                    variant="mint"
                                    size="xs"
                                    loadingText="Opening…"
                                    onClick={() => handleOpenOrDownloadAgreement(primaryAgr.id)}
                                  >
                                    <Download className="w-3.5 h-3.5 mr-1 inline" /> View / Download
                                    Agreement
                                  </ActionButton>
                                </div>
                              </div>

                              {Array.isArray(primaryAgr.versions) &&
                                primaryAgr.versions.length > 1 && (
                                  <div className="space-y-1.5 pt-1">
                                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#65716B]">
                                      Agreement Version History ({primaryAgr.versions.length})
                                    </div>
                                    <div className="grid sm:grid-cols-2 gap-2">
                                      {primaryAgr.versions.map((ver: any) => (
                                        <div
                                          key={ver.id}
                                          className="rounded-xl bg-[#FAFBF9] border border-[#E2E7E4] px-3.5 py-2.5 flex items-center justify-between gap-2"
                                        >
                                          <div className="min-w-0">
                                            <div className="font-bold text-[#17211D] truncate">
                                              v{ver.versionNumber} —{' '}
                                              {ver.fileName || ver.changeSummary || 'Agreement'}
                                            </div>
                                            <div className="text-[10.5px] text-[#65716B]">
                                              {new Date(ver.createdAtUtc).toLocaleDateString()}
                                              {ver.fileSizeBytes
                                                ? ` · ${formatBytes(ver.fileSizeBytes)}`
                                                : ''}
                                            </div>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                            </div>
                          )}
                        </div>

                        {/* Section 4: Other Tenancy-Related Documents (Upload, View/Download, Delete) */}
                        <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
                                <FolderOpen className="w-4 h-4 text-[#16845B]" /> Other
                                Tenancy-Related Documents ({otherDocs.length})
                              </h3>
                              <p className="text-[#65716B] mt-0.5">
                                Upload move-in/move-out inspection reports, guarantor forms, KYC ID,
                                payment evidence, house rules, addendums, or any other document
                                pertaining to this tenancy.
                              </p>
                            </div>

                            <ActionButton
                              variant="forest"
                              size="xs"
                              onClick={() => openUploadTenancyDocModal(tnc.id)}
                            >
                              <Upload className="w-3.5 h-3.5 mr-1 inline" /> Upload Document
                            </ActionButton>
                          </div>

                          {otherDocs.length === 0 ? (
                            <div className="rounded-2xl bg-[#F6F7F3] border border-dashed border-[#D8DFDC] p-8 text-center space-y-2.5">
                              <div className="font-bold text-sm text-[#17211D]">
                                No additional tenancy documents uploaded yet
                              </div>
                              <p className="text-[#65716B] max-w-md mx-auto">
                                Keep every document related to {tn.fullName}&apos;s tenancy in one
                                place — inspection checklists, guarantor forms, IDs, notices, and
                                payment proofs.
                              </p>
                              <div className="pt-1">
                                <ActionButton
                                  variant="primary"
                                  size="xs"
                                  onClick={() => openUploadTenancyDocModal(tnc.id)}
                                >
                                  <Plus className="w-3.5 h-3.5 mr-1 inline" /> Upload First Tenancy
                                  Document
                                </ActionButton>
                              </div>
                            </div>
                          ) : (
                            <div className="grid md:grid-cols-2 gap-3">
                              {otherDocs.map((doc: any) => (
                                <div
                                  key={doc.id}
                                  className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 flex flex-col justify-between gap-3"
                                >
                                  <div className="space-y-1.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#E2E7E4] text-[10.5px] font-bold text-[#123D32]">
                                        {formatDocCategoryLabel(doc.documentCategory)}
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                          doc.isSharedWithTenant
                                            ? 'bg-[#E9F6EE] text-[#16845B]'
                                            : 'bg-slate-200 text-slate-700'
                                        }`}
                                      >
                                        {doc.isSharedWithTenant
                                          ? 'Shared with Tenant'
                                          : 'Landlord Only'}
                                      </span>
                                    </div>
                                    <div className="font-bold text-sm text-[#17211D]">
                                      {doc.title}
                                    </div>
                                    <div className="text-[11px] text-[#65716B] break-all">
                                      {doc.originalFileName}
                                      {doc.sizeBytes ? ` · ${formatBytes(doc.sizeBytes)}` : ''} ·
                                      Uploaded {new Date(doc.createdAtUtc).toLocaleDateString()}
                                    </div>
                                    {doc.notes && (
                                      <p className="text-[11px] text-[#4A5550] bg-white rounded-xl px-3 py-1.5 border border-[#E2E7E4]">
                                        {doc.notes}
                                      </p>
                                    )}
                                  </div>

                                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E7E4]">
                                    <ActionButton
                                      variant="mint"
                                      size="xs"
                                      onClick={() =>
                                        handleOpenOrDownloadTenancyDoc(
                                          tnc.id,
                                          doc.id,
                                          doc.originalFileName
                                        )
                                      }
                                    >
                                      <Download className="w-3.5 h-3.5 mr-1 inline" /> View /
                                      Download
                                    </ActionButton>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDeleteTenancyDoc(tnc.id, doc.id, doc.title)
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[#C94B4B] hover:bg-red-50 font-bold cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" /> Remove
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Section 5: Related Maintenance Tickets & Official Receipts */}
                        {(tncMaint.length > 0 || tncReceipts.length > 0) && (
                          <div className="grid lg:grid-cols-2 gap-6 text-xs">
                            <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                              <h3 className="font-bold text-sm text-[#17211D]">
                                Tenancy Maintenance History ({tncMaint.length})
                              </h3>
                              {tncMaint.length === 0 ? (
                                <p className="text-[#65716B]">
                                  No maintenance tickets logged for this tenancy.
                                </p>
                              ) : (
                                tncMaint.map((m: any) => (
                                  <div
                                    key={m.id}
                                    className="rounded-xl bg-[#F6F7F3] p-3 flex items-center justify-between gap-2"
                                  >
                                    <div>
                                      <div className="font-bold text-[#17211D]">{m.title}</div>
                                      <div className="text-[11px] text-[#65716B]">
                                        #{m.ticketNumber} · {m.category}
                                      </div>
                                    </div>
                                    <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#E2E7E4] font-semibold text-[#123D32]">
                                      {formatMaintenanceStatus(m.status)}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>

                            <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3">
                              <h3 className="font-bold text-sm text-[#17211D]">
                                Official Receipts Issued ({tncReceipts.length})
                              </h3>
                              {tncReceipts.length === 0 ? (
                                <p className="text-[#65716B]">
                                  No separate receipts recorded for this tenancy.
                                </p>
                              ) : (
                                tncReceipts.map((r: any) => (
                                  <div
                                    key={r.id}
                                    className="rounded-xl bg-[#F6F7F3] p-3 flex items-center justify-between gap-2"
                                  >
                                    <div>
                                      <div className="font-bold text-[#17211D]">
                                        #{r.receiptNumber}
                                      </div>
                                      <div className="text-[11px] text-[#65716B]">
                                        {new Date(r.paymentDateUtc).toLocaleDateString()} ·{' '}
                                        {r.paymentMethod}
                                      </div>
                                    </div>
                                    <strong className="text-[#123D32]">
                                      {formatNaira(r.amount)}
                                    </strong>
                                  </div>
                                ))
                              )}
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()
                )}
              </div>
            ) : (
              /* =============================================================== */
              /* TENANCIES & TENANTS LIST VIEW                                   */
              /* =============================================================== */
              <>
                {/* Summary Strip + Rent Out CTA */}
                <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-[#17211D]">
                      Apartment Tenancies &amp; Resident Tenants
                    </h2>
                    <p className="text-xs text-[#65716B]">
                      Click <strong>Overview</strong> on any tenancy to inspect full lease terms,
                      tenant information, agreements, and upload or manage tenancy documents.
                    </p>
                  </div>
                  {canShowRentOutButton ? (
                    <ActionButton variant="primary" size="sm" onClick={() => openRentOutModal()}>
                      <KeyRound className="w-4 h-4 mr-1 inline" /> Rent (New Tenancy)
                    </ActionButton>
                  ) : (
                    <span className="px-3 py-1.5 rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] text-[11px] font-semibold text-[#65716B]">
                      No free apartments available to let right now
                    </span>
                  )}
                </div>

                {/* Sub-navigation: Ongoing | Expired | All Tenancies | Tenants Directory */}
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['ongoing', `Ongoing Tenancies (${ongoingTenancies.length})`],
                      ['expired', `Expired & Ended Tenancies (${expiredTenancies.length})`],
                      ['all', `All Tenancies (${tenancies.length})`],
                      ['tenants', `Tenants Directory (${tenantsData?.tenants?.length || 0})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      onClick={() => setTenancySubView(id)}
                      className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        tenancySubView === id
                          ? 'bg-[#123D32] text-white shadow-xs'
                          : 'bg-white border border-[#E2E7E4] text-[#4A5550] hover:bg-[#E9F6EE]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {tenancySubView !== 'tenants' ? (
                  <div className="bg-white rounded-2xl border border-[#E2E7E4] overflow-hidden">
                    {displayedTenancies.length === 0 ? (
                      <div className="p-12 text-center space-y-3">
                        <p className="font-bold text-sm text-[#17211D]">
                          No {tenancySubView === 'all' ? '' : tenancySubView} tenancies found.
                        </p>
                        <p className="text-xs text-[#65716B]">
                          Click &ldquo;Rent (New Tenancy)&rdquo; whenever a new tenant moves into a
                          vacant apartment.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs tabular-nums">
                          <thead className="bg-[#F6F7F3] text-[#65716B] uppercase border-b border-[#E2E7E4]">
                            <tr>
                              <th className="p-4">Tenant</th>
                              <th className="p-4">Property &amp; Apartment</th>
                              <th className="p-4">Tenancy Period</th>
                              <th className="p-4">Agreed Rent</th>
                              <th className="p-4">Documents</th>
                              <th className="p-4">Invitation &amp; Status</th>
                              <th className="p-4 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E7E4]">
                            {displayedTenancies.map((t) => (
                              <tr key={t.id} className="hover:bg-[#F6F7F3]/50">
                                <td className="p-4">
                                  <button
                                    type="button"
                                    onClick={() => openTenancyOverview(t.id)}
                                    className="font-bold text-sm text-[#17211D] hover:text-[#16845B] hover:underline cursor-pointer text-left"
                                  >
                                    {t.tenantName}
                                  </button>
                                  <div className="text-[11px] text-[#65716B]">
                                    {t.tenantEmail} · {t.tenantPhone}
                                  </div>
                                </td>
                                <td className="p-4">
                                  <div className="font-semibold text-[#17211D]">
                                    {t.propertyName}
                                  </div>
                                  <div className="text-[11px] text-[#65716B]">
                                    {t.unitNumber} ({t.propertyLocation})
                                  </div>
                                </td>
                                <td className="p-4">
                                  <div className="font-medium">
                                    {new Date(t.startDateUtc).toLocaleDateString()} –{' '}
                                    {new Date(t.endDateUtc).toLocaleDateString()}
                                  </div>
                                  <div className="text-[11px] text-[#65716B]">
                                    {t.isOngoing
                                      ? `${t.daysRemaining} day(s) left`
                                      : 'Completed / Past term'}
                                  </div>
                                </td>
                                <td className="p-4">
                                  <div className="font-bold text-[#123D32]">
                                    {formatNaira(t.rentAmount)} / {t.rentFrequency}
                                  </div>
                                  <div className="text-[11px] text-[#16845B]">
                                    Paid Off-Platform
                                  </div>
                                </td>
                                <td className="p-4 space-y-1">
                                  {t.hasAgreement ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenOrDownloadAgreement(t.agreementId)}
                                      className="inline-flex items-center gap-1 text-xs font-bold text-[#16845B] hover:underline cursor-pointer"
                                    >
                                      <FileText className="w-3.5 h-3.5" />{' '}
                                      {t.agreementFileName || 'Agreement'}
                                    </button>
                                  ) : (
                                    <span className="text-[11px] font-semibold text-amber-800">
                                      No Agreement
                                    </span>
                                  )}
                                  {Number(t.otherDocumentsCount || 0) > 0 && (
                                    <div className="text-[11px] font-semibold text-[#123D32]">
                                      +{t.otherDocumentsCount} other doc(s)
                                    </div>
                                  )}
                                </td>
                                <td className="p-4 space-y-1">
                                  <span
                                    className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                      t.isOngoing
                                        ? 'bg-[#E9F6EE] text-[#16845B]'
                                        : 'bg-slate-200 text-slate-700'
                                    }`}
                                  >
                                    {t.displayStatus}
                                  </span>
                                  {t.invitationCode && !t.portalConsentAccepted ? (
                                    <div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          navigator.clipboard?.writeText(t.invitationCode);
                                          setBanner(`Copied Invitation Code ${t.invitationCode}`);
                                        }}
                                        title="Click to copy Tenant Invitation Code"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[10px] font-mono font-bold text-amber-950 cursor-pointer"
                                      >
                                        <Copy className="w-2.5 h-2.5" /> {t.invitationCode}
                                      </button>
                                    </div>
                                  ) : t.portalConsentAccepted ? (
                                    <div className="text-[10px] font-semibold text-[#16845B]">
                                      ✓ Invitation Activated
                                    </div>
                                  ) : t.invitationDeactivated ? (
                                    <div className="text-[10px] font-semibold text-[#C94B4B]">
                                      Code Deactivated
                                    </div>
                                  ) : null}
                                </td>
                                <td className="p-4 text-right">
                                  <div className="inline-flex flex-wrap justify-end gap-1.5">
                                    <ActionButton
                                      variant="mint"
                                      size="xs"
                                      onClick={() => openTenancyOverview(t.id)}
                                    >
                                      <Eye className="w-3.5 h-3.5 mr-1 inline" /> Overview
                                    </ActionButton>
                                    <ActionButton
                                      variant="outline"
                                      size="xs"
                                      onClick={() =>
                                        openEditTenantModal({
                                          tenantId: t.tenantId,
                                          tenancyId: t.id,
                                          fullName: t.tenantName,
                                          email: t.tenantEmail,
                                          phoneNumber: t.tenantPhone,
                                          employerOrOccupation: t.tenantEmployerOrOccupation,
                                          emergencyContactName: t.tenantEmergencyContactName,
                                          emergencyContactPhone: t.tenantEmergencyContactPhone,
                                          portalConsentAccepted: t.portalConsentAccepted,
                                          propertyUnitLabel: `${t.propertyName} (${t.unitNumber})`,
                                        })
                                      }
                                    >
                                      <Pencil className="w-3 h-3 mr-1 inline" /> Edit Tenant
                                    </ActionButton>
                                    {!t.portalConsentAccepted && (
                                      <ActionButton
                                        variant="primary"
                                        size="xs"
                                        loading={resendingInviteTenancyId === t.id}
                                        loadingText="Resending…"
                                        onClick={() =>
                                          handleResendTenancyInvite(
                                            t.id,
                                            `${t.propertyName} (${t.unitNumber})`,
                                            t.tenantEmail
                                          )
                                        }
                                      >
                                        <Send className="w-3 h-3 mr-1 inline" /> Resend Code
                                      </ActionButton>
                                    )}
                                    {t.isOngoing && t.portalConsentAccepted && (
                                      <ActionButton
                                        variant="outline"
                                        size="xs"
                                        loading={startingChatId === t.id}
                                        onClick={() => handleStartChatWithTenant(t.id)}
                                      >
                                        <MessageSquare className="w-3.5 h-3.5 mr-1 inline" /> Chat
                                      </ActionButton>
                                    )}
                                    <ActionButton
                                      variant="outline"
                                      size="xs"
                                      onClick={() => {
                                        const nextStart = new Date(t.endDateUtc);
                                        nextStart.setDate(nextStart.getDate() + 1);
                                        const nextEnd = new Date(nextStart);
                                        nextEnd.setFullYear(nextEnd.getFullYear() + 1);
                                        setRenewTenancyTarget(t);
                                        setRnStart(nextStart.toISOString().split('T')[0]);
                                        setRnEnd(nextEnd.toISOString().split('T')[0]);
                                        setRnRent(t.rentAmount);
                                        setRnService(t.serviceChargeAmount || 0);
                                      }}
                                    >
                                      <RefreshCw className="w-3 h-3 mr-1 inline" /> Renew
                                    </ActionButton>
                                    {t.isOngoing && (
                                      <ActionButton
                                        variant="danger"
                                        size="xs"
                                        onClick={() => {
                                          requestStyledPrompt({
                                            title: 'End Active Tenancy',
                                            description: `Close the active lease for ${t.tenantName} and mark ${t.unitNumber} as vacant.`,
                                            badgeLabel: 'Tenancy Closure',
                                            tone: 'danger',
                                            confirmText: 'End Tenancy',
                                            fields: [
                                              {
                                                key: 'reason',
                                                label: 'Reason for ending this tenancy',
                                                defaultValue:
                                                  'Tenancy period ended / tenant vacated apartment',
                                                placeholder: 'e.g. Tenant moved out',
                                                type: 'textarea',
                                              },
                                            ],
                                            onSubmit: async ({ reason }) => {
                                              await apiFetch(`/tenancies/${t.id}/end`, {
                                                method: 'POST',
                                                body: JSON.stringify({ reason }),
                                              });
                                              setBanner(
                                                `Ended tenancy for ${t.tenantName} and marked ${t.unitNumber} vacant.`
                                              );
                                              await loadAll();
                                            },
                                          });
                                        }}
                                      >
                                        End Tenancy
                                      </ActionButton>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Tenants Directory — Every Tenant Explicitly Tied to Their Tenancy + Overview Link */
                  <div className="bg-white rounded-2xl border border-[#E2E7E4] overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs tabular-nums">
                        <thead className="bg-[#F6F7F3] text-[#65716B] uppercase border-b border-[#E2E7E4]">
                          <tr>
                            <th className="p-4">Tenant Name &amp; Contact</th>
                            <th className="p-4">Tied Apartment Tenancy</th>
                            <th className="p-4">Tenancy Dates</th>
                            <th className="p-4">Rent</th>
                            <th className="p-4">Tenancy Status</th>
                            <th className="p-4 text-right">Tenancy Overview</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E7E4]">
                          {(tenantsData?.tenants || []).map((tn: any) => (
                            <tr key={tn.id}>
                              <td className="p-4">
                                <div className="font-bold text-sm text-[#17211D]">
                                  {tn.fullName}
                                </div>
                                <div className="text-[11px] text-[#65716B]">
                                  {tn.email} · {tn.phoneNumber}
                                </div>
                              </td>
                              <td className="p-4 font-semibold text-[#123D32]">
                                {tn.currentTenancy
                                  ? `${tn.currentTenancy.propertyName} — ${tn.currentTenancy.unitNumber}`
                                  : 'Linked Tenancy'}
                              </td>
                              <td className="p-4 text-[#4A5550]">
                                {tn.currentTenancy
                                  ? `${new Date(
                                      tn.currentTenancy.startDateUtc
                                    ).toLocaleDateString()} – ${new Date(
                                      tn.currentTenancy.endDateUtc
                                    ).toLocaleDateString()}`
                                  : '—'}
                              </td>
                              <td className="p-4 font-bold">
                                {tn.currentTenancy
                                  ? `${formatNaira(tn.currentTenancy.rentAmount)} / ${
                                      tn.currentTenancy.rentFrequency
                                    }`
                                  : '—'}
                              </td>
                              <td className="p-4">
                                <span
                                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                    tn.currentTenancy?.isOngoing
                                      ? 'bg-[#E9F6EE] text-[#16845B]'
                                      : 'bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  {tn.currentTenancy?.displayStatus || 'Expired'}
                                </span>
                              </td>
                              <td className="p-4 text-right">
                                <div className="inline-flex flex-wrap justify-end gap-1.5">
                                  <ActionButton
                                    variant="outline"
                                    size="xs"
                                    onClick={() =>
                                      openEditTenantModal({
                                        tenantId: tn.id,
                                        tenancyId: tn.currentTenancy?.tenancyId ?? null,
                                        fullName: tn.fullName,
                                        email: tn.email,
                                        phoneNumber: tn.phoneNumber,
                                        employerOrOccupation: tn.employerOrOccupation,
                                        emergencyContactName: tn.emergencyContactName,
                                        emergencyContactPhone: tn.emergencyContactPhone,
                                        portalConsentAccepted: tn.portalConsentAccepted,
                                        propertyUnitLabel: tn.currentTenancy
                                          ? `${tn.currentTenancy.propertyName} (${tn.currentTenancy.unitNumber})`
                                          : undefined,
                                      })
                                    }
                                  >
                                    <Pencil className="w-3 h-3 mr-1 inline" /> Edit
                                  </ActionButton>
                                  {!tn.portalConsentAccepted && tn.currentTenancy?.tenancyId && (
                                    <ActionButton
                                      variant="primary"
                                      size="xs"
                                      loading={
                                        resendingInviteTenancyId === tn.currentTenancy.tenancyId
                                      }
                                      loadingText="Resending…"
                                      onClick={() =>
                                        handleResendTenancyInvite(
                                          tn.currentTenancy.tenancyId,
                                          `${tn.currentTenancy.propertyName} (${tn.currentTenancy.unitNumber})`,
                                          tn.email
                                        )
                                      }
                                    >
                                      <Send className="w-3 h-3 mr-1 inline" /> Resend Code
                                    </ActionButton>
                                  )}
                                  {tn.currentTenancy?.tenancyId && (
                                    <ActionButton
                                      variant="mint"
                                      size="xs"
                                      onClick={() =>
                                        openTenancyOverview(tn.currentTenancy.tenancyId)
                                      }
                                    >
                                      <Eye className="w-3.5 h-3.5 mr-1 inline" /> Overview
                                    </ActionButton>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 5: TENANT RECEIVABLES (NEXT 10 DAYS, OVERDUE & CONFIRMATION)  */}
        {/* ================================================================= */}
        {tab === 'receivables' && hasLandlordFeature('rent_out_tenancy') && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <ActionButton
                variant="mint"
                size="xs"
                onClick={() => {
                  setAnalyticsLens('bills');
                  setTab('analytics');
                }}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Analyse Tenant Bills Payments →</span>
              </ActionButton>
            </div>
            <LandlordReceivablesModule
              data={receivablesData}
              loading={receivablesLoading}
              onRefresh={async () => {
                await Promise.all([loadLandlordReceivables(), loadActivityTrail(1)]);
              }}
              onBanner={(msg) => setBanner(msg)}
              onOpenChatWithTenant={handleStartChatWithTenant}
            />
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 5B: PAYMENTS RECEIVED (DATE RANGE FILTER)                     */}
        {/* ================================================================= */}
        {tab === 'payments-received' && hasLandlordFeature('rent_out_tenancy') && (
          <PaidPaymentsHistoryModule
            mode="landlord"
            onBanner={(msg) => setBanner(msg)}
          />
        )}

        {/* ================================================================= */}
        {/* TAB 6: REPAIR REQUESTS TABLE, DETAILS VIEW & LANDLORD WORK ORDERS */}
        {/* ================================================================= */}
        {tab === 'maintenance' && hasLandlordFeature('maintenance_management') && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <ActionButton
                variant="mint"
                size="xs"
                onClick={() => {
                  setAnalyticsLens('repairs');
                  setTab('analytics');
                }}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Analyse Repairs &amp; Costs →</span>
              </ActionButton>
            </div>
            <LandlordMaintenanceModule
              maintenance={maintenance}
              ongoingTenancies={ongoingTenancies}
              onRefresh={loadAll}
              onBanner={(msg) => setBanner(msg)}
            />
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 7: WHATSAPP-STYLE MESSAGES & COMMUNITY CHATROOMS              */}
        {/* ================================================================= */}
        {tab === 'messages' &&
          (() => {
            const activeConsentedTenancies = ongoingTenancies.filter(
              (t: any) => t.portalConsentAccepted
            );
            const selectedConv = conversations.find((c) => c.id === selectedConvId) || null;
            const showMobileThread = Boolean(llMobileThreadOpen && selectedConv);
            const selectedIsRoom = Boolean(
              selectedConv &&
                (selectedConv.conversationType === 'GroupChatroom' ||
                  selectedConv.conversationType === 3)
            );
            const selectedTypingNames = selectedConv
              ? Object.values(llTypingByConv[selectedConv.id] || {}).map((x) => x.name)
              : [];

            const filteredLlConvs = conversations.filter((c) => {
              const isRoom =
                c.conversationType === 'GroupChatroom' || c.conversationType === 3;
              if (llChatFilter === 'unread' && !c.hasUnread) return false;
              if (llChatFilter === 'groups' && !isRoom) return false;
              if (llChatSearch.trim()) {
                const q = llChatSearch.trim().toLowerCase();
                const title = String(c.participantSummary || c.subject || '').toLowerCase();
                const prev = String(c.lastMessagePreview || '').toLowerCase();
                if (!title.includes(q) && !prev.includes(q)) return false;
              }
              return true;
            });

            return (
              <div className="bg-white rounded-2xl border border-[#D1D7DB] shadow-xs flex h-[calc(100dvh-150px)] min-h-[520px] overflow-hidden">
                {/* Left Pane: WhatsApp Web Conversation Sidebar */}
                <div
                  className={`${
                    showMobileThread ? 'hidden lg:flex' : 'flex'
                  } w-full lg:w-[350px] shrink-0 lg:border-r border-[#D1D7DB] flex-col min-h-0 bg-white`}
                >
                  {/* WhatsApp Sidebar Header */}
                  <div className="px-4 py-2.5 bg-[#F0F2F5] border-b border-[#E9EDEF] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-full bg-[#123D32] text-[#D9FDD3] flex items-center justify-center font-bold text-xs">
                        {getWhatsAppInitials(
                          `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'Landlord'
                        )}
                      </div>
                      <span className="font-bold text-[16px] text-[#111B21]">Chats</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLlNewChatOpen((v) => !v)}
                      title="Start new chat or open community room"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#00A884] hover:bg-[#008069] text-white text-xs font-bold cursor-pointer transition-colors shadow-2xs"
                    >
                      {llNewChatOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>{llNewChatOpen ? 'Close' : 'New Chat'}</span>
                    </button>
                  </div>

                  {/* Search + Filter Chips (All · Unread · Groups) */}
                  <div className="px-3 py-2 bg-white border-b border-[#F0F2F5] space-y-2">
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#F0F2F5]">
                      <MessageSquare className="w-3.5 h-3.5 text-[#54656F] shrink-0" />
                      <input
                        type="text"
                        value={llChatSearch}
                        onChange={(e) => setLlChatSearch(e.target.value)}
                        placeholder="Search or start a new chat"
                        className="w-full bg-transparent outline-none text-xs text-[#111B21] placeholder:text-[#667781]"
                      />
                      {llChatSearch && (
                        <button
                          type="button"
                          onClick={() => setLlChatSearch('')}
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
                          ['groups', 'Community Rooms'],
                        ] as const
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setLlChatFilter(k)}
                          className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors ${
                            llChatFilter === k
                              ? 'bg-[#E7FCE3] text-[#008069]'
                              : 'bg-[#F0F2F5] text-[#54656F] hover:bg-[#E9EDEF]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Collapsible New-Chat & Community Room Launcher */}
                  {llNewChatOpen && (
                    <div className="p-3 bg-[#F8FAF9] border-b border-[#E9EDEF] space-y-2.5 text-xs max-h-64 overflow-y-auto">
                      <div>
                        <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#008069] mb-1.5">
                          Community Chatrooms
                        </div>
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => handleOpenLandlordCommunityRoom(null)}
                            disabled={startingChatId === 'portfolio'}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white hover:bg-[#E7FCE3]/60 border border-[#E2E7E4] text-left font-semibold text-[#111B21] cursor-pointer"
                          >
                            <span className="w-7 h-7 rounded-full bg-[#123D32] text-[#D9FDD3] flex items-center justify-center shrink-0">
                              <Users className="w-3.5 h-3.5" />
                            </span>
                            <span className="truncate">All Properties Community Room</span>
                          </button>
                          {properties.map((p: any) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleOpenLandlordCommunityRoom(p.id)}
                              disabled={startingChatId === p.id}
                              className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#E7FCE3]/60 border border-[#EEF1EF] text-left text-[#111B21] cursor-pointer truncate"
                            >
                              <Building2 className="w-4 h-4 text-[#008069] shrink-0" />
                              <span className="truncate font-medium">{p.name} — Building Room</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {activeConsentedTenancies.length > 0 && (
                        <div>
                          <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#008069] mb-1.5">
                            Direct Tenant Chats
                          </div>
                          <div className="space-y-1">
                            {activeConsentedTenancies.map((t: any) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => handleStartChatWithTenant(t.id)}
                                disabled={startingChatId === t.id}
                                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white hover:bg-[#E7FCE3]/60 border border-[#E2E7E4] text-left cursor-pointer"
                              >
                                <span className="font-semibold text-[#111B21] truncate">
                                  {t.tenantName}
                                </span>
                                <span className="text-[10.5px] font-medium text-[#667781] shrink-0">
                                  {t.unitNumber}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* WhatsApp Conversation Rows */}
                  <div className="flex-1 overflow-y-auto">
                    {filteredLlConvs.length === 0 ? (
                      <div className="p-8 text-center text-xs text-[#667781] space-y-3">
                        <p>
                          {conversations.length === 0
                            ? 'No chats yet.'
                            : 'No chats match your filter.'}
                        </p>
                        {conversations.length === 0 && (
                          <button
                            type="button"
                            onClick={() => setLlNewChatOpen(true)}
                            className="px-4 py-2 rounded-full bg-[#00A884] text-white font-bold cursor-pointer"
                          >
                            Start a New Chat
                          </button>
                        )}
                      </div>
                    ) : (
                      filteredLlConvs.map((c) => {
                        const isRoom =
                          c.conversationType === 'GroupChatroom' || c.conversationType === 3;
                        const cTyping = Object.values(llTypingByConv[c.id] || {}).map(
                          (x) => x.name
                        );
                        return (
                          <WhatsAppConversationRow
                            key={c.id}
                            id={c.id}
                            title={String(c.participantSummary || c.subject || 'Chat')}
                            subtitlePreview={String(c.lastMessagePreview || c.subject || '')}
                            lastMessageAtUtc={c.lastMessageAtUtc}
                            hasUnread={Boolean(c.hasUnread)}
                            isGroup={isRoom}
                            isActive={selectedConvId === c.id}
                            typingNames={cTyping}
                            badgeTag={isRoom ? 'Room' : undefined}
                            onClick={() => {
                              setSelectedConvId(c.id);
                              setLlMobileThreadOpen(true);
                            }}
                          />
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right Pane: WhatsApp Chat Wallpaper & Bubble Stream */}
                <div
                  className={`${
                    showMobileThread ? 'flex' : 'hidden lg:flex'
                  } flex-1 min-w-0 flex-col min-h-0 bg-[#EFEAE2]`}
                >
                  {!selectedConv ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#F0F2F5] border-b-4 border-[#00A884]">
                      <div className="w-16 h-16 rounded-full bg-[#E7FCE3] text-[#008069] flex items-center justify-center mb-4">
                        <MessageSquare className="w-8 h-8" />
                      </div>
                      <h3 className="text-lg font-bold text-[#111B21]">
                        Oga-Landlord Direct &amp; Community Messenger
                      </h3>
                      <p className="text-xs text-[#667781] max-w-sm mt-1.5 leading-relaxed">
                        Select a tenant conversation or property chatroom on the left, or click{' '}
                        <strong>New Chat</strong> to message residents in real time.
                      </p>
                      <span className="mt-5 text-[11px] text-[#8696A0]">
                        🔒 End-to-end authorised access · PDF &amp; images up to 15 MB
                      </span>
                    </div>
                  ) : (
                    <>
                      {/* WhatsApp Thread Top Bar */}
                      <div className="px-3.5 sm:px-4 py-2.5 bg-[#F0F2F5] border-b border-[#D1D7DB] flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setLlMobileThreadOpen(false)}
                          aria-label="Back to conversations"
                          className="lg:hidden p-1.5 -ml-1 rounded-full hover:bg-black/5 text-[#54656F] cursor-pointer shrink-0"
                        >
                          <ArrowLeft className="w-5 h-5" />
                        </button>
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-white font-bold text-xs"
                          style={{
                            backgroundColor: selectedIsRoom
                              ? '#123D32'
                              : getWhatsAppSenderColor(selectedConv.id),
                          }}
                        >
                          {selectedIsRoom ? (
                            <Users className="w-4 h-4 text-[#D9FDD3]" />
                          ) : (
                            getWhatsAppInitials(
                              selectedConv.participantSummary || selectedConv.subject
                            )
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-[14.5px] text-[#111B21] truncate">
                            {selectedConv.participantSummary || selectedConv.subject}
                          </div>
                          {selectedTypingNames.length > 0 ? (
                            <div className="text-[11.5px] font-semibold text-[#00A884] truncate">
                              {selectedTypingNames.length === 1
                                ? `${selectedTypingNames[0]} is typing…`
                                : `${selectedTypingNames.slice(0, 2).join(', ')} are typing…`}
                            </div>
                          ) : (
                            <div className="text-[11.5px] text-[#667781] truncate">
                              {selectedConv.propertyName
                                ? `${selectedConv.propertyName} · ${
                                    selectedIsRoom ? 'Community chatroom' : 'Direct tenant chat'
                                  }`
                                : selectedIsRoom
                                  ? 'All-Portfolio Residents & Management Chatroom'
                                  : 'Direct tenant conversation'}
                            </div>
                          )}
                        </div>
                      </div>

                      <WhatsAppMessageStream
                        messages={messages}
                        currentUserId={user?.id}
                        isGroup={selectedIsRoom}
                        onOpenAttachment={(att) =>
                          handleOpenChatAttachment(selectedConv.id, att)
                        }
                        endRef={messagesEndRef}
                      />

                      <ChatTypingIndicatorBanner typingNames={selectedTypingNames} />

                      <ChatStagedAttachmentsTray
                        items={llStagedFiles}
                        onRemove={(removeId) => {
                          setLlStagedFiles((prev) => {
                            const target = prev.find((x) => x.id === removeId);
                            if (target) revokeStagedChatFiles([target]);
                            return prev.filter((x) => x.id !== removeId);
                          });
                        }}
                      />

                      {/* WhatsApp Pill Composer Bar */}
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (
                            (!msgText.trim() && llStagedFiles.length === 0) ||
                            !selectedConvId ||
                            sendingChatMsg
                          )
                            return;
                          const bodyToSend = msgText.trim();
                          const filesToSend = [...llStagedFiles];
                          setMsgText('');
                          setLlStagedFiles([]);
                          setSendingChatMsg(true);
                          if (llTypingStopTimerRef.current) {
                            window.clearTimeout(llTypingStopTimerRef.current);
                          }
                          emitLandlordTyping(selectedConvId, false);
                          try {
                            const token = getAccessToken() || '';
                            const uploadedAtts =
                              filesToSend.length > 0
                                ? await uploadStagedChatAttachments(
                                    API_BASE,
                                    selectedConvId,
                                    filesToSend,
                                    {
                                      Authorization: `Bearer ${token}`,
                                      ...getOrgHeader(),
                                    } as Record<string, string>,
                                    parseApiErrorResponse
                                  )
                                : [];

                            const sent = await apiFetch<any>(
                              `/conversations/${selectedConvId}/messages`,
                              {
                                method: 'POST',
                                body: JSON.stringify({
                                  body: bodyToSend,
                                  attachments: uploadedAtts.length > 0 ? uploadedAtts : undefined,
                                }),
                              }
                            );
                            revokeStagedChatFiles(filesToSend);
                            if (sent?.id) {
                              setMessages((prev) =>
                                prev.some((x) => x.id === sent.id) ? prev : [...prev, sent]
                              );
                            }
                            refreshLandlordConversations();
                          } catch (err: any) {
                            setMsgText(bodyToSend);
                            setLlStagedFiles(filesToSend);
                            setBanner(err.message || 'Unable to send message.');
                          } finally {
                            setSendingChatMsg(false);
                          }
                        }}
                        className="px-3 py-2.5 bg-[#F0F2F5] border-t border-[#D1D7DB] flex items-center gap-2.5"
                      >
                        <input
                          ref={llChatFileInputRef}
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
                              setLlStagedFiles((prev) => [...prev, ...accepted]);
                            }
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => llChatFileInputRef.current?.click()}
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
                            if (selectedConvId) {
                              if (val.trim()) {
                                emitLandlordTyping(selectedConvId, true);
                                if (llTypingStopTimerRef.current) {
                                  window.clearTimeout(llTypingStopTimerRef.current);
                                }
                                llTypingStopTimerRef.current = window.setTimeout(() => {
                                  emitLandlordTyping(selectedConvId, false);
                                }, 3200);
                              } else {
                                emitLandlordTyping(selectedConvId, false);
                              }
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
                          disabled={sendingChatMsg || (!msgText.trim() && llStagedFiles.length === 0)}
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

        {/* ================================================================= */}
        {/* TAB 8: ANNOUNCEMENTS                                              */}
        {/* ================================================================= */}
        {tab === 'announcements' && (
          <div className="space-y-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/announcements', {
                  method: 'POST',
                  body: JSON.stringify({
                    title: annTitle,
                    body: annBody,
                    targetType: 'AllTenants',
                  }),
                });
                setAnnTitle('');
                setAnnBody('');
                await loadAll();
              }}
              className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3"
            >
              <h3 className="font-bold text-sm">Send Notice to Tenants</h3>
              <input
                required
                placeholder="Notice Subject (e.g. Borehole Tank Cleaning on Saturday)"
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2 text-sm"
              />
              <textarea
                required
                rows={3}
                placeholder="Write your notice clearly for your tenants..."
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2 text-sm"
              />
              <button className="px-4 py-2 rounded-xl bg-[#16845B] text-white text-xs font-semibold cursor-pointer">
                Publish Notice
              </button>
            </form>

            {announcements.map((a) => (
              <div key={a.id} className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="font-bold text-sm">{a.title}</div>
                <p className="text-xs text-[#4A5550]">{a.body}</p>
              </div>
            ))}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 9: CHATGPT-STYLE AI ASSISTANT WITH PERSISTENT CONTEXT MEMORY  */}
        {/* ================================================================= */}
        {tab === 'ai' && (
          <div
            className={`relative bg-white rounded-3xl border border-[#E2E7E4] overflow-hidden shadow-xs flex min-h-[520px] transition-all duration-200 ${
              aiSidebarOpen ? 'h-[calc(100dvh-175px)]' : 'h-[calc(100dvh-150px)]'
            }`}
          >
            {/* Left ChatGPT-Style Conversation Threads Sidebar (Overlay on Mobile, Split on Desktop) */}
            {aiSidebarOpen && (
              <>
                <div
                  className="fixed inset-0 z-10 bg-black/30 md:hidden"
                  onClick={() => setAiSidebarOpen(false)}
                />
                <div className="absolute inset-y-0 left-0 z-20 md:static w-64 bg-[#F7F9F7] border-r border-[#E2E7E4] flex flex-col shrink-0 shadow-xl md:shadow-none">
                <div className="p-3.5 border-b border-[#E2E7E4] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleStartNewAiChat}
                    disabled={aiLoading}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#123D32] hover:bg-[#0E2F26] text-white text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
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
                  {aiThreads.map((thread) => {
                    const isSelected = thread.id === currentAiThread?.id;
                    return (
                      <div
                        key={thread.id}
                        className={`group flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#E9F6EE] text-[#123D32] font-bold'
                            : 'text-[#4A5550] hover:bg-[#EEF2EF]'
                        }`}
                        onClick={() => {
                          setActiveAiThreadId(thread.id);
                          setTypingEntryId(null);
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{thread.title}</div>
                          <div className="text-[10px] text-[#65716B] font-normal">
                            {thread.messages.length} turn
                            {thread.messages.length === 1 ? '' : 's'} · {thread.updatedAt}
                          </div>
                        </div>
                        <button
                          type="button"
                          title="Delete conversation"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteAiThread(thread.id, thread.title);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-red-50 text-[#65716B] hover:text-[#C94B4B] cursor-pointer transition-opacity"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {landlordEnt && (
                  <div className="p-3 border-t border-[#E2E7E4] bg-white text-[11px] tabular-nums flex items-center justify-between">
                    <span className="text-[#65716B] font-medium">Monthly AI Quota</span>
                    <strong className="text-[#123D32]">
                      {landlordEnt.usage?.usedAiRequestsThisMonth ?? 0} /{' '}
                      {landlordEnt.limits?.monthlyAiRequestsAllowance ?? 100}
                    </strong>
                  </div>
                )}
              </div>
              </>
            )}

            {/* Right ChatGPT-Style Main Conversation Canvas */}
            <div className="flex-1 min-w-0 flex flex-col bg-white">
              {/* Minimal Top Bar */}
              <div className="px-4 sm:px-6 py-3 border-b border-[#F0F3F1] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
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
                        onClick={handleStartNewAiChat}
                        disabled={aiLoading}
                        title="New chat"
                        className="p-2 rounded-xl hover:bg-[#F0F3F1] text-[#4A5550] hover:text-[#123D32] cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-xl bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0">
                      <Bot className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-[#17211D] truncate">
                        AI Assistant
                      </div>
                      <div className="text-[11px] text-[#65716B] truncate">
                        Ask anything about your properties, tenants, rents, or local market prices
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Scrollable Centered ChatGPT Stream */}
              <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6">
                <div
                  className={`mx-auto w-full space-y-6 transition-all duration-300 ${
                    aiSidebarOpen ? 'max-w-3xl' : 'max-w-4xl'
                  }`}
                >
                  {aiHistory.length === 0 && !aiLoading && (
                    <div className="py-8 sm:py-12 space-y-6 text-center">
                      <div className="w-12 h-12 rounded-2xl bg-[#123D32] text-[#6EE7B7] flex items-center justify-center mx-auto shadow-xs">
                        <Bot className="w-6 h-6" />
                      </div>
                      <div className="space-y-1.5 max-w-xl mx-auto">
                        <h3 className="text-xl sm:text-2xl font-extrabold text-[#17211D]">
                          How can I help with your portfolio today?
                        </h3>
                        <p className="text-xs sm:text-sm text-[#65716B] leading-relaxed">
                          Ask about your properties, vacant or occupied apartments, leases, rent
                          collections, or how your rents compare with{' '}
                          <strong className="text-[#123D32]">other landlords in similar areas</strong>.
                        </p>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3 text-left pt-2 max-w-2xl mx-auto">
                        {[
                          {
                            tag: 'Tenant Bills Payments',
                            prompt:
                              'How much in service and utility bills have my tenants paid in the last 6 months?',
                          },
                          {
                            tag: 'Repairs & Costs',
                            prompt:
                              'Analyse my repair requests, turnaround time, and total repair costs',
                          },
                          {
                            tag: 'Vacant Apartments',
                            prompt: 'How many of my apartments are available for rent right now?',
                          },
                          {
                            tag: 'Market Comparison',
                            prompt:
                              'How do my rents, occupancy, and service charges compare with similar landlords?',
                          },
                        ].map((card) => (
                          <button
                            key={card.prompt}
                            type="button"
                            disabled={aiLoading}
                            onClick={() => askPortfolioAssistant(card.prompt)}
                            className="p-4 rounded-[8px] border border-[#E2E7E4] hover:border-[#16845B] hover:bg-[#FAFBF9] transition-all cursor-pointer text-left space-y-1 min-w-0"
                          >
                            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#16845B]">
                              {card.tag}
                            </div>
                            <div className="text-xs font-semibold text-[#17211D] leading-snug whitespace-normal break-words">
                              {card.prompt}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {aiHistory.map((entry) => {
                    return (
                      <div key={entry.id} className="space-y-5">
                        {/* User Prompt Pill */}
                        <div className="flex justify-end">
                          <div className="max-w-[85%] rounded-[8px] bg-[#123D32] text-white px-4 py-2.5 text-xs sm:text-sm font-medium leading-relaxed break-words">
                            {entry.question}
                          </div>
                        </div>

                        {/* Assistant Open-Canvas Turn */}
                        <div className="flex items-start gap-3.5 min-w-0">
                          <div className="w-8 h-8 rounded-[6px] bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0 mt-0.5">
                            <Bot className="w-4 h-4" />
                          </div>
                          <div className="flex-1 min-w-0 space-y-3">
                            {(() => {
                              const cleaned = (entry.reply || '').replace(
                                /\*\*Deterministic(?:\s+Direct)?\s+Answer:\*\*\s*/gi,
                                ''
                              );
                              const hasCharts =
                                Array.isArray(entry.charts) && entry.charts.length > 0;
                              const nextMatch = hasCharts
                                ? cleaned.match(
                                    /(^|\n)(###\s*(?:Next\s+Steps|Key\s+Takeaways\s*&\s*Next\s+Steps)\b[\s\S]*)$/i
                                  )
                                : null;
                              const beforeCharts = nextMatch
                                ? cleaned.slice(0, nextMatch.index).trim()
                                : cleaned;
                              return (
                                <ChatGptMarkdownStream
                                  content={beforeCharts}
                                  animate={false}
                                  forceCursor={false}
                                />
                              );
                            })()}

                            {Array.isArray(entry.charts) &&
                              entry.charts.length > 0 && (
                                <div className="grid md:grid-cols-2 gap-4 pt-2 tabular-nums">
                                  {entry.charts.map((chart) => {
                                    const totalVal = Math.max(
                                      0.0001,
                                      chart.data.reduce(
                                        (sum, d) => sum + Math.max(0, Number(d.value)),
                                        0
                                      )
                                    );
                                    const maxVal = Math.max(
                                      1,
                                      ...chart.data.map((d) => Math.max(0, Number(d.value)))
                                    );

                                    let cumulativeDeg = 0;
                                    const conicStops = chart.data
                                      .map((d) => {
                                        const deg =
                                          (Math.max(0, Number(d.value)) / totalVal) * 360;
                                        const start = cumulativeDeg;
                                        cumulativeDeg += deg;
                                        return `${d.color || '#16845B'} ${start.toFixed(1)}deg ${cumulativeDeg.toFixed(1)}deg`;
                                      })
                                      .join(', ');

                                    return (
                                      <div
                                        key={chart.id}
                                        className="rounded-2xl bg-[#FAFBF9] border border-[#E2E7E4] p-4 space-y-3"
                                      >
                                        <div>
                                          <div className="text-xs font-extrabold text-[#123D32] flex items-center gap-1.5">
                                            <BarChart3 className="w-3.5 h-3.5 text-[#16845B]" />
                                            {chart.title}
                                          </div>
                                          <div className="text-[11px] text-[#65716B]">
                                            {chart.subtitle}
                                          </div>
                                        </div>

                                        {chart.chartType === 'donut' ? (
                                          <div className="flex items-center gap-4 pt-1">
                                            <div
                                              className="w-24 h-24 rounded-full shrink-0 flex items-center justify-center"
                                              style={{
                                                background: chart.data.some(
                                                  (d) => Number(d.value) > 0
                                                )
                                                  ? `conic-gradient(${conicStops})`
                                                  : '#E2E7E4',
                                              }}
                                            >
                                              <div className="w-15 h-15 rounded-full bg-white flex flex-col items-center justify-center text-center">
                                                <span className="text-xs font-extrabold text-[#123D32]">
                                                  {chart.data.reduce(
                                                    (s, d) => s + Number(d.value),
                                                    0
                                                  )}
                                                </span>
                                                <span className="text-[9px] text-[#65716B] uppercase">
                                                  Total
                                                </span>
                                              </div>
                                            </div>

                                            <div className="flex-1 space-y-1.5 text-xs">
                                              {chart.data.map((pt) => (
                                                <div
                                                  key={pt.label}
                                                  className="flex items-center justify-between gap-2"
                                                >
                                                  <span className="inline-flex items-center gap-1.5 text-[#17211D] font-medium">
                                                    <span
                                                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                                                      style={{
                                                        backgroundColor: pt.color || '#16845B',
                                                      }}
                                                    />
                                                    {pt.label}
                                                  </span>
                                                  <strong className="text-[#123D32]">
                                                    {pt.formattedValue}
                                                  </strong>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        ) : (
                                          <div className="space-y-2.5 pt-1">
                                            {chart.data.map((pt) => {
                                              const pct = Math.round(
                                                (Math.max(0, Number(pt.value)) / maxVal) * 100
                                              );
                                              return (
                                                <div key={pt.label} className="space-y-1 text-xs">
                                                  <div className="flex items-center justify-between gap-2">
                                                    <span className="font-medium text-[#17211D] truncate">
                                                      {pt.label}
                                                    </span>
                                                    <strong className="text-[#123D32] shrink-0">
                                                      {pt.formattedValue}
                                                    </strong>
                                                  </div>
                                                  <div className="h-2.5 rounded-full bg-[#F0F3F1] overflow-hidden">
                                                    <div
                                                      className="h-full rounded-full transition-all duration-500"
                                                      style={{
                                                        width: `${pt.value > 0 ? Math.max(6, pct) : 0}%`,
                                                        backgroundColor: pt.color || '#16845B',
                                                      }}
                                                    />
                                                  </div>
                                                </div>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                            {(() => {
                              const hasCharts =
                                Array.isArray(entry.charts) && entry.charts.length > 0;
                              if (!hasCharts) return null;
                              const cleaned = (entry.reply || '').replace(
                                /\*\*Deterministic(?:\s+Direct)?\s+Answer:\*\*\s*/gi,
                                ''
                              );
                              const nextMatch = cleaned.match(
                                /(^|\n)(###\s*(?:Next\s+Steps|Key\s+Takeaways\s*&\s*Next\s+Steps)\b[\s\S]*)$/i
                              );
                              if (!nextMatch) return null;
                              return (
                                <div className="pt-1">
                                  <ChatGptMarkdownStream
                                    content={nextMatch[2].trim()}
                                    animate={false}
                                    forceCursor={false}
                                  />
                                </div>
                              );
                            })()}

                            {Array.isArray(entry.pendingApprovals) &&
                              entry.pendingApprovals.length > 0 && (
                                <div className="pt-2 space-y-3 min-w-0 max-w-full">
                                  {entry.pendingApprovals.map((draft) => {
                                    const st = getApprovalState(draft);
                                    const isPending = st.status === 'PendingApproval';
                                    const isApproved = st.status === 'ApprovedAndSent';
                                    const isRejected = st.status === 'Rejected';
                                    const channelOptions = [
                                      { key: 'Email', label: 'Email' },
                                      { key: 'DirectChat', label: 'Direct Chat' },
                                      { key: 'Notification', label: 'Notification' },
                                    ];
                                    return (
                                      <div
                                        key={draft.approvalId}
                                        className={`rounded-[8px] border p-4 space-y-3 ${
                                          isApproved
                                            ? 'bg-[#EEF8F2] border-[#A7DFC0]'
                                            : isRejected
                                            ? 'bg-[#F6F7F6] border-[#D8DFDB]'
                                            : 'bg-[#FFFDF5] border-[#F0D38A]'
                                        }`}
                                      >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <div className="min-w-0">
                                            <div className="text-xs font-extrabold uppercase tracking-wider text-[#123D32]">
                                              Tenant Outreach Approval Required
                                            </div>
                                            <div className="text-xs text-[#4C5A54] mt-0.5">
                                              To: <strong>{draft.tenantName}</strong>
                                              {draft.tenantEmail ? ` (${draft.tenantEmail})` : ''}
                                              {draft.propertyName
                                                ? ` • ${draft.propertyName}${draft.apartment ? ` — ${draft.apartment}` : ''}`
                                                : ''}
                                            </div>
                                          </div>
                                          <span
                                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                              isApproved
                                                ? 'bg-[#16845B] text-white'
                                                : isRejected
                                                ? 'bg-[#65716B] text-white'
                                                : 'bg-[#F59E0B] text-white'
                                            }`}
                                          >
                                            {isApproved
                                              ? 'Approved & Sent'
                                              : isRejected
                                              ? 'Cancelled'
                                              : 'Awaiting Approval'}
                                          </span>
                                        </div>

                                        <div className="space-y-1.5">
                                          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">
                                            Delivery Channels
                                          </div>
                                          <div className="flex flex-wrap gap-2">
                                            {channelOptions.map((opt) => {
                                              const active = st.channels.includes(opt.key);
                                              return (
                                                <button
                                                  key={opt.key}
                                                  type="button"
                                                  disabled={!isPending || st.submitting}
                                                  onClick={() => {
                                                    const next = active
                                                      ? st.channels.filter((c) => c !== opt.key)
                                                      : [...st.channels, opt.key];
                                                    updateApprovalDraft(draft, { channels: next, error: null });
                                                  }}
                                                  className={`px-2.5 py-1 rounded-[6px] text-xs font-semibold border transition-colors ${
                                                    active
                                                      ? 'bg-[#123D32] text-white border-[#123D32]'
                                                      : 'bg-white text-[#4C5A54] border-[#CDD6D1]'
                                                  } disabled:opacity-60`}
                                                >
                                                  {active ? '✓ ' : '+ '}
                                                  {opt.label}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        </div>

                                        <div className="space-y-1">
                                          <label className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">
                                            Subject
                                          </label>
                                          <input
                                            type="text"
                                            disabled={!isPending || st.submitting}
                                            value={st.subject}
                                            onChange={(e) =>
                                              updateApprovalDraft(draft, { subject: e.target.value })
                                            }
                                            className="w-full rounded-[6px] border border-[#CDD6D1] bg-white px-3 py-1.5 text-xs text-[#102820] disabled:bg-[#F3F5F4]"
                                          />
                                        </div>

                                        <div className="space-y-1">
                                          <label className="text-[11px] font-bold uppercase tracking-wider text-[#5B6862]">
                                            Message Body
                                          </label>
                                          <textarea
                                            rows={4}
                                            disabled={!isPending || st.submitting}
                                            value={st.body}
                                            onChange={(e) =>
                                              updateApprovalDraft(draft, { body: e.target.value })
                                            }
                                            className="w-full rounded-[6px] border border-[#CDD6D1] bg-white px-3 py-2 text-xs text-[#102820] leading-relaxed disabled:bg-[#F3F5F4]"
                                          />
                                        </div>

                                        {st.error && (
                                          <div className="text-xs font-semibold text-[#B42318]">
                                            {st.error}
                                          </div>
                                        )}

                                        {isPending && (
                                          <div className="flex flex-wrap items-center gap-2 pt-1">
                                            <button
                                              type="button"
                                              disabled={st.submitting}
                                              onClick={() => handleApproveTenantMessage(draft)}
                                              className="px-3.5 py-2 rounded-[6px] bg-[#16845B] hover:bg-[#116A49] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                            >
                                              {st.submitting ? 'Sending...' : 'Approve & Send'}
                                            </button>
                                            <button
                                              type="button"
                                              disabled={st.submitting}
                                              onClick={() => handleRejectTenantMessage(draft)}
                                              className="px-3.5 py-2 rounded-[6px] bg-white hover:bg-[#F3F5F4] text-[#4C5A54] border border-[#CDD6D1] text-xs font-bold cursor-pointer disabled:opacity-50"
                                            >
                                              Reject / Cancel
                                            </button>
                                          </div>
                                        )}

                                        {isApproved && Array.isArray(st.results) && st.results.length > 0 && (
                                          <div className="space-y-1 pt-1 border-t border-[#C9E7D6]">
                                            {st.results.map((r, rIdx) => (
                                              <div
                                                key={`${r.channel}-${rIdx}`}
                                                className={`text-xs font-medium ${
                                                  r.delivered ? 'text-[#075B3D]' : 'text-[#B45309]'
                                                }`}
                                              >
                                                {r.delivered ? '✓' : '⚠'} <strong>{r.channel}:</strong> {r.detail}
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                            {Array.isArray(entry.followUpPrompts) &&
                              entry.followUpPrompts.length > 0 && (
                                <div className="pt-2 space-y-2 min-w-0 max-w-full">
                                  <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#65716B] flex items-center gap-1">
                                    <Sparkles className="w-3 h-3 text-[#16845B]" /> Suggested
                                    follow-up questions
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full min-w-0">
                                    {entry.followUpPrompts.map((rawFp) => {
                                      const fp = String(rawFp || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
                                      return (
                                        <button
                                          key={fp}
                                          type="button"
                                          disabled={aiLoading}
                                          onClick={() => askPortfolioAssistant(fp)}
                                          className="flex items-start gap-2 w-full max-w-full min-w-0 px-3 py-2 rounded-[6px] bg-[#EEF8F2] hover:bg-[#D9F2E4] text-[#075B3D] border border-[#BFE6D0] hover:border-[#16845B] text-xs font-semibold cursor-pointer transition-colors text-left whitespace-normal break-words leading-snug disabled:opacity-50"
                                        >
                                          <span className="shrink-0 mt-0.5">↳</span>
                                          <span className="flex-1 min-w-0 whitespace-normal break-words">{fp}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {aiLoading && pendingAiQuestion && (
                    <div className="space-y-4">
                      <div className="flex justify-end">
                        <div className="max-w-[85%] rounded-[8px] bg-[#123D32] text-white px-4 py-2.5 text-xs sm:text-sm font-medium break-words">
                          {pendingAiQuestion}
                        </div>
                      </div>
                      <div className="text-xs font-medium text-[#5B6862]">
                        {aiStatusMessage}
                      </div>
                    </div>
                  )}

                  <div ref={llChatEndRef} />
                </div>
              </div>

              {/* ChatGPT-Style Centered Bottom Composer Pill */}
              <div className="px-4 sm:px-6 pb-3.5 pt-2 bg-white">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    askPortfolioAssistant();
                  }}
                  className={`mx-auto w-full rounded-3xl border border-[#D8DFDC] focus-within:border-[#16845B] bg-[#FAFBF9] shadow-xs p-3 space-y-2 transition-all duration-300 ${
                    aiSidebarOpen ? 'max-w-3xl' : 'max-w-4xl'
                  }`}
                >
                  <textarea
                    rows={2}
                    value={aiQuestion}
                    disabled={aiLoading}
                    onChange={(e) => setAiQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        askPortfolioAssistant();
                      }
                    }}
                    placeholder="Ask anything about your properties, tenants, rents, or local prices…"
                    className="w-full resize-none bg-transparent outline-none px-2 py-1 text-xs sm:text-sm text-[#17211D] placeholder:text-[#65716B]"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <div className="inline-flex rounded-full bg-white p-0.5 border border-[#E2E7E4]">
                        <button
                          type="button"
                          onClick={() => setAiResponseStyle('simple')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                            aiResponseStyle === 'simple'
                              ? 'bg-[#123D32] text-white'
                              : 'text-[#4A5550] hover:text-[#123D32]'
                          }`}
                        >
                          <Zap className="w-3 h-3" /> Simple
                        </button>
                        <button
                          type="button"
                          onClick={() => setAiResponseStyle('analysis')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                            aiResponseStyle === 'analysis'
                              ? 'bg-[#123D32] text-white'
                              : 'text-[#4A5550] hover:text-[#123D32]'
                          }`}
                        >
                          <Sparkles className="w-3 h-3" /> Analysis
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setAiIncludeCharts((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-bold cursor-pointer transition-colors ${
                          aiIncludeCharts
                            ? 'bg-[#EAF6EE] border-[#16845B] text-[#123D32]'
                            : 'bg-white border-[#E2E7E4] text-[#65716B]'
                        }`}
                      >
                        <BarChart3 className="w-3 h-3" />
                        Charts {aiIncludeCharts ? 'On' : 'Off'}
                      </button>
                    </div>

                    <button
                      type="submit"
                      aria-label="Send message"
                      disabled={aiLoading || !aiQuestion.trim()}
                      className="w-9 h-9 rounded-full bg-[#123D32] hover:bg-[#16845B] disabled:bg-[#D8DFDC] text-white flex items-center justify-center cursor-pointer transition-colors disabled:cursor-not-allowed"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                  </div>
                </form>
                <div className="max-w-3xl mx-auto text-center text-[10.5px] text-[#65716B] pt-1.5">
                  Answers are based on your properties, tenancies, and local rental market data.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 10: READABLE PORTFOLIO ACTIVITY & AUDIT TRAIL (FILTERABLE)    */}
        {/* ================================================================= */}
        {tab === 'activity' && (
          <div className="bg-white rounded-2xl border border-[#E2E7E4] overflow-hidden">
            <div className="p-5 border-b border-[#E2E7E4] space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold text-base text-[#17211D]">
                    Portfolio Activity &amp; Audit Trail
                  </h2>
                  <p className="text-xs text-[#65716B]">
                    Filter actions across your properties, apartments, tenancies, agreements,
                    payments, and maintenance by module, date range, and user.
                  </p>
                </div>
                {(activityModuleFilter ||
                  activityUserFilter ||
                  activityFromDate ||
                  activityToDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setActivityModuleFilter('');
                      setActivityUserFilter('');
                      setActivityFromDate('');
                      setActivityToDate('');
                      loadActivityTrail(1, activityTrail.pageSize, {
                        module: '',
                        user: '',
                        fromDate: '',
                        toDate: '',
                      });
                    }}
                    className="px-3 py-1.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-[#C94B4B] cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#65716B] mb-1">
                    Module
                  </label>
                  <select
                    value={activityModuleFilter}
                    onChange={(e) => {
                      const val = e.target.value;
                      setActivityModuleFilter(val);
                      loadActivityTrail(1, activityTrail.pageSize, { module: val });
                    }}
                    className="w-full rounded-xl border border-[#D8DFDC] bg-[#FAFBF9] px-3 py-2 text-xs font-semibold text-[#17211D]"
                  >
                    <option value="">All Modules</option>
                    {(
                      activityTrail.availableModules || [
                        'Properties',
                        'Apartments',
                        'Tenancies',
                        'Agreements',
                        'Finance & Payments',
                        'Maintenance',
                        'Marketplace & House-Hunting',
                        'Organisations & Team',
                        'Storage & Documents',
                      ]
                    ).map((m: string) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#65716B] mb-1">
                    User
                  </label>
                  <select
                    value={activityUserFilter}
                    onChange={(e) => {
                      const val = e.target.value;
                      setActivityUserFilter(val);
                      loadActivityTrail(1, activityTrail.pageSize, { user: val });
                    }}
                    className="w-full rounded-xl border border-[#D8DFDC] bg-[#FAFBF9] px-3 py-2 text-xs font-semibold text-[#17211D]"
                  >
                    <option value="">All Users</option>
                    {(activityTrail.availableUsers || []).map((u: any) => (
                      <option key={u.key} value={u.key}>
                        {u.label || u.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#65716B] mb-1">
                    From Date
                  </label>
                  <input
                    type="date"
                    value={activityFromDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setActivityFromDate(val);
                      loadActivityTrail(1, activityTrail.pageSize, { fromDate: val });
                    }}
                    className="w-full rounded-xl border border-[#D8DFDC] bg-[#FAFBF9] px-3 py-2 text-xs font-semibold text-[#17211D]"
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#65716B] mb-1">
                    To Date
                  </label>
                  <input
                    type="date"
                    value={activityToDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setActivityToDate(val);
                      loadActivityTrail(1, activityTrail.pageSize, { toDate: val });
                    }}
                    className="w-full rounded-xl border border-[#D8DFDC] bg-[#FAFBF9] px-3 py-2 text-xs font-semibold text-[#17211D]"
                  />
                </div>
              </div>
            </div>

            <div className="divide-y divide-[#E2E7E4]">
              {(activityTrail.items || []).length === 0 ? (
                <div className="p-10 text-center text-xs text-[#65716B]">
                  No audit activity matched the selected filters.
                </div>
              ) : (
                (activityTrail.items || []).map((item: any) => (
                  <div
                    key={item.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#F6F7F3]/50"
                  >
                    <div className="flex items-start gap-3">
                      <span className="px-2.5 py-1 rounded-lg bg-[#E9F6EE] text-[#123D32] font-bold shrink-0">
                        {item.module || item.category}
                      </span>
                      <div>
                        <div className="font-semibold text-sm text-[#17211D]">{item.summary}</div>
                        <div className="text-[#65716B] mt-0.5">
                          Performed by {item.actorDisplay || item.actorName}
                        </div>
                      </div>
                    </div>
                    <div className="text-[#65716B] tabular-nums">
                      {new Date(item.createdAtUtc).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>

            <PaginationBar
              page={activityTrail.page}
              pageSize={activityTrail.pageSize}
              totalCount={activityTrail.totalCount}
              totalPages={activityTrail.totalPages}
              onPageChange={(p) => loadActivityTrail(p, activityTrail.pageSize)}
              onPageSizeChange={(sz) => loadActivityTrail(1, sz)}
            />
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 11: SUBSCRIPTION PACKAGES (FREEMIUM & ANNUAL) & TEAM          */}
        {/* ================================================================= */}
        {tab === 'settings' && (
          <div className="space-y-6">
            <div className="grid lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3 tabular-nums">
                <span className="px-2.5 py-0.5 rounded-full bg-[#E9F6EE] text-[#16845B] text-[11px] font-bold">
                  {landlordEnt?.isFreemium ? 'Freemium Package (Free)' : 'Annual Subscription'}
                </span>
                <h3 className="font-bold text-sm pt-1">Current Landlord Package</h3>
                <div className="text-xl font-extrabold text-[#123D32]">
                  {landlordEnt?.planName || subscriptionInfo?.subscription?.plan?.name || 'Landlord Freemium'} —{' '}
                  {landlordEnt?.isFreemium || Number(landlordEnt?.annualPrice) === 0
                    ? 'Free (₦0)'
                    : `${formatNaira(landlordEnt?.annualPrice || subscriptionInfo?.subscription?.plan?.annualPrice || 0)} / year`}
                </div>
                {landlordEnt && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
                    <div className="rounded-xl bg-[#F6F7F3] p-2.5">
                      <div className="text-[10px] text-[#65716B]">Properties</div>
                      <div className="font-bold text-[#17211D]">
                        {landlordEnt.usage?.usedProperties ?? 0} / {landlordEnt.limits?.maxProperties ?? 0}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F6F7F3] p-2.5">
                      <div className="text-[10px] text-[#65716B]">Apartments</div>
                      <div className="font-bold text-[#17211D]">
                        {landlordEnt.usage?.usedUnits ?? 0} / {landlordEnt.limits?.maxUnits ?? 0}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F6F7F3] p-2.5">
                      <div className="text-[10px] text-[#65716B]">Staff Seats</div>
                      <div className="font-bold text-[#17211D]">
                        {landlordEnt.usage?.usedStaffAccounts ?? 0} / {landlordEnt.limits?.maxStaffAccounts ?? 0}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F6F7F3] p-2.5">
                      <div className="text-[10px] text-[#65716B]">AI Monthly</div>
                      <div className="font-bold text-[#17211D]">
                        {landlordEnt.usage?.usedAiRequestsThisMonth ?? 0} / {landlordEnt.limits?.monthlyAiRequestsAllowance ?? 0}
                      </div>
                    </div>
                  </div>
                )}
                {subscriptionInfo?.subscription?.expiresAtUtc && !landlordEnt?.isFreemium && (
                  <div className="text-xs text-[#65716B]">
                    Valid until{' '}
                    <strong>
                      {new Date(subscriptionInfo.subscription.expiresAtUtc).toLocaleDateString()}
                    </strong>
                  </div>
                )}
                <p className="text-xs text-[#65716B]">
                  Essential Tenant Freemium portal access remains free for your tenants across Web
                  and Mobile at all times.
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm">Portfolio Team &amp; Estate Managers</h3>
                  {!hasLandlordFeature('team_staff_accounts') && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-900">
                      <Lock className="w-3 h-3" /> Upgrade Required for Staff Seats
                    </span>
                  )}
                </div>
                {(staffData?.staff || []).map((s: any) => (
                  <div
                    key={s.id}
                    className="py-2 border-b border-[#E2E7E4] last:border-none flex justify-between text-xs"
                  >
                    <span>
                      <strong>{s.fullName}</strong> ({s.email})
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#E9F6EE] text-[#123D32] font-semibold">
                      {formatRoleLabel(s.role)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {availablePlans.length > 0 && (
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4 tabular-nums">
                <div>
                  <h3 className="font-bold text-base text-[#17211D]">
                    Landlord Subscription Packages — Freemium &amp; Annual ({availablePlans.length})
                  </h3>
                  <p className="text-xs text-[#65716B]">
                    Start on Landlord Freemium (₦0) or upgrade to unlock higher property/apartment
                    limits and full AI &amp; team features across Web and Mobile.
                  </p>
                </div>

                <UnifiedPaymentCheckoutBar
                  selectedProvider={subGatewayProvider}
                  onSelectProvider={setSubGatewayProvider}
                  onConfigLoaded={setSubCheckoutCfg}
                />

                <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
                  {availablePlans.map((p) => {
                    const isCurrent =
                      landlordEnt?.planId === p.id ||
                      subscriptionInfo?.subscription?.subscriptionPlanId === p.id;
                    const catalog = myEntitlements?.featureCatalog?.landlord || [];
                    const enabledSet = new Set<string>(p.enabledFeatures || []);
                    const selectedProvInfo = subCheckoutCfg?.providers?.[subGatewayProvider];
                    const paidBlocked =
                      !(p.isFreemium || p.annualPrice === 0) &&
                      selectedProvInfo != null &&
                      !selectedProvInfo.canProceed;
                    return (
                      <div
                        key={p.id}
                        className={`rounded-2xl border p-5 flex flex-col justify-between space-y-3 ${
                          isCurrent
                            ? 'border-[#16845B] bg-[#E9F6EE]/40'
                            : 'border-[#E2E7E4] bg-[#F6F7F3]/50'
                        }`}
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-[#E2E7E4]">
                              {p.isFreemium ? 'Freemium' : 'Annual Plan'}
                            </span>
                            {isCurrent && (
                              <span className="px-2 py-0.5 rounded-full bg-[#16845B] text-white text-[10px] font-bold">
                                Active
                              </span>
                            )}
                          </div>
                          <h4 className="font-bold text-base text-[#17211D]">{p.name}</h4>
                          <div className="text-2xl font-extrabold text-[#123D32]">
                            {p.isFreemium || p.annualPrice === 0 ? (
                              <>
                                Free <span className="text-xs font-normal text-[#16845B]">₦0</span>
                              </>
                            ) : (
                              <>
                                {formatNaira(p.annualPrice)}
                                <span className="text-xs font-normal text-[#65716B]"> / year</span>
                              </>
                            )}
                          </div>
                          <ul className="text-xs text-[#4A5550] space-y-1">
                            <li>
                              • Up to {p.maxProperties} Prop · {p.maxUnits} Apartments
                            </li>
                            <li>• {p.maxStaffAccounts} Team Seats · {p.monthlyAiRequestsAllowance} AI/mo</li>
                            <li>• {p.activeMarketplaceListingsAllowance} Marketplace Listings</li>
                          </ul>
                          {catalog.length > 0 && (
                            <div className="pt-2 border-t border-[#E2E7E4] space-y-1">
                              <div className="text-[10px] font-bold text-[#123D32] uppercase">
                                Included Features ({enabledSet.size}/{catalog.length})
                              </div>
                              <div className="max-h-28 overflow-y-auto space-y-0.5 pr-1">
                                {catalog.map((f: any) => (
                                  <div
                                    key={f.key}
                                    className={`text-[11px] flex items-center gap-1 ${
                                      enabledSet.has(f.key)
                                        ? 'text-[#17211D]'
                                        : 'text-slate-400 line-through'
                                    }`}
                                  >
                                    <CheckCircle2
                                      className={`w-3 h-3 shrink-0 ${
                                        enabledSet.has(f.key) ? 'text-[#16845B]' : 'text-slate-300'
                                      }`}
                                    />
                                    <span className="truncate">{f.label}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                        <ActionButton
                          variant={isCurrent ? 'outline' : 'primary'}
                          size="sm"
                          disabled={paidBlocked}
                          loadingText="Preparing Checkout…"
                          onClick={async () => {
                            if (p.isFreemium || p.annualPrice === 0) {
                              await apiFetch(`/subscriptions/activate-freemium?planId=${p.id}`, {
                                method: 'POST',
                              });
                              setBanner(`Activated '${p.name}' (Free) package.`);
                              await loadAll();
                              return;
                            }
                            const orgId =
                              activeOrgId || user?.organisations?.[0]?.organisationId;
                            setPendingSubCheckout({
                              title: `${p.name} — Annual SaaS Subscription (${formatNaira(p.annualPrice)}/yr)`,
                              input: {
                                purpose: 'LandlordSubscription',
                                amount: p.annualPrice,
                                provider: subGatewayProvider,
                                organisationId: orgId,
                                subscriptionPlanId: p.id,
                              },
                            });
                          }}
                        >
                          {paidBlocked
                            ? `${subGatewayProvider} Unconfigured`
                            : isCurrent
                            ? p.isFreemium
                              ? 'Active Freemium'
                              : `Renew via ${subGatewayProvider}`
                            : p.isFreemium
                            ? 'Switch to Freemium'
                            : `Upgrade via ${subGatewayProvider}`}
                        </ActionButton>
                      </div>
                    );
                  })}
                </div>

                <HostedCheckoutConfirmDialog
                  open={pendingSubCheckout !== null}
                  itemTitle={pendingSubCheckout?.title || ''}
                  input={pendingSubCheckout?.input || null}
                  onClose={() => setPendingSubCheckout(null)}
                  onError={(msg) => setBanner(msg)}
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* =================================================================== */}
      {/* MODAL 1: RENT APARTMENT (PRE-PAYMENT WARNING + AGREEMENT + INVITE)  */}
      {/* =================================================================== */}
      {rentOutOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-7 space-y-4 shadow-2xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-lg text-[#17211D]">
                  Rent Apartment &amp; Create Tenancy
                </h3>
                <p className="text-xs text-[#65716B]">
                  Enter tenant details, upload the Tenancy Agreement, and email the tenant their
                  Invitation Code &amp; Agreement link.
                </p>
              </div>
              <button
                onClick={() => {
                  setModalError(null);
                  setRentOutOpen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert
              error={modalError}
              title="Unable to Create Tenancy"
              onDismiss={() => setModalError(null)}
            />

            {/* Prominent Off-Platform Payment Warning */}
            <div className="rounded-2xl bg-amber-50 border border-amber-300 p-4 flex items-start gap-3 text-xs text-amber-950">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                <div className="font-extrabold text-amber-950">
                  Important: Ensure Rent &amp; Other Charges Have Been Paid First
                </div>
                <p>
                  Oga-Landlord is <strong>not</strong> used to collect rent, service charge, caution
                  deposit, or other tenancy payments (only platform subscriptions are paid on the
                  portal). Please ensure all agreed rent and applicable charges have been paid in
                  full before creating this tenancy.
                </p>
              </div>
            </div>

            <form onSubmit={handleRentOutSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold mb-1">Select Vacant Apartment</label>
                <select
                  required
                  value={roUnitId}
                  onChange={(e) => {
                    const uid = e.target.value;
                    setRoUnitId(uid);
                    const found = allUnitsFlat.find((x) => x.id === uid);
                    if (found) {
                      setRoRent(found.standardRentAmount || 0);
                      setRoFreq(found.rentFrequency || 'Annual');
                      setRoDeposit(found.cautionDepositAmount || 0);
                      setRoService(found.annualServiceCharge || 0);
                    }
                  }}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
                >
                  <option value="">Choose a vacant apartment...</option>
                  {freeUnitsToLet.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.propertyName} — {u.unitNumber} (Vacant · {formatNaira(u.standardRentAmount)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Tenant Full Name</label>
                  <input
                    required
                    placeholder="e.g. Ngozi Eze"
                    value={roName}
                    onChange={(e) => setRoName(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Tenant Email</label>
                  <input
                    required
                    type="email"
                    placeholder="tenant@email.com"
                    value={roEmail}
                    onChange={(e) => setRoEmail(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Tenant Phone</label>
                  <input
                    required
                    placeholder="+23480..."
                    value={roPhone}
                    onChange={(e) => setRoPhone(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Tenancy Start Date</label>
                  <input
                    required
                    type="date"
                    value={roStart}
                    onChange={(e) => setRoStart(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Tenancy End Date</label>
                  <input
                    required
                    type="date"
                    value={roEnd}
                    onChange={(e) => setRoEnd(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3 tabular-nums">
                <div>
                  <label className="block font-semibold mb-1">Agreed Rent (₦)</label>
                  <input
                    required
                    type="number"
                    value={roRent}
                    onChange={(e) => setRoRent(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Service Charge (₦)</label>
                  <input
                    type="number"
                    value={roService}
                    onChange={(e) => setRoService(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Caution Deposit (₦)</label>
                  <input
                    type="number"
                    value={roDeposit}
                    onChange={(e) => setRoDeposit(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Required Tenancy Agreement Upload */}
              <div className="rounded-2xl bg-[#F6F7F3] border border-[#16845B]/40 p-4 space-y-1.5">
                <label className="block font-bold text-[#123D32]">
                  Upload Tenancy Agreement (Required — PDF, Word, or Scanned Image)
                </label>
                <p className="text-[11px] text-[#65716B]">
                  A secure link to this uploaded Tenancy Agreement will be included in the
                  invitation email sent to the tenant.
                </p>
                <input
                  required
                  type="file"
                  accept=".pdf,.doc,.docx,image/*"
                  onChange={(e) => setRoAgreementFile(e.target.files?.[0] || null)}
                  className="w-full text-xs pt-1 cursor-pointer"
                />
              </div>

              {/* Mandatory Pre-Tenancy Off-Platform Payment Confirmation */}
              <label className="flex items-start gap-2.5 rounded-2xl bg-amber-50/80 border border-amber-300 p-3.5 cursor-pointer text-amber-950">
                <input
                  required
                  type="checkbox"
                  checked={roConfirmPaid}
                  onChange={(e) => setRoConfirmPaid(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#16845B]"
                />
                <span className="font-semibold leading-relaxed">
                  I confirm that rent, service charge, caution deposit, and all other applicable
                  charges have been paid before creating this tenancy.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <ActionButton variant="outline" onClick={() => setRentOutOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton
                  type="submit"
                  disabled={!roConfirmPaid || !roAgreementFile}
                  loading={roSubmitting}
                  loadingText="Creating Tenancy & Emailing Tenant…"
                  variant="primary"
                >
                  Create Tenancy &amp; Email Invitation
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 2: UPLOAD TENANCY AGREEMENT DOCUMENT                          */}
      {/* =================================================================== */}
      {uploadAgrModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#17211D]">Upload Tenancy Agreement</h3>
              <button
                onClick={() => {
                  setModalError(null);
                  setUploadAgrModalOpen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleUploadAgreementSubmit} className="space-y-3.5">
              <div>
                <label className="block font-semibold mb-1">Select Tenancy</label>
                <select
                  required
                  value={uploadAgrTenancyId}
                  onChange={(e) => {
                    const tid = e.target.value;
                    setUploadAgrTenancyId(tid);
                    const t = tenancies.find((x) => x.id === tid);
                    if (t) {
                      setUploadAgrTitle(
                        `Tenancy Agreement — ${t.propertyName} (${t.unitNumber})`
                      );
                    }
                  }}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                >
                  {tenancies.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.tenantName} — {t.propertyName} ({t.unitNumber})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold mb-1">Document Title</label>
                <input
                  required
                  value={uploadAgrTitle}
                  onChange={(e) => setUploadAgrTitle(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  Agreement File (PDF, Word Document, or Scanned Image)
                </label>
                <input
                  required
                  type="file"
                  accept=".pdf,.doc,.docx,image/*"
                  onChange={(e) => setUploadAgrFile(e.target.files?.[0] || null)}
                  className="w-full rounded-xl border border-[#D8DFDC] p-2.5 text-xs bg-[#F6F7F3]"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Summary / Notes (Optional)</label>
                <input
                  placeholder="e.g. Signed 2026–2027 lease agreement"
                  value={uploadAgrNotes}
                  onChange={(e) => setUploadAgrNotes(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <ActionButton variant="outline" onClick={() => setUploadAgrModalOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton
                  type="submit"
                  variant="primary"
                  loading={uploadingAgr}
                  loadingText="Uploading Agreement…"
                >
                  Upload &amp; Share with Tenant
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 2B: UPLOAD OTHER TENANCY-RELATED DOCUMENT (FROM OVERVIEW)     */}
      {/* =================================================================== */}
      {uploadDocModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base text-[#17211D]">
                  Upload Tenancy-Related Document
                </h3>
                <p className="text-[11px] text-[#65716B]">
                  Attach inspection reports, guarantor forms, IDs, payment proofs, or notices to
                  this tenancy.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setUploadDocModalOpen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleUploadTenancyDocSubmit} className="space-y-3.5">
              <div>
                <label className="block font-semibold mb-1">Document Category</label>
                <select
                  value={uploadDocCategory}
                  onChange={(e) => setUploadDocCategory(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                >
                  <option value="MoveInInspection">Move-In Inspection Report</option>
                  <option value="GuarantorForm">Guarantor Form</option>
                  <option value="TenantKycId">Tenant ID / KYC Verification</option>
                  <option value="PaymentEvidence">Off-Platform Payment Proof / Bank Advice</option>
                  <option value="HouseRules">Signed Estate / House Rules</option>
                  <option value="AddendumNotice">Lease Addendum / Statutory Notice</option>
                  <option value="MoveOutChecklist">Move-Out Inspection Checklist</option>
                  <option value="OtherTenancyDocument">Other Tenancy Document</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold mb-1">Document Title</label>
                <input
                  required
                  placeholder="e.g. Signed Move-In Condition & Meter Checklist"
                  value={uploadDocTitle}
                  onChange={(e) => setUploadDocTitle(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  Select File (PDF, Word, Excel, or Image)
                </label>
                <input
                  required
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setUploadDocFile(f);
                    if (f && !uploadDocTitle.trim()) {
                      setUploadDocTitle(f.name.replace(/\.[^/.]+$/, ''));
                    }
                  }}
                  className="w-full rounded-xl border border-[#D8DFDC] p-2.5 text-xs bg-[#F6F7F3] cursor-pointer"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Notes / Description (Optional)</label>
                <input
                  placeholder="e.g. Counter-signed at apartment handover"
                  value={uploadDocNotes}
                  onChange={(e) => setUploadDocNotes(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={uploadDocShareWithTenant}
                  onChange={(e) => setUploadDocShareWithTenant(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#16845B]"
                />
                <span>
                  <strong className="text-[#17211D]">Share with Tenant in Tenant Portal</strong>
                  <span className="block text-[11px] text-[#65716B]">
                    Uncheck if this document is for internal landlord records only (e.g. internal
                    guarantor notes).
                  </span>
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <ActionButton variant="outline" onClick={() => setUploadDocModalOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton
                  type="submit"
                  variant="primary"
                  disabled={!uploadDocFile}
                  loading={uploadingDoc}
                  loadingText="Uploading Document…"
                >
                  Upload Document
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 3: RENEW TENANCY                                              */}
      {/* =================================================================== */}
      {renewTenancyTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#17211D]">
                Renew Tenancy — {renewTenancyTarget.tenantName}
              </h3>
              <button
                onClick={() => {
                  setModalError(null);
                  setRenewTenancyTarget(null);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setModalError(null);
                try {
                  const targetId = renewTenancyTarget.id;
                  await apiFetch(`/tenancies/${targetId}/renew`, {
                    method: 'POST',
                    body: JSON.stringify({
                      newStartDateUtc: new Date(`${rnStart}T00:00:00Z`).toISOString(),
                      newEndDateUtc: new Date(`${rnEnd}T23:59:59Z`).toISOString(),
                      newRentAmount: Number(rnRent),
                      newServiceChargeAmount: Number(rnService),
                      notes: 'Renewed tenancy period',
                    }),
                  });
                  setBanner(`Renewed tenancy for ${renewTenancyTarget.tenantName}.`);
                  setModalError(null);
                  setRenewTenancyTarget(null);
                  await loadAll();
                  if (selectedTenancyOverviewId === targetId) {
                    await loadTenancyOverview(targetId);
                  }
                } catch (err: any) {
                  setModalError(formatErrorMessage(err, 'Unable to renew tenancy.'));
                }
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">New Start Date</label>
                  <input
                    required
                    type="date"
                    value={rnStart}
                    onChange={(e) => setRnStart(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">New End Date</label>
                  <input
                    required
                    type="date"
                    value={rnEnd}
                    onChange={(e) => setRnEnd(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 tabular-nums">
                <div>
                  <label className="block font-semibold mb-1">New Rent (₦)</label>
                  <input
                    required
                    type="number"
                    value={rnRent}
                    onChange={(e) => setRnRent(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Service Charge (₦)</label>
                  <input
                    type="number"
                    value={rnService}
                    onChange={(e) => setRnService(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <ActionButton variant="outline" onClick={() => setRenewTenancyTarget(null)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" loadingText="Renewing…">
                  Confirm Renewal
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: EDIT TENANT INFORMATION (+ OPTIONAL RESEND INVITATION CODE)  */}
      {/* =================================================================== */}
      {editTenantTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-lg text-[#17211D] flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-[#16845B]" /> Edit Tenant Information
                </h3>
                {editTenantTarget.propertyUnitLabel && (
                  <p className="text-xs text-[#65716B] mt-0.5">
                    {editTenantTarget.propertyUnitLabel}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setEditTenantTarget(null)}
                className="p-1.5 rounded-lg text-[#65716B] hover:bg-[#F6F7F3] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleSaveEditTenant} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#17211D] mb-1">Full Name *</label>
                <input
                  required
                  type="text"
                  value={etFullName}
                  onChange={(e) => setEtFullName(e.target.value)}
                  placeholder="e.g. Chinedu Okafor"
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#17211D] mb-1">
                    Email Address *
                  </label>
                  <input
                    required
                    type="email"
                    value={etEmail}
                    onChange={(e) => setEtEmail(e.target.value)}
                    placeholder="tenant@example.com"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#17211D] mb-1">
                    Phone Number *
                  </label>
                  <input
                    required
                    type="tel"
                    value={etPhone}
                    onChange={(e) => setEtPhone(e.target.value)}
                    placeholder="+2348012345678"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#17211D] mb-1">
                  Occupation / Employer (Optional)
                </label>
                <input
                  type="text"
                  value={etOccupation}
                  onChange={(e) => setEtOccupation(e.target.value)}
                  placeholder="e.g. Software Engineer, Acme Nigeria Ltd"
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#17211D] mb-1">
                    Emergency Contact Name
                  </label>
                  <input
                    type="text"
                    value={etEmergencyName}
                    onChange={(e) => setEtEmergencyName(e.target.value)}
                    placeholder="e.g. Ada Okafor"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#17211D] mb-1">
                    Emergency Contact Phone
                  </label>
                  <input
                    type="tel"
                    value={etEmergencyPhone}
                    onChange={(e) => setEtEmergencyPhone(e.target.value)}
                    placeholder="+2348098765432"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {!editTenantTarget.portalConsentAccepted && editTenantTarget.tenancyId && (
                <label className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={etResendAfterSave}
                    onChange={(e) => setEtResendAfterSave(e.target.checked)}
                    className="mt-0.5 accent-[#16845B]"
                  />
                  <span className="text-[11.5px] text-amber-950 leading-relaxed">
                    <strong>Also resend invitation code after saving</strong> — this tenancy has
                    not been linked yet, so the invitation email will be sent to{' '}
                    <strong>{etEmail.trim() || 'the updated email'}</strong>.
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <ActionButton
                  variant="outline"
                  onClick={() => setEditTenantTarget(null)}
                  disabled={savingEditTenant}
                >
                  Cancel
                </ActionButton>
                <ActionButton
                  type="submit"
                  variant="primary"
                  loading={savingEditTenant}
                  loadingText={etResendAfterSave ? 'Saving & Resending…' : 'Saving…'}
                >
                  {etResendAfterSave && !editTenantTarget.portalConsentAccepted
                    ? 'Save & Resend Code'
                    : 'Save Changes'}
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}
      {warningDialogNode}
      {styledPromptNode}
    </div>
  );
};
