import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ShieldCheck, Cpu, Building2 } from 'lucide-react';
import { BrandLogo } from '@shared-ui/BrandLogo';
import { MobileAppStoreBadges } from '@shared-ui/MobileAppStoreBadges';
import { useRuntimeMode } from '../hooks/useRuntimeMode';
import { PublicNavbar } from './PublicNavbar';

// Same estate photograph used by the mobile landing + portal home heroes.
export const HERO_BUILDING_IMAGE = '/images/estate-hero.jpg';

export const NigeriaPlatformBadge: React.FC<{ label?: string }> = ({
  label = "Nigeria's Smart Property Platform",
}) => (
  <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white/10 border border-white/15 backdrop-blur-xs text-xs sm:text-sm font-medium text-emerald-50">
    <span className="inline-flex items-center overflow-hidden rounded-xs w-5 h-3.5 shadow-2xs shrink-0">
      <span className="w-1/3 h-full bg-[#008751]" />
      <span className="w-1/3 h-full bg-white" />
      <span className="w-1/3 h-full bg-[#008751]" />
    </span>
    <span>{label}</span>
  </div>
);

export const PublicHeroBanner: React.FC<{
  badgeLabel?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children?: React.ReactNode;
  compact?: boolean;
}> = ({ badgeLabel, title, subtitle, children, compact = false }) => {
  return (
    <section className="relative overflow-hidden ogl-hero-gradient text-white border-b border-white/10">
      {/* Architectural spatial grid + sunlit Nigerian modern residential backdrop */}
      <div className="absolute inset-0 ogl-hero-grid pointer-events-none" />
      <div
        className="hidden md:block absolute inset-y-0 right-0 w-[58%] bg-cover bg-center pointer-events-none"
        style={{
          backgroundImage: `url('${HERO_BUILDING_IMAGE}')`,
          WebkitMaskImage:
            'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.4) 26%, rgba(0,0,0,0.88) 64%, black 100%)',
          maskImage:
            'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.4) 26%, rgba(0,0,0,0.88) 64%, black 100%)',
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-r from-[#07221A] via-[#0B3327]/84 to-[#08241C]/28 pointer-events-none" />
      <div className="hidden sm:block absolute -top-20 left-[18%] w-60 h-[140%] -skew-x-12 bg-gradient-to-b from-white/[0.06] via-transparent to-transparent pointer-events-none" />

      <div
        className={`relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${
          compact ? 'py-8 lg:py-10' : 'py-11 lg:py-14'
        } space-y-5`}
      >
        <div className="space-y-3 max-w-3xl">
          <NigeriaPlatformBadge label={badgeLabel} />
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="text-sm sm:text-base text-emerald-50/90 leading-relaxed max-w-2xl">
              {subtitle}
            </p>
          )}
        </div>
        {children && <div className="pt-1">{children}</div>}
      </div>
    </section>
  );
};

export const PublicFooter: React.FC<{ hideAppBadges?: boolean }> = ({ hideAppBadges = false }) => {
  const { googlePlayStoreUrl, appleAppStoreUrl } = useRuntimeMode();
  return (
    <footer className="relative overflow-hidden ogl-hero-gradient text-emerald-100/85 py-12 mt-auto border-t border-white/10">
      <div className="absolute inset-0 ogl-hero-grid pointer-events-none opacity-60" />
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="grid md:grid-cols-4 gap-8">
          <div className="md:col-span-2 space-y-4">
            <BrandLogo theme="dark" size="md" />
            <p className="text-sm text-emerald-100/85 max-w-md leading-relaxed">
              One intelligent property platform for landlords, property managers, existing tenants and
              prospective tenants across Nigeria — combining property management, AI-powered house
              hunting and rental price intelligence.
            </p>
            {!hideAppBadges && (
              <div className="pt-1 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-200/90">
                  Get the Mobile App (Android &amp; iOS)
                </div>
                <MobileAppStoreBadges
                  googlePlayUrl={googlePlayStoreUrl}
                  appleAppStoreUrl={appleAppStoreUrl}
                  variant="dark"
                  size="sm"
                />
              </div>
            )}
          </div>
        <div className="space-y-2.5 text-sm">
          <div className="font-bold text-white">Platform</div>
          <div>
            <Link to="/features" className="hover:text-white transition-colors">
              All Features by Module (AI Suite)
            </Link>
          </div>
          <div>
            <Link to="/register?role=OrganisationOwner" className="hover:text-white transition-colors">
              Landlords &amp; Property Managers
            </Link>
          </div>
          <div>
            <Link to="/register?role=ProspectiveTenant" className="hover:text-white transition-colors">
              Prospective Tenants (Tenant Portal &amp; AI House Hunting)
            </Link>
          </div>
          <div>
            <Link to="/login" className="hover:text-white transition-colors">
              Existing Tenant Portal (Free)
            </Link>
          </div>
          <div>
            <Link to="/accept-invitation" className="hover:text-white transition-colors">
              Accept Tenancy Invitation
            </Link>
          </div>
        </div>
        <div className="space-y-2 text-sm">
          <div className="font-bold text-white">Governance &amp; Trust</div>
          <p className="text-xs leading-relaxed text-emerald-100/75">
            Rental benchmarks distinguish advertised asking rents from verified tenancy
            transactions. Agreement explanations are informational and not legal advice. Aligned
            with Nigeria Data Protection Act (NDPA) principles.
          </p>
        </div>
      </div>
      <div className="pt-6 border-t border-white/10 flex flex-wrap justify-between gap-4 text-xs text-emerald-200/70">
        <span>© {new Date().getFullYear()} Oga-Landlord® Nigeria. All rights reserved.</span>
        <span>Trusted Property &amp; Rental Intelligence Across All 36 States &amp; FCT.</span>
      </div>
    </div>
  </footer>
  );
};

/**
 * Full-bleed Landing Page Background Theme wrapper for public authentication & invitation pages
 * (/login, /register, /accept-invitation).
 */
export const PublicAuthLayout: React.FC<{
  heading: string;
  subheading: string;
  badgeLabel?: string;
  children: React.ReactNode;
}> = ({ heading, subheading, badgeLabel, children }) => {
  return (
    <div className="min-h-screen flex flex-col ogl-public-canvas">
      <PublicNavbar />

      <main className="relative flex-1 flex items-center overflow-hidden ogl-hero-gradient py-12 lg:py-16">
        {/* Architectural spatial grid + sunlit Nigerian residential backdrop */}
        <div className="absolute inset-0 ogl-hero-grid pointer-events-none" />
        <div
          className="hidden lg:block absolute inset-y-0 right-0 w-[60%] bg-cover bg-center pointer-events-none"
          style={{
            backgroundImage: `url('${HERO_BUILDING_IMAGE}')`,
            WebkitMaskImage:
              'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.4) 26%, rgba(0,0,0,0.88) 64%, black 100%)',
            maskImage:
              'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.4) 26%, rgba(0,0,0,0.88) 64%, black 100%)',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#07221A] via-[#0B3327]/84 to-[#08241C]/28 pointer-events-none" />
        <div className="hidden sm:block absolute -top-24 left-[16%] w-64 h-[140%] -skew-x-12 bg-gradient-to-b from-white/[0.06] via-transparent to-transparent pointer-events-none" />

        {/* Ambient decorative glow */}
        <div className="absolute -bottom-24 -left-24 w-96 h-96 rounded-full bg-[#16845B]/25 blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Column: Brand Hero Pitch matching Landing Page */}
          <div className="lg:col-span-6 text-white space-y-5">
            <NigeriaPlatformBadge label={badgeLabel} />

            <h1 className="text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-tight leading-[1.12]">
              {heading}
            </h1>

            <p className="text-sm sm:text-base text-emerald-50/90 max-w-xl leading-relaxed">
              {subheading}
            </p>

            <div className="grid sm:grid-cols-3 gap-3 pt-2">
              {[
                { icon: Cpu, title: 'AI Rent Ratings', desc: 'Fair market benchmarks' },
                { icon: Building2, title: 'Portfolio Suite', desc: 'Properties & apartments' },
                { icon: ShieldCheck, title: 'Verified Ledgers', desc: 'Receipts & agreements' },
              ].map((item, i) => (
                <div
                  key={i}
                  className="rounded-2xl bg-white/10 border border-white/15 backdrop-blur-xs p-3.5 space-y-1"
                >
                  <item.icon className="w-4 h-4 text-[#34D399]" />
                  <div className="text-xs font-bold text-white">{item.title}</div>
                  <div className="text-[11px] text-emerald-100/80">{item.desc}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-emerald-100/95 font-medium">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#34D399]" /> Free Portal for Existing Tenants
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#34D399]" /> Uniform House-Hunting Pass
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#34D399]" /> Annual Landlord SaaS
              </span>
            </div>
          </div>

          {/* Right Column: Elevated Crisp White Card */}
          <div className="lg:col-span-6 flex justify-center lg:justify-end">
            <div className="w-full max-w-md bg-white/98 backdrop-blur-md text-[#17211D] rounded-3xl border border-white/40 p-7 sm:p-8 shadow-2xl space-y-5">
              {children}
            </div>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
};
