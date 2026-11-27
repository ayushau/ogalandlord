import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LogOut,
  LayoutDashboard,
  Menu,
  X,
  Compass,
  Users,
  ChevronDown,
  Bot,
  Building2,
  FileText,
  CreditCard,
  Wrench,
  Sparkles,
  ArrowRight,
  UserCircle2,
} from 'lucide-react';
import { BrandLogo } from '@shared-ui/BrandLogo';
import { useAuth } from '../context/AuthContext';
import { useRuntimeMode } from '../hooks/useRuntimeMode';

const FEATURE_MENU_MODULES = [
  {
    id: 'landlord-ai-assistant',
    title: 'Landlord AI Assistant',
    isAi: true,
    icon: Bot,
    href: '/features#landlord-ai-assistant',
    items: [
      'Plain-English Q&A across your properties & units',
      'Live vacancy, ongoing/expired lease & arrears lookup',
      'Automatic AI safety triage on repair requests',
    ],
  },
  {
    id: 'ai-house-hunting',
    title: 'AI House Hunting & Rent Intelligence',
    isAi: true,
    icon: Compass,
    href: '/features#ai-house-hunting',
    items: [
      'Natural-language AI search & 38+ metadata filters',
      'Low / Moderate / High / Insufficient Data verdicts',
      'Verified tenancies vs. advertised rent benchmarks',
    ],
  },
  {
    id: 'property-apartment-management',
    title: 'Property & Apartment Management',
    isAi: false,
    icon: Building2,
    href: '/features#property-apartment-management',
    items: [
      'Buildings, apartments, enable/disable & vacant dates',
      'Rent + legal, caution & custom unit charges',
      'Recurring water, security & waste bill cycles',
    ],
  },
  {
    id: 'tenancies-agreements',
    title: 'Tenancies & Lease Agreements',
    isAi: false,
    icon: FileText,
    href: '/features#tenancies-agreements',
    items: [
      'Direct apartment rent-out & invitation onboarding',
      'Ongoing & expired tenancy tracking + renewals',
      'Upload signed PDF/Word agreements + AI clause guide',
    ],
  },
  {
    id: 'finance-bills-receipts',
    title: 'Finance, Bills & Instant Receipts',
    isAi: false,
    icon: CreditCard,
    href: '/features#finance-bills-receipts',
    items: [
      'Online gateway & manual bank transfer collections',
      'Partial payments, balances & auditable reversals',
      'Official numbered receipts & expense tracking',
    ],
  },
  {
    id: 'tenant-portal-maintenance',
    title: 'Free Tenant Portal & Maintenance',
    isAi: false,
    icon: Wrench,
    href: '/features#tenant-portal-maintenance',
    items: [
      'Free tenant access to leases, bills & receipts',
      'Photo-backed repair tickets & completion sign-off',
      'Targeted notices, staff roles & readable audit trail',
    ],
  },
];

export const PublicNavbar: React.FC = () => {
  const { user, logout } = useAuth();
  const { isLiveMode } = useRuntimeMode();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [featuresOpen, setFeaturesOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileFeaturesExpanded, setMobileFeaturesExpanded] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const isLandlordOrStaff = Boolean(user && user.organisations.length > 0);
  const hasTenancyAccess = Boolean(
    user && (user.hasActiveTenancy || user.globalRoles?.includes('Tenant' as any))
  );

  useEffect(() => {
    setFeaturesOpen(false);
    setProfileOpen(false);
    setMobileOpen(false);
  }, [location.pathname, location.hash]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setFeaturesOpen(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFeaturesOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const secondaryNavLinks = [
    { label: 'For Landlords', href: '/#for-landlords' },
    { label: 'For Tenants', href: '/#for-tenants' },
    { label: 'House Hunting', href: '/#house-hunting' },
    { label: 'Pricing', href: '/#pricing' },
  ];

  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-[#E2E7E4]">
      {/* Concise, High-Readability Single-Line Brand Value Proposition */}
      <div className="bg-[#123D32] text-white border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-4 text-xs sm:text-[13px]">
          <p className="font-medium text-emerald-50 truncate">
            AI-powered property management, Landlord AI Assistant, and smart house hunting across Nigeria.
          </p>
          {!user && (
            <Link
              to={isLiveMode ? '/login' : '/login?demo=tenant'}
              className="hidden md:inline-flex items-center shrink-0 font-semibold text-[#D9F2E4] hover:text-white transition-colors"
            >
              Existing Tenant Portal →
            </Link>
          )}
        </div>
      </div>

      {/* Main Clean & Balanced Navigation Bar */}
      <div
        ref={dropdownRef}
        className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-[74px] flex items-center justify-between gap-4"
      >
        <Link to="/" className="flex items-center shrink-0">
          <BrandLogo variant="horizontal" theme="light" size="md" />
        </Link>

        {/* Desktop Navigation with Module-by-Module Features Mega-Menu */}
        <nav className="hidden xl:flex items-center gap-8 text-[15px] font-medium text-[#17211D] whitespace-nowrap">
          <div
            onMouseEnter={() => setFeaturesOpen(true)}
            className="relative py-2"
          >
            <button
              type="button"
              onClick={() => setFeaturesOpen((prev) => !prev)}
              aria-expanded={featuresOpen}
              className="inline-flex items-center gap-1.5 hover:text-[#16845B] transition-colors cursor-pointer font-semibold"
            >
              <span>Features</span>
              <span className="px-1.5 py-0.5 rounded-md bg-[#E9F6EE] text-[#16845B] text-[10px] font-extrabold tracking-wide">
                AI
              </span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  featuresOpen ? 'rotate-180 text-[#16845B]' : 'text-[#65716B]'
                }`}
              />
            </button>
          </div>

          {secondaryNavLinks.map((item) => (
            <a
              key={item.label}
              href={item.href}
              onMouseEnter={() => setFeaturesOpen(false)}
              className="hover:text-[#16845B] transition-colors"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Right Actions + Tablet/Mobile Menu Button */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden sm:flex items-center gap-3">
            {user ? (
              <>
                {isLandlordOrStaff && (
                  <Link
                    to="/landlord"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#E2E7E4] text-sm font-semibold text-[#123D32] hover:bg-[#F6F7F3] transition-colors whitespace-nowrap"
                  >
                    <LayoutDashboard className="w-4 h-4" /> Landlord Portal
                  </Link>
                )}
                {hasTenancyAccess && (
                  <Link
                    to="/tenant"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#E2E7E4] text-sm font-semibold text-[#16845B] hover:bg-[#E9F6EE] transition-colors whitespace-nowrap"
                  >
                    <Users className="w-4 h-4" /> Tenant Portal
                  </Link>
                )}
                <Link
                  to="/house-hunting"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <Compass className="w-4 h-4" /> House Hunting
                </Link>

                {/* Top-Right User Profile Menu with Sign Out */}
                <div ref={profileMenuRef} className="relative">
                  <button
                    type="button"
                    aria-label="User profile menu"
                    aria-expanded={profileOpen}
                    onClick={() => setProfileOpen((prev) => !prev)}
                    className="inline-flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl bg-[#F6F7F3] hover:bg-[#E9F6EE] border border-[#D8DFDC] hover:border-[#16845B] text-xs font-bold text-[#17211D] cursor-pointer transition-colors"
                  >
                    <span className="w-7 h-7 rounded-full bg-[#123D32] text-[#6EE7B7] flex items-center justify-center shrink-0">
                      <UserCircle2 className="w-4 h-4" />
                    </span>
                    <span className="max-w-28 truncate">
                      {user.firstName || 'Account'}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[#65716B] transition-transform ${
                        profileOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {profileOpen && (
                    <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-white border border-[#E2E7E4] shadow-xl py-2 z-50 text-xs">
                      <div className="px-4 py-2.5 border-b border-[#F0F3F1]">
                        <div className="font-extrabold text-[#17211D] truncate">
                          {user.firstName} {user.lastName}
                        </div>
                        <div className="text-[11px] text-[#65716B] truncate">{user.email}</div>
                        <span className="mt-1.5 inline-block px-2 py-0.5 rounded-md bg-[#E9F6EE] text-[#123D32] text-[10px] font-extrabold uppercase tracking-wider">
                          {isLandlordOrStaff ? 'Landlord / Manager' : 'Tenant Account'}
                        </span>
                      </div>

                      <div className="py-1">
                        {isLandlordOrStaff && (
                          <Link
                            to="/landlord"
                            onClick={() => setProfileOpen(false)}
                            className="flex items-center gap-2.5 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3]"
                          >
                            <LayoutDashboard className="w-3.5 h-3.5 text-[#123D32]" />
                            <span>Landlord Portal</span>
                          </Link>
                        )}
                        {hasTenancyAccess && (
                          <Link
                            to="/tenant"
                            onClick={() => setProfileOpen(false)}
                            className="flex items-center gap-2.5 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3]"
                          >
                            <Users className="w-3.5 h-3.5 text-[#16845B]" />
                            <span>Tenant Portal</span>
                          </Link>
                        )}
                        <Link
                          to="/house-hunting"
                          onClick={() => setProfileOpen(false)}
                          className="flex items-center gap-2.5 px-4 py-2 font-semibold text-[#17211D] hover:bg-[#F6F7F3]"
                        >
                          <Compass className="w-3.5 h-3.5 text-[#16845B]" />
                          <span>AI House Hunting</span>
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
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-5 py-2.5 rounded-xl border border-[#D8DFDC] bg-white text-[#17211D] text-sm font-semibold hover:bg-[#F6F7F3] transition-colors whitespace-nowrap"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  className="px-5 py-2.5 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>

          {/* Mobile / Tablet Menu Button */}
          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="xl:hidden p-2.5 rounded-xl border border-[#E2E7E4] text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {/* Desktop Module-by-Module Features Mega-Menu */}
        {featuresOpen && (
          <div
            onMouseLeave={() => setFeaturesOpen(false)}
            className="hidden xl:block absolute left-4 right-4 top-[72px] rounded-3xl bg-white border border-[#E2E7E4] shadow-2xl p-6 space-y-5 z-50"
          >
            {/* Top Pronounced AI Header Strip inside Mega-Menu */}
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#E2E7E4]">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#123D32] text-[#D9F2E4] text-xs font-bold">
                  <Sparkles className="w-3.5 h-3.5" /> Powered by OgaLandLord AI
                </span>
                <span className="text-sm font-semibold text-[#4A5550]">
                  Complete features across all 6 platform modules — led by Landlord AI Assistant &amp; AI House Hunting
                </span>
              </div>
              <Link
                to="/features"
                onClick={() => setFeaturesOpen(false)}
                className="inline-flex items-center gap-1.5 text-sm font-bold text-[#16845B] hover:text-[#123D32] shrink-0"
              >
                View Full Features Page <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            {/* 6-Module Grid (AI Flagships Highlighted First!) */}
            <div className="grid grid-cols-3 gap-4">
              {FEATURE_MENU_MODULES.map((mod) => (
                <Link
                  key={mod.id}
                  to={mod.href}
                  onClick={() => setFeaturesOpen(false)}
                  className={`group rounded-2xl p-4 border transition-all space-y-2.5 ${
                    mod.isAi
                      ? 'bg-[#123D32] text-white border-[#16845B]/50 hover:bg-[#15483B]'
                      : 'bg-[#F6F7F3] text-[#17211D] border-[#E2E7E4] hover:bg-[#E9F6EE] hover:border-[#B7E4C7]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          mod.isAi
                            ? 'bg-[#16845B] text-[#D9F2E4]'
                            : 'bg-white text-[#16845B] border border-[#E2E7E4]'
                        }`}
                      >
                        <mod.icon className="w-4 h-4" />
                      </div>
                      <span className="font-bold text-sm leading-snug">{mod.title}</span>
                    </div>
                    {mod.isAi && (
                      <span className="px-2 py-0.5 rounded-full bg-[#16845B] text-[#D9F2E4] text-[10px] font-extrabold">
                        AI
                      </span>
                    )}
                  </div>
                  <ul
                    className={`space-y-1 text-xs leading-snug ${
                      mod.isAi ? 'text-emerald-100/90' : 'text-[#4A5550]'
                    }`}
                  >
                    {mod.items.map((line) => (
                      <li key={line}>• {line}</li>
                    ))}
                  </ul>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Responsive Tablet / Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="xl:hidden bg-white border-t border-[#E2E7E4] px-4 sm:px-6 py-5 space-y-4 shadow-lg max-h-[82vh] overflow-y-auto">
          <nav className="flex flex-col space-y-1">
            {/* Expandable Features Per Module in Mobile/Tablet Drawer */}
            <button
              type="button"
              onClick={() => setMobileFeaturesExpanded((prev) => !prev)}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[15px] font-semibold text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <span>Features (All Modules)</span>
                <span className="px-2 py-0.5 rounded-md bg-[#123D32] text-[#D9F2E4] text-[10px] font-bold">
                  AI
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  mobileFeaturesExpanded ? 'rotate-180 text-[#16845B]' : ''
                }`}
              />
            </button>

            {mobileFeaturesExpanded && (
              <div className="px-2 py-2 space-y-2.5 bg-[#F6F7F3] rounded-2xl border border-[#E2E7E4]">
                {FEATURE_MENU_MODULES.map((mod) => (
                  <Link
                    key={mod.id}
                    to={mod.href}
                    onClick={() => setMobileOpen(false)}
                    className={`block rounded-xl p-3 border ${
                      mod.isAi
                        ? 'bg-[#123D32] text-white border-[#16845B]/40'
                        : 'bg-white text-[#17211D] border-[#E2E7E4]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-bold mb-1">
                      <span>{mod.title}</span>
                      {mod.isAi && (
                        <span className="px-1.5 py-0.5 rounded bg-[#16845B] text-[#D9F2E4] text-[10px]">
                          AI
                        </span>
                      )}
                    </div>
                    <ul
                      className={`text-[11px] space-y-0.5 ${
                        mod.isAi ? 'text-emerald-100/90' : 'text-[#65716B]'
                      }`}
                    >
                      {mod.items.map((line) => (
                        <li key={line}>• {line}</li>
                      ))}
                    </ul>
                  </Link>
                ))}
                <Link
                  to="/features"
                  onClick={() => setMobileOpen(false)}
                  className="block text-center py-2 text-xs font-bold text-[#16845B] hover:underline"
                >
                  Open Complete Features Directory →
                </Link>
              </div>
            )}

            {secondaryNavLinks.map((item) => (
              <a
                key={item.label}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 rounded-xl text-[15px] font-medium text-[#17211D] hover:bg-[#F6F7F3] hover:text-[#16845B]"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="pt-3 border-t border-[#E2E7E4] flex flex-col sm:hidden gap-2.5">
            {user ? (
              <>
                {isLandlordOrStaff && (
                  <Link
                    to="/landlord"
                    onClick={() => setMobileOpen(false)}
                    className="w-full py-2.5 px-4 rounded-xl border border-[#E2E7E4] text-center text-sm font-semibold text-[#123D32]"
                  >
                    Landlord Portal
                  </Link>
                )}
                {hasTenancyAccess && (
                  <Link
                    to="/tenant"
                    onClick={() => setMobileOpen(false)}
                    className="w-full py-2.5 px-4 rounded-xl border border-[#E2E7E4] text-center text-sm font-semibold text-[#16845B]"
                  >
                    Tenant Portal
                  </Link>
                )}
                <Link
                  to="/house-hunting"
                  onClick={() => setMobileOpen(false)}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#16845B] text-white text-center text-sm font-semibold"
                >
                  House Hunting
                </Link>
                <div className="rounded-xl bg-[#F6F7F3] border border-[#E2E7E4] p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#17211D] truncate">
                      {user.firstName} {user.lastName}
                    </div>
                    <div className="text-[11px] text-[#65716B] truncate">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setMobileOpen(false);
                      await logout();
                      navigate('/');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-red-200 text-xs font-bold text-[#C94B4B] cursor-pointer shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out
                  </button>
                </div>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  onClick={() => setMobileOpen(false)}
                  className="w-full py-2.5 px-4 rounded-xl border border-[#D8DFDC] text-center text-sm font-semibold text-[#17211D]"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  onClick={() => setMobileOpen(false)}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#16845B] text-white text-center text-sm font-semibold"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
