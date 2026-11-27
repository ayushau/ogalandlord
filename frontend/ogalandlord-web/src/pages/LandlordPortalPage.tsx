import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as signalR from '@microsoft/signalr';
import {
  Home,
  Building2,
  FileText,
  Wrench,
  MessageSquare,
  Megaphone,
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
  ChevronDown,
  Trash2,
  ArrowUp,
  ArrowLeft,
  FolderOpen,
  PanelLeft,
} from 'lucide-react';
import { BrandLogo } from '@shared-ui/BrandLogo';
import { ActionButton } from '@shared-ui/ActionButton';
import { PaginationBar } from '@shared-ui/PaginationBar';
import { formatCompactNaira, formatNaira } from '@shared-ui/tokens';
import {
  formatAgreementStatus,
  formatMaintenanceStatus,
  formatRoleLabel,
} from '@shared-ui/humanise';
import { API_BASE, apiFetch, HUB_URL } from '../lib/api';
import { performPlatformCheckout } from '../lib/checkout';
import { useAuth } from '../context/AuthContext';
import { PropertyApartmentManager } from '../components/PropertyApartmentManager';

type LandlordTab =
  | 'overview'
  | 'properties'
  | 'tenancies'
  | 'maintenance'
  | 'messages'
  | 'announcements'
  | 'ai'
  | 'activity'
  | 'settings';

type TenancySubView = 'ongoing' | 'expired' | 'all' | 'tenants';

export const LandlordPortalPage: React.FC = () => {
  const { user, activeOrgId, setActiveOrgId, logout } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<LandlordTab>('overview');
  const [banner, setBanner] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<any | null>(null);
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

  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');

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
  const [aiSidebarOpen, setAiSidebarOpen] = useState<boolean>(true);
  const [llProfileOpen, setLlProfileOpen] = useState<boolean>(false);
  const llProfileMenuRef = useRef<HTMLDivElement | null>(null);

  const [aiQuestion, setAiQuestion] = useState('');
  const [pendingAiQuestion, setPendingAiQuestion] = useState<string | null>(null);
  const [aiResponseStyle, setAiResponseStyle] = useState<'simple' | 'analysis'>('analysis');
  const [aiIncludeCharts, setAiIncludeCharts] = useState<boolean>(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [typingEntryId, setTypingEntryId] = useState<string | null>(null);
  const [typedChars, setTypedChars] = useState<number>(0);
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
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLlProfileOpen(false);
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
    setTypedChars(0);
  };

  const handleDeleteAiThread = (threadId: string) => {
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
  };

  useEffect(() => {
    if (!typingEntryId) return;
    const activeEntry = aiHistory.find((h) => h.id === typingEntryId);
    if (!activeEntry) {
      setTypingEntryId(null);
      return;
    }
    const fullLen = activeEntry.reply.length;
    if (typedChars >= fullLen) {
      setTypingEntryId(null);
      return;
    }
    const stepSize = Math.max(4, Math.ceil(fullLen / 95));
    const timer = window.setTimeout(() => {
      setTypedChars((prev) => Math.min(fullLen, prev + stepSize));
    }, 22);
    return () => window.clearTimeout(timer);
  }, [typingEntryId, typedChars, aiHistory]);

  useEffect(() => {
    if (tab === 'ai') {
      llChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [aiHistory.length, aiLoading, typingEntryId, tab]);

  const getOrgHeader = () => {
    const orgId = activeOrgId || user?.organisations?.[0]?.organisationId;
    return orgId ? { 'X-Organisation-Id': orgId } : {};
  };

  const loadActivityTrail = async (page = activityTrail.page, pageSize = activityTrail.pageSize) => {
    try {
      const res = await apiFetch(`/landlord/activity-trail?page=${page}&pageSize=${pageSize}`);
      setActivityTrail(res);
    } catch {
      // ignore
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
      ]);
      setDashboard(dash);
      setProperties(props || []);
      setTenancies(tens || []);
      setTenantsData(tData || { tenants: [], pendingInvitations: [] });
      setMaintenance(mnt || []);
      setConversations(convs || []);
      setAnnouncements(anns || []);
      setSubscriptionInfo(sub);
      setMyEntitlements(entData);
      setAvailablePlans(plansList || []);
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
    if (!user) {
      navigate('/login');
      return;
    }
    loadAll();
  }, [user, activeOrgId]);

  // Live Messaging Connection
  useEffect(() => {
    if (!selectedConvId) return;
    apiFetch<any[]>(`/conversations/${selectedConvId}/messages`)
      .then((m) => setMessages(m || []))
      .catch(() => {});

    const token = localStorage.getItem('ogl_access_token') || '';
    const conn = new signalR.HubConnectionBuilder()
      .withUrl(HUB_URL, { accessTokenFactory: () => token })
      .withAutomaticReconnect()
      .build();

    conn.on('ReceiveMessage', (msg) => {
      if (msg.conversationId === selectedConvId) {
        setMessages((prev) => (prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]));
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
    setRentOutOpen(true);
  };

  const handleRentOutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = allUnitsFlat.find((u) => u.id === roUnitId);
    if (!chosen) {
      setBanner('Please add a property and apartment first.');
      return;
    }
    if (!roConfirmPaid) {
      setBanner(
        'Please confirm that rent, service charge, and all other applicable charges have been paid before creating this tenancy.'
      );
      return;
    }
    if (!roAgreementFile) {
      setBanner('Please upload the Tenancy Agreement before creating the tenancy.');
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

      const token = localStorage.getItem('ogl_access_token') || '';
      const resp = await fetch(`${API_BASE}/tenancies/rent-out-with-agreement`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, ...getOrgHeader() } as Record<string, string>,
        body: fd,
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || (json && json.success === false)) {
        throw new Error(json?.message || 'Unable to create tenancy.');
      }

      const payload = json?.data ?? json;
      const inviteCode = payload?.invitationCode || '';

      setRentOutOpen(false);
      setTab('tenancies');
      setTenancySubView('ongoing');
      setBanner(
        `Tenancy created for ${roName} at ${chosen.propertyName} (${chosen.unitNumber}). Email dispatched to ${roEmail} with Invitation Code ${inviteCode} and link to "${roAgreementFile.name}".`
      );
      await loadAll();
    } catch (err: any) {
      setBanner(err.message);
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
    setUploadAgrModalOpen(true);
  };

  const handleUploadAgreementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadAgrFile || !uploadAgrTenancyId) {
      setBanner('Please choose an agreement file to upload.');
      return;
    }

    setUploadingAgr(true);
    try {
      const fd = new FormData();
      fd.append('tenancyId', uploadAgrTenancyId);
      fd.append('file', uploadAgrFile);
      if (uploadAgrTitle.trim()) fd.append('title', uploadAgrTitle.trim());
      if (uploadAgrNotes.trim()) fd.append('notes', uploadAgrNotes.trim());

      const token = localStorage.getItem('ogl_access_token') || '';
      const resp = await fetch(`${API_BASE}/agreements/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, ...getOrgHeader() } as Record<string, string>,
        body: fd,
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || (json && json.success === false)) {
        throw new Error(json?.message || 'Could not upload agreement.');
      }

      setUploadAgrModalOpen(false);
      setBanner(`Tenancy agreement "${uploadAgrFile.name}" uploaded and shared with your tenant.`);
      await loadAll();
      if (selectedTenancyOverviewId === uploadAgrTenancyId) {
        await loadTenancyOverview(uploadAgrTenancyId);
      }
    } catch (err: any) {
      setBanner(err.message);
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
    setUploadDocModalOpen(true);
  };

  const handleUploadTenancyDocSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadDocFile || !uploadDocTenancyId) {
      setBanner('Please select a tenancy document file to upload.');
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

      const token = localStorage.getItem('ogl_access_token') || '';
      const resp = await fetch(`${API_BASE}/tenancies/${uploadDocTenancyId}/documents`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, ...getOrgHeader() } as Record<string, string>,
        body: fd,
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || (json && json.success === false)) {
        throw new Error(json?.message || 'Could not upload tenancy document.');
      }

      setUploadDocModalOpen(false);
      setBanner(`Uploaded "${uploadDocTitle.trim() || uploadDocFile.name}" to this tenancy.`);
      await loadAll();
      if (selectedTenancyOverviewId === uploadDocTenancyId) {
        await loadTenancyOverview(uploadDocTenancyId);
      }
    } catch (err: any) {
      setBanner(err.message);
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
      const token = localStorage.getItem('ogl_access_token') || '';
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

  const handleDeleteTenancyDoc = async (tenancyId: string, docId: string, docTitle: string) => {
    if (!window.confirm(`Remove document "${docTitle}" from this tenancy?`)) return;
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
  };

  const handleOpenOrDownloadAgreement = async (agreementId: string) => {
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

  const askPortfolioAssistant = async (promptOverride?: string) => {
    const q = (promptOverride ?? aiQuestion).trim();
    if (!q || aiLoading) return;
    const targetThreadId = currentAiThread?.id || `thread-${Date.now()}`;
    setAiLoading(true);
    setPendingAiQuestion(q);
    if (!promptOverride) setAiQuestion('');
    try {
      const orgId = activeOrgId || user?.organisations?.[0]?.organisationId;
      // Send up to 8 full prior turns (16 messages) so multi-turn follow-ups retain full conversational context
      const priorTurns = aiHistory
        .slice(-8)
        .flatMap((h) => [
          { role: 'user', content: h.question },
          { role: 'assistant', content: h.reply },
        ]);
      const res = await apiFetch<any>('/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          assistantDomain: 'Landlord',
          message: q,
          organisationId: orgId,
          history: priorTurns,
          responseStyle: aiResponseStyle,
          includeCharts: aiIncludeCharts,
        }),
      });
      const entryId = `ll-ai-${Date.now()}`;
      const replyText = res.replyMarkdown || '';
      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const newTurn: LandlordAiTurn = {
        id: entryId,
        question: q,
        reply: replyText,
        note: res.disclaimer,
        modelUsed: res.modelUsed,
        toolsExecuted: res.toolsExecuted || [],
        responseStyle: aiResponseStyle,
        followUpPrompts: Array.isArray(res.followUpPrompts) ? res.followUpPrompts : [],
        charts: Array.isArray(res.charts) ? res.charts : [],
        askedAt: nowTime,
      };
      setAiThreads((prev) => {
        const exists = prev.some((t) => t.id === targetThreadId);
        if (!exists) {
          return [
            {
              id: targetThreadId,
              title: q.length > 42 ? `${q.slice(0, 42)}…` : q,
              updatedAt: nowTime,
              messages: [newTurn],
            },
            ...prev,
          ];
        }
        return prev.map((t) => {
          if (t.id !== targetThreadId) return t;
          const nextTitle =
            t.messages.length === 0 ? (q.length > 42 ? `${q.slice(0, 42)}…` : q) : t.title;
          return {
            ...t,
            title: nextTitle,
            updatedAt: nowTime,
            messages: [...t.messages, newTurn],
          };
        });
      });
      setTypedChars(0);
      setTypingEntryId(entryId);
    } catch (err: any) {
      setBanner(err.message);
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
    properties: 'Properties & Apartments',
    tenancies: selectedTenancyOverviewId ? 'Tenancy Overview & Documents' : 'Tenancies & Tenants',
    maintenance: 'Apartment Maintenance Requests',
    messages: 'Tenant Messages',
    announcements: 'Notices & Announcements',
    ai: 'AI Assistant',
    activity: 'Portfolio Activity Trail',
    settings: 'Annual Subscription & Team (Portal Billing)',
  };

  return (
    <div className="min-h-screen flex bg-[#F6F7F3]">
      {/* Brand Sidebar */}
      <aside className="w-64 bg-[#123D32] text-white flex flex-col shrink-0">
        <div className="p-5 border-b border-white/10">
          <Link to="/">
            <BrandLogo theme="dark" size="md" />
          </Link>
          {user && user.organisations.length > 0 && (
            <select
              value={activeOrgId || user.organisations[0].organisationId}
              onChange={(e) => setActiveOrgId(e.target.value)}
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
          {(
            [
              ['overview', Home, 'Overview', null],
              ['properties', Building2, 'Properties & Apartments', 'property_management'],
              ['tenancies', KeyRound, 'Tenancies & Tenants', 'rent_out_tenancy'],
              ['maintenance', Wrench, 'Maintenance', 'maintenance_management'],
              ['messages', MessageSquare, 'Messages', 'tenant_messaging'],
              ['announcements', Megaphone, 'Announcements', 'estate_announcements'],
              ['ai', Bot, 'AI Assistant', 'landlord_ai_assistant'],
              ['activity', History, 'Activity Trail', null],
              ['settings', Settings, 'Subscription & Team', null],
            ] as const
          ).map(([id, Icon, label, featKey]) => {
            const locked = Boolean(featKey && !hasLandlordFeature(featKey));
            return (
              <button
                key={id}
                onClick={() => {
                  setTab(id);
                  if (id === 'tenancies') setSelectedTenancyOverviewId(null);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl font-medium transition-colors cursor-pointer ${
                  tab === id
                    ? 'bg-[#16845B] text-white shadow-xs'
                    : 'text-emerald-100/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
                {locked && <Lock className="w-3.5 h-3.5 text-[#FCD34D] shrink-0" />}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 text-xs">
          <Link
            to="/house-hunting"
            className="block px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-center font-semibold transition-colors"
          >
            Switch to House Hunting →
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 lg:p-8 overflow-y-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#17211D]">{tabTitles[tab]}</h1>
            <p className="text-xs text-[#65716B]">
              {user?.organisations?.find(
                (o) => o.organisationId === (activeOrgId || user?.organisations?.[0]?.organisationId)
              )?.organisationName || 'Landlord Workspace'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {landlordEnt && (
              <button
                type="button"
                onClick={() => setTab('settings')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#D8DFDC] hover:border-[#16845B] text-xs font-bold text-[#123D32] cursor-pointer tabular-nums"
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
                Vacant)
              </ActionButton>
            )}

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
                    <Link
                      to="/house-hunting"
                      onClick={() => setLlProfileOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3]"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#16845B]" />
                      <span>Switch to House Hunting</span>
                    </Link>
                  </div>

                  <div className="pt-1 mt-1 border-t border-[#F0F3F1] px-2">
                    <button
                      type="button"
                      onClick={async () => {
                        setLlProfileOpen(false);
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

        {banner && (
          <div className="rounded-xl bg-[#E9F6EE] border border-[#16845B] px-4 py-3 text-xs font-semibold text-[#123D32] flex justify-between items-center">
            <span>{banner}</span>
            <button onClick={() => setBanner(null)} className="underline ml-4 cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {/* Package Feature Lock Notice if Current Tab Feature is Unchecked on Active Package */}
        {(() => {
          const tabFeatureMap: Partial<Record<LandlordTab, string>> = {
            properties: 'property_management',
            tenancies: 'rent_out_tenancy',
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
        {/* TAB 1: PORTFOLIO OVERVIEW                                         */}
        {/* ================================================================= */}
        {tab === 'overview' && dashboard && (
          <div className="space-y-6">
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                <div className="text-xs text-[#65716B]">Properties Managed</div>
                <div className="text-3xl font-extrabold text-[#17211D] mt-1">
                  {dashboard.totalProperties}
                </div>
                <div className="text-xs text-[#16845B] mt-1">
                  {dashboard.totalUnits} total apartments
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                <div className="text-xs text-[#65716B]">Occupied Apartments</div>
                <div className="text-3xl font-extrabold text-[#17211D] mt-1">
                  {dashboard.occupiedUnits}
                </div>
                <div className="text-xs text-[#65716B] mt-1">
                  {dashboard.occupancyRatePercent}% occupied ({dashboard.vacantUnits} vacant)
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                <div className="text-xs text-[#65716B]">Contracted Rent Roll</div>
                <div className="text-2xl font-extrabold text-[#16845B] mt-1">
                  {formatCompactNaira(dashboard.contractedAnnualRentRoll ?? 0)}
                </div>
                <div className="text-xs text-[#65716B] mt-1">
                  Settled off-platform prior to tenancy
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                <div className="text-xs text-[#65716B]">Open Maintenance &amp; Renewals</div>
                <div className="text-2xl font-extrabold text-[#123D32] mt-1">
                  {dashboard.openMaintenanceCount} Open Repair(s)
                </div>
                <div className="text-xs text-[#65716B] mt-1">
                  {dashboard.expiringTenanciesCount} tenancy(ies) expiring within 60 days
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
                  OgaLandLord is strictly for property management, AI market intelligence, and{' '}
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
                          loadingText="Closing…"
                          onClick={async () => {
                            const reason = window.prompt(
                              'Reason for ending this tenancy (e.g. Tenant moved out):',
                              'Tenancy period ended / tenant vacated apartment'
                            );
                            if (!reason) return;
                            await apiFetch(`/tenancies/${tenancyOverview.tenancy.id}/end`, {
                              method: 'POST',
                              body: JSON.stringify({ reason }),
                            });
                            setBanner(
                              `Ended tenancy for ${tenancyOverview.tenant?.fullName} and marked ${tenancyOverview.propertyAndApartment?.unitNumber} vacant.`
                            );
                            await loadAll();
                            await loadTenancyOverview(tenancyOverview.tenancy.id);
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
                        <div className="bg-[#123D32] text-white rounded-3xl p-6 sm:p-7 grid md:grid-cols-12 gap-6 items-center">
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
                            <div className="flex items-center justify-between">
                              <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
                                <UserCircle2 className="w-4 h-4 text-[#16845B]" /> Tenant
                                Information
                              </h3>
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                  tn.portalConsentAccepted
                                    ? 'bg-[#E9F6EE] text-[#16845B]'
                                    : 'bg-amber-50 text-amber-900 border border-amber-200'
                                }`}
                              >
                                {tn.portalConsentAccepted
                                  ? '✓ Portal Linked'
                                  : 'Awaiting Invitation Link'}
                              </span>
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

                            {!tn.portalConsentAccepted && tn.invitationCode && (
                              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-2">
                                <div className="font-bold text-amber-950">
                                  Pending Tenant Portal Invitation Code
                                </div>
                                <p className="text-[11px] text-amber-900">
                                  Share this code with {tn.fullName} so they can link their Tenant
                                  Portal account and confirm the agreement:
                                </p>
                                <div className="flex items-center justify-between gap-2 bg-white rounded-xl border border-amber-300 px-3 py-2">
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

                            {tn.portalConsentAccepted && tn.portalConsentAcceptedAtUtc && (
                              <div className="text-[11px] text-[#65716B]">
                                Linked to OgaLandLord Tenant Portal on{' '}
                                <strong>
                                  {new Date(tn.portalConsentAcceptedAtUtc).toLocaleDateString()}
                                </strong>
                                .
                              </div>
                            )}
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
                                      ✓ Tenant Linked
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
                                        loadingText="Closing…"
                                        onClick={async () => {
                                          const reason = window.prompt(
                                            'Reason for ending this tenancy (e.g. Tenant moved out):',
                                            'Tenancy period ended / tenant vacated apartment'
                                          );
                                          if (!reason) return;
                                          await apiFetch(`/tenancies/${t.id}/end`, {
                                            method: 'POST',
                                            body: JSON.stringify({ reason }),
                                          });
                                          setBanner(
                                            `Ended tenancy for ${t.tenantName} and marked ${t.unitNumber} vacant.`
                                          );
                                          await loadAll();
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
        {/* TAB 6: TENANCY-LINKED MAINTENANCE WITH TENANT UPLOADED PHOTOS     */}
        {/* ================================================================= */}
        {tab === 'maintenance' && (
          <div className="space-y-4">
            {maintenance.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-12 text-center text-xs text-[#65716B]">
                No maintenance requests submitted across your tenancies yet.
              </div>
            ) : (
              maintenance.map((m) => (
                <div
                  key={m.id}
                  className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-3"
                >
                  {m.isSafetyCriticalEscalated && (
                    <div className="rounded-xl bg-red-50 border border-red-300 p-3 flex items-center gap-2 text-xs font-bold text-[#991B1B]">
                      <AlertTriangle className="w-4 h-4 shrink-0" /> {m.aiUrgencyRationale}
                    </div>
                  )}

                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-[#65716B]">
                        Ref #{m.ticketNumber}
                      </span>
                      <h4 className="font-bold text-base text-[#17211D]">{m.title}</h4>
                      <p className="text-xs text-[#65716B] mt-0.5">
                        <strong>Tied Tenancy:</strong> {m.tenantName} — {m.propertyName} (
                        {m.unitNumber})
                        {m.tenancyStartUtc && m.tenancyEndUtc && (
                          <>
                            {' '}
                            · Term: {new Date(m.tenancyStartUtc).toLocaleDateString()} –{' '}
                            {new Date(m.tenancyEndUtc).toLocaleDateString()}
                          </>
                        )}
                      </p>
                      {m.aiSuggestedTrade && (
                        <p className="text-xs text-[#123D32] mt-0.5">
                          Recommended Technician: <strong>{m.aiSuggestedTrade}</strong>
                        </p>
                      )}
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[#E9F6EE] text-[#123D32] text-xs font-bold h-fit">
                      {formatMaintenanceStatus(m.status)}
                    </span>
                  </div>

                  <p className="text-xs text-[#4A5550] leading-relaxed">{m.description}</p>

                  {/* Tenant Uploaded Defect Photos */}
                  {m.photos?.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[11px] font-bold text-[#65716B] uppercase">
                        Attached Photos from Tenant ({m.photos.length})
                      </div>
                      <div className="flex flex-wrap gap-2.5">
                        {m.photos.map((ph: any) => (
                          <a
                            key={ph.id}
                            href={ph.url}
                            target="_blank"
                            rel="noreferrer"
                            className="block w-24 h-24 rounded-xl overflow-hidden border border-[#E2E7E4] hover:ring-2 hover:ring-[#16845B]"
                          >
                            <img
                              src={ph.url}
                              alt={m.title}
                              className="w-full h-full object-cover"
                            />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-2">
                    <ActionButton
                      variant="outline"
                      size="xs"
                      onClick={async () => {
                        const contractor = window.prompt(
                          'Technician / Company Name:',
                          'Kunle Technical Services'
                        );
                        if (!contractor) return;
                        await apiFetch(`/maintenance/${m.id}/assign`, {
                          method: 'POST',
                          body: JSON.stringify({
                            assigneeName: contractor,
                            tradeSpecialty: m.aiSuggestedTrade || 'Technician',
                            contactPhone: '+2348090001111',
                          }),
                        });
                        await loadAll();
                      }}
                    >
                      Assign Technician
                    </ActionButton>
                    <ActionButton
                      variant="outline"
                      size="xs"
                      onClick={async () => {
                        await apiFetch(`/maintenance/${m.id}/in-progress`, { method: 'POST' });
                        await loadAll();
                      }}
                    >
                      Mark Work Started
                    </ActionButton>
                    <ActionButton
                      variant="primary"
                      size="xs"
                      onClick={async () => {
                        const notes = window.prompt(
                          'Summary of repair completed:',
                          'Issue repaired and tested.'
                        );
                        if (!notes) return;
                        const cost = Number(window.prompt('Repair Cost (₦):', '25000') || '0');
                        await apiFetch(`/maintenance/${m.id}/resolve`, {
                          method: 'POST',
                          body: JSON.stringify({ resolutionNotes: notes, repairCost: cost }),
                        });
                        await loadAll();
                      }}
                    >
                      Mark Repair Completed
                    </ActionButton>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 7: TENANT MESSAGES                                            */}
        {/* ================================================================= */}
        {tab === 'messages' && (
          <div className="bg-white rounded-2xl border border-[#E2E7E4] grid md:grid-cols-12 min-h-[440px] overflow-hidden">
            <div className="md:col-span-4 border-r border-[#E2E7E4] p-4 space-y-2">
              <div className="font-bold text-xs uppercase text-[#65716B]">Conversations</div>
              {conversations.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedConvId(c.id)}
                  className={`w-full text-left p-3 rounded-xl text-xs font-semibold cursor-pointer ${
                    selectedConvId === c.id ? 'bg-[#E9F6EE] text-[#123D32]' : 'hover:bg-[#F6F7F3]'
                  }`}
                >
                  {c.subject}
                </button>
              ))}
            </div>
            <div className="md:col-span-8 flex flex-col justify-between p-4">
              <div className="space-y-3 overflow-y-auto max-h-80 pr-2">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3 rounded-2xl max-w-md text-xs ${
                      m.senderUserId === user?.id
                        ? 'ml-auto bg-[#123D32] text-white'
                        : 'bg-[#F6F7F3] text-[#17211D]'
                    }`}
                  >
                    <div className="font-bold text-[10px] opacity-75 mb-0.5">{m.senderName}</div>
                    <div>{m.body}</div>
                  </div>
                ))}
              </div>
              {selectedConvId && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!msgText.trim()) return;
                    await apiFetch(`/conversations/${selectedConvId}/messages`, {
                      method: 'POST',
                      body: JSON.stringify({ body: msgText }),
                    });
                    setMsgText('');
                    const refreshed = await apiFetch<any[]>(
                      `/conversations/${selectedConvId}/messages`
                    );
                    setMessages(refreshed);
                  }}
                  className="flex gap-2 pt-3 border-t border-[#E2E7E4]"
                >
                  <input
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder="Write a message to your tenant..."
                    className="flex-1 rounded-xl border border-[#D8DFDC] px-3.5 py-2 text-sm"
                  />
                  <button className="px-4 py-2 rounded-xl bg-[#16845B] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer">
                    <Send className="w-3.5 h-3.5" /> Send
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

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
          <div className="bg-white rounded-3xl border border-[#E2E7E4] overflow-hidden shadow-xs flex h-[calc(100vh-175px)] min-h-[580px]">
            {/* Left ChatGPT-Style Conversation Threads Sidebar */}
            {aiSidebarOpen && (
              <div className="w-64 bg-[#F7F9F7] border-r border-[#E2E7E4] flex flex-col shrink-0">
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
                    title="Hide chat history"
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
                            handleDeleteAiThread(thread.id);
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
            )}

            {/* Right ChatGPT-Style Main Conversation Canvas */}
            <div className="flex-1 min-w-0 flex flex-col bg-white">
              {/* Minimal Top Bar */}
              <div className="px-4 sm:px-6 py-3 border-b border-[#F0F3F1] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {!aiSidebarOpen && (
                    <button
                      type="button"
                      onClick={() => setAiSidebarOpen(true)}
                      title="Open chat history"
                      className="p-2 rounded-xl border border-[#E2E7E4] hover:bg-[#F6F7F3] text-[#123D32] cursor-pointer"
                    >
                      <PanelLeft className="w-4 h-4" />
                    </button>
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
                        Remembers context · Portfolio tools + anonymized peer-landlord intelligence
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-[11px]">
                  <span className="px-2.5 py-1 rounded-full bg-[#EAF6EE] text-[#123D32] font-bold tabular-nums">
                    Context Memory: {aiHistory.length} turn{aiHistory.length === 1 ? '' : 's'}
                  </span>
                  {!aiSidebarOpen && (
                    <button
                      type="button"
                      onClick={handleStartNewAiChat}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#D8DFDC] hover:bg-[#F6F7F3] font-bold text-[#123D32] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> New Chat
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable Centered Chat Stream */}
              <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6">
                <div className="max-w-3xl mx-auto w-full space-y-6">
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
                          roll, or compare performance against{' '}
                          <strong className="text-[#123D32]">anonymized peer landlords</strong> on
                          OgaLandLord. Conversation context is remembered automatically.
                        </p>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3 text-left max-w-2xl mx-auto pt-2">
                        {[
                          {
                            tag: 'Portfolio Availability',
                            prompt: 'How many of my apartments are available for rent right now?',
                          },
                          {
                            tag: 'Anonymized Peer Intelligence',
                            prompt:
                              'Compare my occupancy rate, rents, and service charges with anonymized peer landlords',
                          },
                          {
                            tag: 'Leases & Renewals',
                            prompt:
                              'Show all ongoing and expired tenancies and any leases expiring within 60 days',
                          },
                          {
                            tag: 'Cashflow & Maintenance',
                            prompt:
                              'Summarise my contracted annual rent roll, unpaid arrears, and open maintenance requests',
                          },
                        ].map((card) => (
                          <button
                            key={card.prompt}
                            type="button"
                            disabled={aiLoading}
                            onClick={() => askPortfolioAssistant(card.prompt)}
                            className="p-4 rounded-2xl border border-[#E2E7E4] hover:border-[#16845B] hover:bg-[#FAFBF9] transition-all cursor-pointer text-left space-y-1"
                          >
                            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#16845B]">
                              {card.tag}
                            </div>
                            <div className="text-xs font-semibold text-[#17211D] leading-snug">
                              {card.prompt}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {aiHistory.map((entry) => {
                    const isTyping = typingEntryId === entry.id;
                    const visibleReply = isTyping ? entry.reply.slice(0, typedChars) : entry.reply;
                    const visibleLines = visibleReply.split('\n');

                    return (
                      <div key={entry.id} className="space-y-5">
                        {/* User Prompt Pill */}
                        <div className="flex justify-end">
                          <div className="max-w-[82%] rounded-3xl bg-[#F0F3F1] text-[#17211D] px-5 py-3 text-xs sm:text-sm font-medium leading-relaxed">
                            {entry.question}
                          </div>
                        </div>

                        {/* Assistant Open-Canvas Turn */}
                        <div className="flex items-start gap-3.5">
                          <div className="w-8 h-8 rounded-full bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0 mt-0.5">
                            <Bot className="w-4 h-4" />
                          </div>
                          <div className="flex-1 min-w-0 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded-md bg-[#F6F7F3] border border-[#E2E7E4] font-bold text-[#123D32]">
                                  {entry.responseStyle === 'simple'
                                    ? 'Simple'
                                    : 'Detailed Analysis'}
                                </span>
                                {(entry.toolsExecuted || []).map((tName) => (
                                  <span
                                    key={tName}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EAF6EE] text-[#123D32] font-semibold"
                                  >
                                    <CheckCircle2 className="w-2.5 h-2.5 text-[#16845B]" />
                                    {tName.replace(/^get_landlord_/, '').replace(/_/g, ' ')}
                                  </span>
                                ))}
                              </div>
                              <div className="flex items-center gap-2">
                                {isTyping && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTypedChars(entry.reply.length);
                                      setTypingEntryId(null);
                                    }}
                                    className="text-[10.5px] font-bold text-[#16845B] hover:underline cursor-pointer"
                                  >
                                    Skip typing
                                  </button>
                                )}
                                {entry.modelUsed && (
                                  <span className="font-mono text-[#65716B]">
                                    {entry.modelUsed}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="space-y-2 text-xs sm:text-sm text-[#17211D] leading-relaxed">
                              {visibleLines.map((raw, lIdx) => {
                                const line = raw.trim();
                                const isLastVisibleLine =
                                  isTyping && lIdx === visibleLines.length - 1;
                                const cursorNode = isLastVisibleLine ? (
                                  <span className="inline-block w-1.5 h-4 ml-0.5 align-middle bg-[#16845B] animate-pulse" />
                                ) : null;

                                if (!line)
                                  return (
                                    <div key={lIdx} className="h-1">
                                      {cursorNode}
                                    </div>
                                  );
                                if (line.startsWith('#')) {
                                  return (
                                    <div
                                      key={lIdx}
                                      className="font-extrabold text-[#123D32] pt-2"
                                    >
                                      {line.replace(/^#{1,4}\s+/, '').replace(/\*\*/g, '')}
                                      {cursorNode}
                                    </div>
                                  );
                                }
                                const formatted = line
                                  .split(/(\*\*[^*]+\*\*)/g)
                                  .map((seg, sIdx) =>
                                    seg.startsWith('**') && seg.endsWith('**') ? (
                                      <strong key={sIdx} className="font-extrabold text-[#123D32]">
                                        {seg.slice(2, -2)}
                                      </strong>
                                    ) : (
                                      <React.Fragment key={sIdx}>{seg}</React.Fragment>
                                    )
                                  );
                                if (line.startsWith('**Deterministic Answer:**')) {
                                  return (
                                    <div
                                      key={lIdx}
                                      className="rounded-2xl bg-[#EAF6EE] border border-[#16845B]/35 p-3.5 text-[#123D32]"
                                    >
                                      {formatted}
                                      {cursorNode}
                                    </div>
                                  );
                                }
                                if (line.startsWith('- ') || line.startsWith('* ')) {
                                  return (
                                    <div key={lIdx} className="flex items-start gap-2 pl-1">
                                      <span className="w-1.5 h-1.5 rounded-full bg-[#16845B] mt-2 shrink-0" />
                                      <span>
                                        {formatted}
                                        {cursorNode}
                                      </span>
                                    </div>
                                  );
                                }
                                return (
                                  <p key={lIdx}>
                                    {formatted}
                                    {cursorNode}
                                  </p>
                                );
                              })}
                            </div>

                            {!isTyping &&
                              Array.isArray(entry.charts) &&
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

                            {!isTyping &&
                              Array.isArray(entry.followUpPrompts) &&
                              entry.followUpPrompts.length > 0 && (
                                <div className="pt-2 space-y-2">
                                  <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#65716B] flex items-center gap-1">
                                    <Sparkles className="w-3 h-3 text-[#16845B]" /> Follow-ups
                                    (Portfolio &amp; Anonymized Peer Benchmarks)
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {entry.followUpPrompts.map((fp) => (
                                      <button
                                        key={fp}
                                        type="button"
                                        disabled={aiLoading}
                                        onClick={() => askPortfolioAssistant(fp)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F6F7F3] hover:bg-[#EAF6EE] text-[#17211D] hover:text-[#123D32] border border-[#E2E7E4] hover:border-[#16845B] text-xs font-medium cursor-pointer transition-colors text-left disabled:opacity-50"
                                      >
                                        <span>{fp}</span>
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {aiLoading && pendingAiQuestion && (
                    <div className="space-y-5">
                      <div className="flex justify-end">
                        <div className="max-w-[82%] rounded-3xl bg-[#F0F3F1] text-[#17211D] px-5 py-3 text-xs sm:text-sm font-medium">
                          {pendingAiQuestion}
                        </div>
                      </div>
                      <div className="flex items-center gap-3.5">
                        <div className="w-8 h-8 rounded-full bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0">
                          <Bot className="w-4 h-4 animate-pulse" />
                        </div>
                        <div className="text-xs font-semibold text-[#65716B] flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-[#16845B] animate-ping" />
                          Analyzing portfolio &amp; anonymized peer benchmarks…
                        </div>
                      </div>
                    </div>
                  )}

                  <div ref={llChatEndRef} />
                </div>
              </div>

              {/* ChatGPT-Style Bottom Rounded Composer Pill */}
              <div className="px-4 sm:px-6 pb-4 pt-2 bg-white">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    askPortfolioAssistant();
                  }}
                  className="max-w-3xl mx-auto rounded-3xl border border-[#D8DFDC] focus-within:border-[#16845B] bg-[#FAFBF9] shadow-xs p-3 space-y-2 transition-colors"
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
                    placeholder="Message AI Assistant about your portfolio or anonymized peer-landlord benchmarks…"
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
                  Grounded in your portfolio records and anonymized peer-landlord aggregates on
                  OgaLandLord. Other landlords&apos; identities are never disclosed.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 10: READABLE PORTFOLIO ACTIVITY TRAIL                         */}
        {/* ================================================================= */}
        {tab === 'activity' && (
          <div className="bg-white rounded-2xl border border-[#E2E7E4] overflow-hidden">
            <div className="p-5 border-b border-[#E2E7E4]">
              <h2 className="font-bold text-base text-[#17211D]">
                Portfolio Activity &amp; Audit Trail
              </h2>
              <p className="text-xs text-[#65716B]">
                Clear, everyday record of actions taken across your properties, apartments,
                tenancies, agreements, payments, and maintenance.
              </p>
            </div>

            <div className="divide-y divide-[#E2E7E4]">
              {(activityTrail.items || []).length === 0 ? (
                <div className="p-10 text-center text-xs text-[#65716B]">
                  No activity recorded yet.
                </div>
              ) : (
                (activityTrail.items || []).map((item: any) => (
                  <div
                    key={item.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#F6F7F3]/50"
                  >
                    <div className="flex items-start gap-3">
                      <span className="px-2.5 py-1 rounded-lg bg-[#E9F6EE] text-[#123D32] font-bold shrink-0">
                        {item.category}
                      </span>
                      <div>
                        <div className="font-semibold text-sm text-[#17211D]">{item.summary}</div>
                        <div className="text-[#65716B] mt-0.5">Performed by {item.actorName}</div>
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
                <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
                  {availablePlans.map((p) => {
                    const isCurrent =
                      landlordEnt?.planId === p.id ||
                      subscriptionInfo?.subscription?.subscriptionPlanId === p.id;
                    const catalog = myEntitlements?.featureCatalog?.landlord || [];
                    const enabledSet = new Set<string>(p.enabledFeatures || []);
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
                          loadingText="Activating Package…"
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
                            const out = await performPlatformCheckout({
                              purpose: 'LandlordSubscription',
                              amount: p.annualPrice,
                              provider: 'Paystack',
                              organisationId: orgId,
                              subscriptionPlanId: p.id,
                            });
                            if (out.redirectedToLiveGateway) return;
                            setBanner(
                              `Annual package '${p.name}' (${formatNaira(p.annualPrice)}/yr) activated.`
                            );
                            await loadAll();
                          }}
                        >
                          {isCurrent
                            ? p.isFreemium
                              ? 'Active Freemium'
                              : 'Renew Annual Plan'
                            : p.isFreemium
                            ? 'Switch to Freemium'
                            : `Upgrade to ${p.name}`}
                        </ActionButton>
                      </div>
                    );
                  })}
                </div>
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
                onClick={() => setRentOutOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Prominent Off-Platform Payment Warning */}
            <div className="rounded-2xl bg-amber-50 border border-amber-300 p-4 flex items-start gap-3 text-xs text-amber-950">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                <div className="font-extrabold text-amber-950">
                  Important: Ensure Rent &amp; Other Charges Have Been Paid First
                </div>
                <p>
                  OgaLandLord is <strong>not</strong> used to collect rent, service charge, caution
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
                onClick={() => setUploadAgrModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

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
                onClick={() => setUploadDocModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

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
                onClick={() => setRenewTenancyTarget(null)}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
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
                setRenewTenancyTarget(null);
                await loadAll();
                if (selectedTenancyOverviewId === targetId) {
                  await loadTenancyOverview(targetId);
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
    </div>
  );
};
