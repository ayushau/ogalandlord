import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Users,
  Building2,
  Home,
  CreditCard,
  FileSpreadsheet,
  Sliders,
  Plug,
  ShieldAlert,
  Cpu,
  ScrollText,
  LogOut,
  UserCircle2,
  ChevronDown,
  CheckCircle2,
  Ban,
  Plus,
  Edit3,
  Download,
  RefreshCw,
  Power,
  X,
  TrendingUp,
  Lock,
  Mail,
  ShieldCheck,
  Eye,
  EyeOff,
  ArrowRight,
  KeyRound,
  ExternalLink,
  Database,
  Zap,
  Sparkles,
  Settings,
  Briefcase,
  Smartphone,
  Activity,
  Palette,
} from 'lucide-react';
import { BrandLogo } from '@shared-ui/BrandLogo';
import { resolveRuntimeApiBase } from '@shared-ui/runtimeConfig';
import { ActionButton, GlobalButtonProgressEnhancer } from '@shared-ui/ActionButton';
import { PaginationBar } from '@shared-ui/PaginationBar';
import {
  GlobalStyledAlertHost,
  ModalErrorAlert,
  StatusBanner,
  formatErrorMessage,
  parseApiErrorResponse,
} from '@shared-ui/StatusBanner';
import { formatCompactNaira, formatNaira } from '@shared-ui/tokens';
import { AdminDataTable, Select2Single } from './components/AdminDataTable';
import { SystemHealthAndMetricsView } from './components/SystemHealthAndMetricsView';
import { BrandAndThemeSetup } from './components/BrandAndThemeSetup';

function withAdminSuspense<P extends object>(
  LazyComp: React.LazyExoticComponent<React.ComponentType<P>>
): React.FC<P> {
  const Wrapped: React.FC<P> = (props) => (
    <Suspense
      fallback={
        <div className="py-16 flex items-center justify-center text-sm text-[#65716B]">
          <RefreshCw className="w-4 h-4 mr-2 animate-spin text-[#16845B]" />
          Loading module...
        </div>
      }
    >
      <LazyComp {...props} />
    </Suspense>
  );
  return Wrapped;
}

const LookupAndLocationsSetup = withAdminSuspense(
  lazy(() =>
    import('./components/LookupAndLocationsSetup').then((m) => ({
      default: m.LookupAndLocationsSetup,
    }))
  )
);
const EnvironmentAndLivePaymentsSetup = withAdminSuspense(
  lazy(() =>
    import('./components/EnvironmentAndLivePaymentsSetup').then((m) => ({
      default: m.EnvironmentAndLivePaymentsSetup,
    }))
  )
);
const MobileAppLinksSetup = withAdminSuspense(
  lazy(() =>
    import('./components/MobileAppLinksSetup').then((m) => ({
      default: m.MobileAppLinksSetup,
    }))
  )
);
const DataConnectorsSetup = withAdminSuspense(
  lazy(() =>
    import('./components/DataConnectorsSetup').then((m) => ({
      default: m.DataConnectorsSetup,
    }))
  )
);
const AiTestGroundSetup = withAdminSuspense(
  lazy(() =>
    import('./components/AiTestGroundSetup').then((m) => ({
      default: m.AiTestGroundSetup,
    }))
  )
);
const AiSetupView = withAdminSuspense(
  lazy(() => import('./components/AiSetupView').then((m) => ({ default: m.AiSetupView })))
);
const AiProfitModule = withAdminSuspense(
  lazy(() => import('./components/AiProfitModule').then((m) => ({ default: m.AiProfitModule })))
);
const AiUsageReportSetup = withAdminSuspense(
  lazy(() =>
    import('./components/AiUsageReportSetup').then((m) => ({
      default: m.AiUsageReportSetup,
    }))
  )
);

const API_BASE = resolveRuntimeApiBase(import.meta.env.VITE_API_BASE_URL, 'http://localhost:5088/api/v1');

async function adminFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token =
    sessionStorage.getItem('ogl_admin_token') || localStorage.getItem('ogl_admin_token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch (networkErr) {
    throw new Error(formatErrorMessage(networkErr));
  }

  if (res.status === 401 && !path.startsWith('/auth/login')) {
    sessionStorage.removeItem('ogl_admin_token');
    sessionStorage.removeItem('ogl_admin_user');
    localStorage.removeItem('ogl_admin_token');
    localStorage.removeItem('ogl_admin_user');
    window.dispatchEvent(new Event('ogl:admin-unauthorized'));
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || (json && json.success === false)) {
    throw new Error(parseApiErrorResponse(json, res.status, 'Admin console request failed.'));
  }
  return json?.data !== undefined ? json.data : json;
}

type AdminSection =
  | 'analytics'
  | 'system-health'
  | 'brand-theme'
  | 'environment-payments'
  | 'mobile-app-links'
  | 'fees-subscriptions'
  | 'landlords'
  | 'tenants'
  | 'properties'
  | 'apartments'
  | 'lookup-setup'
  | 'financial-reports'
  | 'moderation'
  | 'connectors'
  | 'ai-setup'
  | 'ai-profit'
  | 'ai-test-ground'
  | 'valuation-rules'
  | 'users'
  | 'ai'
  | 'audit';

interface AdminNavItem {
  id: AdminSection;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  pageTitle: string;
}

interface AdminNavGroup {
  groupKey: string;
  groupLabel: string;
  parentIcon: React.ComponentType<{ className?: string }>;
  items: AdminNavItem[];
}

const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    groupKey: 'executive-finance',
    groupLabel: 'Executive & Finance',
    parentIcon: TrendingUp,
    items: [
      {
        id: 'analytics',
        icon: BarChart3,
        label: 'Analytics Dashboard',
        pageTitle: 'Analytics Dashboard',
      },
      {
        id: 'financial-reports',
        icon: FileSpreadsheet,
        label: 'Financial Reports',
        pageTitle: 'Financial Reports',
      },
      {
        id: 'fees-subscriptions',
        icon: CreditCard,
        label: 'Subscription Packages',
        pageTitle: 'Subscription Packages',
      },
    ],
  },
  {
    groupKey: 'portfolio-marketplace',
    groupLabel: 'Property & Marketplace',
    parentIcon: Building2,
    items: [
      {
        id: 'landlords',
        icon: Briefcase,
        label: 'Landlords Listing',
        pageTitle: 'Landlords Listing',
      },
      {
        id: 'tenants',
        icon: Users,
        label: 'Tenants Listing',
        pageTitle: 'Tenants Listing',
      },
      {
        id: 'properties',
        icon: Building2,
        label: 'Properties Listing',
        pageTitle: 'Properties Listing',
      },
      {
        id: 'apartments',
        icon: Home,
        label: 'Apartments Listing',
        pageTitle: 'Apartments Listing',
      },
      {
        id: 'moderation',
        icon: ShieldAlert,
        label: 'Marketplace Moderation',
        pageTitle: 'Marketplace Moderation',
      },
    ],
  },
  {
    groupKey: 'ai-intelligence',
    groupLabel: 'AI & Data Intelligence',
    parentIcon: Sparkles,
    items: [
      {
        id: 'ai-setup',
        icon: Settings,
        label: 'AI Setup',
        pageTitle: 'AI Setup (LLM Engines, Profit Margin %, Credit Pricing & OANDA FX)',
      },
      {
        id: 'ai-profit',
        icon: TrendingUp,
        label: 'AI Profit',
        pageTitle: 'AI Profit & Provider Margin Ledger',
      },
      {
        id: 'connectors',
        icon: Plug,
        label: 'Data Connectors (AI)',
        pageTitle: 'Data Connectors (AI House-Hunting)',
      },
      {
        id: 'ai-test-ground',
        icon: Sparkles,
        label: 'AI Test Ground',
        pageTitle: 'AI Test Ground (Interactive Search & Match Bot)',
      },
      {
        id: 'ai',
        icon: Cpu,
        label: 'AI Usage & Telemetry',
        pageTitle: 'AI Usage & Telemetry',
      },
    ],
  },
  {
    groupKey: 'platform-config',
    groupLabel: 'Platform Configuration',
    parentIcon: Sliders,
    items: [
      {
        id: 'lookup-setup',
        icon: Database,
        label: 'Lookups & Locations',
        pageTitle: 'Lookups & Locations Setup',
      },
      {
        id: 'valuation-rules',
        icon: Sliders,
        label: 'Valuation Thresholds',
        pageTitle: 'Valuation Thresholds',
      },
      {
        id: 'system-health',
        icon: Activity,
        label: 'System Health & Metrics',
        pageTitle: 'Live System Health, Readiness & Metrics',
      },
      {
        id: 'brand-theme',
        icon: Palette,
        label: 'Brand & Design Theme',
        pageTitle: 'Brand Identity, Uniform Logo & System Theme',
      },
      {
        id: 'environment-payments',
        icon: Zap,
        label: 'Dev / Live & Payments',
        pageTitle: 'Dev / Live & Payments',
      },
      {
        id: 'mobile-app-links',
        icon: Smartphone,
        label: 'Mobile App Store Links',
        pageTitle: 'Mobile App Store Links (Google Play & Apple App Store)',
      },
    ],
  },
  {
    groupKey: 'security-governance',
    groupLabel: 'Security & Governance',
    parentIcon: ShieldCheck,
    items: [
      {
        id: 'users',
        icon: KeyRound,
        label: 'Users & MFA Security',
        pageTitle: 'Users & MFA Security',
      },
      {
        id: 'audit',
        icon: ScrollText,
        label: 'Audit & Outbox Logs',
        pageTitle: 'Audit & Outbox Logs',
      },
    ],
  },
];

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(
    () => sessionStorage.getItem('ogl_admin_token') || localStorage.getItem('ogl_admin_token')
  );
  const [runtimeMode, setRuntimeMode] = useState<'Development' | 'Live'>('Development');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  useEffect(() => {
    const onUnauthorized = () => {
      setAdminUser(null);
      setToken(null);
    };
    window.addEventListener('ogl:admin-unauthorized', onUnauthorized);
    return () => window.removeEventListener('ogl:admin-unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    adminFetch<any>('/system/runtime-mode')
      .then((rm) => {
        const isLive = Boolean(rm?.isLiveMode);
        setRuntimeMode(isLive ? 'Live' : 'Development');
        if (isLive && !token) {
          setEmail('');
          setPassword('');
          setMfaCode('');
        }
      })
      .catch(() => {});
  }, [token]);

  const [section, setSection] = useState<AdminSection>('analytics');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    const parentGroup = ADMIN_NAV_GROUPS.find((g) => g.items.some((item) => item.id === section));
    if (parentGroup && collapsedGroups[parentGroup.groupKey]) {
      setCollapsedGroups((prev) => ({ ...prev, [parentGroup.groupKey]: false }));
    }
  }, [section]);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [adminUser, setAdminUser] = useState<{
    firstName?: string;
    lastName?: string;
    email?: string;
  } | null>(() => {
    try {
      const cached =
        sessionStorage.getItem('ogl_admin_user') || localStorage.getItem('ogl_admin_user');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Analytics & Core Governance Data
  const [analytics, setAnalytics] = useState<any | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [connectors, setConnectors] = useState<any>({ sources: [], connectors: [] });
  const [valRule, setValRule] = useState<any | null>(null);
  const [aiUsage, setAiUsage] = useState<any>({ requests: [], usage: [], toolExecutions: [] });
  const [auditData, setAuditData] = useState<any>({
    auditLogs: [],
    availableModules: [],
    availableUsers: [],
    securityEvents: [],
    outboxMessages: [],
  });
  const [auditModuleFilter, setAuditModuleFilter] = useState<string>('');
  const [auditUserFilter, setAuditUserFilter] = useState<string>('');
  const [auditFromDate, setAuditFromDate] = useState<string>('');
  const [auditToDate, setAuditToDate] = useState<string>('');
  const [auditLoading, setAuditLoading] = useState<boolean>(false);

  // Subscription Packages & Tenant AI Credit Pricing State
  const [plans, setPlans] = useState<any[]>([]);
  const [adminCreditPriceNgn, setAdminCreditPriceNgn] = useState<number>(50);
  const [adminMinCreditPurchase, setAdminMinCreditPurchase] = useState<number>(10);
  const [featureCatalog, setFeatureCatalog] = useState<{ landlord: any[]; tenant: any[] }>({
    landlord: [],
    tenant: [],
  });
  const [adminStates, setAdminStates] = useState<any[]>([]);
  const [orgSubs, setOrgSubs] = useState<any>({
    items: [],
    page: 1,
    pageSize: 8,
    totalCount: 0,
    totalPages: 1,
  });
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<any | null>(null);
  const [planForm, setPlanForm] = useState({
    name: '',
    code: '',
    audience: 'Landlord' as 'Landlord' | 'Tenant',
    isFreemium: false,
    description: '',
    annualPrice: 250000,
    maxProperties: 15,
    maxUnits: 80,
    maxStaffAccounts: 5,
    monthlyAiRequestsAllowance: 250,
    activeMarketplaceListingsAllowance: 30,
    storageQuotaMb: 5120,
    validityDays: 30,
    includedActiveRequests: 2,
    includesAdvancedReports: true,
    enabledFeatures: [] as string[],
    sortOrder: 10,
    isActive: true,
  });
  const [assignSubOrg, setAssignSubOrg] = useState<any | null>(null);
  const [assignPlanId, setAssignPlanId] = useState('');
  const [assignYears, setAssignYears] = useState(1);

  // Paginated Landlords State
  const [landlordsData, setLandlordsData] = useState<any>({
    items: [],
    page: 1,
    pageSize: 1000,
    totalCount: 0,
    totalPages: 1,
  });

  // Paginated Tenants State
  const [tenantsData, setTenantsData] = useState<any>({
    summary: null,
    items: [],
    page: 1,
    pageSize: 1000,
    totalCount: 0,
    totalPages: 1,
  });

  // Paginated Properties State
  const [propsData, setPropsData] = useState<any>({
    items: [],
    page: 1,
    pageSize: 1000,
    totalCount: 0,
    totalPages: 1,
  });

  // Paginated Apartments State
  const [aptsData, setAptsData] = useState<any>({
    items: [],
    page: 1,
    pageSize: 1000,
    totalCount: 0,
    totalPages: 1,
  });

  // Financial Reports State
  const [finReport, setFinReport] = useState<any | null>(null);

  // Moderation Paginated State
  const [moderation, setModeration] = useState<any>({
    listings: [],
    reports: [],
    page: 1,
    pageSize: 1000,
    totalCount: 0,
    totalPages: 1,
  });

  const loadLandlords = async (page = 1, pageSize = 50) => {
    const q = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    const res = await adminFetch(`/admin/landlords?${q.toString()}`);
    setLandlordsData(res);
  };

  const loadTenants = async (page = 1, pageSize = 50) => {
    const q = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    const res = await adminFetch(`/admin/tenants?${q.toString()}`);
    setTenantsData(res);
  };

  const loadProperties = async (page = 1, pageSize = 50) => {
    const q = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    const res = await adminFetch(`/admin/properties?${q.toString()}`);
    setPropsData(res);
  };

  const loadApartments = async (page = 1, pageSize = 50) => {
    const q = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    const res = await adminFetch(`/admin/apartments?${q.toString()}`);
    setAptsData(res);
  };

  const loadFinancialReport = async (page = 1, pageSize = 50) => {
    const q = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    const res = await adminFetch(`/admin/reports/financial?${q.toString()}`);
    setFinReport(res);
  };

  const loadModeration = async (page = 1, pageSize = 50) => {
    const res = await adminFetch(
      `/admin/listings/moderation?page=${page}&pageSize=${pageSize}`
    );
    setModeration(res);
  };

  const loadOrgSubscriptions = async (page = 1, pageSize = 50) => {
    const res = await adminFetch(
      `/admin/subscriptions/organisations?page=${page}&pageSize=${pageSize}`
    );
    setOrgSubs(res);
  };

  const loadAuditLogs = async (overrides?: {
    module?: string;
    user?: string;
    fromDate?: string;
    toDate?: string;
  }) => {
    const mod = overrides?.module !== undefined ? overrides.module : auditModuleFilter;
    const usr = overrides?.user !== undefined ? overrides.user : auditUserFilter;
    const from = overrides?.fromDate !== undefined ? overrides.fromDate : auditFromDate;
    const to = overrides?.toDate !== undefined ? overrides.toDate : auditToDate;

    const q = new URLSearchParams({ limit: '1000' });
    if (mod) q.set('module', mod);
    if (usr) q.set('user', usr);
    if (from) q.set('fromUtc', from);
    if (to) q.set('toUtc', to);

    setAuditLoading(true);
    try {
      const aud = await adminFetch(`/admin/audit-logs?${q.toString()}`);
      setAuditData(
        aud || {
          auditLogs: [],
          availableModules: [],
          availableUsers: [],
          securityEvents: [],
          outboxMessages: [],
        }
      );
    } finally {
      setAuditLoading(false);
    }
  };

  const loadAllConsoleData = async () => {
    try {
      const [an, us, conn, vr, pl, featCat, stList, ai, aud, creditCfg, me] = await Promise.all([
        adminFetch('/admin/analytics'),
        adminFetch<any[]>('/admin/users'),
        adminFetch('/admin/connectors'),
        adminFetch('/admin/valuation-rules'),
        adminFetch<any[]>('/admin/subscriptions/plans'),
        adminFetch<any>('/subscriptions/feature-catalog').catch(() => ({ landlord: [], tenant: [] })),
        adminFetch<any[]>('/lookups/states').catch(() => []),
        adminFetch('/admin/ai-usage'),
        adminFetch('/admin/audit-logs?limit=200'),
        adminFetch<any>('/ai-credits/config').catch(() => ({ pricePerCreditNgn: 50, minCreditPurchase: 10 })),
        adminFetch<any>('/auth/me').catch(() => null),
      ]);
      if (me) {
        setAdminUser(me);
        sessionStorage.setItem('ogl_admin_user', JSON.stringify(me));
      }
      if (creditCfg?.pricePerCreditNgn) setAdminCreditPriceNgn(Number(creditCfg.pricePerCreditNgn));
      if (creditCfg?.minCreditPurchase) setAdminMinCreditPurchase(Number(creditCfg.minCreditPurchase));
      setAnalytics(an);
      setUsers(us || []);
      setConnectors(conn || { sources: [], connectors: [] });
      setValRule(vr);
      setPlans(pl || []);
      setFeatureCatalog({
        landlord: featCat?.landlord || [],
        tenant: featCat?.tenant || [],
      });
      setAdminStates(stList || []);
      const landlordPlans = (pl || []).filter((x: any) => x.audience !== 'Tenant');
      if (landlordPlans.length > 0 && !assignPlanId) setAssignPlanId(landlordPlans[0].id);
      setAiUsage(ai || { requests: [], usage: [], toolExecutions: [] });
      setAuditData(aud || { auditLogs: [], securityEvents: [], outboxMessages: [] });

      await Promise.all([
        loadLandlords(1, 50),
        loadTenants(1, 50),
        loadProperties(1, 50),
        loadApartments(1, 50),
        loadFinancialReport(1, 50),
        loadModeration(1, 50),
        loadOrgSubscriptions(1, 50),
      ]);
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  useEffect(() => {
    if (token) loadAllConsoleData();
  }, [token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await adminFetch<any>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ emailOrPhone: email, password, mfaCode, platform: 'admin-web' }),
      });
      if (
        !res.user?.globalRoles?.includes('PlatformAdministrator') &&
        !res.user?.globalRoles?.includes('SupportAdministrator')
      ) {
        throw new Error(
          'Privileged PlatformAdministrator or SupportAdministrator role is required for this console.'
        );
      }
      sessionStorage.setItem('ogl_admin_token', res.accessToken);
      localStorage.removeItem('ogl_admin_token');
      if (res.user) {
        setAdminUser(res.user);
        sessionStorage.setItem('ogl_admin_user', JSON.stringify(res.user));
        localStorage.removeItem('ogl_admin_user');
      }
      setToken(res.accessToken);
    } catch (err: any) {
      setLoginError(err.message);
    } finally {
      setLoginLoading(false);
    }
  };

  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    setModalError(null);
  }, [planModalOpen, assignSubOrg]);

  const openCreatePlanModal = (defaultAudience: 'Landlord' | 'Tenant' = 'Landlord') => {
    setModalError(null);
    setEditingPlan(null);
    const defaultFeatures =
      defaultAudience === 'Tenant'
        ? (featureCatalog.tenant || []).map((f: any) => f.key)
        : (featureCatalog.landlord || []).map((f: any) => f.key);
    setPlanForm({
      name: '',
      code: '',
      audience: defaultAudience,
      isFreemium: false,
      description: '',
      annualPrice: defaultAudience === 'Tenant' ? 15000 : 250000,
      maxProperties: defaultAudience === 'Tenant' ? 0 : 15,
      maxUnits: defaultAudience === 'Tenant' ? 0 : 80,
      maxStaffAccounts: defaultAudience === 'Tenant' ? 0 : 5,
      monthlyAiRequestsAllowance: defaultAudience === 'Tenant' ? 50 : 250,
      activeMarketplaceListingsAllowance: defaultAudience === 'Tenant' ? 0 : 30,
      storageQuotaMb: defaultAudience === 'Tenant' ? 1024 : 5120,
      validityDays: defaultAudience === 'Tenant' ? 30 : 365,
      includedActiveRequests: defaultAudience === 'Tenant' ? 2 : 0,
      includesAdvancedReports: defaultAudience === 'Landlord',
      enabledFeatures: defaultFeatures,
      sortOrder: (plans?.length || 4) + 1,
      isActive: true,
    });
    setPlanModalOpen(true);
  };

  const openEditPlanModal = (p: any) => {
    setModalError(null);
    setEditingPlan(p);
    const aud: 'Landlord' | 'Tenant' = p.audience === 'Tenant' ? 'Tenant' : 'Landlord';
    setPlanForm({
      name: p.name,
      code: p.code,
      audience: aud,
      isFreemium: Boolean(p.isFreemium),
      description: p.description,
      annualPrice: p.isFreemium ? 0 : p.annualPrice,
      maxProperties: p.maxProperties ?? 0,
      maxUnits: p.maxUnits ?? 0,
      maxStaffAccounts: p.maxStaffAccounts ?? 0,
      monthlyAiRequestsAllowance: p.monthlyAiRequestsAllowance ?? 0,
      activeMarketplaceListingsAllowance: p.activeMarketplaceListingsAllowance ?? 0,
      storageQuotaMb: p.storageQuotaMb ?? 1024,
      validityDays: p.validityDays ?? (aud === 'Tenant' ? 30 : 365),
      includedActiveRequests: p.includedActiveRequests ?? (aud === 'Tenant' ? 2 : 0),
      includesAdvancedReports: Boolean(p.includesAdvancedReports),
      enabledFeatures: Array.isArray(p.enabledFeatures) ? [...p.enabledFeatures] : [],
      sortOrder: p.sortOrder ?? 10,
      isActive: Boolean(p.isActive),
    });
    setPlanModalOpen(true);
  };

  const handleExportFinancialCsv = async () => {
    const res = await fetch(`${API_BASE}/admin/reports/financial/export-csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ogalandlord-financial-report-${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
    setBanner('Financial report CSV exported.');
  };

  if (!token) {
    return (
      <div className="relative min-h-screen flex flex-col justify-between overflow-hidden ogl-hero-gradient text-white">
        <GlobalButtonProgressEnhancer />

        {/* Layered Landing-Page Architectural Backdrop & Ambient Glows */}
        <div className="absolute inset-0 ogl-hero-grid pointer-events-none" />
        <div
          className="hidden lg:block absolute inset-y-0 right-0 w-[50%] bg-cover bg-center opacity-30 mix-blend-luminosity pointer-events-none"
          style={{
            backgroundImage:
              "url('https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=1400&q=80')",
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0B2F26] via-[#123D32]/92 to-[#075B3D]/78 pointer-events-none" />
        <div className="absolute -top-28 -left-24 w-96 h-96 rounded-full bg-[#16845B]/25 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-28 right-12 w-96 h-96 rounded-full bg-[#D9A441]/15 blur-3xl pointer-events-none" />

        {/* Top Executive Header Bar */}
        <header className="relative z-10 border-b border-white/10 bg-black/10 backdrop-blur-xs">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandLogo theme="dark" size="md" />
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#D9A441]/20 border border-[#D9A441]/35 text-[#FCD34D] text-[11px] font-bold uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5" /> Governance Console
              </span>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-white/15 text-xs text-emerald-100">
                <span className="w-2 h-2 rounded-full bg-[#34D399] animate-pulse" />
                MFA &amp; Audit Guard Active
              </span>
              <a
                href="http://127.0.0.1:5173"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-semibold text-white transition-colors"
              >
                Public Portal <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </header>

        {/* Main Split Hero + Elevated Admin Login Card */}
        <main className="relative z-10 flex-1 flex items-center py-10 px-4 sm:px-6 lg:px-8">
          <div className="max-w-6xl mx-auto w-full grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Executive Value & Governance Overview */}
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white/10 border border-white/15 backdrop-blur-xs text-xs sm:text-sm font-medium text-emerald-50">
                <span className="inline-flex items-center overflow-hidden rounded-xs w-5 h-3.5 shadow-2xs shrink-0">
                  <span className="w-1/3 h-full bg-[#008751]" />
                  <span className="w-1/3 h-full bg-white" />
                  <span className="w-1/3 h-full bg-[#008751]" />
                </span>
                <span>Nigeria&apos;s Smart Property Platform · Executive Control</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-[46px] font-extrabold tracking-tight leading-[1.12]">
                Platform Governance, Revenue &amp; Rental Intelligence
              </h1>

              <p className="text-sm sm:text-base text-emerald-50/90 leading-relaxed max-w-xl">
                Centralised command centre for managing annual Landlord SaaS subscriptions, uniform
                house-hunting fees, paginated landlord &amp; apartment inventory, deterministic
                valuation thresholds, and auditable financial statements.
              </p>

              <div className="grid sm:grid-cols-2 gap-3.5 pt-1">
                {[
                  {
                    icon: BarChart3,
                    title: 'Live Platform Analytics',
                    desc: 'GMV, SaaS revenue, occupancy rates, location benchmarks & OpenAI telemetry',
                  },
                  {
                    icon: CreditCard,
                    title: 'Annual SaaS & Fee Rules',
                    desc: 'Manage the 3 annual Landlord SaaS tiers & uniform house-hunting pass',
                  },
                  {
                    icon: Building2,
                    title: 'Paginated Inventory Control',
                    desc: 'Enable or disable landlords, properties & apartments in one click',
                  },
                  {
                    icon: FileSpreadsheet,
                    title: 'Auditable Financial Ledgers',
                    desc: 'Separated payment streams, gateway reconciliations & instant CSV exports',
                  },
                ].map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl bg-white/10 hover:bg-white/12 border border-white/15 backdrop-blur-xs p-4 flex items-start gap-3.5 transition-colors"
                  >
                    <div className="w-9 h-9 rounded-xl bg-[#16845B]/40 border border-[#34D399]/30 flex items-center justify-center text-[#34D399] shrink-0">
                      <item.icon className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-bold text-white">{item.title}</div>
                      <div className="text-[11.5px] text-emerald-100/80 leading-snug mt-0.5">
                        {item.desc}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs text-emerald-100/90 font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#34D399]" /> Mandatory Privileged MFA
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#34D399]" /> Immutable Audit Trail
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#34D399]" /> NDPA Aligned Governance
                </span>
              </div>
            </div>

            {/* Right Elevated Authentication Card */}
            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <div className="max-w-md w-full bg-white text-[#17211D] rounded-3xl border border-white/30 shadow-2xl overflow-hidden">
                {/* Brand Executive Top Accent Strip */}
                <div className="h-2 bg-gradient-to-r from-[#123D32] via-[#16845B] to-[#D9A441]" />

                <div className="p-7 sm:p-8 space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#E9F6EE] text-[#123D32] text-[11px] font-bold mb-2">
                        <Lock className="w-3 h-3 text-[#16845B]" /> Restricted Executive Access
                      </div>
                      <h2 className="text-2xl font-extrabold text-[#17211D] tracking-tight">
                        Administrator Sign In
                      </h2>
                      <p className="text-xs text-[#65716B] mt-1">
                        Verify your Platform Administrator credentials and 6-digit MFA code.
                      </p>
                    </div>
                  </div>

                  {loginError && (
                    <ModalErrorAlert
                      error={loginError}
                      title="Sign-In Failed"
                      onDismiss={() => setLoginError(null)}
                    />
                  )}

                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <label className="block text-xs font-bold text-[#17211D] mb-1.5">
                        Administrator Email
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-[#65716B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          required
                          type="email"
                          placeholder="admin@ogalandlord.ng"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full rounded-xl border border-[#D8DFDC] bg-[#F6F7F3]/50 focus:bg-white focus:border-[#16845B] focus:ring-2 focus:ring-[#16845B]/20 outline-none pl-10 pr-3.5 py-2.5 text-sm transition-all"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#17211D] mb-1.5">
                        Password
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#65716B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          required
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full rounded-xl border border-[#D8DFDC] bg-[#F6F7F3]/50 focus:bg-white focus:border-[#16845B] focus:ring-2 focus:ring-[#16845B]/20 outline-none pl-10 pr-10 py-2.5 text-sm transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#65716B] hover:text-[#17211D] cursor-pointer p-1"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-bold text-[#17211D]">
                          Privileged 6-Digit MFA Code
                        </label>
                        <span className="text-[11px] font-semibold text-[#16845B]">Required</span>
                      </div>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-[#65716B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          required
                          maxLength={6}
                          placeholder="123456"
                          value={mfaCode}
                          onChange={(e) => setMfaCode(e.target.value)}
                          className="w-full rounded-xl border border-[#D8DFDC] bg-[#F6F7F3]/50 focus:bg-white focus:border-[#16845B] focus:ring-2 focus:ring-[#16845B]/20 outline-none pl-10 pr-3.5 py-2.5 text-sm font-mono tracking-[0.25em] font-bold text-[#123D32] transition-all"
                        />
                      </div>
                    </div>

                    <ActionButton
                      type="submit"
                      loading={loginLoading}
                      loadingText="Verifying MFA & Signing In…"
                      size="md"
                      className="w-full py-3 shadow-md shadow-[#16845B]/20"
                    >
                      <span>Authenticate &amp; Open Console</span>
                      <ArrowRight className="w-4 h-4 ml-1 inline" />
                    </ActionButton>
                  </form>

                  {/* Seeded Executive Test Account Quick-Fill (Local Dev Server Only — Stripped in Prod Builds) */}
                  {import.meta.env.DEV && runtimeMode !== 'Live' && (
                    <div className="pt-4 border-t border-[#E2E7E4]">
                      <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-3.5 flex items-center justify-between gap-3">
                        <div className="text-[11px] leading-relaxed text-[#4A5550]">
                          <div className="font-bold text-[#123D32] uppercase tracking-wider text-[10px]">
                            Seeded Platform Admin
                          </div>
                          <div className="font-mono text-[11px] text-[#17211D]">
                            abiola.sheikh+1@gmail.com
                          </div>
                          <div>
                            Pass: <span className="font-mono font-semibold">password</span> · MFA:{' '}
                            <span className="font-mono font-semibold">123456</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEmail('abiola.sheikh+1@gmail.com');
                            setPassword('password');
                            setMfaCode('123456');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#E9F6EE] border border-[#D8DFDC] text-[11px] font-bold text-[#123D32] shrink-0 cursor-pointer transition-colors"
                        >
                          Auto-Fill
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </main>

        {/* Subtle Executive Footer */}
        <footer className="relative z-10 border-t border-white/10 bg-black/15 py-4 px-4 sm:px-6 lg:px-8 text-[11.5px] text-emerald-100/75">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>© {new Date().getFullYear()} Oga-Landlord® Nigeria · Executive Governance Console</span>
            <span>All privileged sign-ins and configuration updates are recorded in the immutable audit log.</span>
          </div>
        </footer>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden flex bg-[#F6F7F3]">
      <GlobalButtonProgressEnhancer />

      {/* Sidebar with Parent Menus, Sub-Menus & Vertical Scrolling */}
      <aside className="w-72 h-screen bg-[#123D32] text-white flex flex-col shrink-0 border-r border-white/10 overflow-hidden">
        <div className="p-5 border-b border-white/10 shrink-0">
          <BrandLogo theme="dark" size="sm" />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="inline-block px-2.5 py-0.5 rounded-md bg-[#D9A441]/25 text-[#FCD34D] text-[10px] font-bold uppercase tracking-wider">
              Executive Admin &amp; Governance
            </span>
            <button
              type="button"
              onClick={() => {
                const anyExpanded = ADMIN_NAV_GROUPS.some((g) => !collapsedGroups[g.groupKey]);
                if (anyExpanded) {
                  const next: Record<string, boolean> = {};
                  ADMIN_NAV_GROUPS.forEach((g) => {
                    next[g.groupKey] = true;
                  });
                  setCollapsedGroups(next);
                } else {
                  setCollapsedGroups({});
                }
              }}
              className="text-[10px] font-bold text-emerald-200/80 hover:text-white cursor-pointer"
            >
              {ADMIN_NAV_GROUPS.some((g) => !collapsedGroups[g.groupKey])
                ? 'Collapse All'
                : 'Expand All'}
            </button>
          </div>
        </div>

        <nav
          aria-label="Admin operational navigation"
          className="flex-1 min-h-0 p-3 space-y-2 text-xs font-medium overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.28)_transparent]"
        >
          {ADMIN_NAV_GROUPS.map((group) => {
            const ParentIcon = group.parentIcon;
            const isCollapsed = Boolean(collapsedGroups[group.groupKey]);
            const hasActiveItem = group.items.some((item) => item.id === section);
            return (
              <div
                key={group.groupKey}
                className={`rounded-2xl transition-colors ${
                  hasActiveItem ? 'bg-white/[0.06]' : ''
                }`}
              >
                {/* Parent Menu */}
                <button
                  type="button"
                  aria-expanded={!isCollapsed}
                  onClick={() =>
                    setCollapsedGroups((prev) => ({
                      ...prev,
                      [group.groupKey]: !prev[group.groupKey],
                    }))
                  }
                  className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl font-bold cursor-pointer text-left transition-colors ${
                    hasActiveItem
                      ? 'text-white bg-white/10'
                      : 'text-emerald-100/90 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <ParentIcon
                      className={`w-4 h-4 shrink-0 ${
                        hasActiveItem ? 'text-[#6EE7B7]' : 'text-emerald-200/80'
                      }`}
                    />
                    <span className="truncate">{group.groupLabel}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                        hasActiveItem
                          ? 'bg-[#16845B] text-white'
                          : 'bg-white/10 text-emerald-200/80'
                      }`}
                    >
                      {group.items.length}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        isCollapsed ? '-rotate-90' : ''
                      }`}
                    />
                  </span>
                </button>

                {/* Grouped Sub-Menus */}
                {!isCollapsed && (
                  <div className="ml-5 pl-2.5 pr-1.5 py-1.5 border-l border-white/15 space-y-1">
                    {group.items.map(({ id, icon: Icon, label }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSection(id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl cursor-pointer text-left transition-colors ${
                          section === id
                            ? 'bg-[#16845B] text-white font-semibold shadow-xs'
                            : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 h-screen overflow-y-auto p-6 lg:p-8 space-y-6">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            {(() => {
              const activeGroup = ADMIN_NAV_GROUPS.find((g) =>
                g.items.some((i) => i.id === section)
              );
              const activeItem = activeGroup?.items.find((i) => i.id === section);
              return (
                <>
                  {activeGroup && (
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#16845B] mb-0.5">
                      {activeGroup.groupLabel}
                    </div>
                  )}
                  <h1 className="text-2xl font-extrabold text-[#17211D]">
                    {activeItem?.pageTitle || section}
                  </h1>
                </>
              );
            })()}
            <p className="text-xs text-[#65716B]">
              Live platform telemetry, governance, and financial intelligence across Nigeria.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <ActionButton
              variant="outline"
              size="sm"
              loadingText="Refreshing…"
              onClick={loadAllConsoleData}
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1 inline" /> Refresh All Metrics
            </ActionButton>

            {/* Top-Right Profile Icon & Sign Out Dropdown */}
            <div ref={profileMenuRef} className="relative">
              <button
                type="button"
                aria-label="Administrator profile menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((open) => !open)}
                className="inline-flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl bg-white hover:bg-[#EAF6EE] border border-[#D8DFDC] hover:border-[#16845B] text-xs font-bold text-[#17211D] shadow-2xs cursor-pointer transition-colors"
              >
                <span className="w-7 h-7 rounded-full bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0">
                  <UserCircle2 className="w-4.5 h-4.5" />
                </span>
                <span className="hidden sm:inline max-w-36 truncate">
                  {adminUser?.firstName
                    ? `${adminUser.firstName} ${adminUser.lastName || ''}`.trim()
                    : adminUser?.email || 'Platform Admin'}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#65716B] transition-transform ${
                    profileMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-64 rounded-2xl bg-white border border-[#E2E7E4] shadow-xl py-2 z-50 text-xs">
                  <div className="px-4 py-2.5 border-b border-[#F0F3F1] space-y-0.5">
                    <div className="font-extrabold text-sm text-[#17211D] truncate">
                      {adminUser?.firstName
                        ? `${adminUser.firstName} ${adminUser.lastName || ''}`.trim()
                        : 'Platform Administrator'}
                    </div>
                    <div className="text-[11px] text-[#65716B] truncate">
                      {adminUser?.email || email || 'admin@ogalandlord.ng'}
                    </div>
                    <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-md bg-[#EAF6EE] text-[#123D32] text-[10px] font-bold uppercase tracking-wider">
                      <ShieldCheck className="w-3 h-3 text-[#16845B]" /> Executive Admin
                    </span>
                  </div>

                  <div className="p-1.5 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSection('users');
                        setProfileMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left font-semibold text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#16845B]" />
                      <span>Users &amp; MFA Security</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        adminFetch('/auth/logout', { method: 'POST' }).catch(() => {});
                        sessionStorage.removeItem('ogl_admin_token');
                        sessionStorage.removeItem('ogl_admin_user');
                        localStorage.removeItem('ogl_admin_token');
                        localStorage.removeItem('ogl_admin_user');
                        setAdminUser(null);
                        setToken(null);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left font-bold text-[#C94B4B] hover:bg-red-50 cursor-pointer transition-colors"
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

        {/* =================================================================== */}
        {/* 1. ROBUST ANALYTICS DASHBOARD (ALL BUSINESS, PORTFOLIO & AI METRICS) */}
        {/* =================================================================== */}
        {section === 'analytics' && analytics && (
          <div className="space-y-6 tabular-nums">
            {/* Top 4 Executive Revenue & Growth Scorecards */}
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#123D32] text-white rounded-2xl p-5 space-y-1 shadow-sm">
                <div className="text-xs text-emerald-200 font-medium flex items-center justify-between">
                  <span>Platform Direct Revenue</span>
                  <TrendingUp className="w-4 h-4 text-[#34D399]" />
                </div>
                <div className="text-2xl font-extrabold">
                  {formatNaira(analytics.totalPlatformSaaSAndFeeRevenue)}
                </div>
                <div className="text-[11px] text-emerald-100/80">
                  SaaS: {formatCompactNaira(analytics.landlordSubscriptionRevenue)} · Uniform HH:{' '}
                  {formatCompactNaira(analytics.uniformHouseHuntingRevenue)}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-xs text-[#65716B]">Verified Rental GMV Processed</div>
                <div className="text-2xl font-extrabold text-[#16845B]">
                  {formatCompactNaira(analytics.verifiedRentalPaymentVolume)}
                </div>
                <div className="text-[11px] text-[#65716B]">
                  {analytics.paymentSuccessRatePercent}% verification success · Arrears:{' '}
                  {formatCompactNaira(analytics.totalArrearsAcrossPlatform)}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-xs text-[#65716B]">Inventory &amp; Occupancy Rate</div>
                <div className="text-2xl font-extrabold text-[#17211D]">
                  {analytics.occupancyRatePercent}%{' '}
                  <span className="text-xs font-semibold text-[#16845B]">Occupied</span>
                </div>
                <div className="text-[11px] text-[#65716B]">
                  {analytics.totalProperties} Properties · {analytics.totalApartments} Apartments (
                  {analytics.occupiedApartments} Occ / {analytics.vacantApartments} Vac)
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-xs text-[#65716B]">Users, Landlords &amp; AI Health</div>
                <div className="text-2xl font-extrabold text-[#17211D]">
                  {analytics.totalUsers} Users · {analytics.activeOrganisations} Orgs
                </div>
                <div className="text-[11px] text-[#65716B]">
                  {analytics.totalAiRequests} AI calls ({analytics.avgAiLatencyMs}ms avg ·{' '}
                  {analytics.totalAiTokens} tok)
                </div>
              </div>
            </div>

            {/* 6-Month Financial Trend + Valuation Classification & Confidence Distributions */}
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-sm text-[#17211D]">
                      6-Month Platform Revenue &amp; Rental Volume Trend
                    </h3>
                    <p className="text-[11px] text-[#65716B]">
                      Verified Rental GMV vs Direct Platform Revenue (SaaS + Uniform Fees)
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px]">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#16845B]" /> Rental GMV
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#123D32]" /> Direct Revenue
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-6 gap-3 items-end h-44 pt-4">
                  {(analytics.monthlyFinancialTrend || []).map((m: any, idx: number) => {
                    const maxVal = Math.max(
                      1,
                      ...(analytics.monthlyFinancialTrend || []).map((x: any) =>
                        Math.max(x.rentalVolumeProcessed, x.platformDirectRevenue)
                      )
                    );
                    const gmvH = Math.max(6, Math.round((m.rentalVolumeProcessed / maxVal) * 100));
                    const revH = Math.max(6, Math.round((m.platformDirectRevenue / maxVal) * 100));
                    return (
                      <div
                        key={idx}
                        className="flex flex-col items-center justify-end h-full gap-1.5"
                      >
                        <div className="w-full flex items-end justify-center gap-1 h-full">
                          <div
                            style={{ height: `${gmvH}%` }}
                            title={`Rental GMV: ${formatNaira(m.rentalVolumeProcessed)}`}
                            className="w-1/2 rounded-t-md bg-[#16845B]"
                          />
                          <div
                            style={{ height: `${revH}%` }}
                            title={`Platform Revenue: ${formatNaira(m.platformDirectRevenue)}`}
                            className="w-1/2 rounded-t-md bg-[#123D32]"
                          />
                        </div>
                        <span className="text-[10px] font-medium text-[#65716B]">{m.month}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4">
                <h3 className="font-bold text-sm text-[#17211D]">
                  Valuation Classification &amp; Confidence Distribution
                </h3>
                <div className="space-y-2.5">
                  {(analytics.valuationDistribution || []).map((v: any) => {
                    const totalVals = Math.max(
                      1,
                      (analytics.valuationDistribution || []).reduce(
                        (acc: number, x: any) => acc + x.count,
                        0
                      )
                    );
                    const pct = Math.round((v.count / totalVals) * 100);
                    return (
                      <div key={v.classification} className="space-y-1 text-xs">
                        <div className="flex justify-between font-semibold">
                          <span>{v.classification}</span>
                          <span>
                            {v.count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#F6F7F3] overflow-hidden">
                          <div
                            style={{ width: `${Math.max(4, pct)}%` }}
                            className="h-full bg-[#16845B] rounded-full"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-[#E2E7E4] grid grid-cols-2 gap-2 text-xs">
                  {(analytics.confidenceDistribution || []).map((c: any) => (
                    <div
                      key={c.confidence}
                      className="rounded-xl bg-[#F6F7F3] px-3 py-2 flex justify-between"
                    >
                      <span className="text-[#65716B]">{c.confidence} Conf.</span>
                      <span className="font-bold text-[#123D32]">{c.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 3 Operational Funnels: Portfolio Health | Marketplace & Discovery | Maintenance & Security */}
            <div className="grid md:grid-cols-3 gap-6 text-xs">
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-2.5">
                <h4 className="font-bold text-sm text-[#123D32]">
                  Portfolio, Tenancy &amp; User Funnel
                </h4>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Enabled / Disabled Landlords</span>
                  <strong>
                    {analytics.activeOrganisations} / {analytics.disabledOrganisations}
                  </strong>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Active / Disabled Properties</span>
                  <strong>
                    {analytics.activeProperties} / {analytics.disabledProperties}
                  </strong>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Enabled / Disabled Apartments</span>
                  <strong>
                    {analytics.enabledApartments} / {analytics.disabledApartments}
                  </strong>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Active / Expiring (60d) Tenancies</span>
                  <strong>
                    {analytics.activeTenancies} / {analytics.expiringSoonTenancies}
                  </strong>
                </div>
                <div className="flex justify-between py-1">
                  <span>Verified / Suspended Users</span>
                  <strong>
                    {analytics.verifiedUsers} / {analytics.suspendedUsers}
                  </strong>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-2.5">
                <h4 className="font-bold text-sm text-[#123D32]">
                  Marketplace &amp; House-Hunting Funnel
                </h4>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Published / Paused Listings</span>
                  <strong>
                    {analytics.publishedListings} / {analytics.pendingModerationListings}
                  </strong>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Authorised Partner Feed Records</span>
                  <strong>{analytics.externalPartnerListings}</strong>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Active House-Hunting Requests</span>
                  <strong>{analytics.activeHouseHuntingRequests}</strong>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Discovery Runs / Matches Saved</span>
                  <strong>
                    {analytics.totalDiscoveryRuns} / {analytics.totalMatchesGenerated}
                  </strong>
                </div>
                <div className="flex justify-between py-1">
                  <span>Shortlists / Verified Enquiries</span>
                  <strong>
                    {analytics.totalShortlists} / {analytics.totalEnquiries}
                  </strong>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-2.5">
                <h4 className="font-bold text-sm text-[#123D32]">
                  Maintenance, AI Quality &amp; Security
                </h4>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Safety-Critical Escalations</span>
                  <strong className="text-[#C94B4B]">{analytics.safetyCriticalTickets}</strong>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Total Recorded Maintenance Spend</span>
                  <strong>{formatNaira(analytics.totalMaintenanceCost)}</strong>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Estimated Platform AI Cost</span>
                  <strong>{formatNaira(analytics.estimatedAiCostNgn, true)}</strong>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2E7E4]">
                  <span>Prompt-Injection Attempts Blocked</span>
                  <strong>{analytics.promptInjectionBlocks}</strong>
                </div>
                <div className="flex justify-between py-1">
                  <span>Security Events / Pending Outbox</span>
                  <strong>
                    {analytics.securityEventsCount} / {analytics.pendingOutboxCount}
                  </strong>
                </div>
              </div>
            </div>

            {/* Geographical Market Coverage & Benchmarks DataTable */}
            <AdminDataTable
              title="Geographical Rental Intelligence Coverage by Neighbourhood"
              subtitle="Published marketplace benchmarks with Select2 state & neighbourhood filters."
              data={analytics.locationBenchmarks || []}
              rowKey={(loc: any, i) => `${loc.state}-${loc.neighbourhood}-${i}`}
              defaultPageSize={10}
              exportFilename="ogalandlord-neighbourhood-benchmarks"
              searchPlaceholder="Search neighbourhood or state…"
              select2Filters={[
                {
                  key: 'state',
                  label: 'State',
                  placeholder: 'All States',
                  getValue: (loc: any) => loc.state,
                },
                {
                  key: 'neighbourhood',
                  label: 'Neighbourhood',
                  placeholder: 'All Neighbourhoods',
                  getValue: (loc: any) => loc.neighbourhood,
                },
              ]}
              columns={[
                {
                  key: 'neighbourhood',
                  header: 'Neighbourhood',
                  accessor: (loc: any) => loc.neighbourhood,
                  render: (loc: any) => <span className="font-bold">{loc.neighbourhood}</span>,
                },
                {
                  key: 'state',
                  header: 'State',
                  accessor: (loc: any) => loc.state,
                  render: (loc: any) => loc.state,
                },
                {
                  key: 'listingCount',
                  header: 'Published Sample Size',
                  accessor: (loc: any) => loc.listingCount,
                  render: (loc: any) => `${loc.listingCount} listing(s)`,
                },
                {
                  key: 'averageAskingRent',
                  header: 'Average Asking Rent',
                  accessor: (loc: any) => loc.averageAskingRent,
                  render: (loc: any) => (
                    <span className="font-bold text-[#123D32]">
                      {formatNaira(loc.averageAskingRent)}
                    </span>
                  ),
                },
                {
                  key: 'range',
                  header: 'Observed Asking Range',
                  accessor: (loc: any) => loc.minAskingRent,
                  render: (loc: any) => (
                    <span className="text-[#65716B]">
                      {formatCompactNaira(loc.minAskingRent)} –{' '}
                      {formatCompactNaira(loc.maxAskingRent)}
                    </span>
                  ),
                },
              ]}
            />
          </div>
        )}

        {/* =================================================================== */}
        {/* 2. LANDLORD SUBSCRIPTION PACKAGES                                    */}
        {/* =================================================================== */}
        {section === 'fees-subscriptions' && (
          <div className="space-y-6">
            {/* Tenant Pay-As-You-Go AI Credits Summary (Managed in Dedicated AI Setup View) */}
            <div className="bg-[#123D32] text-white rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-sm">
              <div className="space-y-1 max-w-3xl">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#16845B] text-[11px] font-extrabold uppercase tracking-wider">
                  Tenant AI Credit Billing · 4:1 Token Weight
                </span>
                <h2 className="text-lg sm:text-xl font-extrabold">
                  Tenants Use Pay-As-You-Go AI Credits (Managed in AI Setup)
                </h2>
                <p className="text-xs text-emerald-100/85 leading-relaxed">
                  Tenants do not subscribe to recurring packages. Current Tenant AI Credit rate:{' '}
                  <strong>₦{Number(adminCreditPriceNgn || 50).toLocaleString()}/credit</strong>{' '}
                  (minimum purchase: <strong>{adminMinCreditPurchase} credits</strong>; 1,000 input
                  / 250 output tokens = 1 credit). Configure LLM engines and credit pricing in{' '}
                  <strong>AI Setup</strong>.
                </p>
              </div>
              <ActionButton
                type="button"
                variant="mint"
                size="sm"
                onClick={() => setSection('ai-setup')}
                className="py-2.5 px-4"
              >
                <Settings className="w-3.5 h-3.5 mr-1.5 inline" /> Configure in AI Setup
              </ActionButton>
            </div>

            {/* Landlord Annual Subscription Packages CRUD */}
            <div className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#17211D]">
                    Landlord Subscription Packages &amp; Feature Permissions (
                    {plans.filter((x) => x.audience !== 'Tenant').length})
                  </h2>
                  <p className="text-xs text-[#65716B]">
                    Configure Freemium &amp; Annual SaaS packages for Landlords &amp; Property
                    Managers. (Tenants use the Free Tenant Portal + Pay-As-You-Go AI Credits above.)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ActionButton
                    variant="forest"
                    size="sm"
                    onClick={() => openCreatePlanModal('Landlord')}
                  >
                    <Plus className="w-4 h-4 mr-1 inline" /> New Landlord Package
                  </ActionButton>
                </div>
              </div>

              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 tabular-nums">
                {plans
                  .filter((p) => p.audience !== 'Tenant')
                  .map((p) => {
                    const catalogForPlan =
                      p.audience === 'Tenant' ? featureCatalog.tenant : featureCatalog.landlord;
                    const enabledSet = new Set<string>(p.enabledFeatures || []);
                    return (
                      <div
                        key={p.id}
                        className={`rounded-2xl border p-5 flex flex-col justify-between space-y-4 ${
                          p.isActive
                            ? p.isFreemium
                              ? 'border-[#16845B]/50 bg-[#EAF6EE]/35'
                              : 'border-[#E2E7E4] bg-[#F6F7F3]/50'
                            : 'border-slate-300 opacity-70'
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${
                                  p.audience === 'Tenant'
                                    ? 'bg-blue-50 text-blue-800 border border-blue-200'
                                    : 'bg-[#123D32] text-white'
                                }`}
                              >
                                {p.audience === 'Tenant' ? 'Tenant' : 'Landlord'}
                              </span>
                              <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-[#E2E7E4]">
                                {p.isFreemium ? 'FREEMIUM' : p.code}
                              </span>
                            </div>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                p.isActive
                                  ? 'bg-[#E9F6EE] text-[#16845B]'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {p.isActive ? 'Enabled' : 'Disabled'}
                            </span>
                          </div>

                          <div>
                            <h3 className="font-bold text-base text-[#17211D]">{p.name}</h3>
                            <div className="text-2xl font-extrabold text-[#123D32] mt-0.5">
                              {p.isFreemium || p.annualPrice === 0 ? (
                                <>
                                  Free{' '}
                                  <span className="text-xs font-medium text-[#16845B]">
                                    (₦0 Freemium)
                                  </span>
                                </>
                              ) : (
                                <>
                                  {formatNaira(p.annualPrice)}
                                  <span className="text-xs font-medium text-[#65716B]">
                                    {' '}
                                    / {p.audience === 'Tenant' ? 'pass' : 'year'}
                                  </span>
                                </>
                              )}
                            </div>
                            <p className="text-[11px] text-[#65716B] mt-1 line-clamp-2">
                              {p.description}
                            </p>
                          </div>

                          {p.audience === 'Tenant' ? (
                            <ul className="text-xs text-[#4A5550] space-y-1">
                              {!p.isFreemium && (
                                <li>
                                  • {p.validityDays || 30} Days Pass ·{' '}
                                  {p.includedActiveRequests || 2} Active Search Alerts
                                </li>
                              )}
                              <li>• {p.monthlyAiRequestsAllowance} AI Assistant Calls / month</li>
                              <li>• {p.storageQuotaMb} MB Document &amp; Photo Storage</li>
                            </ul>
                          ) : (
                            <ul className="text-xs text-[#4A5550] space-y-1">
                              <li>
                                • Max {p.maxProperties} Properties &amp; {p.maxUnits} Apartments
                              </li>
                              <li>
                                • {p.maxStaffAccounts} Staff Seats · {p.monthlyAiRequestsAllowance}{' '}
                                AI calls/mo
                              </li>
                              <li>
                                • {p.activeMarketplaceListingsAllowance} Active Marketplace Listings
                              </li>
                            </ul>
                          )}

                          {/* Enabled Feature Checkboxes Preview */}
                          <div className="pt-2 border-t border-[#E2E7E4] space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] font-bold text-[#123D32]">
                              <span>Enabled Package Features</span>
                              <span>
                                {enabledSet.size} / {catalogForPlan.length || enabledSet.size}
                              </span>
                            </div>
                            <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                              {(catalogForPlan.length > 0
                                ? catalogForPlan
                                : Array.from(enabledSet).map((k) => ({ key: k, label: k }))
                              ).map((feat: any) => {
                                const checked = enabledSet.has(feat.key);
                                return (
                                  <div
                                    key={feat.key}
                                    className={`flex items-center gap-1.5 text-[11px] ${
                                      checked ? 'text-[#17211D] font-medium' : 'text-slate-400 line-through'
                                    }`}
                                  >
                                    <CheckCircle2
                                      className={`w-3 h-3 shrink-0 ${
                                        checked ? 'text-[#16845B]' : 'text-slate-300'
                                      }`}
                                    />
                                    <span className="truncate">{feat.label}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>

                        <div className="flex gap-2 pt-2 border-t border-[#E2E7E4]">
                          <ActionButton
                            variant="outline"
                            size="xs"
                            onClick={() => openEditPlanModal(p)}
                          >
                            <Edit3 className="w-3 h-3 mr-1 inline" /> Configure Features &amp; Limits
                          </ActionButton>
                          <ActionButton
                            variant={p.isActive ? 'danger' : 'mint'}
                            size="xs"
                            loadingText="Updating…"
                            onClick={async () => {
                              await adminFetch(`/admin/subscriptions/plans/${p.id}/status`, {
                                method: 'PATCH',
                                body: JSON.stringify({ isEnabled: !p.isActive }),
                              });
                              setBanner(
                                `Subscription package '${p.name}' ${!p.isActive ? 'enabled' : 'disabled'}.`
                              );
                              await loadAllConsoleData();
                            }}
                          >
                            {p.isActive ? 'Disable' : 'Enable'}
                          </ActionButton>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Annual Organisation Subscriptions DataTable + Select2 Filters */}
            <AdminDataTable
              title="Active & Historical Annual Landlord Subscriptions"
              subtitle="Filter landlord subscriptions by Annual Package or Status with Select2 dropdowns."
              data={orgSubs.items || []}
              rowKey={(s: any) => s.id}
              defaultPageSize={10}
              exportFilename="ogalandlord-landlord-subscriptions"
              searchPlaceholder="Search organisation, contact email, or plan…"
              select2Filters={[
                {
                  key: 'planName',
                  label: 'Annual Package',
                  placeholder: 'All Packages',
                  getValue: (s: any) => s.planName,
                },
                {
                  key: 'status',
                  label: 'Subscription Status',
                  placeholder: 'All Statuses',
                  getValue: (s: any) => s.status,
                },
              ]}
              columns={[
                {
                  key: 'organisationName',
                  header: 'Organisation',
                  accessor: (s: any) => s.organisationName,
                  searchText: (s: any) => `${s.organisationName} ${s.contactEmail}`,
                  render: (s: any) => (
                    <div>
                      <div className="font-bold">{s.organisationName}</div>
                      <div className="text-[#65716B]">{s.contactEmail}</div>
                    </div>
                  ),
                },
                {
                  key: 'planName',
                  header: 'Annual Plan',
                  accessor: (s: any) => s.planName,
                  render: (s: any) => (
                    <span className="font-semibold tabular-nums">
                      {s.planName}{' '}
                      <span className="text-[#123D32]">
                        ({s.annualPrice ? `${formatNaira(s.annualPrice)}/yr` : 'Free / Annual'})
                      </span>
                    </span>
                  ),
                },
                {
                  key: 'validity',
                  header: 'Validity',
                  accessor: (s: any) => s.expiresAtUtc,
                  render: (s: any) => (
                    <span className="text-[#65716B]">
                      {new Date(s.startsAtUtc).toLocaleDateString()} –{' '}
                      {new Date(s.expiresAtUtc).toLocaleDateString()}
                    </span>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  accessor: (s: any) => s.status,
                  render: (s: any) => (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#E9F6EE] text-[#16845B] font-bold">
                      {s.status}
                    </span>
                  ),
                },
                {
                  key: 'action',
                  header: 'Action',
                  headerClassName: 'text-right',
                  cellClassName: 'text-right',
                  sortable: false,
                  render: (s: any) => (
                    <ActionButton
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        setAssignSubOrg(s);
                        setAssignPlanId(s.planId);
                      }}
                    >
                      Change / Renew Plan
                    </ActionButton>
                  ),
                },
              ]}
            />
          </div>
        )}

        {/* =================================================================== */}
        {/* 3. LANDLORDS LISTING DATATABLE WITH SELECT2 FILTERS                 */}
        {/* =================================================================== */}
        {section === 'landlords' && (
          <AdminDataTable
            title="Landlords & Property Management Organisations"
            subtitle="Interactive DataTable with Select2 filters by State, Organisation Type, Subscription Package, and Status."
            data={landlordsData.items || []}
            rowKey={(l: any) => l.id}
            defaultPageSize={10}
            exportFilename="ogalandlord-landlords"
            searchPlaceholder="Search landlord name, RC number, email, phone, or city…"
            select2Filters={[
              {
                key: 'state',
                label: 'State',
                placeholder: 'All States',
                getValue: (l: any) => l.state,
              },
              {
                key: 'orgType',
                label: 'Organisation Type',
                placeholder: 'All Organisation Types',
                getValue: (l: any) => l.organisationType,
              },
              {
                key: 'planName',
                label: 'Subscription Package',
                placeholder: 'All Packages',
                getValue: (l: any) => l.planName,
              },
              {
                key: 'status',
                label: 'Account Status',
                placeholder: 'All Statuses',
                getValue: (l: any) => (l.isEnabled ? 'Enabled' : 'Disabled'),
              },
            ]}
            columns={[
              {
                key: 'name',
                header: 'Landlord / Organisation',
                accessor: (l: any) => l.name,
                searchText: (l: any) =>
                  `${l.name} ${l.organisationType} ${l.registrationNumber || ''}`,
                render: (l: any) => (
                  <div>
                    <div className="font-bold text-sm text-[#17211D]">{l.name}</div>
                    <div className="text-[11px] text-[#65716B]">
                      {l.organisationType} · RC: {l.registrationNumber || 'N/A'}
                    </div>
                  </div>
                ),
              },
              {
                key: 'contact',
                header: 'Contact & Location',
                accessor: (l: any) => l.state,
                searchText: (l: any) =>
                  `${l.contactEmail} ${l.contactPhone} ${l.city} ${l.state}`,
                render: (l: any) => (
                  <div>
                    <div>{l.contactEmail}</div>
                    <div className="text-[#65716B]">
                      {l.contactPhone} · {l.city}, {l.state}
                    </div>
                  </div>
                ),
              },
              {
                key: 'portfolio',
                header: 'Portfolio Size',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                accessor: (l: any) => l.apartmentCount ?? 0,
                render: (l: any) => (
                  <div>
                    <span className="font-bold text-[#123D32]">
                      {l.propertyCount} Properties
                    </span>
                    <div className="text-[11px] text-[#65716B]">
                      {l.apartmentCount} Apartments
                    </div>
                  </div>
                ),
              },
              {
                key: 'subscription',
                header: 'Subscription',
                accessor: (l: any) => l.planName,
                render: (l: any) => (
                  <div>
                    <div className="font-semibold">{l.planName}</div>
                    <div className="text-[11px] text-[#16845B]">{l.subscriptionStatus}</div>
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                accessor: (l: any) => (l.isEnabled ? 'Enabled' : 'Disabled'),
                render: (l: any) => (
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      l.isEnabled
                        ? 'bg-[#E9F6EE] text-[#16845B]'
                        : 'bg-red-50 text-[#C94B4B]'
                    }`}
                  >
                    {l.isEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                ),
              },
              {
                key: 'action',
                header: 'Action',
                headerClassName: 'text-right',
                cellClassName: 'text-right',
                sortable: false,
                render: (l: any) => (
                  <ActionButton
                    variant={l.isEnabled ? 'danger' : 'primary'}
                    size="xs"
                    loadingText={l.isEnabled ? 'Disabling…' : 'Enabling…'}
                    onClick={async () => {
                      const res = await adminFetch(`/admin/landlords/${l.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isEnabled: !l.isEnabled }),
                      });
                      setBanner(
                        `${!l.isEnabled ? 'Enabled' : 'Disabled'} landlord "${l.name}".`
                      );
                      if (res) await loadLandlords(1, 1000);
                    }}
                  >
                    <Power className="w-3 h-3 mr-1 inline" />
                    {l.isEnabled ? 'Disable' : 'Enable'}
                  </ActionButton>
                ),
              },
            ]}
          />
        )}

        {/* =================================================================== */}
        {/* 3B. TENANTS LISTING DATATABLE WITH SELECT2 FILTERS & ENABLE/DISABLE */}
        {/* =================================================================== */}
        {section === 'tenants' && (
          <div className="space-y-6 tabular-nums">
            {tenantsData.summary && (
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#123D32] text-white rounded-2xl p-5 space-y-1 shadow-xs">
                  <div className="text-xs text-emerald-200 font-medium">Total Platform Tenants</div>
                  <div className="text-2xl font-extrabold">
                    {tenantsData.summary.totalTenants}
                  </div>
                  <div className="text-[11px] text-emerald-100/80">
                    {tenantsData.summary.enabledTenants} Enabled ·{' '}
                    {tenantsData.summary.disabledTenants} Disabled
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                  <div className="text-xs text-[#65716B]">Active Leaseholders</div>
                  <div className="text-2xl font-extrabold text-[#16845B]">
                    {tenantsData.summary.activeLeaseTenants}
                  </div>
                  <div className="text-[11px] text-[#65716B]">
                    Occupying managed apartments across Nigeria
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                  <div className="text-xs text-[#65716B]">Prospective House-Hunters</div>
                  <div className="text-2xl font-extrabold text-[#17211D]">
                    {tenantsData.summary.houseHunters}
                  </div>
                  <div className="text-[11px] text-[#16845B] font-semibold">
                    {tenantsData.summary.activePaidPasses} Tenant(s) Holding AI Credits
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                  <div className="text-xs text-[#65716B]">Outstanding Tenant Rent Arrears</div>
                  <div className="text-2xl font-extrabold text-[#C94B4B]">
                    {formatNaira(tenantsData.summary.totalTenantArrears || 0)}
                  </div>
                  <div className="text-[11px] text-[#65716B]">
                    Across active &amp; historical rent obligations
                  </div>
                </div>
              </div>
            )}

            <AdminDataTable
              title="Tenants & Prospective House-Hunters Directory"
              subtitle="Interactive DataTable mirroring Landlords Listing with Select2 filters across State, Tenant Category, Tenant Package, and Account Status."
              data={tenantsData.items || []}
              rowKey={(t: any) => t.id}
              defaultPageSize={10}
              exportFilename="ogalandlord-tenants"
              searchPlaceholder="Search tenant name, email, phone, apartment, landlord, or state…"
              select2Filters={[
                {
                  key: 'state',
                  label: 'State',
                  placeholder: 'All States',
                  getValue: (t: any) => t.state,
                },
                {
                  key: 'tenantCategory',
                  label: 'Tenant Category',
                  placeholder: 'All Categories',
                  getValue: (t: any) => t.tenantCategory,
                },
                {
                  key: 'planName',
                  label: 'AI Credits Status',
                  placeholder: 'All Credit Statuses',
                  getValue: (t: any) => t.planName,
                },
                {
                  key: 'status',
                  label: 'Account Status',
                  placeholder: 'All Statuses',
                  getValue: (t: any) => (t.isEnabled ? 'Enabled' : 'Disabled'),
                },
              ]}
              columns={[
                {
                  key: 'fullName',
                  header: 'Tenant / Category',
                  accessor: (t: any) => t.fullName,
                  searchText: (t: any) =>
                    `${t.fullName} ${t.tenantCategory} ${t.occupation || ''}`,
                  render: (t: any) => (
                    <div>
                      <div className="font-bold text-sm text-[#17211D]">{t.fullName}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded bg-[#F6F7F3] border border-[#E2E7E4] text-[#123D32]">
                          {t.tenantCategory}
                        </span>
                        {!t.hasPortalAccount && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">
                            Invite Pending
                          </span>
                        )}
                      </div>
                      {t.occupation && (
                        <div className="text-[11px] text-[#65716B] mt-0.5">{t.occupation}</div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'contact',
                  header: 'Contact & Location',
                  accessor: (t: any) => t.state,
                  searchText: (t: any) =>
                    `${t.email} ${t.phoneNumber || ''} ${t.city} ${t.state}`,
                  render: (t: any) => (
                    <div>
                      <div>{t.email}</div>
                      <div className="text-[#65716B]">
                        {t.phoneNumber || 'No phone'} · {t.city}, {t.state}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'tenancy',
                  header: 'Tenancy / House-Hunting',
                  accessor: (t: any) => t.currentRentAmount || t.activeSearchAlertsCount || 0,
                  searchText: (t: any) =>
                    `${t.currentApartment || ''} ${t.currentLandlordName || ''} ${t.tenancyStatus}`,
                  render: (t: any) =>
                    t.currentApartment ? (
                      <div>
                        <div className="font-bold text-[#123D32]">{t.currentApartment}</div>
                        <div className="text-[11px] text-[#65716B]">
                          {t.currentLandlordName} · {formatNaira(t.currentRentAmount)} /{' '}
                          {t.currentRentFrequency}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="text-[10.5px] font-semibold text-[#16845B]">
                            {t.tenancyStatus}
                          </span>
                          {t.arrearsBalance > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-red-50 text-[#C94B4B] text-[10px] font-bold">
                              Arrears: {formatCompactNaira(t.arrearsBalance)}
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <span className="font-semibold text-[#4A5550]">No Active Lease</span>
                        <div className="text-[11px] text-[#65716B]">
                          {t.activeSearchAlertsCount} Search Alert(s) · {t.shortlistedCount}{' '}
                          Shortlisted
                        </div>
                      </div>
                    ),
                },
                {
                  key: 'planName',
                  header: 'AI Credits & Portal Status',
                  accessor: (t: any) => t.planName,
                  render: (t: any) => (
                    <div>
                      <div className="font-semibold text-[#17211D]">{t.planName}</div>
                      <div className="text-[11px] text-[#16845B] font-semibold">
                        {t.subscriptionStatus}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  accessor: (t: any) => (t.isEnabled ? 'Enabled' : 'Disabled'),
                  render: (t: any) => (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        t.isEnabled
                          ? 'bg-[#E9F6EE] text-[#16845B]'
                          : 'bg-red-50 text-[#C94B4B]'
                      }`}
                    >
                      {t.isEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                  ),
                },
                {
                  key: 'action',
                  header: 'Action',
                  headerClassName: 'text-right',
                  cellClassName: 'text-right',
                  sortable: false,
                  render: (t: any) => (
                    <div className="inline-flex items-center gap-1.5">
                      <ActionButton
                        variant={t.isEnabled ? 'danger' : 'primary'}
                        size="xs"
                        loadingText={t.isEnabled ? 'Disabling…' : 'Enabling…'}
                        onClick={async () => {
                          const res = await adminFetch(`/admin/tenants/${t.id}/status`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isEnabled: !t.isEnabled }),
                          });
                          setBanner(
                            `${!t.isEnabled ? 'Enabled' : 'Disabled'} tenant "${t.fullName}".`
                          );
                          if (res) await loadTenants(1, 1000);
                        }}
                      >
                        <Power className="w-3 h-3 mr-1 inline" />
                        {t.isEnabled ? 'Disable' : 'Enable'}
                      </ActionButton>
                    </div>
                  ),
                },
              ]}
            />
          </div>
        )}

        {/* =================================================================== */}
        {/* 4. PROPERTIES LISTING DATATABLE WITH SELECT2 FILTERS                */}
        {/* =================================================================== */}
        {section === 'properties' && (
          <AdminDataTable
            title="Platform Properties Listing"
            subtitle="All registered properties with Select2 filters across State, Landlord, Property Type, Condition, and Status."
            data={propsData.items || []}
            rowKey={(p: any) => p.id}
            defaultPageSize={10}
            exportFilename="ogalandlord-properties"
            searchPlaceholder="Search property name, code, street, neighbourhood, or LGA…"
            select2Filters={[
              {
                key: 'state',
                label: 'State (36 + FCT)',
                placeholder: 'All States + FCT',
                getValue: (p: any) => p.state,
                presetOptions: adminStates.map((st: any) => ({
                  value: st.name,
                  label: st.name === 'FCT' ? 'FCT — Abuja' : st.name,
                })),
              },
              {
                key: 'landlordName',
                label: 'Landlord / Organisation',
                placeholder: 'All Landlords',
                getValue: (p: any) => p.landlordName,
              },
              {
                key: 'propertyType',
                label: 'Property Type',
                placeholder: 'All Property Types',
                getValue: (p: any) => p.propertyType,
              },
              {
                key: 'status',
                label: 'Status',
                placeholder: 'All Statuses',
                getValue: (p: any) => (p.isEnabled ? 'Enabled' : 'Disabled'),
              },
            ]}
            columns={[
              {
                key: 'name',
                header: 'Property',
                accessor: (p: any) => p.name,
                searchText: (p: any) =>
                  `${p.name} ${p.code} ${p.propertyType} ${p.condition}`,
                render: (p: any) => (
                  <div>
                    <div className="font-bold text-sm text-[#17211D]">{p.name}</div>
                    <div className="text-[11px] text-[#65716B]">
                      <span className="font-mono">{p.code}</span> · {p.propertyType} (
                      {p.condition})
                    </div>
                  </div>
                ),
              },
              {
                key: 'landlordName',
                header: 'Landlord',
                cellClassName: 'font-semibold text-[#123D32]',
                accessor: (p: any) => p.landlordName,
                render: (p: any) => p.landlordName,
              },
              {
                key: 'location',
                header: 'Location',
                accessor: (p: any) => `${p.state} ${p.cityOrLga}`,
                searchText: (p: any) =>
                  `${p.streetAddress} ${p.neighbourhood} ${p.cityOrLga} ${p.state}`,
                render: (p: any) => (
                  <div>
                    <div>{p.streetAddress}</div>
                    <div className="text-[#65716B]">
                      {p.neighbourhood}, {p.cityOrLga}, {p.state}
                    </div>
                  </div>
                ),
              },
              {
                key: 'apartmentCount',
                header: 'No. of Apartments',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                accessor: (p: any) => p.apartmentCount ?? 0,
                render: (p: any) => (
                  <div>
                    <span className="px-2.5 py-1 rounded-full bg-[#EAF6EE] text-[#123D32] font-bold">
                      {p.apartmentCount} Apt(s)
                    </span>
                    <div className="text-[11px] text-[#65716B] mt-1">
                      {p.enabledApartmentCount} enabled
                    </div>
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                accessor: (p: any) => (p.isEnabled ? 'Enabled' : 'Disabled'),
                render: (p: any) => (
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      p.isEnabled
                        ? 'bg-[#E9F6EE] text-[#16845B]'
                        : 'bg-red-50 text-[#C94B4B]'
                    }`}
                  >
                    {p.isEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                ),
              },
              {
                key: 'action',
                header: 'Action',
                headerClassName: 'text-right',
                cellClassName: 'text-right',
                sortable: false,
                render: (p: any) => (
                  <ActionButton
                    variant={p.isEnabled ? 'danger' : 'primary'}
                    size="xs"
                    loadingText={p.isEnabled ? 'Disabling…' : 'Enabling…'}
                    onClick={async () => {
                      await adminFetch(`/admin/properties/${p.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isEnabled: !p.isEnabled }),
                      });
                      setBanner(
                        `Property "${p.name}" ${!p.isEnabled ? 'enabled' : 'disabled'}.`
                      );
                      await loadProperties(1, 1000);
                    }}
                  >
                    <Power className="w-3 h-3 mr-1 inline" />
                    {p.isEnabled ? 'Disable' : 'Enable'}
                  </ActionButton>
                ),
              },
            ]}
          />
        )}

        {/* =================================================================== */}
        {/* 5. APARTMENTS LISTING DATATABLE WITH SELECT2 FILTERS                */}
        {/* =================================================================== */}
        {section === 'apartments' && (
          <AdminDataTable
            title="Platform Apartments Listing"
            subtitle="All apartments, rent amounts, charges, occupancy status, and Enable/Disable controls with Select2 filters."
            data={aptsData.items || []}
            rowKey={(a: any) => a.id}
            defaultPageSize={10}
            exportFilename="ogalandlord-apartments"
            searchPlaceholder="Search unit number, property, landlord, or location…"
            select2Filters={[
              {
                key: 'landlordName',
                label: 'Landlord',
                placeholder: 'All Landlords',
                getValue: (a: any) => a.landlordName,
              },
              {
                key: 'propertyName',
                label: 'Property',
                placeholder: 'All Properties',
                getValue: (a: any) => a.propertyName,
              },
              {
                key: 'occupancy',
                label: 'Occupancy',
                placeholder: 'All Occupancy States',
                getValue: (a: any) => (a.isOccupied ? 'Occupied' : 'Vacant'),
              },
              {
                key: 'status',
                label: 'Status',
                placeholder: 'All Statuses',
                getValue: (a: any) => (a.isEnabled ? 'Enabled' : 'Disabled'),
              },
            ]}
            columns={[
              {
                key: 'unitNumber',
                header: 'Apartment',
                accessor: (a: any) => a.unitNumber,
                searchText: (a: any) => `${a.unitNumber} ${a.unitType} ${a.bedrooms} bed`,
                render: (a: any) => (
                  <div>
                    <div className="font-bold text-sm text-[#17211D]">{a.unitNumber}</div>
                    <div className="text-[11px] text-[#65716B]">
                      {a.bedrooms} Bed · {a.bathrooms} Bath · {a.unitType}
                    </div>
                  </div>
                ),
              },
              {
                key: 'propertyName',
                header: 'Property & Landlord',
                accessor: (a: any) => a.propertyName,
                searchText: (a: any) => `${a.propertyName} ${a.landlordName} ${a.location}`,
                render: (a: any) => (
                  <div>
                    <div className="font-semibold text-[#17211D]">{a.propertyName}</div>
                    <div className="text-[11px] text-[#65716B]">
                      {a.landlordName} ({a.location})
                    </div>
                  </div>
                ),
              },
              {
                key: 'rent',
                header: 'Rent & Charges',
                accessor: (a: any) => a.standardRentAmount,
                render: (a: any) => (
                  <div>
                    <div className="font-bold text-[#123D32]">
                      {formatNaira(a.standardRentAmount)} / {a.rentFrequency}
                    </div>
                    <div className="text-[11px] text-[#65716B]">
                      Legal: {formatCompactNaira(a.legalFeeAmount)} · Sec/Damages:{' '}
                      {formatCompactNaira(a.securityDamagesAmount)}
                    </div>
                  </div>
                ),
              },
              {
                key: 'occupancy',
                header: 'Occupancy / Bills',
                accessor: (a: any) => (a.isOccupied ? 'Occupied' : 'Vacant'),
                render: (a: any) => (
                  <div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                        a.isOccupied
                          ? 'bg-blue-50 text-blue-800'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {a.isOccupied
                        ? 'Occupied'
                        : a.vacantDateUtc
                        ? `Vacant (${new Date(a.vacantDateUtc).toLocaleDateString()})`
                        : 'Vacant'}
                    </span>
                    <div className="text-[11px] text-[#65716B] mt-1">
                      {a.recurringBillsCount} recurring bill(s)
                    </div>
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                accessor: (a: any) => (a.isEnabled ? 'Enabled' : 'Disabled'),
                render: (a: any) => (
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      a.isEnabled
                        ? 'bg-[#E9F6EE] text-[#16845B]'
                        : 'bg-red-50 text-[#C94B4B]'
                    }`}
                  >
                    {a.isEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                ),
              },
              {
                key: 'action',
                header: 'Action',
                headerClassName: 'text-right',
                cellClassName: 'text-right',
                sortable: false,
                render: (a: any) => (
                  <ActionButton
                    variant={a.isEnabled ? 'danger' : 'primary'}
                    size="xs"
                    loadingText={a.isEnabled ? 'Disabling…' : 'Enabling…'}
                    onClick={async () => {
                      await adminFetch(`/admin/apartments/${a.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isEnabled: !a.isEnabled }),
                      });
                      setBanner(
                        `Apartment "${a.unitNumber}" ${
                          !a.isEnabled ? 'enabled' : 'disabled'
                        }.`
                      );
                      await loadApartments(1, 1000);
                    }}
                  >
                    <Power className="w-3 h-3 mr-1 inline" />
                    {a.isEnabled ? 'Disable' : 'Enable'}
                  </ActionButton>
                ),
              },
            ]}
          />
        )}

        {/* =================================================================== */}
        {/* 6. PLATFORM FINANCIAL REPORTS & CSV EXPORT                          */}
        {/* =================================================================== */}
        {section === 'financial-reports' && finReport && (
          <div className="space-y-6 tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-[#E2E7E4] p-5">
              <div>
                <h2 className="text-base font-bold text-[#17211D]">
                  Auditable Platform Financial Statements &amp; Ledger
                </h2>
                <p className="text-xs text-[#65716B]">
                  Separates Landlord SaaS Subscriptions, Uniform House-Hunting Fees, and Facilitated
                  Rental Payments (`NUMERIC(18,2)`).
                </p>
              </div>
              <ActionButton
                variant="primary"
                size="sm"
                loadingText="Generating CSV…"
                onClick={handleExportFinancialCsv}
              >
                <Download className="w-4 h-4 mr-1 inline" /> Export Financial CSV
              </ActionButton>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                <div className="text-xs text-[#65716B]">Total Platform Direct Revenue (LIVE Only)</div>
                <div className="text-2xl font-extrabold text-[#16845B] mt-1">
                  {formatNaira(finReport.summary.totalPlatformRevenue)}
                </div>
                <div className="text-[11px] text-[#65716B] mt-1">
                  SaaS: {formatNaira(finReport.summary.landlordSaaSRevenue)} · AI Credits:{' '}
                  {formatNaira(finReport.summary.uniformHouseHuntingRevenue)}
                </div>
                {Number(finReport.summary.testTransactionsCountExcluded || 0) > 0 && (
                  <div className="text-[10.5px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5 mt-1.5 inline-block">
                    TEST Excluded: {formatNaira(finReport.summary.testTransactionsVolumeExcluded)} ({finReport.summary.testTransactionsCountExcluded} test tx)
                  </div>
                )}
              </div>
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                <div className="text-xs text-[#65716B]">Facilitated Rental Payments</div>
                <div className="text-2xl font-extrabold text-[#123D32] mt-1">
                  {formatNaira(finReport.summary.totalRentalVolumeFacilitated)}
                </div>
                <div className="text-[11px] text-[#65716B] mt-1">
                  Gateway: {formatCompactNaira(finReport.summary.rentalGatewayVerifiedVolume)} ·
                  Manual: {formatCompactNaira(finReport.summary.rentalManualRecordedVolume)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                <div className="text-xs text-[#65716B]">Deposits Held / Portfolio Expenses</div>
                <div className="text-xl font-extrabold text-[#17211D] mt-1">
                  {formatNaira(finReport.summary.activeSecurityDepositsHeld)}
                </div>
                <div className="text-[11px] text-[#65716B] mt-1">
                  Expenses tracked: {formatNaira(finReport.summary.landlordExpensesTracked)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5">
                <div className="text-xs text-[#65716B]">Reversals &amp; Outstanding Arrears</div>
                <div className="text-xl font-extrabold text-[#C94B4B] mt-1">
                  {formatNaira(finReport.summary.outstandingRentArrears)}
                </div>
                <div className="text-[11px] text-[#65716B] mt-1">
                  Auditable reversals: {formatNaira(finReport.summary.reversedTransactionsVolume)}
                </div>
              </div>
            </div>

            <AdminDataTable
              title="Financial Transactions Ledger"
              subtitle="Auditable ledger with Select2 filters across Payment Stream, Verification Source, Gateway Provider, and Status."
              data={finReport.transactions.items || []}
              rowKey={(tx: any) => tx.id}
              defaultPageSize={10}
              exportFilename="ogalandlord-financial-ledger"
              searchPlaceholder="Search payment reference, payer email, or organisation…"
              select2Filters={[
                {
                  key: 'purposeLabel',
                  label: 'Payment Stream',
                  placeholder: 'All Payment Streams',
                  getValue: (tx: any) => tx.purposeLabel,
                },
                {
                  key: 'sourceType',
                  label: 'Verification Source',
                  placeholder: 'All Sources',
                  getValue: (tx: any) => tx.sourceType,
                },
                {
                  key: 'provider',
                  label: 'Gateway Provider',
                  placeholder: 'All Providers',
                  getValue: (tx: any) => tx.provider,
                },
                {
                  key: 'actualProviderMode',
                  label: 'Payment Environment',
                  placeholder: 'All Environments (LIVE & TEST)',
                  getValue: (tx: any) => tx.actualProviderMode || 'TEST',
                },
                {
                  key: 'statusLabel',
                  label: 'Transaction Status',
                  placeholder: 'All Statuses',
                  getValue: (tx: any) => tx.statusLabel,
                },
              ]}
              columns={[
                {
                  key: 'paidAtUtc',
                  header: 'Date',
                  accessor: (tx: any) => tx.paidAtUtc,
                  render: (tx: any) => (
                    <span className="text-[#65716B]">
                      {new Date(tx.paidAtUtc).toLocaleDateString()}
                    </span>
                  ),
                },
                {
                  key: 'paymentReference',
                  header: 'Reference',
                  cellClassName: 'font-mono font-bold text-[#123D32]',
                  accessor: (tx: any) => tx.paymentReference,
                  render: (tx: any) => tx.paymentReference,
                },
                {
                  key: 'purposeLabel',
                  header: 'Stream & Source',
                  accessor: (tx: any) => tx.purposeLabel,
                  searchText: (tx: any) => `${tx.purposeLabel} ${tx.sourceType} ${tx.provider}`,
                  render: (tx: any) => (
                    <div>
                      <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                        <span>{tx.purposeLabel}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                            tx.actualProviderMode === 'LIVE'
                              ? 'bg-[#E9F6EE] text-[#075B3D]'
                              : 'bg-amber-100 text-amber-900 border border-amber-300'
                          }`}
                        >
                          {tx.actualProviderMode === 'LIVE' ? 'LIVE' : 'TEST'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#65716B]">
                        {tx.sourceType} ({tx.provider})
                        {tx.isFallbackToTest ? ' · Fallback to TEST' : ''}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'payerEmail',
                  header: 'Payer / Organisation',
                  accessor: (tx: any) => tx.payerEmail,
                  searchText: (tx: any) => `${tx.payerEmail} ${tx.organisationName}`,
                  render: (tx: any) => (
                    <div>
                      <div>{tx.payerEmail}</div>
                      <div className="text-[11px] text-[#65716B]">{tx.organisationName}</div>
                    </div>
                  ),
                },
                {
                  key: 'amount',
                  header: 'Amount',
                  cellClassName: 'font-extrabold text-[#17211D]',
                  accessor: (tx: any) => tx.amount,
                  render: (tx: any) => formatNaira(tx.amount, true),
                },
                {
                  key: 'statusLabel',
                  header: 'Status',
                  accessor: (tx: any) => tx.statusLabel,
                  render: (tx: any) => (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        tx.isReversed
                          ? 'bg-red-50 text-[#C94B4B]'
                          : 'bg-[#E9F6EE] text-[#16845B]'
                      }`}
                    >
                      {tx.statusLabel}
                    </span>
                  ),
                },
              ]}
            />
          </div>
        )}

        {/* =================================================================== */}
        {/* 7. MARKETPLACE MODERATION DATATABLE + SELECT2 FILTERS               */}
        {/* =================================================================== */}
        {section === 'moderation' && (
          <AdminDataTable
            title="Marketplace Advertisements Moderation"
            subtitle="Moderate published & paused listings with Select2 filters by State, Listing Status, and Duplicate Flags."
            data={moderation.listings || []}
            rowKey={(l: any) => l.id}
            defaultPageSize={10}
            exportFilename="ogalandlord-marketplace-moderation"
            searchPlaceholder="Search listing title, neighbourhood, or state…"
            select2Filters={[
              {
                key: 'state',
                label: 'State',
                placeholder: 'All States',
                getValue: (l: any) => l.state,
              },
              {
                key: 'status',
                label: 'Moderation Status',
                placeholder: 'All Statuses',
                getValue: (l: any) => l.status,
              },
              {
                key: 'duplicate',
                label: 'Duplicate Screening',
                placeholder: 'All Ads',
                getValue: (l: any) =>
                  l.isFlaggedPotentialDuplicate ? 'Potential Duplicate' : 'Clean',
              },
            ]}
            columns={[
              {
                key: 'title',
                header: 'Advertisement Title',
                accessor: (l: any) => l.title,
                render: (l: any) => (
                  <div className="font-bold text-sm text-[#17211D]">{l.title}</div>
                ),
              },
              {
                key: 'location',
                header: 'Location',
                accessor: (l: any) => `${l.state} ${l.neighbourhood}`,
                render: (l: any) => (
                  <span className="text-[#4A5550]">
                    {l.neighbourhood}, {l.state}
                  </span>
                ),
              },
              {
                key: 'askingRent',
                header: 'Asking Rent',
                accessor: (l: any) => l.askingRent,
                render: (l: any) => (
                  <span className="font-bold text-[#123D32]">{formatNaira(l.askingRent)}</span>
                ),
              },
              {
                key: 'status',
                header: 'Status & Flags',
                accessor: (l: any) => l.status,
                render: (l: any) => (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        l.status === 'Published'
                          ? 'bg-[#E9F6EE] text-[#16845B]'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {l.status}
                    </span>
                    {l.isFlaggedPotentialDuplicate && (
                      <span className="px-2 py-0.5 rounded-full bg-red-50 text-[#C94B4B] text-[10px] font-bold">
                        Potential Duplicate
                      </span>
                    )}
                  </div>
                ),
              },
              {
                key: 'action',
                header: 'Action',
                headerClassName: 'text-right',
                cellClassName: 'text-right',
                sortable: false,
                render: (l: any) => {
                  const isPublished = l.status === 'Published';
                  return (
                    <ActionButton
                      variant={isPublished ? 'danger' : 'primary'}
                      size="xs"
                      loadingText={isPublished ? 'Pausing…' : 'Enabling…'}
                      onClick={async () => {
                        const target = isPublished ? 'Paused' : 'Published';
                        await adminFetch(
                          `/admin/listings/${l.id}/moderate?newStatus=${target}`,
                          { method: 'POST' }
                        );
                        setBanner(`Listing updated to ${target}.`);
                        await loadModeration(1, 1000);
                      }}
                    >
                      {isPublished ? (
                        <>
                          <Ban className="w-3 h-3 mr-1 inline" /> Disable Ad
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3 h-3 mr-1 inline" /> Enable Ad
                        </>
                      )}
                    </ActionButton>
                  );
                },
              },
            ]}
          />
        )}

        {/* =================================================================== */}
        {/* 8. DATA CONNECTORS SETUP & PUBLIC HOUSE RENTALS EXTRACTION          */}
        {/* =================================================================== */}
        {section === 'connectors' && (
          <DataConnectorsSetup
            adminFetch={adminFetch}
            states={adminStates}
            onBanner={(msg) => setBanner(msg)}
            onOpenAiTestGround={() => setSection('ai-test-ground')}
          />
        )}

        {section === 'ai-test-ground' && (
          <AiTestGroundSetup
            adminFetch={adminFetch}
            states={adminStates}
            onBanner={(msg) => setBanner(msg)}
          />
        )}

        {/* =================================================================== */}
        {/* 9. VALUATION THRESHOLDS                                             */}
        {/* =================================================================== */}
        {section === 'valuation-rules' && valRule && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await adminFetch('/admin/valuation-rules', {
                method: 'PUT',
                body: JSON.stringify(valRule),
              });
              setBanner('Deterministic valuation classification thresholds updated.');
              await loadAllConsoleData();
            }}
            className="bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4 text-xs max-w-2xl"
          >
            <h3 className="font-bold text-base">
              Deterministic Valuation Thresholds ({valRule.algorithmVersion})
            </h3>
            <div className="grid grid-cols-3 gap-3">
              <label>
                Low (&lt; %)
                <input
                  type="number"
                  value={valRule.lowDeviationThresholdPercent}
                  onChange={(e) =>
                    setValRule({
                      ...valRule,
                      lowDeviationThresholdPercent: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </label>
              <label>
                Moderate (≤ %)
                <input
                  type="number"
                  value={valRule.moderateUpperThresholdPercent}
                  onChange={(e) =>
                    setValRule({
                      ...valRule,
                      moderateUpperThresholdPercent: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </label>
              <label>
                High (≤ %)
                <input
                  type="number"
                  value={valRule.highUpperThresholdPercent}
                  onChange={(e) =>
                    setValRule({
                      ...valRule,
                      highUpperThresholdPercent: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label>
                Min Comparable Sample
                <input
                  type="number"
                  value={valRule.minimumComparableSampleCount}
                  onChange={(e) =>
                    setValRule({
                      ...valRule,
                      minimumComparableSampleCount: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </label>
              <label>
                High-Confidence Sample
                <input
                  type="number"
                  value={valRule.highConfidenceMinSampleCount}
                  onChange={(e) =>
                    setValRule({
                      ...valRule,
                      highConfidenceMinSampleCount: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <ActionButton type="submit" variant="forest" loadingText="Saving Rules…">
              Save Valuation Thresholds
            </ActionButton>
          </form>
        )}

        {/* =================================================================== */}
        {/* 10. USERS & MFA SECURITY DATATABLE + SELECT2 FILTERS                */}
        {/* =================================================================== */}
        {section === 'users' && (
          <AdminDataTable
            title="Platform Users & MFA Security"
            subtitle="Directory of all registered accounts with Select2 filters for Account Status, MFA Security, and Email Verification."
            data={users}
            rowKey={(u: any) => u.id}
            defaultPageSize={10}
            exportFilename="ogalandlord-users"
            searchPlaceholder="Search user full name, email address, or phone number…"
            select2Filters={[
              {
                key: 'status',
                label: 'Account Status',
                placeholder: 'All Statuses',
                getValue: (u: any) => (u.isSuspended ? 'Suspended' : 'Enabled'),
              },
              {
                key: 'mfa',
                label: 'MFA Security',
                placeholder: 'All MFA States',
                getValue: (u: any) => (u.mfaEnabled ? 'MFA Enabled' : 'MFA Off'),
              },
              {
                key: 'verified',
                label: 'Email Verification',
                placeholder: 'All Verification States',
                getValue: (u: any) => (u.emailVerified ? 'Verified' : 'Pending'),
              },
            ]}
            columns={[
              {
                key: 'fullName',
                header: 'User',
                cellClassName: 'font-bold text-[#17211D]',
                accessor: (u: any) => u.fullName,
                render: (u: any) => u.fullName,
              },
              {
                key: 'email',
                header: 'Contact',
                accessor: (u: any) => u.email,
                searchText: (u: any) => `${u.email} ${u.phoneNumber || ''}`,
                render: (u: any) => (
                  <div>
                    <div>{u.email}</div>
                    <div className="text-[#65716B]">{u.phoneNumber}</div>
                  </div>
                ),
              },
              {
                key: 'mfa',
                header: 'MFA / Verified',
                accessor: (u: any) => `${u.mfaEnabled}-${u.emailVerified}`,
                render: (u: any) => (
                  <span>
                    MFA: <strong>{u.mfaEnabled ? 'Enabled' : 'No'}</strong> · Email:{' '}
                    <strong>{u.emailVerified ? 'Verified' : 'Pending'}</strong>
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                accessor: (u: any) => (u.isSuspended ? 'Suspended' : 'Enabled'),
                render: (u: any) =>
                  u.isSuspended ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-red-50 text-[#C94B4B] font-bold">
                      Disabled / Suspended
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#E9F6EE] text-[#16845B] font-bold">
                      Enabled
                    </span>
                  ),
              },
              {
                key: 'action',
                header: 'Action',
                headerClassName: 'text-right',
                cellClassName: 'text-right',
                sortable: false,
                render: (u: any) => (
                  <ActionButton
                    variant={u.isSuspended ? 'primary' : 'danger'}
                    size="xs"
                    loadingText="Updating…"
                    onClick={async () => {
                      await adminFetch(
                        `/admin/users/${u.id}/suspend?suspend=${!u.isSuspended}`,
                        { method: 'POST' }
                      );
                      await loadAllConsoleData();
                    }}
                  >
                    {u.isSuspended ? 'Enable Account' : 'Suspend Account'}
                  </ActionButton>
                ),
              },
            ]}
          />
        )}

        {/* =================================================================== */}
        {/* 11. AI SETUP + AI TELEMETRY, TOKEN & SPEND REPORT + 12. AUDIT LOGS  */}
        {/* =================================================================== */}
        {section === 'ai-setup' && (
          <AiSetupView
            adminFetch={adminFetch}
            onBanner={(msg) => setBanner(msg)}
            onSaved={loadAllConsoleData}
            onOpenUsage={() => setSection('ai')}
            onOpenProfit={() => setSection('ai-profit')}
          />
        )}

        {section === 'ai-profit' && (
          <AiProfitModule
            adminFetch={adminFetch}
            onBanner={(msg) => setBanner(msg)}
            onOpenAiSetup={() => setSection('ai-setup')}
            onOpenAiUsage={() => setSection('ai')}
          />
        )}

        {section === 'ai' && (
          <AiUsageReportSetup
            adminFetch={adminFetch}
            initialData={aiUsage}
            onBanner={(msg) => setBanner(msg)}
            onOpenAiSetup={() => setSection('ai-setup')}
          />
        )}

        {section === 'audit' && (() => {
          const rawLogs: any[] = Array.isArray(auditData.auditLogs) ? auditData.auditLogs : [];
          const moduleOptions: string[] =
            Array.isArray(auditData.availableModules) && auditData.availableModules.length > 0
              ? auditData.availableModules
              : Array.from(
                  new Set(rawLogs.map((a) => a.module || 'System & Governance'))
                ).sort();

          const userOptions: { key: string; label: string }[] = (() => {
            const base: { key: string; label: string }[] = [{ key: 'system', label: 'System (Automated)' }];
            const seen = new Set<string>(['system']);
            const srvUsers: any[] = Array.isArray(auditData.availableUsers) ? auditData.availableUsers : [];
            srvUsers.forEach((u) => {
              if (u?.key && !seen.has(u.key)) {
                seen.add(u.key);
                base.push({ key: u.key, label: u.label || u.email || u.name });
              }
            });
            rawLogs.forEach((a) => {
              const k = a.actorKey || (a.actorUserId ? String(a.actorUserId) : 'system');
              if (!seen.has(k)) {
                seen.add(k);
                base.push({ key: k, label: a.actorDisplay || a.actorName || k });
              }
            });
            return base;
          })();

          const filteredLogs = rawLogs.filter((a) => {
            if (auditModuleFilter && (a.module || 'System & Governance') !== auditModuleFilter) {
              return false;
            }
            if (auditUserFilter) {
              const rowKey = a.actorKey || (a.actorUserId ? String(a.actorUserId) : 'system');
              if (rowKey !== auditUserFilter) return false;
            }
            if (auditFromDate && a.createdAtUtc) {
              const rowTime = new Date(a.createdAtUtc).getTime();
              const startTime = new Date(`${auditFromDate}T00:00:00Z`).getTime();
              if (!Number.isNaN(startTime) && rowTime < startTime) return false;
            }
            if (auditToDate && a.createdAtUtc) {
              const rowTime = new Date(a.createdAtUtc).getTime();
              const endTime = new Date(`${auditToDate}T23:59:59.999Z`).getTime();
              if (!Number.isNaN(endTime) && rowTime > endTime) return false;
            }
            return true;
          });

          const hasActiveAuditFilters = Boolean(
            auditModuleFilter || auditUserFilter || auditFromDate || auditToDate
          );

          const applyQuickDatePreset = (days: number | null) => {
            if (days === null) {
              setAuditFromDate('');
              setAuditToDate('');
              loadAuditLogs({ fromDate: '', toDate: '' });
              return;
            }
            const now = new Date();
            const endStr = now.toISOString().split('T')[0];
            const start = new Date(now);
            start.setUTCDate(start.getUTCDate() - (days - 1));
            const startStr = start.toISOString().split('T')[0];
            setAuditFromDate(startStr);
            setAuditToDate(endStr);
            loadAuditLogs({ fromDate: startStr, toDate: endStr });
          };

          return (
            <div className="space-y-6">
              {/* Audit Trail Report Filter Bar: Module, Date Range & User */}
              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-4 text-xs shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-sm text-[#17211D]">
                      Audit Trail Report Filters (Module, Date &amp; Users)
                    </h3>
                    <p className="text-[#65716B] mt-0.5">
                      Narrow platform audit records by functional module, actor user account, and
                      exact date window.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyQuickDatePreset(1)}
                      className="px-2.5 py-1 rounded-lg border border-[#D8DFDC] bg-[#F6F7F3] hover:bg-[#EAF6EE] font-semibold text-[#123D32] cursor-pointer"
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickDatePreset(7)}
                      className="px-2.5 py-1 rounded-lg border border-[#D8DFDC] bg-[#F6F7F3] hover:bg-[#EAF6EE] font-semibold text-[#123D32] cursor-pointer"
                    >
                      Last 7 Days
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickDatePreset(30)}
                      className="px-2.5 py-1 rounded-lg border border-[#D8DFDC] bg-[#F6F7F3] hover:bg-[#EAF6EE] font-semibold text-[#123D32] cursor-pointer"
                    >
                      Last 30 Days
                    </button>
                    {hasActiveAuditFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuditModuleFilter('');
                          setAuditUserFilter('');
                          setAuditFromDate('');
                          setAuditToDate('');
                          loadAuditLogs({ module: '', user: '', fromDate: '', toDate: '' });
                        }}
                        className="px-3 py-1 rounded-lg bg-red-50 border border-red-200 text-[#C94B4B] font-bold cursor-pointer"
                      >
                        Reset All Filters
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div>
                    <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#4A5550] mb-1">
                      Module
                    </label>
                    <select
                      value={auditModuleFilter}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAuditModuleFilter(val);
                        loadAuditLogs({ module: val });
                      }}
                      className="w-full rounded-xl border border-[#D8DFDC] bg-white px-3 py-2 text-xs font-semibold text-[#17211D]"
                    >
                      <option value="">All Modules ({moduleOptions.length})</option>
                      {moduleOptions.map((mod) => (
                        <option key={mod} value={mod}>
                          {mod}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#4A5550] mb-1">
                      User
                    </label>
                    <select
                      value={auditUserFilter}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAuditUserFilter(val);
                        loadAuditLogs({ user: val });
                      }}
                      className="w-full rounded-xl border border-[#D8DFDC] bg-white px-3 py-2 text-xs font-semibold text-[#17211D]"
                    >
                      <option value="">All Users ({userOptions.length})</option>
                      {userOptions.map((u) => (
                        <option key={u.key} value={u.key}>
                          {u.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#4A5550] mb-1">
                      From Date
                    </label>
                    <input
                      type="date"
                      value={auditFromDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAuditFromDate(val);
                        loadAuditLogs({ fromDate: val });
                      }}
                      className="w-full rounded-xl border border-[#D8DFDC] bg-white px-3 py-2 text-xs font-semibold text-[#17211D]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#4A5550] mb-1">
                      To Date
                    </label>
                    <input
                      type="date"
                      value={auditToDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAuditToDate(val);
                        loadAuditLogs({ toDate: val });
                      }}
                      className="w-full rounded-xl border border-[#D8DFDC] bg-white px-3 py-2 text-xs font-semibold text-[#17211D]"
                    />
                  </div>
                </div>
              </div>

              <AdminDataTable
                title="Immutable Platform Audit Trail Report"
                subtitle="Filter privileged governance & operational events by Module, Date, User, or Action and export to CSV."
                data={filteredLogs}
                loading={auditLoading}
                rowKey={(a: any) => a.id}
                defaultPageSize={25}
                exportFilename="ogalandlord-audit-trail-report"
                searchPlaceholder="Search module, user, summary, action, or target ID…"
                select2Filters={[
                  {
                    key: 'module',
                    label: 'Module',
                    placeholder: 'All Modules',
                    getValue: (a: any) => a.module || 'System & Governance',
                  },
                  {
                    key: 'user',
                    label: 'User',
                    placeholder: 'All Users',
                    getValue: (a: any) => a.actorDisplay || a.actorName || 'System',
                  },
                  {
                    key: 'action',
                    label: 'Audit Action',
                    placeholder: 'All Audit Actions',
                    getValue: (a: any) => a.action,
                  },
                ]}
                columns={[
                  {
                    key: 'createdAtUtc',
                    header: 'Date & Time',
                    accessor: (a: any) => a.createdAtUtc,
                    render: (a: any) => (
                      <span className="text-[#65716B] tabular-nums whitespace-nowrap">
                        {new Date(a.createdAtUtc).toLocaleString()}
                      </span>
                    ),
                  },
                  {
                    key: 'module',
                    header: 'Module',
                    accessor: (a: any) => a.module || 'System & Governance',
                    render: (a: any) => (
                      <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#EAF6EE] text-[#123D32] font-bold text-[11px]">
                        {a.module || 'System & Governance'}
                      </span>
                    ),
                  },
                  {
                    key: 'actorDisplay',
                    header: 'User',
                    accessor: (a: any) => a.actorDisplay || a.actorName || 'System',
                    render: (a: any) => (
                      <div>
                        <div className="font-semibold text-[#17211D]">
                          {a.actorName || 'System'}
                        </div>
                        {a.actorEmail && (
                          <div className="text-[10.5px] text-[#65716B]">{a.actorEmail}</div>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: 'summary',
                    header: 'Activity & Action',
                    accessor: (a: any) => a.summary || a.action,
                    searchText: (a: any) => `${a.summary || ''} ${a.action || ''}`,
                    render: (a: any) => (
                      <div>
                        <div className="font-semibold text-[#17211D]">
                          {a.summary || a.action}
                        </div>
                        <div className="font-mono text-[10.5px] text-[#16845B]">{a.action}</div>
                      </div>
                    ),
                  },
                  {
                    key: 'entityType',
                    header: 'Entity Type',
                    accessor: (a: any) => a.entityType || a.entityName || 'System',
                    render: (a: any) => a.entityType || a.entityName || 'System',
                  },
                  {
                    key: 'entityId',
                    header: 'Target ID',
                    cellClassName: 'font-mono text-[11px] text-[#65716B]',
                    accessor: (a: any) => a.entityId || '',
                    render: (a: any) => a.entityId || '—',
                  },
                ]}
              />

              <AdminDataTable
                title="Transactional Outbox Relay Status (RabbitMQ)"
              subtitle="Inspect domain integration events and filter by Routing Key or Broker Delivery Status."
              data={auditData.outboxMessages || []}
              rowKey={(o: any) => o.id}
              defaultPageSize={10}
              exportFilename="ogalandlord-outbox-messages"
              searchPlaceholder="Search routing key…"
              select2Filters={[
                {
                  key: 'routingKey',
                  label: 'Routing Key',
                  placeholder: 'All Routing Keys',
                  getValue: (o: any) => o.routingKey,
                },
                {
                  key: 'status',
                  label: 'Relay Status',
                  placeholder: 'All Relay States',
                  getValue: (o: any) =>
                    o.processedAtUtc ? 'Published to Broker' : 'Queued',
                },
              ]}
              columns={[
                {
                  key: 'createdAtUtc',
                  header: 'Queued At',
                  accessor: (o: any) => o.createdAtUtc,
                  render: (o: any) => (
                    <span className="text-[#65716B]">
                      {o.createdAtUtc ? new Date(o.createdAtUtc).toLocaleString() : '—'}
                    </span>
                  ),
                },
                {
                  key: 'routingKey',
                  header: 'Routing Key',
                  cellClassName: 'font-mono font-semibold text-[#17211D]',
                  accessor: (o: any) => o.routingKey,
                  render: (o: any) => o.routingKey,
                },
                {
                  key: 'status',
                  header: 'Relay Status',
                  accessor: (o: any) =>
                    o.processedAtUtc ? 'Published to Broker' : 'Queued',
                  render: (o: any) => (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        o.processedAtUtc
                          ? 'bg-[#E9F6EE] text-[#16845B]'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {o.processedAtUtc ? 'Published to Broker' : 'Queued'}
                    </span>
                  ),
                },
              ]}
            />
          </div>
          );
        })()}

        {section === 'lookup-setup' && (
          <LookupAndLocationsSetup
            adminFetch={adminFetch}
            onBanner={(msg) => setBanner(msg)}
          />
        )}

        {section === 'system-health' && (
          <SystemHealthAndMetricsView adminFetch={adminFetch} />
        )}

        {section === 'brand-theme' && (
          <BrandAndThemeSetup
            adminFetch={adminFetch}
            onBanner={(msg) => setBanner(msg)}
          />
        )}

        {section === 'environment-payments' && (
          <EnvironmentAndLivePaymentsSetup
            adminFetch={adminFetch}
            onBanner={(msg) => setBanner(msg)}
            onModeChanged={(m) => setRuntimeMode(m)}
          />
        )}

        {section === 'mobile-app-links' && (
          <MobileAppLinksSetup
            adminFetch={adminFetch}
            onBanner={(msg) => setBanner(msg)}
          />
        )}
      </main>

      {/* MODAL: CREATE / EDIT SUBSCRIPTION PACKAGE WITH FEATURE CHECKBOXES */}
      {planModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 sm:p-7 space-y-4 shadow-2xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="font-bold text-base text-[#17211D]">
                  {editingPlan
                    ? `Configure Package — ${editingPlan.name}`
                    : `Create ${planForm.audience} Subscription Package`}
                </h3>
                <p className="text-[11px] text-[#65716B]">
                  Select exact features and numeric quotas granted to Web Portal and Mobile App
                  users on this package.
                </p>
              </div>
              <button
                onClick={() => {
                  setModalError(null);
                  setPlanModalOpen(false);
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
                  if (editingPlan) {
                    await adminFetch(`/admin/subscriptions/plans/${editingPlan.id}`, {
                      method: 'PUT',
                      body: JSON.stringify(planForm),
                    });
                    setBanner(`Updated package '${planForm.name}' and synced permissions.`);
                  } else {
                    await adminFetch('/admin/subscriptions/plans', {
                      method: 'POST',
                      body: JSON.stringify(planForm),
                    });
                    setBanner(`Created ${planForm.audience} package '${planForm.name}'.`);
                  }
                  setModalError(null);
                  setPlanModalOpen(false);
                  await loadAllConsoleData();
                } catch (err: any) {
                  setModalError(formatErrorMessage(err, 'Unable to save subscription package.'));
                }
              }}
              className="space-y-4 text-xs"
            >
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Target User Group</label>
                  <select
                    value={planForm.audience}
                    onChange={(e) => {
                      const nextAud = e.target.value as 'Landlord' | 'Tenant';
                      const defaultFeats = (
                        nextAud === 'Tenant' ? featureCatalog.tenant : featureCatalog.landlord
                      ).map((f: any) => f.key);
                      setPlanForm({
                        ...planForm,
                        audience: nextAud,
                        enabledFeatures: defaultFeats,
                        maxProperties: nextAud === 'Tenant' ? 0 : planForm.maxProperties || 5,
                        maxUnits: nextAud === 'Tenant' ? 0 : planForm.maxUnits || 20,
                        maxStaffAccounts: nextAud === 'Tenant' ? 0 : planForm.maxStaffAccounts || 2,
                      });
                    }}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-semibold"
                  >
                    <option value="Landlord">Landlord / Property Manager</option>
                    <option value="Tenant">Tenant / Prospective Tenant</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Package Name</label>
                  <input
                    required
                    value={planForm.name}
                    onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                    placeholder="e.g. Landlord Freemium"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Package Code</label>
                  <input
                    required
                    value={planForm.code}
                    onChange={(e) => setPlanForm({ ...planForm, code: e.target.value })}
                    placeholder="e.g. LANDLORD_FREEMIUM"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm uppercase font-mono"
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 font-bold text-[#123D32] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={planForm.isFreemium}
                      onChange={(e) =>
                        setPlanForm({
                          ...planForm,
                          isFreemium: e.target.checked,
                          annualPrice: e.target.checked ? 0 : planForm.annualPrice || 120000,
                        })
                      }
                    />
                    Freemium Package (₦0 Free Tier)
                  </label>
                  <span className="text-[11px] text-[#65716B]">
                    {planForm.isFreemium
                      ? 'Automatically assigned as free baseline tier when no paid subscription is active'
                      : 'Paid subscription / pass tier'}
                  </span>
                </div>

                <div className="grid sm:grid-cols-3 gap-3 tabular-nums">
                  <div>
                    <label className="block font-semibold mb-1">
                      {planForm.audience === 'Tenant'
                        ? 'Package Fee (₦)'
                        : 'Annual Subscription Fee (₦ / yr)'}
                    </label>
                    <input
                      required
                      type="number"
                      min={0}
                      disabled={planForm.isFreemium}
                      value={planForm.isFreemium ? 0 : planForm.annualPrice}
                      onChange={(e) =>
                        setPlanForm({ ...planForm, annualPrice: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm font-bold disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Monthly AI Allowance</label>
                    <input
                      type="number"
                      min={0}
                      value={planForm.monthlyAiRequestsAllowance}
                      onChange={(e) =>
                        setPlanForm({
                          ...planForm,
                          monthlyAiRequestsAllowance: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Storage Quota (MB)</label>
                    <input
                      type="number"
                      min={64}
                      value={planForm.storageQuotaMb}
                      onChange={(e) =>
                        setPlanForm({ ...planForm, storageQuotaMb: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                    />
                  </div>

                  {planForm.audience === 'Tenant' && !planForm.isFreemium && (
                    <>
                      <div>
                        <label className="block font-semibold mb-1">Pass Validity (Days)</label>
                        <input
                          type="number"
                          min={1}
                          value={planForm.validityDays}
                          onChange={(e) =>
                            setPlanForm({ ...planForm, validityDays: Number(e.target.value) })
                          }
                          className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">
                          Included Active Search Alerts
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={planForm.includedActiveRequests}
                          onChange={(e) =>
                            setPlanForm({
                              ...planForm,
                              includedActiveRequests: Number(e.target.value),
                            })
                          }
                          className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                        />
                      </div>
                    </>
                  )}

                  {planForm.audience === 'Landlord' && (
                    <>
                      <div>
                        <label className="block font-semibold mb-1">Max Properties</label>
                        <input
                          type="number"
                          min={0}
                          value={planForm.maxProperties}
                          onChange={(e) =>
                            setPlanForm({ ...planForm, maxProperties: Number(e.target.value) })
                          }
                          className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Max Apartments / Units</label>
                        <input
                          type="number"
                          min={0}
                          value={planForm.maxUnits}
                          onChange={(e) =>
                            setPlanForm({ ...planForm, maxUnits: Number(e.target.value) })
                          }
                          className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Max Staff Seats</label>
                        <input
                          type="number"
                          min={0}
                          value={planForm.maxStaffAccounts}
                          onChange={(e) =>
                            setPlanForm({
                              ...planForm,
                              maxStaffAccounts: Number(e.target.value),
                            })
                          }
                          className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">
                          Active Marketplace Listings Limit
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={planForm.activeMarketplaceListingsAllowance}
                          onChange={(e) =>
                            setPlanForm({
                              ...planForm,
                              activeMarketplaceListingsAllowance: Number(e.target.value),
                            })
                          }
                          className="w-full rounded-xl bg-white border border-[#D8DFDC] px-3 py-2 text-sm"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* GRANULAR FEATURE CHECKBOXES SELECTOR */}
              <div className="rounded-2xl border border-[#16845B]/40 bg-[#EAF6EE]/25 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-xs text-[#123D32] uppercase tracking-wider">
                      {planForm.audience} Package Feature Checkboxes (
                      {planForm.enabledFeatures.length} Selected)
                    </div>
                    <p className="text-[11px] text-[#65716B]">
                      Checked features immediately unlock the corresponding Portal &amp; Mobile App
                      operations for subscribers on this package.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const list =
                          planForm.audience === 'Tenant'
                            ? featureCatalog.tenant
                            : featureCatalog.landlord;
                        setPlanForm({
                          ...planForm,
                          enabledFeatures: list.map((f: any) => f.key),
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-[#D8DFDC] hover:border-[#16845B] text-[11px] font-bold text-[#123D32] cursor-pointer"
                    >
                      Check All
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlanForm({ ...planForm, enabledFeatures: [] })}
                      className="px-2.5 py-1 rounded-lg bg-white border border-[#D8DFDC] text-[11px] font-semibold text-[#65716B] cursor-pointer"
                    >
                      Uncheck All
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-2.5">
                  {(planForm.audience === 'Tenant'
                    ? featureCatalog.tenant
                    : featureCatalog.landlord
                  ).map((feat: any) => {
                    const isChecked = planForm.enabledFeatures.includes(feat.key);
                    return (
                      <label
                        key={feat.key}
                        className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${
                          isChecked
                            ? 'bg-white border-[#16845B] shadow-2xs'
                            : 'bg-white/60 border-[#E2E7E4] hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...planForm.enabledFeatures, feat.key]
                              : planForm.enabledFeatures.filter((k) => k !== feat.key);
                            setPlanForm({
                              ...planForm,
                              enabledFeatures: next,
                              includesAdvancedReports: next.includes('advanced_financial_reports'),
                            });
                          }}
                          className="mt-0.5 accent-[#16845B]"
                        />
                        <div className="space-y-0.5">
                          <div className="font-bold text-xs text-[#17211D]">{feat.label}</div>
                          <div className="text-[11px] text-[#65716B] leading-snug">
                            {feat.description}
                          </div>
                          <div className="font-mono text-[10px] text-[#16845B]">
                            Mobile/API permission: {feat.mobileModuleKey}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Description</label>
                <input
                  value={planForm.description}
                  onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
                  placeholder="Summary displayed on pricing & mobile upgrade cards"
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <ActionButton variant="outline" onClick={() => setPlanModalOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" loadingText="Saving Package…">
                  {editingPlan ? 'Save Package & Permissions' : 'Create Subscription Package'}
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ASSIGN / RENEW ANNUAL ORGANISATION SUBSCRIPTION */}
      {assignSubOrg && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-base">
                Assign Annual Subscription — {assignSubOrg.organisationName}
              </h3>
              <button
                onClick={() => {
                  setModalError(null);
                  setAssignSubOrg(null);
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
                  await adminFetch(
                    `/admin/subscriptions/organisations/${assignSubOrg.organisationId}/assign`,
                    {
                      method: 'POST',
                      body: JSON.stringify({
                        subscriptionPlanId: assignPlanId,
                        billingCycle: 'Annual',
                        status: 'Active',
                        durationYears: assignYears,
                        durationMonths: assignYears * 12,
                      }),
                    }
                  );
                  setBanner(`Annual subscription updated for ${assignSubOrg.organisationName}.`);
                  setModalError(null);
                  setAssignSubOrg(null);
                  await loadOrgSubscriptions(orgSubs.page, orgSubs.pageSize);
                } catch (err: any) {
                  setModalError(
                    formatErrorMessage(err, 'Unable to assign annual subscription package.')
                  );
                }
              }}
              className="space-y-3"
            >
              <div>
                <Select2Single
                  label="Select Annual Plan"
                  allowClear={false}
                  value={assignPlanId}
                  onChange={(val) => setAssignPlanId(val)}
                  options={plans
                    .filter((p) => p.audience !== 'Tenant')
                    .map((p) => ({
                      value: p.id,
                      label: `${p.name} (${
                        p.isFreemium ? 'Free Freemium' : `${formatNaira(p.annualPrice)} / year`
                      })`,
                    }))}
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Annual Subscription Term</label>
                <select
                  value={assignYears}
                  onChange={(e) => setAssignYears(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                >
                  <option value={1}>1 Year (12 Months — Annual)</option>
                  <option value={2}>2 Years (24 Months — Multi-Year Annual)</option>
                  <option value={3}>3 Years (36 Months — Multi-Year Annual)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <ActionButton variant="outline" onClick={() => setAssignSubOrg(null)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" loadingText="Assigning…">
                  Save Annual Subscription
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}
      <GlobalStyledAlertHost />
    </div>
  );
};

export default App;
