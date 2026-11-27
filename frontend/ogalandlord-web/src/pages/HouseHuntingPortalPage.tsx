import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  Search,
  RefreshCw,
  Scale,
  Bot,
  Coins,
  CreditCard,
  Wallet,
  Clock,
  SlidersHorizontal,
  BedDouble,
  Bath,
  Car,
  MapPin,
  Heart,
  BookmarkPlus,
  RotateCcw,
  Calculator,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Images,
  Lock,
  Maximize2,
  Send,
  Target,
  User,
  Video,
  Layers,
  ArrowUp,
  PanelLeft,
  Plus,
  Trash2,
} from 'lucide-react';
import { PublicNavbar } from '../components/PublicNavbar';
import { PublicFooter } from '../components/PublicPageShell';
import { ActionButton } from '@shared-ui/ActionButton';
import { ImageSlideLightbox } from '@shared-ui/ImageSlideLightbox';
import { ValuationBadge, ConfidenceBadge } from '@shared-ui/ValuationBadges';
import { formatCompactNaira, formatNaira } from '@shared-ui/tokens';
import { apiFetch } from '../lib/api';
import { performPlatformCheckout } from '../lib/checkout';
import { useAuth } from '../context/AuthContext';
import { RegisteredTenantAccessGate } from './MarketplacePage';
import { useNigeriaLocations } from '../hooks/useNigeriaLocations';

interface NpcFilterState {
  query: string;
  propertyRef: string;
  lettingCategory: string;
  state: string;
  cityOrLga: string;
  neighbourhood: string;
  estateName: string;
  propertyType: string;
  propertySubtype: string;
  minBedrooms: string;
  maxBedrooms: string;
  minBathrooms: string;
  minToilets: string;
  minParkingSpaces: string;
  minFloorAreaSqm: string;
  minRent: string;
  maxRent: string;
  maxTotalPackage: string;
  maxServiceCharge: string;
  rentFrequency: string;
  furnishing: string;
  condition: string;
  floorLevel: string;
  addedWithinDays: string;
  attributionType: string;
  classification: string;
  sortBy: string;
  isServiced: boolean;
  isFurnished: boolean;
  isNewlyBuilt: boolean;
  hasBoysQuarters: boolean;
  allRoomsEnSuite: boolean;
  isGatedEstate: boolean;
  has24HrSecurity: boolean;
  hasStandbyGenerator: boolean;
  hasSolarInverter: boolean;
  hasPrepaidMeter: boolean;
  hasBoreholeWater: boolean;
  hasWaterTreatment: boolean;
  hasFittedKitchen: boolean;
  hasSwimmingPool: boolean;
  hasGym: boolean;
  hasElevator: boolean;
  hasCctv: boolean;
  hasFibreInternet: boolean;
  isTarredRoadAccess: boolean;
  isPetFriendly: boolean;
  hasVideoTour: boolean;
}

const INITIAL_FILTERS: NpcFilterState = {
  query: '',
  propertyRef: '',
  lettingCategory: '',
  state: '',
  cityOrLga: '',
  neighbourhood: '',
  estateName: '',
  propertyType: '',
  propertySubtype: '',
  minBedrooms: '',
  maxBedrooms: '',
  minBathrooms: '',
  minToilets: '',
  minParkingSpaces: '',
  minFloorAreaSqm: '',
  minRent: '',
  maxRent: '',
  maxTotalPackage: '',
  maxServiceCharge: '',
  rentFrequency: '',
  furnishing: '',
  condition: '',
  floorLevel: '',
  addedWithinDays: '',
  attributionType: '',
  classification: '',
  sortBy: 'mostrecent',
  isServiced: false,
  isFurnished: false,
  isNewlyBuilt: false,
  hasBoysQuarters: false,
  allRoomsEnSuite: false,
  isGatedEstate: false,
  has24HrSecurity: false,
  hasStandbyGenerator: false,
  hasSolarInverter: false,
  hasPrepaidMeter: false,
  hasBoreholeWater: false,
  hasWaterTreatment: false,
  hasFittedKitchen: false,
  hasSwimmingPool: false,
  hasGym: false,
  hasElevator: false,
  hasCctv: false,
  hasFibreInternet: false,
  isTarredRoadAccess: false,
  isPetFriendly: false,
  hasVideoTour: false,
};

const AMENITY_TOGGLES: { key: keyof NpcFilterState; label: string }[] = [
  { key: 'isServiced', label: 'Serviced' },
  { key: 'isFurnished', label: 'Furnished' },
  { key: 'isNewlyBuilt', label: 'Newly Built' },
  { key: 'hasBoysQuarters', label: 'Boys Quarters (BQ)' },
  { key: 'allRoomsEnSuite', label: 'All Rooms En-Suite' },
  { key: 'isGatedEstate', label: 'Gated Estate' },
  { key: 'has24HrSecurity', label: '24hr Security' },
  { key: 'hasStandbyGenerator', label: 'Standby Generator' },
  { key: 'hasSolarInverter', label: 'Solar / Inverter' },
  { key: 'hasPrepaidMeter', label: 'Prepaid Meter' },
  { key: 'hasWaterTreatment', label: 'Treated Water' },
  { key: 'hasFittedKitchen', label: 'Fitted Kitchen' },
  { key: 'hasSwimmingPool', label: 'Swimming Pool' },
  { key: 'hasGym', label: 'Gym / Fitness' },
  { key: 'hasElevator', label: 'Elevator / Lift' },
  { key: 'hasCctv', label: 'CCTV' },
  { key: 'hasFibreInternet', label: 'Fibre Internet' },
  { key: 'isTarredRoadAccess', label: 'Tarred Road' },
  { key: 'isPetFriendly', label: 'Pet Friendly' },
  { key: 'hasVideoTour', label: 'Video Tour' },
];

export const HouseHuntingPortalPage: React.FC = () => {
  const { user, loading: authLoading, refreshMe } = useAuth();
  const [searchParams] = useSearchParams();

  const initialTabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<
    'directory' | 'ai-assistant' | 'credits' | 'alerts' | 'advisor'
  >(
    initialTabParam === 'credits' ||
      initialTabParam === 'ai-assistant' ||
      initialTabParam === 'alerts' ||
      initialTabParam === 'advisor'
      ? initialTabParam
      : 'directory'
  );
  const [showAllMetadata, setShowAllMetadata] = useState(true);
  const [filters, setFilters] = useState<NpcFilterState>(() => ({
    ...INITIAL_FILTERS,
    query: searchParams.get('query') || '',
    state: searchParams.get('state') || '',
    minBedrooms: searchParams.get('bedrooms') || '',
  }));

  const [listings, setListings] = useState<any[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [searching, setSearching] = useState(false);

  const [creditConfig, setCreditConfig] = useState<any | null>(null);
  const [wallet, setWallet] = useState<any | null>(null);
  const [creditsToBuy, setCreditsToBuy] = useState<number>(50);
  const [gatewayProvider, setGatewayProvider] = useState<'Paystack' | 'Flutterwave'>('Paystack');
  const [requests, setRequests] = useState<any[]>([]);
  const [selectedReqId, setSelectedReqId] = useState<string | null>(null);
  const [matchesData, setMatchesData] = useState<any | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [comparisonResult, setComparisonResult] = useState<any | null>(null);

  const [nlPrompt, setNlPrompt] = useState(
    'Looking for a newly built serviced 2-bedroom apartment in Lekki Phase 1 or Yaba under ₦3.5 million with 3 toilets, prepaid meter, and 24hr security'
  );
  const [parsedPreview, setParsedPreview] = useState<any | null>(null);

  // Custom Rent Evaluator + Advisor inside Registered-Tenant Add-On
  const [evalNeighbourhood, setEvalNeighbourhood] = useState('Lekki Phase 1');
  const [evalState, setEvalState] = useState('Lagos');
  const [evalCity, setEvalCity] = useState('Eti-Osa');
  const [evalBedrooms, setEvalBedrooms] = useState(2);
  const [evalRent, setEvalRent] = useState(3200000);
  const [evalResult, setEvalResult] = useState<any | null>(null);

  const [qaInput, setQaInput] = useState(
    'Is ₦3.2 million reasonable for a 2-bedroom apartment in Lekki Phase 1?'
  );
  const [qaReply, setQaReply] = useState<any | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Full-Screen Ad Image Slide Lightbox State
  const [lightbox, setLightbox] = useState<{
    open: boolean;
    images: string[];
    initialIndex: number;
    title: string;
    subtitle?: string;
    sourceUrl?: string;
  }>({
    open: false,
    images: [],
    initialIndex: 0,
    title: '',
  });

  // ChatGPT-Style Multi-Thread Tenant AI House-Hunting Assistant State (Context Memory + Credits)
  type HhAiTurn = {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    modelUsed?: string;
    toolsExecuted?: string[];
    recommendedAds?: any[];
    followUpPrompts?: string[];
    disclaimer?: string;
    creditsUsed?: number;
    remainingCreditBalance?: number;
    promptTokens?: number;
    completionTokens?: number;
    createdAt: string;
  };

  type HhAiThread = {
    id: string;
    title: string;
    updatedAt: string;
    messages: HhAiTurn[];
  };

  const hhThreadsKey = `ogl_hh_ai_threads_${user?.id || 'guest'}`;
  const [hhAiThreads, setHhAiThreads] = useState<HhAiThread[]>(() => {
    try {
      const saved = localStorage.getItem(hhThreadsKey);
      const parsed = saved ? JSON.parse(saved) : null;
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // ignore
    }
    return [
      {
        id: `hh-thread-${Date.now()}`,
        title: 'New house-hunting chat',
        updatedAt: 'Just now',
        messages: [],
      },
    ];
  });
  const [activeHhThreadId, setActiveHhThreadId] = useState<string>('');
  const [hhSidebarOpen, setHhSidebarOpen] = useState<boolean>(true);
  const [hhAiState, setHhAiState] = useState<string>('Lagos');
  const [hhAiInput, setHhAiInput] = useState<string>('');
  const [hhAiLoading, setHhAiLoading] = useState<boolean>(false);
  const hhChatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(hhThreadsKey, JSON.stringify(hhAiThreads.slice(0, 25)));
    } catch {
      // ignore
    }
  }, [hhAiThreads, hhThreadsKey]);

  const currentHhThread =
    hhAiThreads.find((t) => t.id === activeHhThreadId) || hhAiThreads[0] || null;
  const hhAiTurns: HhAiTurn[] = currentHhThread?.messages || [];

  const handleNewHhThread = () => {
    if (hhAiLoading) return;
    if (currentHhThread && currentHhThread.messages.length === 0) {
      setActiveHhThreadId(currentHhThread.id);
      return;
    }
    const fresh: HhAiThread = {
      id: `hh-thread-${Date.now()}`,
      title: 'New house-hunting chat',
      updatedAt: 'Just now',
      messages: [],
    };
    setHhAiThreads((prev) => [fresh, ...prev]);
    setActiveHhThreadId(fresh.id);
  };

  const handleDeleteHhThread = (threadId: string) => {
    setHhAiThreads((prev) => {
      const rem = prev.filter((t) => t.id !== threadId);
      if (rem.length === 0) {
        const fresh: HhAiThread = {
          id: `hh-thread-${Date.now()}`,
          title: 'New house-hunting chat',
          updatedAt: 'Just now',
          messages: [],
        };
        setActiveHhThreadId(fresh.id);
        return [fresh];
      }
      if (activeHhThreadId === threadId) setActiveHhThreadId(rem[0].id);
      return rem;
    });
  };

  useEffect(() => {
    if (activeTab === 'ai-assistant') {
      hhChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [hhAiTurns.length, hhAiLoading, activeTab]);

  const activeFilterCount = useMemo(() => {
    return Object.entries(filters).filter(([k, v]) => {
      if (k === 'sortBy') return false;
      if (typeof v === 'boolean') return v;
      return String(v).trim() !== '';
    }).length;
  }, [filters]);

  const fetchFilteredListings = async (current: NpcFilterState = filters) => {
    if (!user) return;
    setSearching(true);
    try {
      const p = new URLSearchParams();
      p.set('pageSize', '30');
      Object.entries(current).forEach(([k, v]) => {
        if (typeof v === 'boolean') {
          if (v) p.set(k, 'true');
        } else if (v !== '' && v !== null && v !== undefined) {
          p.set(k, String(v));
        }
      });
      const res = await apiFetch<any>(`/listings/search?${p.toString()}`);
      setListings(res?.items || []);
      setTotalCount(res?.totalCount ?? (res?.items?.length || 0));
    } catch (e: any) {
      setBanner(e.message);
    } finally {
      setSearching(false);
    }
  };

  const loadWorkspace = async () => {
    if (!user) return;
    const [cfg, myWallet, reqs] = await Promise.all([
      apiFetch<any>('/ai-credits/config').catch(() => ({
        pricePerCreditNgn: 50,
        minCreditPurchase: 10,
        inputTokensPerCredit: 1000,
        outputTokensPerCredit: 250,
        outputToInputTokenWeight: 4,
        suggestedBundles: [25, 50, 100, 250, 500],
      })),
      apiFetch<any>('/ai-credits/my-wallet').catch(() => null),
      apiFetch<any[]>('/house-hunting/requests').catch(() => []),
    ]);
    setCreditConfig(cfg);
    setWallet(myWallet);
    setRequests(reqs || []);
    if (reqs?.length > 0 && !selectedReqId) {
      setSelectedReqId(reqs[0].id);
    }
  };

  const { states: allNigeriaStates, getLgasForState } = useNigeriaLocations();

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (
      tabParam === 'credits' ||
      tabParam === 'ai-assistant' ||
      tabParam === 'alerts' ||
      tabParam === 'advisor' ||
      tabParam === 'directory'
    ) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!user) return;
    loadWorkspace().catch((e) => setBanner(e.message));
    fetchFilteredListings(filters);
  }, [user]);

  useEffect(() => {
    if (!user || !selectedReqId) return;
    apiFetch(`/house-hunting/requests/${selectedReqId}/matches`)
      .then((m) => setMatchesData(m))
      .catch(() => {});
  }, [selectedReqId, user]);

  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col ogl-public-canvas">
        <PublicNavbar />
        <div className="flex-1 flex items-center justify-center text-sm text-[#65716B]">
          Loading your Registered-Tenant workspace...
        </div>
      </div>
    );
  }

  if (!user) {
    return <RegisteredTenantAccessGate />;
  }

  const balanceCredits = Number(wallet?.balanceCredits ?? 0);
  const hasCredits = balanceCredits > 0;
  const pricePerCreditNgn = Number(creditConfig?.pricePerCreditNgn ?? 50);
  const minCreditPurchase = Number(creditConfig?.minCreditPurchase ?? 10);

  const updateFilter = <K extends keyof NpcFilterState>(key: K, value: NpcFilterState[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const handleBuyAiCredits = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const qty = Number(creditsToBuy);
    if (!Number.isFinite(qty) || qty < minCreditPurchase) {
      setBanner(`Minimum purchase is ${minCreditPurchase} AI credits.`);
      return;
    }
    const totalAmount = Number((qty * pricePerCreditNgn).toFixed(2));
    const out = await performPlatformCheckout({
      purpose: 'TenantAiCredits',
      amount: totalAmount,
      creditsQuantity: qty,
      provider: gatewayProvider,
    });
    if (out.redirectedToLiveGateway) return;
    await refreshMe();
    await loadWorkspace();
    setBanner(
      `Added ${qty.toLocaleString()} AI Credits (${formatNaira(
        totalAmount
      )}) to your wallet! Your AI House-Hunting Assistant is ready.`
    );
  };

  const handleSaveCurrentFiltersAsAlert = async () => {
    const locLabel = filters.neighbourhood || filters.cityOrLga || filters.state || 'Nigeria';
    const typeLabel = filters.propertySubtype || filters.propertyType || 'Rental Property';
    const bedsLabel = filters.minBedrooms ? `${filters.minBedrooms}+ Bed ` : '';
    const created = await apiFetch<any>('/house-hunting/requests', {
      method: 'POST',
      body: JSON.stringify({
        title: `${bedsLabel}${typeLabel} in ${locLabel}`,
        naturalLanguagePrompt: filters.query || null,
        lettingCategory: filters.lettingCategory || 'ResidentialRent',
        propertyType: filters.propertyType || null,
        propertySubtype: filters.propertySubtype || null,
        keywords: filters.query || null,
        minBedrooms: filters.minBedrooms ? Number(filters.minBedrooms) : null,
        maxBedrooms: filters.maxBedrooms ? Number(filters.maxBedrooms) : null,
        minBathrooms: filters.minBathrooms ? Number(filters.minBathrooms) : null,
        minToilets: filters.minToilets ? Number(filters.minToilets) : null,
        minParkingSpaces: filters.minParkingSpaces ? Number(filters.minParkingSpaces) : null,
        minFloorAreaSqm: filters.minFloorAreaSqm ? Number(filters.minFloorAreaSqm) : null,
        minBudget: filters.minRent ? Number(filters.minRent) : null,
        maxBudget: filters.maxRent ? Number(filters.maxRent) : null,
        maxTotalPackage: filters.maxTotalPackage ? Number(filters.maxTotalPackage) : null,
        maxServiceCharge: filters.maxServiceCharge ? Number(filters.maxServiceCharge) : null,
        preferredFrequency: filters.rentFrequency || 'Annual',
        furnishingPreference: filters.furnishing || null,
        minimumCondition: filters.condition || null,
        floorLevelPreference: filters.floorLevel || null,
        addedWithinDays: filters.addedWithinDays ? Number(filters.addedWithinDays) : null,
        marketedByPreference: filters.attributionType || null,
        locations:
          filters.state || filters.neighbourhood || filters.cityOrLga
            ? [
                {
                  state: filters.state || 'Lagos',
                  cityOrLga: filters.cityOrLga || '',
                  neighbourhood: filters.neighbourhood || '',
                },
              ]
            : [],
        requireServiced: filters.isServiced,
        requireFurnished: filters.isFurnished,
        requireNewlyBuilt: filters.isNewlyBuilt,
        requireBoysQuarters: filters.hasBoysQuarters,
        requireAllRoomsEnSuite: filters.allRoomsEnSuite,
        requireGatedEstate: filters.isGatedEstate,
        requirePrepaidMeter: filters.hasPrepaidMeter,
        require24HrSecurity: filters.has24HrSecurity,
        requireParking: Boolean(filters.minParkingSpaces),
        requireConstantWater: filters.hasBoreholeWater,
        requireWaterTreatment: filters.hasWaterTreatment,
        requireBackupPower: filters.hasStandbyGenerator,
        requireSolarInverter: filters.hasSolarInverter,
        requireFittedKitchen: filters.hasFittedKitchen,
        requireSwimmingPool: filters.hasSwimmingPool,
        requireGym: filters.hasGym,
        requireElevator: filters.hasElevator,
        requireCctv: filters.hasCctv,
        requireVideoTour: filters.hasVideoTour,
        requirePetFriendly: filters.isPetFriendly,
        requireVerifiedDirectLandlord: filters.attributionType === 'DirectLandlord',
      }),
    });
    setSelectedReqId(created.id);
    await loadWorkspace();
    const freshMatches = await apiFetch(`/house-hunting/requests/${created.id}/matches`);
    setMatchesData(freshMatches);
    setActiveTab('alerts');
    setBanner('Saved your full metadata filter profile and ran property matching.');
  };

  const handleParseAndCreateSearch = async () => {
    if (!hasCredits) {
      setActiveTab('credits');
      setBanner('Please purchase AI Credits first to use Natural-Language AI Search Builder.');
      return;
    }
    try {
      const parsed = await apiFetch<any>('/house-hunting/parse-nl', {
        method: 'POST',
        body: JSON.stringify({ assistantDomain: 'HouseHunting', message: nlPrompt }),
      });
      setParsedPreview(parsed);
      const created = await apiFetch<any>('/house-hunting/requests', {
        method: 'POST',
        body: JSON.stringify(parsed.criteria),
      });
      setSelectedReqId(created.id);
      await loadWorkspace();
      const freshMatches = await apiFetch(`/house-hunting/requests/${created.id}/matches`);
      setMatchesData(freshMatches);
      setBanner(
        'Your requirements have been saved as a search profile and matched against listings.'
      );
    } catch (err: any) {
      setBanner(err.message);
    }
  };

  const handleCompareSelected = async () => {
    if (compareIds.length < 2) {
      setBanner('Select at least 2 properties to compare side by side.');
      return;
    }
    if (!hasCredits) {
      setActiveTab('credits');
      setBanner('Please purchase AI Credits first to run AI side-by-side property comparisons.');
      return;
    }
    const res = await apiFetch('/valuations/compare', {
      method: 'POST',
      body: JSON.stringify({ listingIds: compareIds }),
    });
    setComparisonResult(res);
    await loadWorkspace();
    setBanner('Side-by-side comparison ready below.');
  };

  const handleShortlistCard = async (listingId: string) => {
    const res = await apiFetch<{ shortlisted: boolean }>(`/house-hunting/shortlist/${listingId}`, {
      method: 'POST',
    });
    setBanner(res.shortlisted ? 'Property saved to your shortlist.' : 'Property removed from shortlist.');
  };

  const handleEvaluateRent = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/valuations/evaluate', {
      method: 'POST',
      body: JSON.stringify({
        state: evalState,
        cityOrLga: evalCity,
        neighbourhood: evalNeighbourhood,
        propertyType: 'FlatApartment',
        condition: 'NewlyBuilt',
        furnishing: 'Unfurnished',
        bedrooms: Number(evalBedrooms),
        bathrooms: Number(evalBedrooms),
        askingRent: Number(evalRent),
        rentFrequency: 'Annual',
      }),
    });
    setEvalResult(res);
  };

  const askHouseHuntingAiAssistant = async (overrideMessage?: string) => {
    const msg = (overrideMessage ?? hhAiInput).trim();
    if (!msg || hhAiLoading) return;

    const threadId = currentHhThread?.id || `hh-thread-${Date.now()}`;
    const historyPayload = hhAiTurns
      .filter((t) => t.id !== 'hh-welcome')
      .slice(-12)
      .map((t) => ({ role: t.role, content: t.content }));

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userTurn: HhAiTurn = {
      id: `usr-${Date.now()}`,
      role: 'user',
      content: msg,
      createdAt: nowTime,
    };

    setHhAiThreads((prev) => {
      const exists = prev.some((t) => t.id === threadId);
      if (!exists) {
        return [
          {
            id: threadId,
            title: msg.length > 44 ? `${msg.slice(0, 44)}…` : msg,
            updatedAt: nowTime,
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
                t.messages.length === 0 ? (msg.length > 44 ? `${msg.slice(0, 44)}…` : msg) : t.title,
              updatedAt: nowTime,
              messages: [...t.messages, userTurn],
            }
          : t
      );
    });
    if (!overrideMessage) setHhAiInput('');
    setHhAiLoading(true);

    try {
      const res = await apiFetch<any>('/house-hunting/ai-assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          assistantDomain: 'HouseHunting',
          message: msg,
          state: hhAiState || null,
          history: historyPayload,
        }),
      });
      const botTurn: HhAiTurn = {
        id: `bot-${Date.now()}`,
        role: 'assistant',
        content: res.replyMarkdown || 'Here are the verified results.',
        modelUsed: res.modelUsed,
        toolsExecuted: res.toolsExecuted || [],
        recommendedAds: res.recommendedAds || [],
        followUpPrompts: Array.isArray(res.followUpPrompts) ? res.followUpPrompts : [],
        disclaimer: res.disclaimer,
        creditsUsed: res.creditsUsed,
        remainingCreditBalance: res.remainingCreditBalance,
        promptTokens: res.promptTokens,
        completionTokens: res.completionTokens,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setHhAiThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? { ...t, updatedAt: botTurn.createdAt, messages: [...t.messages, botTurn] }
            : t
        )
      );
      await loadWorkspace();
    } catch (err: any) {
      setBanner(err.message || 'Unable to reach AI House-Hunting Assistant.');
    } finally {
      setHhAiLoading(false);
    }
  };

  const renderMarkdownBlock = (md: string) => {
    if (!md) return null;
    return (
      <div className="space-y-1.5 text-xs sm:text-sm leading-relaxed text-[#17211D]">
        {md.split('\n').map((raw, i) => {
          const line = raw.trim();
          if (!line) return <div key={i} className="h-1" />;
          if (line.startsWith('### ') || line.startsWith('## ') || line.startsWith('# ')) {
            return (
              <div key={i} className="font-extrabold text-[#123D32] pt-1">
                {line.replace(/^#{1,3}\s+/, '').replace(/\*\*/g, '')}
              </div>
            );
          }
          const parts = line.split(/(\*\*[^*]+\*\*)/g).map((seg, j) =>
            seg.startsWith('**') && seg.endsWith('**') ? (
              <strong key={j} className="font-extrabold text-[#123D32]">
                {seg.slice(2, -2)}
              </strong>
            ) : (
              <React.Fragment key={j}>{seg}</React.Fragment>
            )
          );
          if (line.startsWith('- ') || line.startsWith('* ')) {
            return (
              <div key={i} className="flex items-start gap-2 pl-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#16845B] mt-2 shrink-0" />
                <span>{parts.slice(0)}</span>
              </div>
            );
          }
          return <p key={i}>{parts}</p>;
        })}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F3]">
      <PublicNavbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* AI House-Hunting Workspace Header */}
        <div className="relative overflow-hidden ogl-hero-gradient text-white rounded-3xl p-7 grid lg:grid-cols-12 gap-6 items-center shadow-lg">
          <div className="absolute inset-0 ogl-hero-grid opacity-60 pointer-events-none" />
          <div className="relative z-10 lg:col-span-8 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/12 border border-white/20 text-xs font-bold text-[#D9F2E4]">
                <Sparkles className="w-3.5 h-3.5" /> AI House Hunting &amp; Price Intelligence
              </span>
              {user.hasActiveTenancy && (
                <Link
                  to="/tenant"
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/12 hover:bg-white/20 text-xs font-semibold text-white transition-colors"
                >
                  <ArrowLeft className="w-3 h-3" /> Existing Tenant Portal
                </Link>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold">
              AI House-Hunting &amp; Rental Directory
            </h1>
            <p className="text-xs sm:text-sm text-emerald-50/90 max-w-2xl leading-relaxed">
              Search verified rentals across Nigeria by subtype, rooms, toilets, parking, Boys
              Quarters (BQ), power, service charge, and total move-in package — backed by
              comparable neighbourhood rent benchmarks.
            </p>
          </div>

          <div className="relative z-10 lg:col-span-4 bg-white/12 backdrop-blur-md border border-white/20 rounded-2xl p-5 space-y-2.5 tabular-nums">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#D9F2E4]">
              <span className="inline-flex items-center gap-1.5">
                <Coins className="w-4 h-4" /> My AI Credit Wallet
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/15 text-[10.5px] text-white">
                ₦{pricePerCreditNgn.toLocaleString()}/cr
              </span>
            </div>
            <div className="text-2xl font-extrabold text-white">
              {balanceCredits.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 4,
              })}{' '}
              <span className="text-sm font-bold text-[#D9F2E4]">Credits</span>
            </div>
            <div className="text-[11px] text-emerald-100/90 leading-snug">
              1 Credit = 1,000 in / 250 out tokens (4:1 weight) · Used:{' '}
              <strong>{Number(wallet?.totalCreditsUsed ?? 0).toFixed(2)} cr</strong>
            </div>
            <button
              onClick={() => setActiveTab('credits')}
              className="w-full py-2.5 rounded-xl bg-[#16845B] hover:bg-[#199969] text-white text-xs font-bold cursor-pointer transition-colors"
            >
              {hasCredits ? 'Top Up AI Credits & View Usage' : 'Buy AI Credits to Unlock AI'}
            </button>
          </div>
        </div>

        {banner && (
          <div className="rounded-xl bg-[#E9F6EE] border border-[#16845B] px-4 py-3 text-xs font-semibold text-[#123D32] flex justify-between items-center">
            <span>{banner}</span>
            <button onClick={() => setBanner(null)} className="underline ml-3 cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {/* Workspace Navigation Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap gap-2 bg-white p-1.5 rounded-2xl border border-[#E2E7E4]">
            {[
              { id: 'directory', label: `Browse & Filter Rentals (${totalCount})` },
              {
                id: 'ai-assistant',
                label: hasCredits
                  ? `✨ AI House-Hunting Assistant (${balanceCredits.toFixed(2)} cr)`
                  : '🔒 AI House-Hunting Assistant (Buy Credits)',
              },
              {
                id: 'credits',
                label: `💳 Buy AI Credits & Usage (${balanceCredits.toFixed(2)} cr)`,
              },
              { id: 'alerts', label: `Saved Alerts & Matches (${requests.length})` },
              { id: 'advisor', label: 'Check Any Rent & Advisor' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id as any)}
                className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition-colors ${
                  activeTab === t.id
                    ? 'bg-[#123D32] text-white'
                    : 'text-[#4A5550] hover:bg-[#F6F7F3]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {compareIds.length >= 2 && (
            <button
              onClick={handleCompareSelected}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-xs font-bold cursor-pointer shadow-xs"
            >
              <Scale className="w-4 h-4" /> Compare {compareIds.length} Selected Properties
            </button>
          )}
        </div>

        {/* ========================================================================
            TAB 1: FULL NIGERIA PROPERTY CENTRE CASE-STUDY METADATA FILTER ENGINE
            ======================================================================== */}
        {activeTab === 'directory' && (
          <div className="space-y-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchFilteredListings(filters);
              }}
              className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-5 shadow-2xs"
            >
              {/* Top Row: Category Pills + Property Ref + Keyword Search */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E7E4]">
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { val: '', label: 'All For Rent' },
                    { val: 'ResidentialRent', label: 'Residential To Let' },
                    { val: 'CommercialRent', label: 'Commercial To Let' },
                    { val: 'ShortLet', label: 'Short Let' },
                  ].map((cat) => (
                    <button
                      key={cat.val}
                      type="button"
                      onClick={() => {
                        const next = { ...filters, lettingCategory: cat.val };
                        setFilters(next);
                        fetchFilteredListings(next);
                      }}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                        filters.lettingCategory === cat.val
                          ? 'bg-[#16845B] text-white'
                          : 'bg-[#F6F7F3] text-[#17211D] hover:bg-[#E9F6EE]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAllMetadata((s) => !s)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[#123D32] text-xs font-bold text-[#123D32] hover:bg-[#E9F6EE] cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    {showAllMetadata ? 'Hide Extra Metadata' : 'All Metadata Filters'}
                    {activeFilterCount > 0 && (
                      <span className="ml-1 px-1.5 py-0.5 rounded-full bg-[#16845B] text-white text-[10px]">
                        {activeFilterCount}
                      </span>
                    )}
                  </button>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilters(INITIAL_FILTERS);
                        fetchFilteredListings(INITIAL_FILTERS);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-[#C94B4B] hover:bg-red-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Reset
                    </button>
                  )}
                </div>
              </div>

              {/* Primary Search & Core Location / Type / Bedroom / Price Grid */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    Location, Estate or Keywords
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Lekki Phase 1, Guzape, BQ, Pool, Crestview..."
                    value={filters.query}
                    onChange={(e) => updateFilter('query', e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    State ({allNigeriaStates.length})
                  </label>
                  <select
                    value={filters.state}
                    onChange={(e) => {
                      const nextSt = e.target.value;
                      setFilters((prev) => ({ ...prev, state: nextSt, cityOrLga: '' }));
                    }}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm"
                  >
                    <option value="">All 36 States + FCT</option>
                    {allNigeriaStates.map((st) => (
                      <option key={st.code || st.name} value={st.name}>
                        {st.name === 'FCT' ? 'FCT (Abuja)' : st.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    Local Government Area (LGA)
                  </label>
                  {filters.state ? (
                    <select
                      value={filters.cityOrLga}
                      onChange={(e) => updateFilter('cityOrLga', e.target.value)}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm"
                    >
                      <option value="">All LGAs in {filters.state}</option>
                      {getLgasForState(filters.state).map((lga) => (
                        <option key={lga.name} value={lga.name}>
                          {lga.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      placeholder="Select a State or type LGA..."
                      value={filters.cityOrLga}
                      onChange={(e) => updateFilter('cityOrLga', e.target.value)}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    Property Type
                  </label>
                  <select
                    value={filters.propertyType}
                    onChange={(e) => updateFilter('propertyType', e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm"
                  >
                    <option value="">All Property Types</option>
                    <option value="FlatApartment">Flats &amp; Apartments</option>
                    <option value="ServicedApartment">Serviced Apartments</option>
                    <option value="StudioSelfContain">Self Contain / Studio</option>
                    <option value="Duplex">Duplexes (Terrace / Detached)</option>
                    <option value="SemiDetachedHouse">Semi-Detached Houses</option>
                    <option value="DetachedHouse">Detached Houses</option>
                    <option value="Bungalow">Bungalows</option>
                    <option value="Office">Commercial Offices</option>
                    <option value="Shop">Retail Shops</option>
                    <option value="Warehouse">Warehouses</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    Property Subtype
                  </label>
                  <select
                    value={filters.propertySubtype}
                    onChange={(e) => updateFilter('propertySubtype', e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm"
                  >
                    <option value="">All Subtypes</option>
                    <option value="Block of Flats">Block of Flats</option>
                    <option value="Mini Flat">Mini Flat (Room &amp; Parlour)</option>
                    <option value="Self Contain">Self Contain (Studio)</option>
                    <option value="Serviced Apartment">Serviced Apartment</option>
                    <option value="Penthouse">Penthouse Apartment</option>
                    <option value="Maisonette">Maisonette</option>
                    <option value="Terraced Duplex">Terraced Duplex</option>
                    <option value="Semi-Detached Duplex">Semi-Detached Duplex</option>
                    <option value="Detached Duplex">Detached Duplex</option>
                    <option value="Detached Bungalow">Detached Bungalow</option>
                    <option value="Office Space">Office Space</option>
                    <option value="Shop">Shop / Mall Unit</option>
                  </select>
                </div>
              </div>

              {/* Row 2: Bedrooms, Min/Max Rent, Max Total Package, Property Ref & Sort */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    Min Bedrooms
                  </label>
                  <select
                    value={filters.minBedrooms}
                    onChange={(e) => updateFilter('minBedrooms', e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm"
                  >
                    <option value="">No Min</option>
                    <option value="1">1+ (Studio / Mini Flat)</option>
                    <option value="2">2+ Bedrooms</option>
                    <option value="3">3+ Bedrooms</option>
                    <option value="4">4+ Bedrooms</option>
                    <option value="5">5+ Bedrooms</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    Max Bedrooms
                  </label>
                  <select
                    value={filters.maxBedrooms}
                    onChange={(e) => updateFilter('maxBedrooms', e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm"
                  >
                    <option value="">No Max</option>
                    <option value="1">1 Bedroom</option>
                    <option value="2">2 Bedrooms</option>
                    <option value="3">3 Bedrooms</option>
                    <option value="4">4 Bedrooms</option>
                    <option value="5">5 Bedrooms</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    Min Annual Rent
                  </label>
                  <select
                    value={filters.minRent}
                    onChange={(e) => updateFilter('minRent', e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm tabular-nums"
                  >
                    <option value="">No Min</option>
                    <option value="500000">₦500,000</option>
                    <option value="1000000">₦1,000,000</option>
                    <option value="2000000">₦2,000,000</option>
                    <option value="3000000">₦3,000,000</option>
                    <option value="5000000">₦5,000,000</option>
                    <option value="8000000">₦8,000,000</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    Max Annual Rent
                  </label>
                  <select
                    value={filters.maxRent}
                    onChange={(e) => updateFilter('maxRent', e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm tabular-nums"
                  >
                    <option value="">No Max</option>
                    <option value="1500000">₦1,500,000</option>
                    <option value="2500000">₦2,500,000</option>
                    <option value="3500000">₦3,500,000</option>
                    <option value="5000000">₦5,000,000</option>
                    <option value="8000000">₦8,000,000</option>
                    <option value="15000000">₦15,000,000</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    Property Ref
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. OGL-RNT-1010"
                    value={filters.propertyRef}
                    onChange={(e) => updateFilter('propertyRef', e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                    Sort Results By
                  </label>
                  <select
                    value={filters.sortBy}
                    onChange={(e) => updateFilter('sortBy', e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs sm:text-sm"
                  >
                    <option value="mostrecent">Most Recent</option>
                    <option value="lowestrent">Lowest Annual Rent</option>
                    <option value="highestrent">Highest Annual Rent</option>
                    <option value="lowesttotalpackage">Lowest Total Package</option>
                    <option value="bestvaluerating">Best Fair-Price Verdict</option>
                    <option value="mostbedrooms">Most Bedrooms</option>
                  </select>
                </div>
              </div>

              {/* Expandable Full Specifications & 20 Amenity Checkboxes */}
              {showAllMetadata && (
                <div className="pt-4 border-t border-[#E2E7E4] space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Min Bathrooms
                      </label>
                      <select
                        value={filters.minBathrooms}
                        onChange={(e) => updateFilter('minBathrooms', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                      >
                        <option value="">Any</option>
                        <option value="1">1+ Bathroom</option>
                        <option value="2">2+ Bathrooms</option>
                        <option value="3">3+ Bathrooms</option>
                        <option value="4">4+ Bathrooms</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Min Toilets (incl. Guest)
                      </label>
                      <select
                        value={filters.minToilets}
                        onChange={(e) => updateFilter('minToilets', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                      >
                        <option value="">Any</option>
                        <option value="2">2+ Toilets</option>
                        <option value="3">3+ Toilets</option>
                        <option value="4">4+ Toilets</option>
                        <option value="5">5+ Toilets</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Min Parking Spaces
                      </label>
                      <select
                        value={filters.minParkingSpaces}
                        onChange={(e) => updateFilter('minParkingSpaces', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                      >
                        <option value="">Any</option>
                        <option value="1">1+ Car</option>
                        <option value="2">2+ Cars</option>
                        <option value="3">3+ Cars</option>
                        <option value="4">4+ Cars</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Min Covered Area (sqm)
                      </label>
                      <select
                        value={filters.minFloorAreaSqm}
                        onChange={(e) => updateFilter('minFloorAreaSqm', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                      >
                        <option value="">Any Size</option>
                        <option value="50">50+ sqm</option>
                        <option value="100">100+ sqm</option>
                        <option value="150">150+ sqm</option>
                        <option value="220">220+ sqm</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Furnishing Level
                      </label>
                      <select
                        value={filters.furnishing}
                        onChange={(e) => updateFilter('furnishing', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                      >
                        <option value="">Any Furnishing</option>
                        <option value="Unfurnished">Unfurnished</option>
                        <option value="SemiFurnished">Semi-Furnished</option>
                        <option value="FullyFurnished">Fully Furnished</option>
                        <option value="Serviced">Serviced</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Building Condition
                      </label>
                      <select
                        value={filters.condition}
                        onChange={(e) => updateFilter('condition', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                      >
                        <option value="">Any Condition</option>
                        <option value="NewlyBuilt">Newly Built</option>
                        <option value="LuxuryServiced">Luxury Serviced</option>
                        <option value="Renovated">Renovated</option>
                        <option value="Good">Good</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Floor Level
                      </label>
                      <select
                        value={filters.floorLevel}
                        onChange={(e) => updateFilter('floorLevel', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                      >
                        <option value="">Any Floor</option>
                        <option value="Ground">Ground Floor</option>
                        <option value="1st Floor">1st Floor (Upstairs)</option>
                        <option value="2nd Floor">2nd Floor+</option>
                        <option value="3rd Floor">3rd Floor+</option>
                        <option value="Entire Building">Entire Building</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Max Total Package
                      </label>
                      <select
                        value={filters.maxTotalPackage}
                        onChange={(e) => updateFilter('maxTotalPackage', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs tabular-nums"
                      >
                        <option value="">No Package Cap</option>
                        <option value="2000000">Under ₦2.0m all-in</option>
                        <option value="4000000">Under ₦4.0m all-in</option>
                        <option value="6000000">Under ₦6.0m all-in</option>
                        <option value="10000000">Under ₦10.0m all-in</option>
                        <option value="18000000">Under ₦18.0m all-in</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Max Service Charge
                      </label>
                      <select
                        value={filters.maxServiceCharge}
                        onChange={(e) => updateFilter('maxServiceCharge', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs tabular-nums"
                      >
                        <option value="">No Limit</option>
                        <option value="250000">Up to ₦250,000/yr</option>
                        <option value="500000">Up to ₦500,000/yr</option>
                        <option value="1000000">Up to ₦1,000,000/yr</option>
                        <option value="3000000">Up to ₦3,000,000/yr</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Added to Directory
                      </label>
                      <select
                        value={filters.addedWithinDays}
                        onChange={(e) => updateFilter('addedWithinDays', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                      >
                        <option value="">Anytime</option>
                        <option value="1">Last 24 Hours</option>
                        <option value="3">Last 3 Days</option>
                        <option value="7">Last 7 Days</option>
                        <option value="14">Last 14 Days</option>
                        <option value="30">Last 30 Days</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Listed By
                      </label>
                      <select
                        value={filters.attributionType}
                        onChange={(e) => updateFilter('attributionType', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                      >
                        <option value="">All Verified Sources</option>
                        <option value="DirectLandlord">Direct Landlord (0% Agency)</option>
                        <option value="VerifiedAgent">Verified Estate Agent</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-[#65716B] mb-1">
                        Fair-Price Verdict
                      </label>
                      <select
                        value={filters.classification}
                        onChange={(e) => updateFilter('classification', e.target.value)}
                        className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-xs"
                      >
                        <option value="">All Verdicts</option>
                        <option value="Low">Low (Below Area Median)</option>
                        <option value="Moderate">Moderate (Fair Market Range)</option>
                        <option value="High">High</option>
                        <option value="VeryHigh">Very High</option>
                      </select>
                    </div>
                  </div>

                  {/* Feature & Amenity Toggle Chips */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold text-[#65716B]">
                      Required Features, Power, Water &amp; Estate Facilities (Click to Toggle):
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {AMENITY_TOGGLES.map((item) => {
                        const checked = Boolean(filters[item.key]);
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => updateFilter(item.key, !checked as any)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-all ${
                              checked
                                ? 'bg-[#123D32] text-white border-[#123D32]'
                                : 'bg-[#F6F7F3] text-[#17211D] border-[#E2E7E4] hover:bg-[#E9F6EE]'
                            }`}
                          >
                            {checked && <CheckCircle2 className="w-3.5 h-3.5 text-[#6EE7B7]" />}
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Search & Save Alert Action Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="text-xs text-[#65716B]">
                  Showing <strong className="text-[#17211D]">{listings.length}</strong> matching
                  verified rental properties
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleSaveCurrentFiltersAsAlert}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#16845B] text-[#16845B] hover:bg-[#E9F6EE] text-xs font-bold cursor-pointer"
                  >
                    <BookmarkPlus className="w-4 h-4" /> Save Filters as Daily Alert
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-xs sm:text-sm font-bold cursor-pointer shadow-xs"
                  >
                    <Search className="w-4 h-4" /> Search Rentals
                  </button>
                </div>
              </div>
            </form>

            {/* Rental Results Grid */}
            {searching ? (
              <div className="bg-white rounded-2xl p-12 text-center text-sm text-[#65716B] border border-[#E2E7E4]">
                Filtering verified rental properties and calculating package totals...
              </div>
            ) : listings.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-[#E2E7E4] space-y-3">
                <p className="font-bold text-[#17211D]">
                  No rental properties matched all selected metadata filters.
                </p>
                <p className="text-xs text-[#65716B]">
                  Try relaxing one or two amenity checkboxes, or save this exact filter as a Daily
                  Alert so we notify you as soon as a landlord lists a match.
                </p>
                <div className="flex justify-center gap-3 pt-2">
                  <button
                    onClick={() => {
                      setFilters(INITIAL_FILTERS);
                      fetchFilteredListings(INITIAL_FILTERS);
                    }}
                    className="px-4 py-2 rounded-xl bg-[#16845B] text-white text-xs font-bold cursor-pointer"
                  >
                    Reset All Filters
                  </button>
                  <button
                    onClick={handleSaveCurrentFiltersAsAlert}
                    className="px-4 py-2 rounded-xl border border-[#123D32] text-[#123D32] text-xs font-bold cursor-pointer"
                  >
                    Save as Daily Alert
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                {listings.map((item) => {
                  const selectedForCompare = compareIds.includes(item.id);
                  const cardImages: string[] =
                    Array.isArray(item.images) && item.images.length > 0
                      ? item.images
                      : item.coverImage
                      ? [item.coverImage]
                      : [];
                  return (
                    <div
                      key={item.id}
                      className="bg-white rounded-2xl border border-[#E2E7E4] overflow-hidden hover:shadow-lg transition-all flex flex-col"
                    >
                      <div className="relative h-52 bg-slate-100 block group">
                        <img
                          src={item.coverImage}
                          alt={item.title}
                          onClick={() => {
                            if (cardImages.length > 0) {
                              setLightbox({
                                open: true,
                                images: cardImages,
                                initialIndex: 0,
                                title: item.title,
                                subtitle: `${formatNaira(item.askingRent)}/yr · ${item.neighbourhood}, ${item.state}`,
                              });
                            }
                          }}
                          className="w-full h-full object-cover cursor-zoom-in group-hover:scale-105 transition-transform duration-300"
                        />
                        <div className="absolute top-3 left-3 flex flex-wrap gap-1.5 pointer-events-none">
                          <ValuationBadge classification={item.valuation?.classification} compact />
                          {item.isServiced && (
                            <span className="px-2.5 py-0.5 rounded-full bg-[#123D32]/90 text-[#6EE7B7] text-[10.5px] font-bold">
                              Serviced
                            </span>
                          )}
                          {item.isNewlyBuilt && (
                            <span className="px-2.5 py-0.5 rounded-full bg-black/75 text-white text-[10.5px] font-bold">
                              Newly Built
                            </span>
                          )}
                        </div>
                        {cardImages.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                open: true,
                                images: cardImages,
                                initialIndex: 0,
                                title: item.title,
                                subtitle: `${formatNaira(item.askingRent)}/yr · ${item.neighbourhood}, ${item.state}`,
                              })
                            }
                            className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/70 hover:bg-[#16845B] text-white text-[10.5px] font-bold cursor-pointer transition-colors"
                          >
                            <Maximize2 className="w-3 h-3" /> {cardImages.length} Photo
                            {cardImages.length === 1 ? '' : 's'}
                          </button>
                        )}
                        <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                          <span className="px-2.5 py-0.5 rounded-md bg-black/75 text-white text-[10.5px] font-semibold">
                            {item.propertyRef || 'OGL-RNT'} · {item.propertySubtype || item.propertyType}
                          </span>
                          {item.videoTourUrl && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#16845B] text-white text-[10px] font-bold">
                              <Video className="w-3 h-3" /> Tour
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs text-[#65716B]">
                            <span className="inline-flex items-center gap-1 truncate">
                              <MapPin className="w-3.5 h-3.5 text-[#16845B] shrink-0" />
                              {item.estateName ? `${item.estateName}, ` : ''}
                              {item.neighbourhood}, {item.state}
                            </span>
                            {item.attributionType === 'DirectLandlord' && (
                              <span className="shrink-0 text-[10.5px] font-bold text-[#16845B]">
                                0% Agency
                              </span>
                            )}
                          </div>

                          <Link
                            to={`/marketplace/${item.slug}`}
                            className="font-bold text-[16px] text-[#17211D] hover:text-[#16845B] leading-snug line-clamp-2 block"
                          >
                            {item.title}
                          </Link>

                          {/* Complete Room & Space Strip */}
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4A5550] pt-0.5 tabular-nums">
                            <span className="inline-flex items-center gap-1 font-semibold">
                              <BedDouble className="w-3.5 h-3.5 text-[#16845B]" /> {item.bedrooms} Bed
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Bath className="w-3.5 h-3.5 text-[#16845B]" /> {item.bathrooms} Bath
                            </span>
                            <span>• {item.toilets} Toilets</span>
                            <span className="inline-flex items-center gap-1">
                              <Car className="w-3.5 h-3.5 text-[#16845B]" /> {item.parkingSpaces} Park
                            </span>
                            {item.floorAreaSqm && (
                              <span className="inline-flex items-center gap-0.5">
                                <Layers className="w-3 h-3 text-[#65716B]" /> {item.floorAreaSqm}sqm
                              </span>
                            )}
                          </div>

                          {/* Key Amenity Micro-Badges */}
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {item.hasBoysQuarters && (
                              <span className="px-2 py-0.5 rounded-md bg-[#F7F3EA] text-[#17211D] text-[10.5px] font-semibold">
                                + {item.boysQuartersRooms || 1}rm BQ
                              </span>
                            )}
                            {item.furnishing && item.furnishing !== 'Unfurnished' && (
                              <span className="px-2 py-0.5 rounded-md bg-[#EAF6EE] text-[#123D32] text-[10.5px] font-semibold">
                                {item.furnishing}
                              </span>
                            )}
                            {item.hasPrepaidMeter && (
                              <span className="px-2 py-0.5 rounded-md bg-[#F6F7F3] text-[#4A5550] text-[10.5px]">
                                Prepaid Meter
                              </span>
                            )}
                            {item.hasSwimmingPool && (
                              <span className="px-2 py-0.5 rounded-md bg-[#EAF6EE] text-[#16845B] text-[10.5px] font-semibold">
                                Pool &amp; Gym
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="pt-3 border-t border-[#E2E7E4] space-y-2.5 tabular-nums">
                          <div className="flex items-baseline justify-between">
                            <div>
                              <span className="text-xl font-extrabold text-[#123D32]">
                                {formatNaira(item.askingRent)}
                              </span>
                              <span className="text-xs text-[#65716B]"> / yr</span>
                            </div>
                            <ConfidenceBadge confidence={item.valuation?.confidence} />
                          </div>

                          <div className="rounded-xl bg-[#F6F7F3] px-3 py-2 text-[11px] space-y-1 text-[#4A5550]">
                            <div className="flex justify-between">
                              <span>Total Move-In Package:</span>
                              <strong className="text-[#17211D]">
                                {formatNaira(item.totalInitialPackage)}
                              </strong>
                            </div>
                            {item.valuation?.benchmarkMedianRent && (
                              <div className="flex justify-between text-[#16845B]">
                                <span>
                                  Area Range: {formatCompactNaira(item.valuation.estimatedRangeLow)} –{' '}
                                  {formatCompactNaira(item.valuation.estimatedRangeHigh)}
                                </span>
                                <strong>
                                  Median: {formatCompactNaira(item.valuation.benchmarkMedianRent)}
                                </strong>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between pt-1 text-xs">
                            <div className="flex items-center gap-3">
                              <label className="inline-flex items-center gap-1.5 font-medium text-[#4A5550] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={selectedForCompare}
                                  onChange={() =>
                                    setCompareIds((prev) =>
                                      selectedForCompare
                                        ? prev.filter((x) => x !== item.id)
                                        : [...prev, item.id]
                                    )
                                  }
                                />
                                Compare
                              </label>
                              <button
                                type="button"
                                onClick={() => handleShortlistCard(item.id)}
                                className="inline-flex items-center gap-1 text-[#65716B] hover:text-[#16845B] cursor-pointer"
                              >
                                <Heart className="w-3.5 h-3.5" /> Save
                              </button>
                            </div>

                            <Link
                              to={`/marketplace/${item.slug}`}
                              className="font-bold text-[#16845B] hover:underline"
                            >
                              Full Specs →
                            </Link>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ========================================================================
            TAB 1B: TENANT AI HOUSE-HUNTING ASSISTANT (AI CREDIT-METERED + TOOLS)
            ======================================================================== */}
        {activeTab === 'ai-assistant' && (
          <div className="space-y-5">
            {!hasCredits ? (
              <div className="bg-white rounded-3xl border-2 border-[#16845B]/35 p-8 sm:p-10 text-center max-w-2xl mx-auto space-y-4 shadow-md">
                <div className="w-14 h-14 rounded-2xl bg-[#EAF6EE] text-[#16845B] flex items-center justify-center mx-auto">
                  <Lock className="w-7 h-7" />
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF6EE] text-[#123D32] text-xs font-extrabold uppercase tracking-wider">
                  <Coins className="w-3.5 h-3.5 text-[#16845B]" /> Pay-As-You-Go AI Credits · No
                  Subscription Required
                </span>
                <h2 className="text-2xl font-extrabold text-[#17211D]">
                  Purchase AI Credits to Unlock Your AI House-Hunting Assistant
                </h2>
                <p className="text-sm text-[#65716B] leading-relaxed">
                  Tenants no longer subscribe to recurring monthly or 30-day packages. Simply top up{' '}
                  <strong>AI Credits</strong> to search verified OgaLandLord homes and live Nigerian
                  rental portals in parallel, summarize property features and fees, check fair-rent
                  benchmarks, and view ad photos in full-screen slide mode.
                </p>
                <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 inline-block tabular-nums">
                  <div className="text-xs font-semibold text-[#65716B]">
                    1 Credit = 1,000 Input Tokens or 250 Output Tokens (4:1 Output Weight)
                  </div>
                  <div className="text-2xl font-extrabold text-[#123D32] mt-0.5">
                    {formatNaira(pricePerCreditNgn)}{' '}
                    <span className="text-xs font-normal text-[#16845B]">
                      per credit · Min {minCreditPurchase} credits (
                      {formatNaira(minCreditPurchase * pricePerCreditNgn)})
                    </span>
                  </div>
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('credits')}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-bold cursor-pointer shadow-xs"
                  >
                    <CreditCard className="w-4 h-4" /> Buy AI Credits Now
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-3xl border border-[#E2E7E4] shadow-xs overflow-hidden flex h-[calc(100vh-210px)] min-h-[600px]">
                {/* Left ChatGPT-Style Saved Threads Sidebar */}
                {hhSidebarOpen && (
                  <div className="w-64 bg-[#F7F9F7] border-r border-[#E2E7E4] flex flex-col shrink-0">
                    <div className="p-3.5 border-b border-[#E2E7E4] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleNewHhThread}
                        disabled={hhAiLoading}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#123D32] hover:bg-[#0E2F26] text-white text-xs font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> New Chat
                      </button>
                      <button
                        type="button"
                        onClick={() => setHhSidebarOpen(false)}
                        className="p-2 rounded-xl hover:bg-[#E2E7E4]/60 text-[#4A5550] cursor-pointer"
                      >
                        <PanelLeft className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="px-3.5 pt-3 pb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#65716B]">
                      Saved Searches ({hhAiThreads.length})
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-3 space-y-1">
                      {hhAiThreads.map((thread) => {
                        const isSelected = thread.id === currentHhThread?.id;
                        return (
                          <div
                            key={thread.id}
                            onClick={() => setActiveHhThreadId(thread.id)}
                            className={`group flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl text-xs cursor-pointer ${
                              isSelected
                                ? 'bg-[#E9F6EE] text-[#123D32] font-bold'
                                : 'text-[#4A5550] hover:bg-[#EEF2EF]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate">{thread.title}</div>
                              <div className="text-[10px] text-[#65716B] font-normal">
                                {Math.floor(thread.messages.length / 2)} turns · {thread.updatedAt}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteHhThread(thread.id);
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
                      <span className="text-[#65716B]">Balance</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('credits')}
                        className="font-extrabold text-[#16845B] hover:underline cursor-pointer"
                      >
                        {balanceCredits.toFixed(4)} cr
                      </button>
                    </div>
                  </div>
                )}

                {/* Right ChatGPT-Style Conversation Canvas */}
                <div className="flex-1 min-w-0 flex flex-col bg-white">
                  <div className="px-4 sm:px-6 py-3 border-b border-[#F0F3F1] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      {!hhSidebarOpen && (
                        <button
                          type="button"
                          onClick={() => setHhSidebarOpen(true)}
                          className="p-2 rounded-xl border border-[#E2E7E4] hover:bg-[#F6F7F3] text-[#123D32] cursor-pointer"
                        >
                          <PanelLeft className="w-4 h-4" />
                        </button>
                      )}
                      <span className="w-7 h-7 rounded-xl bg-[#123D32] text-[#6EE7B7] flex items-center justify-center">
                        <Bot className="w-4 h-4" />
                      </span>
                      <div>
                        <div className="text-sm font-extrabold text-[#17211D]">
                          AI House-Hunting Assistant
                        </div>
                        <div className="text-[11px] text-[#65716B] tabular-nums">
                          Remembers context · {balanceCredits.toFixed(4)} AI credits available
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <select
                        value={hhAiState}
                        onChange={(e) => setHhAiState(e.target.value)}
                        className="rounded-full bg-[#F6F7F3] border border-[#E2E7E4] text-[#123D32] px-3 py-1.5 text-xs font-bold outline-none"
                      >
                        <option value="">Auto-Detect State</option>
                        {allNigeriaStates.map((st) => (
                          <option key={st.code || st.name} value={st.name}>
                            {st.name === 'FCT' ? 'FCT — Abuja' : st.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setActiveTab('credits')}
                        className="px-3 py-1.5 rounded-full bg-[#EAF6EE] text-[#123D32] text-[11px] font-bold cursor-pointer"
                      >
                        + Top Up
                      </button>
                    </div>
                  </div>

                  {/* Centered Message Stream */}
                  <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6">
                    <div className="max-w-3xl mx-auto w-full space-y-6">
                      {hhAiTurns.length === 0 && !hhAiLoading && (
                        <div className="py-10 text-center space-y-6">
                          <div className="w-12 h-12 rounded-2xl bg-[#123D32] text-[#6EE7B7] flex items-center justify-center mx-auto">
                            <Bot className="w-6 h-6" />
                          </div>
                          <div className="space-y-1.5 max-w-xl mx-auto">
                            <h2 className="text-xl sm:text-2xl font-extrabold text-[#17211D]">
                              Where would you like to find a home?
                            </h2>
                            <p className="text-xs sm:text-sm text-[#65716B]">
                              Search verified OgaLandLord listings and live Nigerian portals,
                              summarize property features &amp; fees, and benchmark asking rents
                              with full conversation memory.
                            </p>
                          </div>

                          <div className="grid sm:grid-cols-2 gap-3 text-left max-w-2xl mx-auto">
                            {[
                              {
                                tag: 'Estate Search',
                                prompt: 'Find 4 bedroom duplexes in Royal Pine Estate, Orchid, Lekki',
                              },
                              {
                                tag: 'Budget Filter',
                                prompt: 'Show newly built 2 bedroom flats in Lekki Phase 1 under ₦6m',
                              },
                              {
                                tag: 'Fair-Rent Check',
                                prompt: 'Is ₦3.5m fair for a 2 bedroom flat in Yaba, Lagos?',
                              },
                              {
                                tag: 'Alerts & Shortlist',
                                prompt: 'Show my saved search alerts and shortlisted properties',
                              },
                            ].map((sp) => (
                              <button
                                key={sp.prompt}
                                type="button"
                                disabled={hhAiLoading}
                                onClick={() => askHouseHuntingAiAssistant(sp.prompt)}
                                className="p-4 rounded-2xl border border-[#E2E7E4] hover:border-[#16845B] hover:bg-[#FAFBF9] text-left space-y-1 cursor-pointer transition-all"
                              >
                                <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#16845B]">
                                  {sp.tag}
                                </div>
                                <div className="text-xs font-semibold text-[#17211D]">
                                  {sp.prompt}
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {hhAiTurns.map((turn) =>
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
                              {(turn.toolsExecuted?.length ||
                                turn.modelUsed ||
                                turn.creditsUsed !== undefined) && (
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                                  <div className="flex flex-wrap items-center gap-1">
                                    {(turn.toolsExecuted || []).map((tl) => (
                                      <span
                                        key={tl}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EAF6EE] text-[#123D32] font-semibold"
                                      >
                                        <CheckCircle2 className="w-2.5 h-2.5 text-[#16845B]" />{' '}
                                        {tl.replace(/_/g, ' ')}
                                      </span>
                                    ))}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 tabular-nums">
                                    {turn.creditsUsed !== undefined && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                                        -{Number(turn.creditsUsed).toFixed(4)} cr
                                        {turn.remainingCreditBalance !== undefined
                                          ? ` · Bal: ${Number(turn.remainingCreditBalance).toFixed(2)} cr`
                                          : ''}
                                      </span>
                                    )}
                                    {turn.modelUsed && (
                                      <span className="inline-flex items-center gap-1 font-mono text-[#65716B]">
                                        <Cpu className="w-3 h-3 text-[#16845B]" /> {turn.modelUsed}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              )}

                              {renderMarkdownBlock(turn.content)}

                              {/* Recommended Ad Cards with Full-Screen Slide Lightbox */}
                              {Array.isArray(turn.recommendedAds) &&
                                turn.recommendedAds.length > 0 && (
                                  <div className="grid md:grid-cols-2 gap-4 pt-1">
                                    {turn.recommendedAds.map((ad: any) => {
                                      const imgs: string[] =
                                        Array.isArray(ad.mediaUrls) && ad.mediaUrls.length > 0
                                          ? ad.mediaUrls
                                          : ad.coverImageUrl
                                          ? [ad.coverImageUrl]
                                          : [];
                                      const hero = imgs[0];
                                      return (
                                        <div
                                          key={ad.id}
                                          className="bg-white rounded-2xl border border-[#E2E7E4] hover:border-[#16845B]/60 overflow-hidden shadow-2xs flex flex-col text-xs"
                                        >
                                          {hero && (
                                            <div className="relative h-44 bg-slate-100 overflow-hidden group">
                                              <img
                                                src={hero}
                                                alt={ad.title}
                                                referrerPolicy="no-referrer"
                                                onClick={() =>
                                                  setLightbox({
                                                    open: true,
                                                    images: imgs,
                                                    initialIndex: 0,
                                                    title: ad.title,
                                                    subtitle: `${formatNaira(ad.askingRent)}/yr · ${ad.location} (${ad.sourceName})`,
                                                    sourceUrl: ad.evidenceUrl || undefined,
                                                  })
                                                }
                                                className="w-full h-full object-cover cursor-zoom-in group-hover:scale-105 transition-transform duration-300"
                                              />
                                              <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setLightbox({
                                                      open: true,
                                                      images: imgs,
                                                      initialIndex: 0,
                                                      title: ad.title,
                                                      subtitle: `${formatNaira(ad.askingRent)}/yr · ${ad.location}`,
                                                      sourceUrl: ad.evidenceUrl || undefined,
                                                    })
                                                  }
                                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#123D32]/90 hover:bg-[#16845B] text-white text-[10px] font-bold cursor-pointer"
                                                >
                                                  <Images className="w-3 h-3" /> {imgs.length} Photo
                                                  {imgs.length === 1 ? '' : 's'}
                                                </button>
                                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#16845B] text-white text-[10.5px] font-extrabold">
                                                  <Target className="w-3 h-3" />{' '}
                                                  {ad.matchScorePercent}% Match
                                                </span>
                                              </div>
                                            </div>
                                          )}

                                          <div className="p-4 flex-1 flex flex-col justify-between space-y-2.5">
                                            <div className="space-y-1.5">
                                              <div className="text-[10.5px] font-semibold text-[#65716B]">
                                                {ad.sourceName} · {ad.location}
                                              </div>
                                              <div className="font-bold text-sm text-[#17211D]">
                                                {ad.title}
                                              </div>
                                              <div className="flex items-center justify-between py-1.5 px-3 rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] tabular-nums">
                                                <span className="text-sm font-extrabold text-[#123D32]">
                                                  {ad.askingRent > 0
                                                    ? `${formatNaira(ad.askingRent)}/yr`
                                                    : 'Price on Request'}
                                                </span>
                                                <span className="text-[11px] font-bold text-[#16845B]">
                                                  {ad.bedrooms} Bed · {ad.bathrooms} Bath
                                                </span>
                                              </div>
                                              {ad.summary && (
                                                <p className="text-[11.5px] text-[#2F3A35] leading-relaxed bg-[#FAFBF9] border border-[#E2E7E4] rounded-xl p-2.5">
                                                  {ad.summary}
                                                </p>
                                              )}
                                            </div>

                                            <div className="pt-2 border-t border-[#E2E7E4] flex items-center justify-between gap-2">
                                              {imgs.length > 0 && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setLightbox({
                                                      open: true,
                                                      images: imgs,
                                                      initialIndex: 0,
                                                      title: ad.title,
                                                      subtitle: `${formatNaira(ad.askingRent)}/yr · ${ad.location}`,
                                                      sourceUrl: ad.evidenceUrl || undefined,
                                                    })
                                                  }
                                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#123D32] hover:text-[#16845B] cursor-pointer"
                                                >
                                                  <Maximize2 className="w-3 h-3" /> Slide View
                                                </button>
                                              )}
                                              {ad.internalSlug ? (
                                                <Link
                                                  to={`/marketplace/${ad.internalSlug}`}
                                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#123D32] hover:bg-[#16845B] text-white text-[11px] font-bold"
                                                >
                                                  Open Listing →
                                                </Link>
                                              ) : ad.evidenceUrl ? (
                                                <a
                                                  href={ad.evidenceUrl}
                                                  target="_blank"
                                                  rel="noreferrer"
                                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#123D32] hover:bg-[#16845B] text-white text-[11px] font-bold"
                                                >
                                                  View Source <ExternalLink className="w-3 h-3" />
                                                </a>
                                              ) : null}
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                              {Array.isArray(turn.followUpPrompts) &&
                                turn.followUpPrompts.length > 0 && (
                                  <div className="pt-1 flex flex-wrap gap-1.5">
                                    {turn.followUpPrompts.map((fp) => (
                                      <button
                                        key={fp}
                                        type="button"
                                        disabled={hhAiLoading}
                                        onClick={() => askHouseHuntingAiAssistant(fp)}
                                        className="px-3 py-1.5 rounded-full bg-[#F6F7F3] hover:bg-[#EAF6EE] text-[#17211D] hover:text-[#123D32] border border-[#E2E7E4] hover:border-[#16845B] text-xs font-medium cursor-pointer transition-colors text-left disabled:opacity-50"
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

                      {hhAiLoading && (
                        <div className="flex items-center gap-3 text-xs font-semibold text-[#65716B]">
                          <div className="w-8 h-8 rounded-full bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0">
                            <Bot className="w-4 h-4 animate-pulse" />
                          </div>
                          <span>Searching portals &amp; benchmarking rents…</span>
                        </div>
                      )}
                      <div ref={hhChatEndRef} />
                    </div>
                  </div>

                  {/* ChatGPT-Style Bottom Rounded Composer */}
                  <div className="px-4 sm:px-6 pb-4 pt-2 bg-white">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        askHouseHuntingAiAssistant();
                      }}
                      className="max-w-3xl mx-auto rounded-3xl border border-[#D8DFDC] focus-within:border-[#16845B] bg-[#FAFBF9] shadow-xs p-3 flex items-end gap-2"
                    >
                      <textarea
                        rows={2}
                        value={hhAiInput}
                        disabled={hhAiLoading}
                        onChange={(e) => setHhAiInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            askHouseHuntingAiAssistant();
                          }
                        }}
                        placeholder="Message AI House-Hunting Assistant (e.g. Find 3 bedroom flats in Ikoyi or Lekki with pool)…"
                        className="flex-1 resize-none bg-transparent outline-none px-2 py-1 text-xs sm:text-sm"
                      />
                      <button
                        type="submit"
                        disabled={hhAiLoading || !hhAiInput.trim()}
                        className="w-9 h-9 rounded-full bg-[#123D32] hover:bg-[#16845B] disabled:bg-[#D8DFDC] text-white flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========================================================================
            TAB 1C: BUY AI CREDITS, WALLET BALANCE & GRANULAR AI USAGE LEDGER
            ======================================================================== */}
        {activeTab === 'credits' && (
          <div className="space-y-6 tabular-nums">
            {/* Top 4 Wallet & Token Consumption KPI Cards */}
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[#123D32] text-white rounded-2xl p-5 space-y-1 shadow-xs">
                <div className="text-xs text-emerald-200 font-medium flex items-center justify-between">
                  <span>Available AI Credit Balance</span>
                  <Wallet className="w-4 h-4 text-[#34D399]" />
                </div>
                <div className="text-2xl font-extrabold">
                  {balanceCredits.toFixed(4)} <span className="text-sm font-bold">cr</span>
                </div>
                <div className="text-[11px] text-emerald-100/85">
                  Rate: {formatNaira(pricePerCreditNgn)} / credit · Never expires
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-xs text-[#65716B]">Total AI Credits Purchased</div>
                <div className="text-2xl font-extrabold text-[#16845B]">
                  {Number(wallet?.totalCreditsPurchased ?? 0).toFixed(2)} cr
                </div>
                <div className="text-[11px] text-[#65716B]">
                  Total spent: {formatNaira(wallet?.totalAmountSpentNgn ?? 0)}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-xs text-[#65716B]">Total AI Credits Consumed</div>
                <div className="text-2xl font-extrabold text-[#17211D]">
                  {Number(wallet?.totalCreditsUsed ?? 0).toFixed(4)} cr
                </div>
                <div className="text-[11px] text-[#65716B]">
                  Across {wallet?.totalAiCalls ?? 0} AI API call(s)
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-1">
                <div className="text-xs text-[#65716B]">Tokens Consumed (4:1 Weight)</div>
                <div className="text-xl font-extrabold text-[#123D32]">
                  {Number(wallet?.totalWeightedTokens ?? 0).toLocaleString()}{' '}
                  <span className="text-xs font-semibold text-[#65716B]">weighted</span>
                </div>
                <div className="text-[11px] text-[#65716B]">
                  {Number(wallet?.totalPromptTokens ?? 0).toLocaleString()} in ·{' '}
                  {Number(wallet?.totalCompletionTokens ?? 0).toLocaleString()} out
                </div>
              </div>
            </div>

            {/* Credit Top-Up Checkout Form + Formula Explainer */}
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <form
                onSubmit={handleBuyAiCredits}
                className="lg:col-span-7 bg-white rounded-3xl border border-[#E2E7E4] p-6 sm:p-7 space-y-5 shadow-2xs"
              >
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF6EE] text-[#123D32] text-xs font-extrabold">
                    <CreditCard className="w-3.5 h-3.5 text-[#16845B]" /> Pay-As-You-Go Credit Top-Up
                  </span>
                  <h2 className="text-xl font-extrabold text-[#17211D]">
                    Purchase AI Credits for House Hunting
                  </h2>
                  <p className="text-xs text-[#65716B]">
                    Tenants do not subscribe to recurring packages. Buy credits anytime — your
                    wallet balance rolls over and deducts only when you make AI calls.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#17211D] mb-2">
                    Quick Select Credit Bundle
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {(creditConfig?.suggestedBundles || [25, 50, 100, 250, 500]).map(
                      (rawBundle: any) => {
                        const bundle =
                          typeof rawBundle === 'number'
                            ? rawBundle
                            : Number(rawBundle?.credits ?? rawBundle?.Credits ?? 50);
                        return (
                          <button
                            key={bundle}
                            type="button"
                            onClick={() => setCreditsToBuy(bundle)}
                            className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold cursor-pointer transition-all ${
                              Number(creditsToBuy) === bundle
                                ? 'bg-[#123D32] text-white border-[#123D32] shadow-xs'
                                : 'bg-[#F6F7F3] text-[#17211D] border-[#E2E7E4] hover:border-[#16845B]'
                            }`}
                          >
                            <div>{bundle} cr</div>
                            <div
                              className={`text-[10px] font-semibold ${
                                Number(creditsToBuy) === bundle
                                  ? 'text-emerald-200'
                                  : 'text-[#65716B]'
                              }`}
                            >
                              {formatNaira(bundle * pricePerCreditNgn)}
                            </div>
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#17211D] mb-1">
                      Custom Credit Quantity (Min {minCreditPurchase})
                    </label>
                    <input
                      type="number"
                      required
                      min={minCreditPurchase}
                      step={1}
                      value={creditsToBuy}
                      onChange={(e) => setCreditsToBuy(Math.max(1, Number(e.target.value) || 0))}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm font-extrabold text-[#123D32]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#17211D] mb-1">
                      Payment Gateway
                    </label>
                    <select
                      value={gatewayProvider}
                      onChange={(e) =>
                        setGatewayProvider(e.target.value as 'Paystack' | 'Flutterwave')
                      }
                      className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm font-semibold"
                    >
                      <option value="Paystack">Paystack (Card / Bank Transfer / USSD)</option>
                      <option value="Flutterwave">Flutterwave (Card / Transfer)</option>
                    </select>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#65716B]">Credits to Add</span>
                    <strong className="text-[#17211D]">
                      {Number(creditsToBuy || 0).toLocaleString()} AI Credits
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#65716B]">Token Capacity Equivalent</span>
                    <span className="font-semibold text-[#123D32]">
                      {(Number(creditsToBuy || 0) * 1000).toLocaleString()} input OR{' '}
                      {(Number(creditsToBuy || 0) * 250).toLocaleString()} output tokens
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#E2E7E4] pt-2 text-sm">
                    <span className="font-bold text-[#17211D]">Total Amount Payable</span>
                    <span className="font-extrabold text-[#16845B] text-base">
                      {formatNaira(Number(creditsToBuy || 0) * pricePerCreditNgn)}
                    </span>
                  </div>
                </div>

                <ActionButton
                  type="submit"
                  variant="primary"
                  size="md"
                  loadingText="Processing Credit Top-Up…"
                  className="w-full py-3"
                >
                  <Coins className="w-4 h-4" /> Buy {Number(creditsToBuy || 0).toLocaleString()} AI
                  Credits ({formatNaira(Number(creditsToBuy || 0) * pricePerCreditNgn)})
                </ActionButton>
              </form>

              <div className="lg:col-span-5 bg-[#123D32] text-white rounded-3xl p-6 sm:p-7 space-y-4">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-xs font-bold text-[#6EE7B7]">
                  <Sparkles className="w-3.5 h-3.5" /> Transparent 4:1 Token Billing
                </div>
                <h3 className="text-lg font-extrabold">How AI Credits Work</h3>
                <ul className="space-y-2.5 text-xs text-emerald-50/90 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
                    <span>
                      <strong>1 Credit = {formatNaira(pricePerCreditNgn)}</strong> — covers{' '}
                      <strong>1,000 input tokens</strong> or <strong>250 output tokens</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
                    <span>
                      <strong>4:1 Output-to-Input Weight:</strong> 1 output token generated by the
                      AI equals 4 input tokens (`Weighted = Input + 4 × Output`, `Credits = Weighted
                      ÷ 1,000`).
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
                    <span>
                      <strong>No Recurring Tenant Subscriptions:</strong> Browse the rental
                      directory and manage your rented apartment free (`₦0`). Credits are deducted
                      only when you invoke AI search, property comparisons, or agreement summaries.
                    </span>
                  </li>
                </ul>
              </div>
            </div>

            {/* Granular Tenant AI Usage & Credit Deduction History */}
            <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-base text-[#17211D]">
                    My AI Usage &amp; Credit Deduction Log ({wallet?.usageLogs?.length ?? 0})
                  </h3>
                  <p className="text-xs text-[#65716B]">
                    Every AI API call records input/output tokens, 4:1 weighted tokens, credits
                    deducted, and your updated credit balance.
                  </p>
                </div>
              </div>

              {!wallet?.usageLogs || wallet.usageLogs.length === 0 ? (
                <div className="rounded-2xl bg-[#F6F7F3] p-6 text-center text-xs text-[#65716B]">
                  No AI credit deductions yet. Ask the AI House-Hunting Assistant a question to see
                  real-time token and credit tracking here.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F6F7F3] text-[#65716B]">
                      <tr>
                        <th className="p-3">Date &amp; Time</th>
                        <th className="p-3">AI Feature</th>
                        <th className="p-3">Prompt Summary</th>
                        <th className="p-3 text-right">Input / Output</th>
                        <th className="p-3 text-right">Weighted (4:1)</th>
                        <th className="p-3 text-right">Credits Used</th>
                        <th className="p-3 text-right">Balance After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E7E4]">
                      {wallet.usageLogs.map((u: any) => (
                        <tr key={u.id} className="hover:bg-[#FAFBF9]">
                          <td className="p-3 whitespace-nowrap text-[#65716B]">
                            {new Date(u.createdAtUtc).toLocaleString()}
                          </td>
                          <td className="p-3 font-semibold text-[#123D32]">
                            {u.assistantDomain}
                            <div className="text-[10px] font-mono text-[#65716B]">{u.modelUsed}</div>
                          </td>
                          <td className="p-3 max-w-xs truncate text-[#17211D]">
                            {u.promptSummary || u.actionType}
                          </td>
                          <td className="p-3 text-right">
                            {Number(u.promptTokens).toLocaleString()} in /{' '}
                            {Number(u.completionTokens).toLocaleString()} out
                          </td>
                          <td className="p-3 text-right font-semibold">
                            {Number(u.weightedTokens).toLocaleString()}
                          </td>
                          <td className="p-3 text-right font-extrabold text-[#C94B4B]">
                            -{Number(u.creditsUsed).toFixed(4)} cr
                          </td>
                          <td className="p-3 text-right font-extrabold text-[#16845B]">
                            {Number(u.creditsBalanceAfter).toFixed(4)} cr
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Credit Purchase Receipts */}
            {Array.isArray(wallet?.purchases) && wallet.purchases.length > 0 && (
              <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-4">
                <h3 className="font-bold text-base text-[#17211D]">
                  Credit Purchase Receipts ({wallet.purchases.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F6F7F3] text-[#65716B]">
                      <tr>
                        <th className="p-3">Date</th>
                        <th className="p-3">Reference</th>
                        <th className="p-3 text-right">Credits Added</th>
                        <th className="p-3 text-right">Rate</th>
                        <th className="p-3 text-right">Amount Paid</th>
                        <th className="p-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E7E4]">
                      {wallet.purchases.map((p: any) => (
                        <tr key={p.id}>
                          <td className="p-3 text-[#65716B]">
                            {new Date(p.completedAtUtc || p.createdAtUtc).toLocaleString()}
                          </td>
                          <td className="p-3 font-mono font-semibold">{p.reference}</td>
                          <td className="p-3 text-right font-extrabold text-[#16845B]">
                            +{Number(p.creditsPurchased).toFixed(2)} cr
                          </td>
                          <td className="p-3 text-right">{formatNaira(p.pricePerCreditNgn)}/cr</td>
                          <td className="p-3 text-right font-bold">{formatNaira(p.amountPaidNgn)}</td>
                          <td className="p-3">
                            <span className="px-2.5 py-0.5 rounded-full bg-[#E9F6EE] text-[#16845B] font-bold text-[11px]">
                              {p.status}
                            </span>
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

        {/* ========================================================================
            TAB 2: SAVED ALERTS, NATURAL-LANGUAGE BUILDER & AUTOMATED MATCHES
            ======================================================================== */}
        {activeTab === 'alerts' && (
          <div className="space-y-6">
            <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-4">
              <h2 className="font-bold text-base flex items-center gap-2">
                <Search className="w-4 h-4 text-[#16845B]" /> Describe Your Next Home in Plain
                English
              </h2>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  value={nlPrompt}
                  onChange={(e) => setNlPrompt(e.target.value)}
                  className="flex-1 rounded-xl border border-[#D8DFDC] px-4 py-3 text-sm"
                  placeholder="e.g. Newly built serviced 3-bedroom flat with BQ, 4 toilets, and pool in Lekki or VI..."
                />
                <button
                  onClick={handleParseAndCreateSearch}
                  className="px-6 py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold cursor-pointer"
                >
                  Save Profile &amp; Find Matches
                </button>
              </div>
              {parsedPreview?.clarificationQuestions?.length > 0 && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                  <strong>Helpful tip:</strong> {parsedPreview.clarificationQuestions.join(' ')}
                </div>
              )}
            </div>

            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-4 space-y-3">
                <h3 className="font-bold text-sm text-[#17211D]">My Saved Search Alerts</h3>
                {requests.map((r) => (
                  <div
                    key={r.id}
                    onClick={() => setSelectedReqId(r.id)}
                    className={`rounded-2xl border p-4 cursor-pointer transition-all space-y-2 ${
                      selectedReqId === r.id
                        ? 'bg-[#EAF6EE] border-[#16845B]'
                        : 'bg-white border-[#E2E7E4]'
                    }`}
                  >
                    <div className="flex justify-between items-start gap-2">
                      <div className="font-bold text-sm text-[#17211D]">{r.title}</div>
                      <span className="px-2 py-0.5 rounded-full bg-white text-[11px] font-semibold text-[#123D32]">
                        {r.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#65716B] flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Last checked:{' '}
                      {r.lastDiscoveryRunAtUtc
                        ? new Date(r.lastDiscoveryRunAtUtc).toLocaleString()
                        : 'Ready to run'}
                    </div>
                    {r.status === 'Active' && (
                      <button
                        onClick={async (e) => {
                          e.stopPropagation();
                          await apiFetch(`/house-hunting/requests/${r.id}/run-discovery`, {
                            method: 'POST',
                          });
                          const refreshed = await apiFetch(
                            `/house-hunting/requests/${r.id}/matches`
                          );
                          setMatchesData(refreshed);
                          setBanner('Checked verified listings for new matches.');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#16845B] hover:underline cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" /> Check for New Matches Now
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="lg:col-span-8 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-[#17211D]">
                    Matched Properties ({matchesData?.matches?.length || 0})
                  </h3>
                  <button
                    onClick={handleCompareSelected}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#123D32] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Scale className="w-3.5 h-3.5" /> Compare Selected ({compareIds.length})
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  {(matchesData?.matches || []).map((m: any) => {
                    const l = m.listing;
                    const val = m.valuation;
                    if (!l) return null;
                    const checked = compareIds.includes(l.id);
                    const matchImages: string[] =
                      Array.isArray(l.images) && l.images.length > 0
                        ? l.images
                        : l.coverImage
                        ? [l.coverImage]
                        : [];
                    return (
                      <div
                        key={m.id}
                        className="bg-white rounded-2xl border border-[#E2E7E4] overflow-hidden flex flex-col justify-between"
                      >
                        {matchImages[0] && (
                          <div className="relative h-42 bg-slate-100 overflow-hidden group">
                            <img
                              src={matchImages[0]}
                              alt={l.title}
                              referrerPolicy="no-referrer"
                              onClick={() =>
                                setLightbox({
                                  open: true,
                                  images: matchImages,
                                  initialIndex: 0,
                                  title: l.title,
                                  subtitle: `${formatNaira(l.askingRent)}/yr · ${l.neighbourhood}, ${l.state}`,
                                  sourceUrl: l.sourceUrl || undefined,
                                })
                              }
                              className="w-full h-full object-cover cursor-zoom-in group-hover:scale-105 transition-transform duration-300"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setLightbox({
                                  open: true,
                                  images: matchImages,
                                  initialIndex: 0,
                                  title: l.title,
                                  subtitle: `${formatNaira(l.askingRent)}/yr · ${l.neighbourhood}, ${l.state}`,
                                  sourceUrl: l.sourceUrl || undefined,
                                })
                              }
                              className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/70 hover:bg-[#16845B] text-white text-[10px] font-bold cursor-pointer"
                            >
                              <Maximize2 className="w-3 h-3" /> {matchImages.length} Photo
                              {matchImages.length === 1 ? '' : 's'}
                            </button>
                          </div>
                        )}
                        <div className="p-5 space-y-3 flex-1 flex flex-col justify-between">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <ValuationBadge classification={m.priceClassification} compact />
                            <ConfidenceBadge confidence={m.valuationConfidence} />
                          </div>
                          {l.slug ? (
                            <Link
                              to={`/marketplace/${l.slug}`}
                              className="block font-bold text-sm text-[#17211D] hover:text-[#16845B]"
                            >
                              {l.title}
                            </Link>
                          ) : (
                            <a
                              href={l.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="block font-bold text-sm text-[#17211D] hover:text-[#16845B]"
                            >
                              {l.title}
                            </a>
                          )}
                          <div className="text-xs text-[#65716B]">
                            {l.neighbourhood}, {l.state} · {l.bedrooms} Bed · {l.bathrooms ?? l.toilets ?? 1} Bath ·{' '}
                            {l.propertySubtype || l.propertyType || 'Apartment'}
                          </div>
                          <div className="text-lg font-extrabold text-[#123D32] tabular-nums">
                            {formatNaira(l.askingRent)}
                            <span className="text-xs font-normal text-[#65716B]">/yr</span>
                          </div>
                          {val?.benchmarkMedianRent && (
                            <div className="text-xs text-[#4A5550] bg-[#F6F7F3] rounded-lg p-2 tabular-nums">
                              Area Median: <strong>{formatNaira(val.benchmarkMedianRent)}</strong> (
                              {val.priceDeviationPercent > 0 ? '+' : ''}
                              {val.priceDeviationPercent}%)
                            </div>
                          )}
                        </div>

                        <div className="pt-2 border-t border-[#E2E7E4] flex items-center justify-between text-xs">
                          <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setCompareIds((prev) =>
                                  checked ? prev.filter((x) => x !== l.id) : [...prev, l.id]
                                )
                              }
                            />
                            Compare
                          </label>
                          {l.slug ? (
                            <Link
                              to={`/marketplace/${l.slug}`}
                              className="font-bold text-[#16845B] hover:underline"
                            >
                              Full Specs →
                            </Link>
                          ) : (
                            <a
                              href={l.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="font-bold text-[#16845B] hover:underline inline-flex items-center gap-1"
                            >
                              Original Advert <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================
            TAB 3: CUSTOM RENT CHECKER & RENTAL ADVISOR (REGISTERED TENANTS ONLY)
            ======================================================================== */}
        {activeTab === 'advisor' && (
          <div className="space-y-6">
            <div className="rounded-3xl bg-[#123D32] text-white p-7 grid lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-5 space-y-2.5">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-xs font-semibold text-emerald-200">
                  <Calculator className="w-3.5 h-3.5" /> Fair-Rent Checker
                </span>
                <h3 className="text-2xl font-bold">
                  Check Any Asking Rent You Found Outside OgaLandLord
                </h3>
                <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
                  Inspecting an apartment anywhere across Nigeria&apos;s 36 states + FCT? Select
                  its State, LGA, neighbourhood, bedrooms, and asking rent to compare against
                  neighbourhood medians.
                </p>
              </div>

              <div className="lg:col-span-7 bg-white text-[#17211D] rounded-2xl p-6 space-y-4">
                <form onSubmit={handleEvaluateRent} className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#65716B] mb-1">
                      State
                    </label>
                    <select
                      value={evalState}
                      onChange={(e) => {
                        const st = e.target.value;
                        setEvalState(st);
                        const lgas = getLgasForState(st);
                        setEvalCity(lgas[0]?.name || '');
                      }}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                    >
                      {allNigeriaStates.map((st) => (
                        <option key={st.code || st.name} value={st.name}>
                          {st.name === 'FCT' ? 'FCT — Abuja' : st.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#65716B] mb-1">
                      Local Government Area (LGA)
                    </label>
                    <select
                      value={evalCity}
                      onChange={(e) => setEvalCity(e.target.value)}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                    >
                      {getLgasForState(evalState).map((lga) => (
                        <option key={lga.name} value={lga.name}>
                          {lga.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#65716B] mb-1">
                      Neighbourhood / Area
                    </label>
                    <input
                      required
                      value={evalNeighbourhood}
                      onChange={(e) => setEvalNeighbourhood(e.target.value)}
                      placeholder="e.g. Lekki Phase 1, Wuse 2, GRA"
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#65716B] mb-1">
                      Bedrooms
                    </label>
                    <select
                      value={evalBedrooms}
                      onChange={(e) => setEvalBedrooms(Number(e.target.value))}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                    >
                      {[1, 2, 3, 4, 5].map((b) => (
                        <option key={b} value={b}>
                          {b} Bedroom{b > 1 ? 's' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#65716B] mb-1">
                      Annual Rent (₦)
                    </label>
                    <input
                      type="number"
                      step={100000}
                      value={evalRent}
                      onChange={(e) => setEvalRent(Number(e.target.value))}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm tabular-nums"
                    />
                  </div>

                  <div className="flex items-end">
                    <button
                      type="submit"
                      className="w-full py-2.5 px-4 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold cursor-pointer"
                    >
                      Check Rent
                    </button>
                  </div>
                </form>

                {evalResult && (
                  <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ValuationBadge classification={evalResult.classification} />
                        <ConfidenceBadge confidence={evalResult.confidence} />
                      </div>
                      {evalResult.benchmarkMedianRent && (
                        <span className="text-xs font-bold text-[#123D32] tabular-nums">
                          Median: {formatNaira(evalResult.benchmarkMedianRent)} · Fair Range:{' '}
                          {formatCompactNaira(evalResult.estimatedRangeLow)} –{' '}
                          {formatCompactNaira(evalResult.estimatedRangeHigh)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#4A5550] leading-relaxed">
                      {evalResult.groundedExplanation}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-base flex items-center gap-2">
                  <Bot className="w-4 h-4 text-[#16845B]" /> Ask AI House-Hunting &amp; Rental
                  Advisor
                </h3>
                {hasCredits ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('ai-assistant')}
                    className="text-xs font-bold text-[#16845B] hover:underline cursor-pointer"
                  >
                    Open Full AI Assistant Workspace ({balanceCredits.toFixed(2)} cr) →
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800">
                    <Lock className="w-3.5 h-3.5" /> Requires AI Credits
                  </span>
                )}
              </div>

              {!hasCredits ? (
                <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <p className="text-[#4A5550] max-w-2xl">
                    Purchase pay-as-you-go <strong>AI Credits</strong> ({formatNaira(pricePerCreditNgn)}
                    /credit · 1,000 input / 250 output tokens) to unlock the interactive AI
                    House-Hunting Assistant &amp; Rental Advisor.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('credits')}
                    className="px-4 py-2 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-xs font-bold cursor-pointer"
                  >
                    Buy AI Credits
                  </button>
                </div>
              ) : (
                <>
                  {qaReply && (
                    <div className="rounded-2xl bg-[#F6F7F3] p-5 space-y-3 text-xs">
                      {renderMarkdownBlock(qaReply.replyMarkdown)}
                      {Array.isArray(qaReply.followUpPrompts) &&
                        qaReply.followUpPrompts.length > 0 && (
                          <div className="pt-2 border-t border-[#E2E7E4] space-y-1.5">
                            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#16845B]">
                              Suggested Follow-Up Questions:
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {qaReply.followUpPrompts.map((fp: string) => (
                                <button
                                  key={fp}
                                  type="button"
                                  onClick={async () => {
                                    setQaInput(fp);
                                    const res = await apiFetch('/house-hunting/ai-assistant/chat', {
                                      method: 'POST',
                                      body: JSON.stringify({
                                        assistantDomain: 'HouseHunting',
                                        message: fp,
                                      }),
                                    });
                                    setQaReply(res);
                                    await loadWorkspace();
                                  }}
                                  className="px-3 py-1 rounded-full bg-white hover:bg-[#123D32] text-[#123D32] hover:text-white border border-[#16845B]/35 text-xs font-semibold cursor-pointer transition-colors"
                                >
                                  {fp}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      <div className="text-[11px] text-[#65716B] pt-2 border-t border-[#E2E7E4]">
                        {qaReply.disclaimer}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {[
                      'Is ₦3.2 million reasonable for a 2-bedroom apartment in Lekki Phase 1?',
                      'What should I check in a serviced apartment service charge breakdown?',
                      'Find affordable 2-bedroom apartments in Yaba under ₦2 million',
                    ].map((sample) => (
                      <button
                        key={sample}
                        onClick={() => setQaInput(sample)}
                        className="px-3 py-1 rounded-full bg-[#F6F7F3] hover:bg-[#E9F6EE] text-xs text-[#123D32] font-medium cursor-pointer"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!qaInput.trim()) return;
                      const res = await apiFetch('/house-hunting/ai-assistant/chat', {
                        method: 'POST',
                        body: JSON.stringify({
                          assistantDomain: 'HouseHunting',
                          message: qaInput,
                        }),
                      });
                      setQaReply(res);
                      setQaInput('');
                      await loadWorkspace();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      value={qaInput}
                      onChange={(e) => setQaInput(e.target.value)}
                      placeholder="Ask a rental question or click a follow-up prompt above…"
                      className="flex-1 rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
                    />
                    <ActionButton type="submit" variant="primary" size="sm" loadingText="Asking AI…">
                      Ask Advisor
                    </ActionButton>
                  </form>
                </>
              )}
            </div>
          </div>
        )}

        {/* Side-by-Side Comparison Matrix (Visible from Any Tab once Triggered) */}
        {comparisonResult && (
          <div className="bg-white rounded-3xl border border-[#16845B] p-7 space-y-5 shadow-md">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-bold text-[#17211D]">
                Side-by-Side Property Comparison
              </h3>
              <button
                onClick={() => setComparisonResult(null)}
                className="text-xs font-semibold text-[#65716B] underline cursor-pointer"
              >
                Close
              </button>
            </div>
            <p className="text-sm text-[#123D32] bg-[#EAF6EE] p-4 rounded-2xl">
              {comparisonResult.groundedComparisonSummary}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="bg-[#F6F7F3] text-[#65716B]">
                  <tr>
                    <th className="p-3">Property</th>
                    <th className="p-3">Location</th>
                    <th className="p-3">Asking Rent</th>
                    <th className="p-3">Area Median</th>
                    <th className="p-3">Fair-Price Verdict</th>
                    <th className="p-3">Confidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E7E4]">
                  {(comparisonResult.properties || []).map((p: any) => (
                    <tr
                      key={p.listingId}
                      className={
                        p.listingId === comparisonResult.recommendedBestValueListingId
                          ? 'bg-[#EAF6EE]/50 font-semibold'
                          : ''
                      }
                    >
                      <td className="p-3">
                        {p.title}{' '}
                        {p.listingId === comparisonResult.recommendedBestValueListingId && (
                          <span className="ml-1 px-2 py-0.5 rounded-full bg-[#16845B] text-white text-[10px]">
                            Best Value
                          </span>
                        )}
                      </td>
                      <td className="p-3">{p.location}</td>
                      <td className="p-3 font-bold">{formatNaira(p.askingRentAnnual)}</td>
                      <td className="p-3">
                        {p.benchmarkMedian ? formatNaira(p.benchmarkMedian) : 'Limited Data'}
                      </td>
                      <td className="p-3">
                        <ValuationBadge classification={p.classification} compact />
                      </td>
                      <td className="p-3">{p.confidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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

      <PublicFooter />
    </div>
  );
};
