import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ShieldCheck,
  Zap,
  Users,
  Bell,
  Menu,
  Home,
  FileText,
  CreditCard,
  Wrench,
  Compass,
  ChevronDown,
  Clock,
  Scale,
  Database,
  Receipt,
  Sparkles,
} from 'lucide-react';
import { PublicNavbar } from '../components/PublicNavbar';
import { PublicFooter } from '../components/PublicPageShell';
import { BrandLogo } from '@shared-ui/BrandLogo';
import { MobileAppStoreBadges } from '@shared-ui/MobileAppStoreBadges';
import { ValuationBadge, ConfidenceBadge } from '@shared-ui/ValuationBadges';
import { formatCompactNaira, formatNaira } from '@shared-ui/tokens';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useNigeriaLocations } from '../hooks/useNigeriaLocations';
import { useRuntimeMode } from '../hooks/useRuntimeMode';

// Distinct colour shade per landlord plan card (cycled in display order).
const PLAN_SHADES = [
  {
    card: 'bg-[#F1FAF4] border-[#16845B]',
    badge: 'bg-[#D9F2E4] text-[#0E6B47]',
    accent: 'text-[#16845B]',
    button: 'border-[#16845B] text-[#0E6B47] hover:bg-[#16845B] hover:text-white',
  },
  {
    card: 'bg-[#EEF5FB] border-[#9CC3DF]',
    badge: 'bg-[#D6E8F6] text-[#1D5F86]',
    accent: 'text-[#1D5F86]',
    button: 'border-[#1D5F86] text-[#1D5F86] hover:bg-[#1D5F86] hover:text-white',
  },
  {
    card: 'bg-[#FDF6E9] border-[#E5C27F]',
    badge: 'bg-[#F7E4BC] text-[#8A5A12]',
    accent: 'text-[#8A5A12]',
    button: 'border-[#8A5A12] text-[#8A5A12] hover:bg-[#8A5A12] hover:text-white',
  },
  {
    card: 'bg-[#F4F1FB] border-[#C2B4E6]',
    badge: 'bg-[#E5DDF7] text-[#5B3FA0]',
    accent: 'text-[#5B3FA0]',
    button: 'border-[#5B3FA0] text-[#5B3FA0] hover:bg-[#5B3FA0] hover:text-white',
  },
] as const;

interface PresetScenario {
  label: string;
  neighbourhood: string;
  cityOrLga: string;
  state: string;
  propertyType: string;
  bedrooms: number;
  askingRent: number;
}

const VALUATION_PRESETS: PresetScenario[] = [
  {
    label: 'Lekki Phase 1 · 2-Bed (₦3.2m)',
    neighbourhood: 'Lekki Phase 1',
    cityOrLga: 'Eti-Osa',
    state: 'Lagos',
    propertyType: 'FlatApartment',
    bedrooms: 2,
    askingRent: 3200000,
  },
  {
    label: 'Yaba · 2-Bed (₦1.85m)',
    neighbourhood: 'Yaba',
    cityOrLga: 'Lagos Mainland',
    state: 'Lagos',
    propertyType: 'FlatApartment',
    bedrooms: 2,
    askingRent: 1850000,
  },
  {
    label: 'Wuse 2, Abuja · 3-Bed (₦4.8m)',
    neighbourhood: 'Wuse 2',
    cityOrLga: 'Abuja Municipal',
    state: 'FCT',
    propertyType: 'FlatApartment',
    bedrooms: 3,
    askingRent: 4800000,
  },
  {
    label: 'Sparse Area · 5-Bed (Insufficient Data)',
    neighbourhood: 'New GRA',
    cityOrLga: 'Port Harcourt',
    state: 'Rivers',
    propertyType: 'DetachedHouse',
    bedrooms: 5,
    askingRent: 9500000,
  },
];

const FAQ_ITEMS = [
  {
    question: 'How are existing tenants different from prospective house hunters on OgaLandLord?',
    answer:
      'Existing tenants use the Tenancy Portal completely free after accepting a landlord invitation. Tenants do not subscribe to recurring packages — instead, house hunters buy pay-as-you-go AI Credits (1 Credit = 1,000 input / 250 output tokens at a 4:1 ratio) and track their live credit balance and usage.',
  },
  {
    question: 'How does AI Rental Price Intelligence evaluate asking rents?',
    answer:
      'It compares compatible properties in the same area, trims statistical outliers, and rates the rent as Low, Moderate, High or Very High. When local data is sparse, it displays "Insufficient Market Data" rather than guessing.',
  },
  {
    question: 'Does OgaLandLord separate advertised asking rents from verified tenancies?',
    answer:
      'Yes. Every rent assessment clearly shows how many comparables come from verified completed tenancies versus advertised asking prices.',
  },
  {
    question: 'Can landlords upload signed agreements and ask AI about their portfolio?',
    answer:
      'Yes. Landlords can upload PDF or Word agreements per tenancy, set recurring utility bills per apartment, and ask the Landlord AI Assistant plain-English questions across their properties, tenancies and rent balances.',
  },
];

export const LandingPage: React.FC = () => {
  const { user } = useAuth();
  const { states: allStates, getLgasForState } = useNigeriaLocations();
  const { isLiveMode, googlePlayStoreUrl, appleAppStoreUrl } = useRuntimeMode();
  const [plans, setPlans] = useState<any[]>([]);
  const [creditConfig, setCreditConfig] = useState<any | null>(null);

  const [evalState, setEvalState] = useState('Lagos');
  const [evalCity, setEvalCity] = useState('Eti-Osa');
  const [evalNeighbourhood, setEvalNeighbourhood] = useState('Lekki Phase 1');
  const [evalPropType, setEvalPropType] = useState('FlatApartment');
  const [evalBedrooms, setEvalBedrooms] = useState(2);
  const [evalRent, setEvalRent] = useState(3200000);
  const [evalResult, setEvalResult] = useState<any | null>(null);
  const [evalLoading, setEvalLoading] = useState(false);

  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const runLiveValuation = async (params: {
    state: string;
    cityOrLga: string;
    neighbourhood: string;
    propertyType: string;
    bedrooms: number;
    askingRent: number;
  }) => {
    setEvalLoading(true);
    try {
      const res = await apiFetch<any>('/valuations/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          state: params.state,
          cityOrLga: params.cityOrLga,
          neighbourhood: params.neighbourhood,
          propertyType: params.propertyType,
          condition: 'NewlyBuilt',
          furnishing: 'Unfurnished',
          bedrooms: Number(params.bedrooms),
          bathrooms: Number(params.bedrooms),
          askingRent: Number(params.askingRent),
          rentFrequency: 'Annual',
        }),
      });
      setEvalResult(res);
    } catch {
      // preserve prior evaluation on transient error
    } finally {
      setEvalLoading(false);
    }
  };

  useEffect(() => {
    apiFetch<any[]>('/subscriptions/plans')
      .then((d) => setPlans(d || []))
      .catch(() => {});
    apiFetch<any>('/ai-credits/config')
      .then((d) => setCreditConfig(d))
      .catch(() => {});
    runLiveValuation(VALUATION_PRESETS[0]);
  }, []);

  const managePropertiesHref =
    user && user.organisations?.length > 0 ? '/landlord' : '/register?role=OrganisationOwner';

  const comparables: any[] = evalResult?.comparables || [];
  const activeComparables = comparables.filter((c) => !c.wasExcludedAsOutlier);
  const verifiedTenancyCount = activeComparables.filter(
    (c) => c.priceBasis === 'VerifiedTransactionRent'
  ).length;
  const advertisedAskingCount = activeComparables.filter(
    (c) => c.priceBasis !== 'VerifiedTransactionRent'
  ).length;
  const isInsufficient =
    !evalResult ||
    evalResult.classification === 'InsufficientData' ||
    !evalResult.benchmarkMedianRent;

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F3] text-[#17211D] overflow-x-hidden">
      {/* 1. CLEAN NAVIGATION (Features dropdown holds full module-by-module detail) */}
      <PublicNavbar />

      {/* 2. SPACIOUS HERO SECTION */}
      <section className="relative overflow-hidden ogl-estate-hero text-white">

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 lg:py-28 grid lg:grid-cols-12 gap-14 items-center">
          <div className="lg:col-span-7 space-y-8">
            <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white/10 border border-white/15 text-xs sm:text-sm font-medium text-emerald-50">
              <span className="inline-flex items-center overflow-hidden rounded-xs w-4 h-3 shrink-0">
                <span className="w-1/3 h-full bg-[#008751]" />
                <span className="w-1/3 h-full bg-white" />
                <span className="w-1/3 h-full bg-[#008751]" />
              </span>
              <span>Nigeria&apos;s Intelligent Property Platform</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight leading-[1.12] max-w-2xl">
              Manage Properties.
              <br />
              Find Better Homes.
              <br />
              <span className="text-[#D9F2E4]">Make Smarter Decisions.</span>
            </h1>

            <p className="text-base sm:text-lg text-emerald-50/90 max-w-xl leading-relaxed">
              One intelligent property platform for landlords, property managers and tenants —
              combining property management, AI-powered house hunting and rental price
              intelligence.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4 pt-1">
              <Link
                to={managePropertiesHref}
                className="inline-flex items-center justify-center gap-2 px-7 py-4 rounded-xl bg-[#16845B] hover:bg-[#199969] text-white font-semibold text-base shadow-lg shadow-black/15 transition-colors"
              >
                Manage Properties <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to={user ? '/tenant?tab=house-hunting' : '/register?role=ProspectiveTenant'}
                className="inline-flex items-center justify-center gap-2 px-7 py-4 rounded-xl bg-white/10 hover:bg-white/18 border border-white/30 text-white font-semibold text-base transition-colors"
              >
                Find a Home
              </Link>
            </div>

            <div className="pt-2 space-y-2.5 border-t border-white/15 max-w-xl">
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-100/90">
                Download the OgaLandLord Mobile App (Android &amp; iOS)
              </div>
              <MobileAppStoreBadges
                googlePlayUrl={googlePlayStoreUrl}
                appleAppStoreUrl={appleAppStoreUrl}
                variant="glass"
                size="md"
              />
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col items-center lg:items-end gap-4">
            <div className="relative z-10 w-full max-w-[340px] sm:max-w-[356px] rounded-[40px] bg-[#17211D] p-3 shadow-2xl border border-white/20">
              <div className="rounded-[30px] bg-white text-[#17211D] p-5 space-y-4 overflow-hidden">
                <div className="flex items-center justify-between text-xs font-semibold text-[#17211D] px-1">
                  <span>9:41</span>
                  <div className="w-16 h-3.5 bg-[#17211D] rounded-full" />
                  <span>5G</span>
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <Menu className="w-4 h-4 text-[#65716B]" />
                  <BrandLogo size="sm" />
                  <Bell className="w-4 h-4 text-[#65716B]" />
                </div>

                <div className="relative rounded-2xl overflow-hidden h-40 bg-slate-100">
                  <img
                    src="https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=900&q=80"
                    alt="Emerald Court Residences, Lekki Phase 1"
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-[#123D32]/90 text-white text-xs font-semibold">
                    Occupied
                  </span>
                </div>

                <div className="space-y-1">
                  <h2 className="text-base font-bold text-[#17211D]">
                    Flat 1A · Emerald Court Residences
                  </h2>
                  <p className="text-xs text-[#65716B]">Lekki Phase 1, Lagos</p>
                  <p className="text-2xl font-extrabold text-[#123D32] tabular-nums pt-1">
                    ₦3,100,000{' '}
                    <span className="text-xs font-medium text-[#65716B]">/ year</span>
                  </p>
                </div>

                <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#65716B]">Tenant</span>
                    <span className="font-bold text-[#17211D]">Funke Oladipo</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[#E2E7E4] pt-2.5">
                    <span className="text-[#65716B]">Payment Status</span>
                    <span className="inline-flex items-center gap-1 font-bold text-[#16845B]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Paid · Receipt Issued
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="w-full max-w-[340px] sm:max-w-[356px] flex items-center justify-between gap-3 rounded-2xl bg-white/10 border border-white/20 backdrop-blur-sm px-4 py-3 text-xs text-white tabular-nums">
              <span className="inline-flex items-center gap-2 font-semibold text-[#D9F2E4]">
                <Scale className="w-4 h-4 text-[#D9F2E4] shrink-0" /> AI Rent Check: Moderate
              </span>
              <span className="text-emerald-100/90 font-medium">Area Median: ₦3.1m / yr</span>
            </div>
          </div>
        </div>
      </section>

      {/* 3. MINIMAL TRUST BAR */}
      <section className="bg-[#F6F7F3] border-b border-[#E2E7E4]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 grid grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { icon: Building2, label: 'All 36 States & FCT' },
              { icon: Scale, label: 'Verified vs. Asking Benchmarks' },
              { icon: Zap, label: 'Pay-As-You-Go Tenant AI Credits' },
              { icon: ShieldCheck, label: 'Always-Free Tenant Portal' },
            ].map((item) => (
            <div key={item.label} className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#D9F2E4]/70 flex items-center justify-center text-[#123D32] shrink-0">
                <item.icon className="w-4 h-4" />
              </div>
              <span className="text-sm font-semibold text-[#17211D]">{item.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* 4. FEATURES BY THE 3 USER GROUPS (CLEAN SUMMARY) */}
      <section id="features" className="bg-white py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
          <div className="max-w-2xl mx-auto text-center space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E9F6EE] text-[#16845B] text-xs font-bold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" /> Features by User Group
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#17211D]">
              Tailored Workspaces for All Three Audiences
            </h2>
            <p className="text-base text-[#65716B] leading-relaxed">
              A concise summary of what each group gets — use the{' '}
              <Link to="/features" className="font-semibold text-[#16845B] hover:underline">
                Features menu
              </Link>{' '}
              anytime for the full module-by-module directory.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            {/* Group 1: Landlords & Property Managers */}
            <div className="rounded-3xl bg-[#F6F7F3] border border-[#E2E7E4] p-8 flex flex-col justify-between space-y-8">
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-2xl bg-[#123D32] text-white flex items-center justify-center">
                    <Building2 className="w-6 h-6" />
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#123D32] text-[#D9F2E4] text-[11px] font-bold">
                    <Sparkles className="w-3 h-3" /> Landlord AI
                  </span>
                </div>

                <div>
                  <h3 className="text-xl font-bold text-[#17211D]">
                    Landlords &amp; Property Managers
                  </h3>
                  <p className="text-sm text-[#65716B] mt-1">
                    Complete portfolio, lease and billing operations.
                  </p>
                </div>

                <ul className="space-y-2.5 text-sm text-[#4A5550]">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-[#17211D]">Landlord AI Assistant</strong> for live
                      portfolio, vacancy &amp; arrears Q&amp;A
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>Properties, apartments, vacant dates &amp; unit charges</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>Ongoing &amp; expired tenancies + uploaded lease files</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>Rent, recurring utility bills &amp; official receipts</span>
                  </li>
                </ul>
              </div>

              <a
                href="#for-landlords"
                className="inline-flex items-center gap-2 text-sm font-bold text-[#123D32] hover:text-[#16845B] transition-colors"
              >
                Explore Landlord Suite <ArrowRight className="w-4 h-4" />
              </a>
            </div>

            {/* Group 2: Prospective Tenants (House Hunters) */}
            <div className="rounded-3xl bg-[#E9F6EE] border border-[#D9F2E4] p-8 flex flex-col justify-between space-y-8">
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-2xl bg-[#16845B] text-white flex items-center justify-center">
                    <Compass className="w-6 h-6" />
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#16845B] text-white text-[11px] font-bold">
                    <Sparkles className="w-3 h-3" /> AI Discovery
                  </span>
                </div>

                <div>
                  <h3 className="text-xl font-bold text-[#17211D]">Prospective Tenants</h3>
                  <p className="text-sm text-[#4A5550] mt-1">
                    AI house hunting and rental price verification.
                  </p>
                </div>

                <ul className="space-y-2.5 text-sm text-[#17211D]/85">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-[#123D32]">AI House Hunting</strong> in plain English
                      + 38+ metadata filters
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-[#123D32]">AI Rent Ratings</strong> (Low, Moderate,
                      High or Insufficient Data)
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>Verified tenancy vs. advertised asking rent medians</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>Pay-as-you-go AI Credits — no recurring package subscription</span>
                  </li>
                </ul>
              </div>

              <a
                href="#house-hunting"
                className="inline-flex items-center gap-2 text-sm font-bold text-[#16845B] hover:text-[#123D32] transition-colors"
              >
                Explore AI House Hunting <ArrowRight className="w-4 h-4" />
              </a>
            </div>

            {/* Group 3: Existing Tenants */}
            <div className="rounded-3xl bg-[#F6F7F3] border border-[#E2E7E4] p-8 flex flex-col justify-between space-y-8">
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-2xl bg-[#123D32] text-white flex items-center justify-center">
                    <Users className="w-6 h-6" />
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-white border border-[#E2E7E4] text-[#16845B] text-[11px] font-bold">
                    Always Free
                  </span>
                </div>

                <div>
                  <h3 className="text-xl font-bold text-[#17211D]">Existing Tenants</h3>
                  <p className="text-sm text-[#65716B] mt-1">
                    Seamless day-to-day interaction with your landlord.
                  </p>
                </div>

                <ul className="space-y-2.5 text-sm text-[#4A5550]">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>Consent-first invitation onboarding at zero cost</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>
                      Access signed agreements +{' '}
                      <strong className="text-[#17211D]">AI clause summaries</strong>
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>Email invitation onboarding &amp; direct link to lease agreement</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5" />
                    <span>Photo-backed repair requests &amp; landlord notices</span>
                  </li>
                </ul>
              </div>

              <a
                href="#for-tenants"
                className="inline-flex items-center gap-2 text-sm font-bold text-[#123D32] hover:text-[#16845B] transition-colors"
              >
                Explore Tenant Portal <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 5. DEDICATED AI RENTAL PRICE INTELLIGENCE SECTION */}
      <section id="house-hunting" className="bg-[#F6F7F3] py-24 border-y border-[#E2E7E4]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-5 space-y-6">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#123D32] text-[#D9F2E4] text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5" /> AI Rental Price Intelligence
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#17211D] leading-tight">
              Know Whether Any Asking Rent Is Fair Before You Commit
            </h2>
            <p className="text-base text-[#4A5550] leading-relaxed">
              Test any asking rent against compatible local homes — clearly distinguishing
              advertised asking prices from verified completed tenancies.
            </p>

            <div className="flex flex-wrap gap-2">
              {VALUATION_PRESETS.map((preset) => {
                const active =
                  evalNeighbourhood === preset.neighbourhood &&
                  evalBedrooms === preset.bedrooms &&
                  evalRent === preset.askingRent;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setEvalState(preset.state);
                      setEvalCity(preset.cityOrLga);
                      setEvalNeighbourhood(preset.neighbourhood);
                      setEvalPropType(preset.propertyType);
                      setEvalBedrooms(preset.bedrooms);
                      setEvalRent(preset.askingRent);
                      runLiveValuation(preset);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#123D32] text-white border-[#123D32]'
                        : 'bg-white text-[#17211D] border-[#D8DFDC] hover:border-[#16845B]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runLiveValuation({
                  state: evalState,
                  cityOrLga: evalCity,
                  neighbourhood: evalNeighbourhood,
                  propertyType: evalPropType,
                  bedrooms: evalBedrooms,
                  askingRent: evalRent,
                });
              }}
              className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-3.5"
            >
              <div className="grid sm:grid-cols-2 gap-3">
                <select
                  aria-label="State"
                  value={evalState}
                  onChange={(e) => {
                    const st = e.target.value;
                    setEvalState(st);
                    const lgas = getLgasForState(st);
                    setEvalCity(lgas[0]?.name || '');
                  }}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2.5 text-sm"
                >
                  {allStates.map((st) => (
                    <option key={st.code || st.name} value={st.name}>
                      {st.name === 'FCT' ? 'FCT — Abuja' : `${st.name} State`}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Local Government Area"
                  value={evalCity}
                  onChange={(e) => setEvalCity(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2.5 text-sm"
                >
                  {getLgasForState(evalState).map((lga) => (
                    <option key={lga.name} value={lga.name}>
                      {lga.name}
                    </option>
                  ))}
                </select>

                <input
                  aria-label="Neighbourhood"
                  value={evalNeighbourhood}
                  onChange={(e) => setEvalNeighbourhood(e.target.value)}
                  placeholder="Neighbourhood (e.g. Lekki Phase 1, Wuse 2)"
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2.5 text-sm"
                />

                <select
                  aria-label="Bedrooms"
                  value={evalBedrooms}
                  onChange={(e) => setEvalBedrooms(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2.5 text-sm"
                >
                  {[1, 2, 3, 4, 5].map((b) => (
                    <option key={b} value={b}>
                      {b} Bedroom{b > 1 ? 's' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid sm:grid-cols-12 gap-3">
                <input
                  type="number"
                  aria-label="Asking Rent in Naira"
                  step={100000}
                  min={100000}
                  value={evalRent}
                  onChange={(e) => setEvalRent(Number(e.target.value))}
                  className="sm:col-span-7 rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm font-semibold tabular-nums"
                />
                <button
                  type="submit"
                  disabled={evalLoading}
                  className="sm:col-span-5 py-2.5 px-4 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold cursor-pointer transition-colors"
                >
                  {evalLoading ? 'Checking…' : 'Check Rent'}
                </button>
              </div>
            </form>

            <div className="flex flex-wrap items-center gap-4">
              <Link
                to={user ? '/tenant?tab=ai-assistant' : '/register?role=ProspectiveTenant'}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#123D32] hover:bg-[#16845B] text-white text-sm font-semibold transition-colors"
              >
                Open AI House Hunting <ArrowRight className="w-4 h-4" />
              </Link>
              {!isLiveMode && (
                <Link
                  to="/login?demo=hunter"
                  className="text-sm font-semibold text-[#16845B] hover:underline"
                >
                  Try Demo →
                </Link>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white rounded-3xl border border-[#E2E7E4] p-7 sm:p-9 space-y-6 tabular-nums">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#E2E7E4]">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[#65716B]">
                  Live Assessment
                </div>
                <h3 className="text-xl sm:text-2xl font-bold text-[#17211D] mt-0.5">
                  {evalBedrooms}-Bedroom in {evalNeighbourhood}, {evalState}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ValuationBadge classification={evalResult?.classification} />
                <ConfidenceBadge confidence={evalResult?.confidence} />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4">
                <div className="text-xs text-[#65716B]">Asking Rent</div>
                <div className="text-2xl font-extrabold text-[#17211D] mt-1">
                  {formatNaira(evalRent)}
                  <span className="text-xs font-normal text-[#65716B]"> / yr</span>
                </div>
              </div>

              <div className="rounded-2xl bg-[#E9F6EE] border border-[#D9F2E4] p-4">
                <div className="text-xs text-[#123D32]">Comparable Market Median</div>
                <div className="text-2xl font-extrabold text-[#123D32] mt-1">
                  {isInsufficient
                    ? 'Insufficient Market Data'
                    : formatNaira(evalResult.benchmarkMedianRent)}
                </div>
              </div>

              <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4">
                <div className="text-xs text-[#65716B]">Comparable Rental Range</div>
                <div className="text-lg font-bold text-[#17211D] mt-1">
                  {isInsufficient
                    ? 'Insufficient Market Data'
                    : `${formatCompactNaira(evalResult.estimatedRangeLow)} – ${formatCompactNaira(
                        evalResult.estimatedRangeHigh
                      )} / yr`}
                </div>
              </div>

              <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4">
                <div className="text-xs text-[#65716B]">Comparables Analysed</div>
                <div className="text-lg font-bold text-[#17211D] mt-1">
                  {evalResult?.comparableSampleCount ?? 0}{' '}
                  {(evalResult?.comparableSampleCount ?? 0) === 1 ? 'property' : 'properties'}
                  {evalResult?.outliersExcludedCount > 0 && (
                    <span className="text-xs font-normal text-[#65716B]">
                      {' '}
                      ({evalResult.outliersExcludedCount}{' '}
                      {evalResult.outliersExcludedCount === 1 ? 'outlier' : 'outliers'} trimmed)
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] px-4 py-3 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#123D32]">
                <Database className="w-4 h-4 text-[#16845B]" />
                Verified Tenancies: <strong>{verifiedTenancyCount}</strong> · Advertised Asking
                Rents: <strong>{advertisedAskingCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1 text-[#65716B]">
                <Clock className="w-3.5 h-3.5 text-[#16845B]" /> Fresh within 30 days
              </span>
            </div>

            <div
              className={`rounded-2xl p-4 text-sm leading-relaxed border ${
                isInsufficient
                  ? 'bg-slate-50 border-slate-200 text-slate-700'
                  : 'bg-[#E9F6EE]/70 border-[#D9F2E4] text-[#123D32]'
              }`}
            >
              {evalResult?.groundedExplanation ||
                'Select a location and asking rent to compare against verified tenancy records and advertised listings.'}
            </div>
          </div>
        </div>
      </section>

      {/* 6. PROPERTY MANAGEMENT DASHBOARD DEMONSTRATION */}
      <section id="for-landlords" className="bg-white py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-12 gap-14 items-center">
          <div className="lg:col-span-7">
            <div className="rounded-3xl bg-[#17211D] p-3 shadow-xl">
              <div className="rounded-2xl bg-[#F6F7F3] overflow-hidden grid grid-cols-12 min-h-[340px]">
                <div className="hidden sm:block sm:col-span-3 bg-[#123D32] text-white p-4 space-y-4">
                  <BrandLogo theme="dark" size="sm" />
                  <div className="space-y-1 text-xs pt-2">
                    {[
                      { icon: Home, label: 'Overview', active: true },
                      { icon: Building2, label: 'Properties', active: false },
                      { icon: Users, label: 'Tenancies', active: false },
                      { icon: FileText, label: 'Agreements', active: false },
                      { icon: CreditCard, label: 'Rent & Bills', active: false },
                      { icon: Wrench, label: 'Maintenance', active: false },
                    ].map((nav) => (
                      <div
                        key={nav.label}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl font-medium ${
                          nav.active ? 'bg-[#16845B] text-white' : 'text-emerald-100/80'
                        }`}
                      >
                        <nav.icon className="w-3.5 h-3.5" />
                        <span>{nav.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="col-span-12 sm:col-span-9 p-6 space-y-5 bg-white">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-base text-[#17211D]">Portfolio Overview</h3>
                      <p className="text-xs text-[#65716B]">Okafor Crest Properties Ltd</p>
                    </div>
                    <span className="text-xs px-3 py-1 rounded-full bg-[#E9F6EE] text-[#16845B] font-semibold">
                      Landlord AI Ready
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                    <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3">
                      <div className="text-xl font-extrabold text-[#17211D]">24</div>
                      <div className="text-xs text-[#65716B]">Properties</div>
                    </div>
                    <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3">
                      <div className="text-xl font-extrabold text-[#17211D]">86</div>
                      <div className="text-xs text-[#65716B]">Tenancies</div>
                    </div>
                    <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3">
                      <div className="text-xl font-extrabold text-[#16845B]">₦12.8m</div>
                      <div className="text-xs text-[#65716B]">Collected</div>
                    </div>
                    <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3">
                      <div className="text-xl font-extrabold text-[#D9A441]">₦2.4m</div>
                      <div className="text-xs text-[#65716B]">Outstanding</div>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#F6F7F3] p-4 border border-[#E2E7E4]">
                    <div className="text-xs font-semibold text-[#17211D] mb-3">
                      Rent &amp; Utility Collections (Last 6 Months)
                    </div>
                    <div className="flex items-end gap-3 h-24 pt-2">
                      {[48, 62, 58, 78, 86, 95].map((h, i) => (
                        <div
                          key={i}
                          style={{ height: `${h}%` }}
                          className="flex-1 rounded-t-md bg-[#16845B]"
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <span className="text-xs font-bold uppercase tracking-wider text-[#16845B]">
              For Landlords &amp; Property Managers
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#17211D] leading-tight">
              Structured Control Across Every Building, Apartment and Lease
            </h2>
            <p className="text-base text-[#4A5550] leading-relaxed">
              Manage apartments, rent, recurring utility bills, uploaded lease agreements and
              repairs in one place — backed by your built-in <strong>Landlord AI Assistant</strong>.
            </p>

            <ul className="space-y-3 text-[15px] text-[#17211D]">
              {[
                'Track properties, apartments, vacant dates & recurring bills',
                'Create tenancies directly and upload signed agreements',
                'Ask Landlord AI plain-English questions across your data',
              ].map((point) => (
                <li key={point} className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-[#16845B] shrink-0 mt-0.5" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <Link
                to={managePropertiesHref}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold transition-colors"
              >
                Manage Properties <ArrowRight className="w-4 h-4" />
              </Link>
              {!isLiveMode && (
                <Link
                  to="/login?demo=landlord"
                  className="text-sm font-semibold text-[#123D32] hover:text-[#16845B] hover:underline"
                >
                  Live Landlord Demo →
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 7. EXISTING TENANT EXPERIENCE SECTION */}
      <section id="for-tenants" className="bg-[#F6F7F3] py-24 border-y border-[#E2E7E4]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-12 gap-14 items-center">
          <div className="lg:col-span-6 space-y-6">
            <span className="inline-flex items-center px-3.5 py-1 rounded-full bg-[#D9F2E4] text-[#123D32] text-xs font-bold">
              For Existing Tenants · Always Free
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#17211D] leading-tight">
              A Clear, Respectful Tenancy Experience at Zero Cost
            </h2>
            <p className="text-base text-[#4A5550] leading-relaxed">
              Accept your landlord&apos;s email invitation code to review and download your lease
              agreement, view contracted rent terms, and track photo-backed repair requests for free.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <Link
                to={isLiveMode ? '/login' : '/login?demo=tenant'}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#123D32] hover:bg-[#16845B] text-white text-sm font-semibold transition-colors"
              >
                Access Tenant Portal <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/accept-invitation"
                className="text-sm font-semibold text-[#16845B] hover:underline"
              >
                Enter Invitation Code →
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="bg-white rounded-3xl border border-[#E2E7E4] p-8 space-y-5">
              <div className="flex items-center justify-between pb-4 border-b border-[#E2E7E4]">
                <div>
                  <div className="text-xs font-semibold text-[#65716B]">Existing Tenant Portal</div>
                  <h3 className="text-lg font-bold text-[#17211D]">
                    Emerald Court Residences — Flat 1A
                  </h3>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#E9F6EE] text-[#16845B] text-xs font-bold">
                  Active Tenancy
                </span>
              </div>

              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between rounded-2xl bg-[#F6F7F3] px-4 py-3.5 border border-[#E2E7E4]">
                  <span className="inline-flex items-center gap-2.5 font-semibold text-[#17211D]">
                    <Receipt className="w-4 h-4 text-[#16845B]" /> Annual Rent &amp; Official Receipt
                  </span>
                  <span className="text-xs font-bold text-[#16845B]">₦3,100,000 · Paid</span>
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-[#F6F7F3] px-4 py-3.5 border border-[#E2E7E4]">
                  <span className="inline-flex items-center gap-2.5 font-semibold text-[#17211D]">
                    <FileText className="w-4 h-4 text-[#16845B]" /> Signed Lease Agreement
                  </span>
                  <span className="text-xs font-bold text-[#123D32]">Downloadable</span>
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-[#F6F7F3] px-4 py-3.5 border border-[#E2E7E4]">
                  <span className="inline-flex items-center gap-2.5 font-semibold text-[#17211D]">
                    <Wrench className="w-4 h-4 text-[#16845B]" /> Plumbing Request (With Photos)
                  </span>
                  <span className="text-xs font-bold text-[#16845B]">Assigned</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 8. CONCISE 3-STEP HOW IT WORKS */}
      <section className="bg-white py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="max-w-xl mx-auto text-center space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#16845B]">
              How It Works
            </span>
            <h2 className="text-3xl font-bold tracking-tight text-[#17211D]">
              Up and Running in Three Steps
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            {[
              {
                step: '01',
                title: 'Verify & Create Your Account',
                text: 'Choose your role as a landlord, prospective tenant or existing tenant and verify via email OTP.',
              },
              {
                step: '02',
                title: 'Set Up Portfolio or Search With AI',
                text: 'Add properties and tenancies, accept a landlord invite, or run AI-guided rental discovery.',
              },
              {
                step: '03',
                title: 'Manage Payments, Leases & Decisions',
                text: 'Track rent, agreements, receipts and repairs — or benchmark asking prices with confidence.',
              },
            ].map((item) => (
              <div key={item.step} className="space-y-3">
                <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[#E9F6EE] text-[#16845B] text-sm font-extrabold">
                  {item.step}
                </span>
                <h3 className="text-lg font-bold text-[#17211D]">{item.title}</h3>
                <p className="text-sm text-[#65716B] leading-relaxed">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 9. SUBSCRIPTIONS & TENANT AI CREDITS PRICING */}
      <section id="pricing" className="bg-[#F6F7F3] py-24 border-t border-[#E2E7E4]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="max-w-2xl mx-auto text-center space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-[#16845B]">
              Subscriptions &amp; AI Credits
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#17211D]">
              Clear Pricing With Zero Rent Commission
            </h2>
            <p className="text-base text-[#65716B]">
              Existing tenants pay <strong>₦0</strong>. Tenants do <strong>not</strong> subscribe to
              packages — purchase pay-as-you-go <strong>AI Credits</strong> for house hunting, while
              landlords subscribe annually.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 xl:grid-cols-4 auto-rows-fr gap-6 items-stretch">
            <div className="h-full rounded-3xl bg-[#123D32] text-white p-7 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-block px-3 py-1 rounded-full bg-[#16845B] text-xs font-bold">
                    Tenants · No Subscription
                  </span>
                  <span className="text-[11px] font-bold text-[#D9F2E4]">Pay-As-You-Go</span>
                </div>
                <h3 className="text-xl font-bold">Tenant House-Hunting AI Credits</h3>
                <div className="text-3xl font-extrabold tabular-nums">
                  {formatNaira(creditConfig?.pricePerCreditNgn ?? 50)}
                  <span className="text-xs font-normal text-emerald-200 whitespace-nowrap">
                    {' '}
                    / AI Credit
                  </span>
                </div>
                <div className="rounded-2xl bg-white/10 border border-white/15 p-3 text-[11px] text-emerald-50 space-y-1 tabular-nums">
                  <div className="font-bold text-[#D9F2E4]">
                    1 Credit = 1,000 Input or 250 Output Tokens
                  </div>
                  <div className="text-emerald-100/85">
                    4:1 token weight (1 output token = 4 input tokens) · Min{' '}
                    {creditConfig?.minCreditPurchase ?? 10} credits (
                    {formatNaira(
                      (creditConfig?.minCreditPurchase ?? 10) *
                        (creditConfig?.pricePerCreditNgn ?? 50)
                    )}
                    )
                  </div>
                </div>
                <ul className="space-y-2 text-xs text-emerald-50 pt-1">
                  <li>✓ No monthly or annual Tenant package subscription</li>
                  <li>✓ Powers AI House-Hunting Assistant, live portal search &amp; comparisons</li>
                  <li>✓ Full transparency: view per-request AI credit usage &amp; live balance</li>
                </ul>
              </div>
              <Link
                to={user ? '/tenant?tab=credits' : '/register?role=ProspectiveTenant'}
                className="mt-8 w-full py-3 rounded-xl bg-[#16845B] hover:bg-[#199969] text-center text-sm font-semibold transition-colors"
              >
                Buy AI Credits &amp; Search Homes
              </Link>
            </div>

            {plans
              .filter((p) => p.audience !== 'Tenant')
              .map((p, idx) => {
                const shade = PLAN_SHADES[idx % PLAN_SHADES.length];
                return (
                <div
                  key={p.id}
                  className={`h-full rounded-3xl border p-7 flex flex-col justify-between ${shade.card}`}
                >
                  <div className="space-y-4">
                    <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold ${shade.badge}`}>
                      {p.isFreemium ? 'Landlords · Freemium' : 'Landlords · Annual'}
                    </span>
                    <h3 className="text-xl font-bold text-[#17211D]">{p.name}</h3>
                    <div className="text-3xl font-extrabold text-[#17211D] tabular-nums">
                      {p.isFreemium || p.annualPrice === 0 ? (
                        <>
                          Free{' '}
                          <span className={`text-xs font-normal whitespace-nowrap ${shade.accent}`}>
                            ₦0
                          </span>
                        </>
                      ) : (
                        <>
                          {formatNaira(p.annualPrice)}
                          <span className="text-xs font-normal text-[#65716B] whitespace-nowrap">
                            {' '}
                            / year
                          </span>
                        </>
                      )}
                    </div>
                    <ul className="space-y-2 text-xs text-[#4A5550] pt-1">
                      <li>• Up to {p.maxProperties} Properties &amp; {p.maxUnits} Units</li>
                      <li>
                        • {p.maxStaffAccounts} Staff Accounts · {p.monthlyAiRequestsAllowance} AI/mo
                      </li>
                      <li>• Free Freemium Portal for Existing Tenants</li>
                    </ul>
                  </div>
                  <Link
                    to="/register?role=OrganisationOwner"
                    className={`mt-8 w-full py-3 rounded-xl border text-center text-sm font-semibold transition-colors ${shade.button}`}
                  >
                    {p.isFreemium ? 'Start Free' : `Choose ${p.name}`}
                  </Link>
                </div>
                );
              })}
          </div>
        </div>
      </section>

      {/* 10. FREQUENTLY ASKED QUESTIONS */}
      <section id="faq" className="bg-white py-24 border-t border-[#E2E7E4]">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <h2 className="text-3xl font-bold tracking-tight text-[#17211D] text-center">
            Frequently Asked Questions
          </h2>

          <div className="divide-y divide-[#E2E7E4] border-y border-[#E2E7E4]">
            {FAQ_ITEMS.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={faq.question} className="py-5">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <span className="text-base font-semibold text-[#17211D]">{faq.question}</span>
                    <ChevronDown
                      className={`w-5 h-5 text-[#65716B] shrink-0 transition-transform ${
                        isOpen ? 'rotate-180 text-[#16845B]' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="mt-3 text-sm text-[#4A5550] leading-relaxed pr-6">{faq.answer}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 11. FINAL CONVERSION CTA & MOBILE APP DOWNLOAD */}
      <section id="mobile-app" className="ogl-hero-gradient text-white py-20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
            Ready for Smarter Property &amp; Rental Decisions?
          </h2>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
            <Link
              to={managePropertiesHref}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl bg-[#16845B] hover:bg-[#199969] text-white font-semibold text-base transition-colors"
            >
              Manage Properties <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to={user ? '/tenant?tab=house-hunting' : '/register?role=ProspectiveTenant'}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl bg-white/10 hover:bg-white/18 border border-white/30 text-white font-semibold text-base transition-colors"
            >
              Find a Home
            </Link>
          </div>
          <div className="pt-5 border-t border-white/15 flex flex-col items-center gap-3">
            <p className="text-xs sm:text-sm font-semibold text-emerald-100/90">
              Install OgaLandLord on Android or iPhone — manage properties, tenancies &amp; chats anywhere:
            </p>
            <MobileAppStoreBadges
              googlePlayUrl={googlePlayStoreUrl}
              appleAppStoreUrl={appleAppStoreUrl}
              variant="dark"
              size="md"
              className="justify-center"
            />
          </div>
        </div>
      </section>

      {/* 12. FOOTER */}
      <PublicFooter />
    </div>
  );
};
