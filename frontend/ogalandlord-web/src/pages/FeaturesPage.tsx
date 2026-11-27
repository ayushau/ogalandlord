import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Sparkles,
  Bot,
  Compass,
  Building2,
  FileText,
  CreditCard,
  Wrench,
  Users,
  CheckCircle2,
  ArrowRight,
  Scale,
  ShieldCheck,
  Cpu,
} from 'lucide-react';
import { PublicNavbar } from '../components/PublicNavbar';
import { PublicHeroBanner, PublicFooter } from '../components/PublicPageShell';
import { useRuntimeMode } from '../hooks/useRuntimeMode';

export interface PlatformModuleSpec {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  isAiFlagship?: boolean;
  audience: string;
  ctaLabel: string;
  ctaTo: string;
  icon: React.ComponentType<{ className?: string }>;
  features: string[];
}

export const PLATFORM_MODULES: PlatformModuleSpec[] = [
  {
    id: 'landlord-ai-assistant',
    title: 'Landlord AI Assistant',
    subtitle:
      'Conversational portfolio intelligence grounded in your real properties, apartments, tenancies, rent balances, and maintenance tickets.',
    badge: 'AI Flagship · For Landlords & Managers',
    isAiFlagship: true,
    audience: 'Landlords & Property Managers',
    ctaLabel: 'Try Landlord AI Assistant',
    ctaTo: '/login?demo=landlord',
    icon: Bot,
    features: [
      'Ask plain-English questions about your entire property portfolio anytime',
      'Instant lookup of properties, locations, apartment counts, and occupancy rates',
      'Live apartment status checks: vacant units, vacant dates, standard rent, legal/caution charges, and recurring utility bills',
      'Ongoing vs. expired tenancy summaries and upcoming lease renewal alerts',
      'Real-time rent collection totals, partial payments, and overdue tenant arrears breakdown',
      'AI maintenance triage that automatically escalates safety-critical hazards (electrical, flooding, gas, structural)',
    ],
  },
  {
    id: 'ai-house-hunting',
    title: 'AI House Hunting & Rental Price Intelligence',
    subtitle:
      'Natural-language home discovery, 38+ Nigerian property metadata filters, and comparable rent fairness ratings.',
    badge: 'AI Flagship · For Prospective & Registered Tenants',
    isAiFlagship: true,
    audience: 'Prospective & Registered Tenants',
    ctaLabel: 'Explore AI House Hunting',
    ctaTo: '/house-hunting',
    icon: Compass,
    features: [
      'Natural-language AI search parser — describe your ideal home in plain English',
      'Deterministic AI rent classification: Low, Moderate, High, Very High, or honest Insufficient Market Data',
      'Outlier-trimmed neighbourhood medians separating Verified Completed Tenancy Rents from Advertised Asking Rents',
      '38+ Nigerian rental metadata filters: Subtypes (Mini Flat, Self-Contain, Terraced Duplex, Penthouse, Office), Bedrooms, Bathrooms, Toilets, Parking, and Boys Quarters (BQ)',
      '20 infrastructure & facility filters: Serviced, Furnished, Newly Built, 24hr Power, Solar/Inverter, Prepaid Meter, Treated Water, Pool, Gym, Elevator, and Video Tour',
      'Full move-in cost transparency (Annual Rent + Service Charge + Caution + Legal + Agency) and AI side-by-side property comparison',
      'Pay-as-you-go AI Credits (1 Credit = 1,000 input / 250 output tokens at a 4:1 ratio — zero Tenant subscription packages)',
    ],
  },
  {
    id: 'property-apartment-management',
    title: 'Property & Apartment Management',
    subtitle:
      'Structured control over residential estates, blocks of flats, duplexes, and commercial units across all 36 States & FCT.',
    badge: 'Core Module · Portfolio Operations',
    audience: 'Landlords & Property Managers',
    ctaLabel: 'Manage Properties',
    ctaTo: '/register?role=OrganisationOwner',
    icon: Building2,
    features: [
      'Property directory showing total apartment counts, quick property editing, and one-click apartment management',
      'Add, edit, delete, enable, or disable individual apartments and commercial units',
      'Mark apartments as Vacant with exact Vacant Date tracking',
      'Configure standard rent alongside itemised other charges (Legal, Caution/Damages Deposit, Agency, Custom Charges)',
      'Set recurring apartment utility bills and billing cycles (Water, 24hr Security, Waste/LAWMA, Power — Monthly, Quarterly, Biannual, Annual)',
      'Cloud document and property image management with automatic organisation folder provisioning',
    ],
  },
  {
    id: 'tenancies-agreements',
    title: 'Tenancy Lifecycle & Lease Agreements',
    subtitle:
      'Every tenant and repair request is cleanly tied to a structured tenancy — from move-in through renewal or expiry.',
    badge: 'Core Module · Tenancies & Legal',
    audience: 'Landlords, Managers & Tenants',
    ctaLabel: 'Manage Tenancies',
    ctaTo: '/login?demo=landlord',
    icon: FileText,
    features: [
      'One-click "Rent Out Apartment" workflow that creates an active tenancy and initial rent obligation immediately',
      'Dedicated views for Ongoing Tenancies and Expired / Past Tenancies with full term history',
      'Overlap prevention ensuring an occupied apartment cannot be double-assigned',
      'Upload custom signed PDF or Word tenancy agreements directly against each tenancy in cloud storage',
      'State-aligned residential agreement templates plus digital tenant review and acknowledgement',
      'Plain-language AI Agreement Helper to explain lease clauses clearly to tenants (informational, non-legal)',
    ],
  },
  {
    id: 'finance-bills-receipts',
    title: 'Subscription Billing & Transparent Lease Terms',
    subtitle:
      'Transparent subscription-only portal billing while keeping rent, service charges, and caution deposits settled directly between landlord and tenant.',
    badge: 'Core Module · Subscriptions & Lease Terms',
    audience: 'Landlords & Prospective Tenants',
    ctaLabel: 'View Subscription Plans',
    ctaTo: '/login?demo=landlord',
    icon: CreditCard,
    features: [
      'Portal payments strictly limited to Landlord Annual Subscriptions and Tenant Pay-As-You-Go AI Credits',
      'Zero rent, service charge, or utility fee processing on the portal — settled directly off-platform before tenancy creation',
      'Clear pre-tenancy landlord confirmation ensuring rent and charges are paid prior to creating a tenancy',
      'Apartment cloning inside properties to rapidly configure multi-unit blocks without repetitive data entry',
      'Transparent display of contracted rent, service charge, caution deposit, and recurring utility schedules',
      'Zero rent commission across all properties and tenancies',
    ],
  },
  {
    id: 'tenant-portal-maintenance',
    title: 'Existing Tenant Portal, Maintenance & Governance',
    subtitle:
      'An always-free workspace for existing tenants paired with photo-backed repair tracking and readable activity logs.',
    badge: 'Core Module · Tenant Experience & Operations',
    audience: 'Existing Tenants & Estate Teams',
    ctaLabel: 'Open Free Tenant Portal',
    ctaTo: '/login?demo=tenant',
    icon: Wrench,
    features: [
      'Always-free Existing Tenant Portal with explicit invitation-code consent onboarding',
      'Tenancy-linked maintenance requests with multi-photo evidence uploads by tenants',
      'Artisan/contractor assignment, repair progress updates, cost tracking, and tenant resolution confirmation',
      'Targeted property or unit announcements and direct landlord–tenant messaging',
      'Multi-staff organisation roles (Owner, Administrator, Property Manager, Finance Officer, Maintenance Officer)',
      'Plain, human-readable Activity & Audit Trail with zero technical or coding jargon',
    ],
  },
];

export const FeaturesPage: React.FC = () => {
  const [filter, setFilter] = useState<'all' | 'ai' | 'landlord' | 'tenant'>('all');
  const { isLiveMode } = useRuntimeMode();

  const visibleModules = PLATFORM_MODULES.map((m) => ({
    ...m,
    ctaTo: isLiveMode ? m.ctaTo.replace(/\?demo=[a-z]+/i, '') : m.ctaTo,
  })).filter((m) => {
    if (filter === 'ai') return Boolean(m.isAiFlagship);
    if (filter === 'landlord')
      return (
        m.id === 'landlord-ai-assistant' ||
        m.id === 'property-apartment-management' ||
        m.id === 'tenancies-agreements' ||
        m.id === 'finance-bills-receipts'
      );
    if (filter === 'tenant')
      return (
        m.id === 'ai-house-hunting' ||
        m.id === 'tenant-portal-maintenance' ||
        m.id === 'tenancies-agreements'
      );
    return true;
  });

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F3] text-[#17211D]">
      <PublicNavbar />

      <PublicHeroBanner
        badgeLabel="Complete Module-by-Module Capability Directory"
        title={
          <>
            Every OgaLandLord Feature — Powered by{' '}
            <span className="text-[#D9F2E4]">Practical Real-Estate AI</span>
          </>
        }
        subtitle="Explore every module across Landlord AI Assistant, AI House Hunting & Rental Price Intelligence, Property & Apartment Management, Tenancies & Agreements, Finance, and the Free Tenant Portal."
      >
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {[
            { key: 'all', label: 'All 6 Platform Modules' },
            { key: 'ai', label: '✦ AI-Powered Modules (2)' },
            { key: 'landlord', label: 'For Landlords & Managers' },
            { key: 'tenant', label: 'For Prospective & Existing Tenants' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key as any)}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition-colors ${
                filter === tab.key
                  ? 'bg-[#16845B] text-white shadow-sm'
                  : 'bg-white/12 hover:bg-white/20 text-white border border-white/20'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </PublicHeroBanner>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-14">
        {/* Pronounced AI Intelligence Highlight Strip */}
        <section className="rounded-3xl bg-[#123D32] text-white p-7 sm:p-9 grid lg:grid-cols-12 gap-8 items-center shadow-lg">
          <div className="lg:col-span-7 space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#16845B] text-xs font-bold text-white">
              <Sparkles className="w-3.5 h-3.5 text-[#D9F2E4]" /> Built-In AI Intelligence Layer
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight">
              AI That Works on Real Portfolio Data &amp; Verified Market Evidence
            </h2>
            <p className="text-sm sm:text-base text-emerald-50/90 leading-relaxed">
              Unlike generic chat widgets, OgaLandLord embeds purpose-built AI directly into both
              sides of the rental market: a <strong>Landlord AI Assistant</strong> with live
              read-access to your properties, apartments, tenancies, arrears, and repairs, and{' '}
              <strong>AI House Hunting &amp; Rental Price Intelligence</strong> that benchmarks
              asking rents against verified neighbourhood comparables.
            </p>
          </div>

          <div className="lg:col-span-5 grid sm:grid-cols-2 gap-3.5">
            <div className="rounded-2xl bg-white/10 border border-white/15 p-4 space-y-2">
              <Cpu className="w-5 h-5 text-[#D9F2E4]" />
              <div className="text-sm font-bold">Landlord AI Copilot</div>
              <p className="text-xs text-emerald-100/85 leading-relaxed">
                Instant answers on vacancies, expiring leases, unpaid rent, and urgent repairs.
              </p>
            </div>
            <div className="rounded-2xl bg-white/10 border border-white/15 p-4 space-y-2">
              <Scale className="w-5 h-5 text-[#D9F2E4]" />
              <div className="text-sm font-bold">AI Price Benchmarks</div>
              <p className="text-xs text-emerald-100/85 leading-relaxed">
                Low, Moderate, High, or Insufficient Data — separating verified vs. advertised rents.
              </p>
            </div>
            <div className="rounded-2xl bg-white/10 border border-white/15 p-4 space-y-2">
              <Users className="w-5 h-5 text-[#D9F2E4]" />
              <div className="text-sm font-bold">AI Lease Explainer</div>
              <p className="text-xs text-emerald-100/85 leading-relaxed">
                Plain-English summaries of tenancy clauses and repair safety prioritisation.
              </p>
            </div>
            <div className="rounded-2xl bg-white/10 border border-white/15 p-4 space-y-2">
              <ShieldCheck className="w-5 h-5 text-[#D9F2E4]" />
              <div className="text-sm font-bold">Strict Data Isolation</div>
              <p className="text-xs text-emerald-100/85 leading-relaxed">
                Every Landlord AI query is strictly scoped to your authorised organisation only.
              </p>
            </div>
          </div>
        </section>

        {/* Detailed Module-by-Module Breakdown */}
        <section className="grid lg:grid-cols-2 gap-8">
          {visibleModules.map((mod) => (
            <div
              key={mod.id}
              id={mod.id}
              className={`rounded-3xl p-8 flex flex-col justify-between space-y-6 border transition-shadow hover:shadow-md ${
                mod.isAiFlagship
                  ? 'bg-gradient-to-br from-[#123D32] to-[#0D3128] text-white border-[#16845B]/50 shadow-md'
                  : 'bg-white text-[#17211D] border-[#E2E7E4]'
              }`}
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                      mod.isAiFlagship
                        ? 'bg-[#16845B] text-[#D9F2E4]'
                        : 'bg-[#E9F6EE] text-[#123D32]'
                    }`}
                  >
                    {mod.isAiFlagship && <Sparkles className="w-3.5 h-3.5" />}
                    {mod.badge}
                  </span>
                  <span
                    className={`text-xs font-medium ${
                      mod.isAiFlagship ? 'text-emerald-200' : 'text-[#65716B]'
                    }`}
                  >
                    {mod.features.length} Capabilities
                  </span>
                </div>

                <div className="flex items-start gap-4">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                      mod.isAiFlagship
                        ? 'bg-white/12 text-[#D9F2E4] border border-white/15'
                        : 'bg-[#F6F7F3] text-[#16845B] border border-[#E2E7E4]'
                    }`}
                  >
                    <mod.icon className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-xl sm:text-2xl font-extrabold">{mod.title}</h3>
                    <p
                      className={`text-sm mt-1 leading-relaxed ${
                        mod.isAiFlagship ? 'text-emerald-50/90' : 'text-[#65716B]'
                      }`}
                    >
                      {mod.subtitle}
                    </p>
                  </div>
                </div>

                <ul className="space-y-2.5 pt-2">
                  {mod.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5 text-sm leading-relaxed">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 mt-1 ${
                          mod.isAiFlagship ? 'text-[#6EE7B7]' : 'text-[#16845B]'
                        }`}
                      />
                      <span className={mod.isAiFlagship ? 'text-emerald-50' : 'text-[#4A5550]'}>
                        {feat}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-4 border-t border-current/10 flex items-center justify-between gap-4">
                <span
                  className={`text-xs font-medium ${
                    mod.isAiFlagship ? 'text-emerald-200' : 'text-[#65716B]'
                  }`}
                >
                  Audience: {mod.audience}
                </span>
                <Link
                  to={mod.ctaTo}
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
                    mod.isAiFlagship
                      ? 'bg-[#16845B] hover:bg-[#199969] text-white'
                      : 'bg-[#123D32] hover:bg-[#16845B] text-white'
                  }`}
                >
                  {mod.ctaLabel} <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          ))}
        </section>
      </main>

      <PublicFooter />
    </div>
  );
};
