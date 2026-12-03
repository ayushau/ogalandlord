import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import {
  MapPin,
  BedDouble,
  Bath,
  Car,
  ShieldCheck,
  AlertTriangle,
  Heart,
  Send,
  Flag,
  ArrowLeft,
  CheckCircle2,
  Lock,
  Building2,
  Sparkles,
  Video,
  Layers,
  Maximize2,
} from 'lucide-react';
import { PublicNavbar } from '../components/PublicNavbar';
import { PublicHeroBanner, PublicFooter } from '../components/PublicPageShell';
import { ImageSlideLightbox } from '@shared-ui/ImageSlideLightbox';
import { StatusBanner, formatErrorMessage } from '@shared-ui/StatusBanner';
import { useStyledPrompt } from '@shared-ui/WarningConfirmDialog';
import { ValuationBadge, ConfidenceBadge } from '@shared-ui/ValuationBadges';
import { formatCompactNaira, formatNaira } from '@shared-ui/tokens';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export const RegisteredTenantAccessGate: React.FC = () => (
  <div className="min-h-screen flex flex-col ogl-public-canvas">
    <PublicNavbar />
    <PublicHeroBanner
      compact
      badgeLabel="AI House Hunting & Rental Price Intelligence"
      title="Sign In to Access AI House Hunting"
      subtitle="Discover verified rental homes across Nigeria, filter by complete property metadata, and compare asking rents against real neighbourhood benchmarks."
    />
    <main className="flex-1 max-w-xl w-full mx-auto px-4 py-14">
      <div className="bg-white rounded-3xl border border-[#E2E7E4] p-8 text-center space-y-4 shadow-lg">
        <div className="w-12 h-12 rounded-2xl bg-[#EAF6EE] text-[#16845B] flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-extrabold text-[#17211D]">
          Sign In or Create an Account to Continue
        </h2>
        <p className="text-sm text-[#65716B] leading-relaxed">
          Prospective tenants and registered users can search verified rentals, run AI rent
          assessments, and activate a uniform fixed-fee house-hunting pass with zero rent
          commission.
        </p>
        <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
          <Link
            to="/register?role=ProspectiveTenant"
            className="px-5 py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-bold transition-colors"
          >
            Get Started — Find a Home
          </Link>
          <Link
            to="/login"
            className="px-5 py-3 rounded-xl border border-[#D8DFDC] hover:bg-[#F6F7F3] text-[#17211D] text-sm font-semibold transition-colors"
          >
            Sign In to Account
          </Link>
        </div>
      </div>
    </main>
    <PublicFooter />
  </div>
);

/**
 * `/marketplace` now routes signed-in users directly into the unified Registered-Tenant
 * House-Hunting Directory (`/house-hunting`), and shows the Registered-Tenant Gate to public visitors.
 */
export const MarketplacePage: React.FC = () => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col ogl-public-canvas">
        <PublicNavbar />
        <div className="flex-1 flex items-center justify-center text-sm text-[#65716B]">
          Checking your account access...
        </div>
      </div>
    );
  }

  if (!user) {
    return <RegisteredTenantAccessGate />;
  }

  const extraQuery = location.search ? `&${location.search.slice(1)}` : '';
  return <Navigate to={`/tenant?tab=house-hunting${extraQuery}`} replace />;
};

const humaniseEnum = (raw?: string | null) => {
  if (!raw) return '—';
  const map: Record<string, string> = {
    FlatApartment: 'Flat / Apartment',
    StudioSelfContain: 'Self Contain (Studio)',
    ServicedApartment: 'Serviced Apartment',
    SemiDetachedHouse: 'Semi-Detached Duplex',
    DetachedHouse: 'Detached House',
    Duplex: 'Duplex',
    Bungalow: 'Bungalow',
    CommercialPremises: 'Commercial Premises',
    Office: 'Commercial Office',
    Shop: 'Retail Shop',
    Warehouse: 'Warehouse',
    ResidentialRent: 'Residential Rent (To Let)',
    CommercialRent: 'Commercial Rent (To Let)',
    ShortLet: 'Short Let',
    NewlyBuilt: 'Newly Built',
    LuxuryServiced: 'Luxury Serviced',
    Renovated: 'Renovated',
    Good: 'Good Condition',
    Unfurnished: 'Unfurnished',
    SemiFurnished: 'Semi-Furnished',
    FullyFurnished: 'Fully Furnished',
    Serviced: 'Serviced',
    DirectLandlord: 'Direct Landlord',
    VerifiedAgent: 'Verified Estate Agent',
    AuthorisedPartnerFeed: 'Authorised Partner Listing',
  };
  return map[raw] || raw.replace(/([a-z])([A-Z])/g, '$1 $2');
};

export const ListingDetailPage: React.FC = () => {
  const { slug } = useParams();
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [enqMsg, setEnqMsg] = useState(
    'Hello, I am a registered tenant on Oga-Landlord and would like to confirm availability and schedule a physical inspection.'
  );
  const [preferredDate, setPreferredDate] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState(0);

  useEffect(() => {
    if (!slug || !user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiFetch(`/listings/${slug}`)
      .then((res) => setData(res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [slug, user]);

  const { requestStyledPrompt, styledPromptNode } = useStyledPrompt();

  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col ogl-public-canvas">
        <PublicNavbar />
        <div className="flex-1 p-12 text-center text-sm text-[#65716B]">Loading...</div>
      </div>
    );
  }

  if (!user) {
    return <RegisteredTenantAccessGate />;
  }

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col ogl-public-canvas">
        <PublicNavbar />
        <PublicHeroBanner
          compact
          badgeLabel="Registered-Tenant House-Hunting Add-On"
          title="Loading Property Details & Rent Comparison..."
        />
        <div className="flex-1 max-w-5xl mx-auto p-12 text-center text-sm text-[#65716B]">
          Loading full property specifications...
        </div>
        <PublicFooter />
      </div>
    );
  }

  if (!data?.listing) {
    return (
      <div className="min-h-screen flex flex-col ogl-public-canvas">
        <PublicNavbar />
        <PublicHeroBanner compact title="Property Listing Not Found" />
        <div className="flex-1 max-w-5xl mx-auto p-12 text-center space-y-3">
          <p className="font-semibold text-[#17211D]">This property listing could not be found.</p>
          <Link to="/tenant?tab=house-hunting" className="text-sm font-bold text-[#16845B] underline">
            ← Return to Tenant Portal
          </Link>
        </div>
        <PublicFooter />
      </div>
    );
  }

  const l = data.listing;
  const val = data.valuation;
  const warnings: string[] = data.verificationWarnings || [];
  const facilities: string[] = (() => {
    if (Array.isArray(l.facilities)) return l.facilities;
    if (typeof l.facilitiesJson === 'string' && l.facilitiesJson.trim()) {
      try {
        return JSON.parse(l.facilitiesJson);
      } catch {
        return [];
      }
    }
    return [];
  })();

  const totalInitialPackage =
    l.totalInitialPackage > 0
      ? l.totalInitialPackage
      : (l.askingRent || 0) +
        (l.serviceCharge || 0) +
        (l.cautionDeposit || 0) +
        (l.legalFeeAmount || 0) +
        (l.agencyFeeAmount || 0);

  const handleShortlist = async () => {
    try {
      const res = await apiFetch<{ shortlisted: boolean }>(`/house-hunting/shortlist/${l.id}`, {
        method: 'POST',
      });
      setFeedback(res.shortlisted ? 'Saved to your shortlist.' : 'Removed from your shortlist.');
    } catch (err: any) {
      setFeedback(formatErrorMessage(err, 'Unable to update shortlist.'));
    }
  };

  const handleEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/listings/${l.id}/enquiries`, {
        method: 'POST',
        body: JSON.stringify({
          name: `${user.firstName} ${user.lastName}`.trim() || 'Registered Tenant',
          email: user.email,
          phone: user.phoneNumber || '+2348000000000',
          message: enqMsg,
          preferredInspectionDateUtc: preferredDate ? new Date(preferredDate).toISOString() : null,
        }),
      });
      setFeedback('Your inspection enquiry has been sent directly to the landlord / manager.');
    } catch (err: any) {
      setFeedback(formatErrorMessage(err, 'Unable to send inspection enquiry.'));
    }
  };

  const handleReport = () => {
    requestStyledPrompt({
      title: 'Flag / Report Property Listing',
      description:
        'Help keep Oga-Landlord accurate — tell our moderation team why you are flagging this listing.',
      badgeLabel: 'Listing Trust & Safety',
      tone: 'warning',
      confirmText: 'Submit Report',
      fields: [
        {
          key: 'details',
          label: 'Reason for flagging this listing',
          placeholder: 'e.g. Apartment is already rented, or asking rent / agency fees are inaccurate',
          type: 'textarea',
        },
      ],
      onSubmit: async ({ details }) => {
        try {
          await apiFetch(`/listings/${l.id}/report`, {
            method: 'POST',
            body: JSON.stringify({ reasonCategory: 'UserFlagged', details }),
          });
          setFeedback('Saved listing report. Thank you — this listing has been sent for review.');
        } catch (err: any) {
          setFeedback(formatErrorMessage(err, 'Unable to submit listing report.'));
        }
      },
    });
  };

  const featureTags = [
    l.isServiced && 'Serviced Property',
    l.isNewlyBuilt && 'Newly Built',
    l.furnishing && l.furnishing !== 'Unfurnished' && humaniseEnum(l.furnishing),
    l.hasBoysQuarters &&
      `Boys Quarters (${l.boysQuartersRooms > 0 ? `${l.boysQuartersRooms}-Room ` : ''}BQ)`,
    l.allRoomsEnSuite && 'All Rooms En-Suite',
    l.isGatedEstate && 'Gated Estate',
    l.has24HrSecurity && '24-Hour Security',
    l.hasStandbyGenerator && 'Standby Power Generator',
    l.hasSolarInverter && 'Solar / Inverter Backup',
    l.hasPrepaidMeter && 'Personal Prepaid Meter',
    l.hasBoreholeWater && 'Borehole Water',
    l.hasWaterTreatment && 'Treated Water Plant',
    l.hasFittedKitchen && 'Fitted Kitchen',
    l.hasPopCeiling && 'POP Ceiling',
    l.hasSwimmingPool && 'Swimming Pool',
    l.hasGym && 'Gym / Fitness Centre',
    l.hasElevator && 'Passenger Elevator',
    l.hasCctv && 'CCTV Cameras',
    l.hasBalcony && 'Balcony / Terrace',
    l.hasFibreInternet && 'Fibre Internet Ready',
    l.isTarredRoadAccess && 'Tarred / Interlocked Road',
    l.isPetFriendly && 'Pet Friendly',
  ].filter(Boolean) as string[];

  return (
    <div className="min-h-screen flex flex-col ogl-public-canvas">
      <PublicNavbar />

      <PublicHeroBanner
        compact
        badgeLabel={`${l.propertyRef || 'Verified Listing'} · ${humaniseEnum(l.lettingCategory)} · ${humaniseEnum(l.attributionType)}`}
        title={l.title}
        subtitle={`${l.streetAddress ? `${l.streetAddress}, ` : ''}${l.estateName ? `${l.estateName}, ` : ''}${l.neighbourhood}, ${l.cityOrLga}, ${l.state}`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/tenant?tab=house-hunting"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-xs sm:text-sm font-semibold text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Tenant Portal
          </Link>
          {l.videoTourUrl && (
            <a
              href={l.videoTourUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16845B] hover:bg-[#199969] text-xs sm:text-sm font-semibold text-white transition-colors"
            >
              <Video className="w-4 h-4" /> Video Walkthrough Available
            </a>
          )}
        </div>
      </PublicHeroBanner>

      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <StatusBanner message={feedback} onDismiss={() => setFeedback(null)} />

        <div className="grid lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 space-y-6">
            {/* Photo & Core Overview Card */}
            <div className="bg-white rounded-3xl border border-[#E2E7E4] overflow-hidden shadow-2xs">
              {(() => {
                const galleryUrls: string[] =
                  Array.isArray(l.images) && l.images.length > 0
                    ? l.images.map((im: any) => (typeof im === 'string' ? im : im?.url)).filter(Boolean)
                    : [
                        'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=1000&q=80',
                      ];
                return (
                  <>
                    <div className="relative group">
                      <img
                        src={galleryUrls[lightboxIdx] || galleryUrls[0]}
                        alt={l.title}
                        onClick={() => setLightboxOpen(true)}
                        className="w-full h-80 object-cover cursor-zoom-in"
                      />
                      {l.propertyRef && (
                        <span className="absolute top-4 left-4 px-3 py-1 rounded-lg bg-[#092920]/90 text-white text-xs font-bold tracking-wide">
                          Ref: {l.propertyRef}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setLightboxOpen(true)}
                        className="absolute bottom-4 right-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-black/75 hover:bg-[#16845B] text-white text-xs font-bold cursor-pointer transition-colors"
                      >
                        <Maximize2 className="w-3.5 h-3.5" /> View Full Slide ({galleryUrls.length}{' '}
                        Photo{galleryUrls.length === 1 ? '' : 's'})
                      </button>
                    </div>
                    {galleryUrls.length > 1 && (
                      <div className="px-6 pt-3 flex items-center gap-2 overflow-x-auto">
                        {galleryUrls.map((u, idx) => (
                          <button
                            key={`${u}-${idx}`}
                            type="button"
                            onClick={() => {
                              setLightboxIdx(idx);
                              setLightboxOpen(true);
                            }}
                            className={`w-16 h-12 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer ${
                              idx === lightboxIdx ? 'border-[#16845B]' : 'border-transparent opacity-75 hover:opacity-100'
                            }`}
                          >
                            <img src={u} alt={`Slide ${idx + 1}`} className="w-full h-full object-cover" />
                          </button>
                        ))}
                      </div>
                    )}
                    <ImageSlideLightbox
                      open={lightboxOpen}
                      images={galleryUrls}
                      initialIndex={lightboxIdx}
                      title={l.title}
                      subtitle={`${formatNaira(l.askingRent)}/yr · ${l.neighbourhood}, ${l.cityOrLga}, ${l.state}`}
                      onClose={() => setLightboxOpen(false)}
                    />
                  </>
                );
              })()}

              <div className="p-7 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <ValuationBadge classification={val?.classification} />
                    <ConfidenceBadge confidence={val?.confidence} />
                    <span className="px-3 py-1 rounded-full bg-[#F6F7F3] border border-[#E2E7E4] text-xs font-semibold text-[#123D32]">
                      {l.propertySubtype || humaniseEnum(l.propertyType)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleShortlist}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[#E2E7E4] text-xs font-semibold hover:bg-[#F6F7F3] cursor-pointer"
                    >
                      <Heart className="w-3.5 h-3.5 text-[#16845B]" /> Save Shortlist
                    </button>
                    <button
                      onClick={handleReport}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[#E2E7E4] text-xs font-semibold text-[#C94B4B] hover:bg-red-50 cursor-pointer"
                    >
                      <Flag className="w-3.5 h-3.5" /> Flag Listing
                    </button>
                  </div>
                </div>

                {/* Room & Space Key Counters */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums">
                  <div className="rounded-xl bg-[#F6F7F3] p-3 border border-[#E2E7E4]">
                    <div className="text-[11px] text-[#65716B] flex items-center gap-1">
                      <BedDouble className="w-3.5 h-3.5 text-[#16845B]" /> Bedrooms
                    </div>
                    <div className="text-base font-extrabold text-[#17211D] mt-0.5">
                      {l.bedrooms} {l.bedrooms === 1 ? 'Bedroom' : 'Bedrooms'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F6F7F3] p-3 border border-[#E2E7E4]">
                    <div className="text-[11px] text-[#65716B] flex items-center gap-1">
                      <Bath className="w-3.5 h-3.5 text-[#16845B]" /> Bathrooms
                    </div>
                    <div className="text-base font-extrabold text-[#17211D] mt-0.5">
                      {l.bathrooms} Bath{l.bathrooms > 1 ? 's' : ''}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F6F7F3] p-3 border border-[#E2E7E4]">
                    <div className="text-[11px] text-[#65716B] flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-[#16845B]" /> Toilets
                    </div>
                    <div className="text-base font-extrabold text-[#17211D] mt-0.5">
                      {l.toilets} Toilet{l.toilets > 1 ? 's' : ''}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F6F7F3] p-3 border border-[#E2E7E4]">
                    <div className="text-[11px] text-[#65716B] flex items-center gap-1">
                      <Car className="w-3.5 h-3.5 text-[#16845B]" /> Parking
                    </div>
                    <div className="text-base font-extrabold text-[#17211D] mt-0.5">
                      {l.parkingSpaces} Space{l.parkingSpaces > 1 ? 's' : ''}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F6F7F3] p-3 border border-[#E2E7E4]">
                    <div className="text-[11px] text-[#65716B] flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5 text-[#16845B]" /> Size / Floor
                    </div>
                    <div className="text-sm font-extrabold text-[#17211D] mt-0.5">
                      {l.floorAreaSqm ? `${l.floorAreaSqm} sqm` : l.floorLevel || 'Standard'}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h2 className="text-base font-bold text-[#17211D]">Property Description</h2>
                  <p className="text-sm text-[#4A5550] leading-relaxed">{l.description}</p>
                </div>

                {/* Complete Property Metadata Matrix */}
                <div className="pt-2 space-y-3">
                  <h2 className="text-base font-bold text-[#17211D] flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#16845B]" /> Full Property Specifications
                  </h2>
                  <div className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-xs bg-[#F6F7F3] rounded-2xl p-4 border border-[#E2E7E4]">
                    <div className="flex justify-between py-1.5 border-b border-[#E2E7E4]">
                      <span className="text-[#65716B]">Property Reference</span>
                      <span className="font-bold text-[#17211D]">{l.propertyRef || '—'}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#E2E7E4]">
                      <span className="text-[#65716B]">Listing Category</span>
                      <span className="font-bold text-[#17211D]">
                        {humaniseEnum(l.lettingCategory)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#E2E7E4]">
                      <span className="text-[#65716B]">Property Type &amp; Subtype</span>
                      <span className="font-bold text-[#17211D]">
                        {l.propertySubtype || humaniseEnum(l.propertyType)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#E2E7E4]">
                      <span className="text-[#65716B]">Building Condition</span>
                      <span className="font-bold text-[#17211D]">{humaniseEnum(l.condition)}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#E2E7E4]">
                      <span className="text-[#65716B]">Furnishing Status</span>
                      <span className="font-bold text-[#17211D]">{humaniseEnum(l.furnishing)}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#E2E7E4]">
                      <span className="text-[#65716B]">Floor Level</span>
                      <span className="font-bold text-[#17211D]">
                        {l.floorLevel || 'Standard'}
                        {l.totalFloorsInBuilding ? ` (of ${l.totalFloorsInBuilding} floors)` : ''}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#E2E7E4]">
                      <span className="text-[#65716B]">Boys Quarters (BQ)</span>
                      <span className="font-bold text-[#17211D]">
                        {l.hasBoysQuarters
                          ? `Yes (${l.boysQuartersRooms || 1} Room)`
                          : 'Not Attached'}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#E2E7E4]">
                      <span className="text-[#65716B]">Minimum Lease Duration</span>
                      <span className="font-bold text-[#17211D]">
                        {l.minimumTenancyMonths || 12} Months ({humaniseEnum(l.rentFrequency)})
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="text-[#65716B]">Estate / Landmark</span>
                      <span className="font-bold text-[#17211D]">
                        {l.estateName || l.neighbourhood}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="text-[#65716B]">Listed On</span>
                      <span className="font-bold text-[#17211D]">
                        {l.publishedAtUtc ? new Date(l.publishedAtUtc).toLocaleDateString() : 'Verified'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Verified Features & Estate Amenities */}
                <div className="space-y-2.5">
                  <h3 className="text-sm font-bold text-[#17211D]">
                    Features, Infrastructure &amp; Estate Amenities
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {Array.from(new Set([...featureTags, ...facilities])).map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EAF6EE] border border-[#D9F2E4] text-xs font-semibold text-[#123D32]"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#16845B]" /> {tag}
                      </span>
                    ))}
                  </div>
                </div>

                {warnings.length > 0 && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                      <AlertTriangle className="w-4 h-4 text-amber-600" /> Helpful Inspection Notes
                    </div>
                    {warnings.map((w, i) => (
                      <p key={i} className="text-xs text-amber-800">
                        • {w}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* FAIR-PRICE RENT COMPARISON & NEIGHBOURHOOD EVIDENCE */}
            {val && (
              <div className="bg-white rounded-3xl border border-[#E2E7E4] p-7 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xl font-bold text-[#17211D]">
                      Fair-Price Rent Check &amp; Neighbourhood Comparables
                    </h2>
                    <p className="text-xs text-[#65716B]">
                      How this asking rent compares with similar homes in {l.neighbourhood},{' '}
                      {l.state}
                    </p>
                  </div>
                  <ValuationBadge classification={val.classification} />
                </div>

                {val.benchmarkMedianRent ? (
                  <div className="grid sm:grid-cols-3 gap-4 tabular-nums">
                    <div className="rounded-2xl bg-[#EAF6EE] p-4 border border-[#D9F2E4]">
                      <div className="text-xs text-[#123D32]">Neighbourhood Median Rent</div>
                      <div className="text-2xl font-extrabold text-[#123D32]">
                        {formatNaira(val.benchmarkMedianRent)}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-[#F6F7F3] p-4 border border-[#E2E7E4]">
                      <div className="text-xs text-[#65716B]">Typical Fair Range</div>
                      <div className="text-lg font-extrabold text-[#17211D]">
                        {formatCompactNaira(val.estimatedRangeLow)} –{' '}
                        {formatCompactNaira(val.estimatedRangeHigh)}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-[#F6F7F3] p-4 border border-[#E2E7E4]">
                      <div className="text-xs text-[#65716B]">Difference vs Area Median</div>
                      <div className="text-lg font-extrabold text-[#17211D]">
                        {val.priceDeviationPercent > 0 ? '+' : ''}
                        {val.priceDeviationPercent}% ({val.comparableSampleCount} similar homes)
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="rounded-2xl bg-[#F6F7F3] p-4 space-y-2 text-sm text-[#17211D]">
                  <p className="leading-relaxed">{val.groundedExplanation}</p>
                  {val.negotiationGuidance && (
                    <p className="text-xs text-[#123D32] font-medium pt-1 border-t border-[#E2E7E4]">
                      <strong>Practical Negotiation Tip:</strong> {val.negotiationGuidance}
                    </p>
                  )}
                </div>

                {val.comparables?.length > 0 && (
                  <div className="space-y-2.5">
                    <h3 className="text-sm font-bold text-[#17211D]">
                      Similar Properties Compared ({val.comparables.length})
                    </h3>
                    <div className="divide-y divide-[#E2E7E4] border border-[#E2E7E4] rounded-2xl overflow-hidden">
                      {val.comparables.slice(0, 6).map((c: any) => (
                        <div
                          key={c.id}
                          className={`p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                            c.wasExcludedAsOutlier ? 'bg-red-50/50 opacity-70' : 'bg-white'
                          }`}
                        >
                          <div>
                            <div className="font-semibold text-[#17211D]">{c.title}</div>
                            <div className="text-[#65716B]">
                              {c.selectionRationale} · {c.dataSourceName}
                            </div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="font-bold text-[#123D32]">
                              {formatNaira(c.annualisedRent)}/yr
                            </div>
                            <div className="text-[11px] text-[#65716B]">
                              Match closeness: {Math.round(c.similarityWeight * 100)}%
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

          {/* Right Column: Transparent Financial Package Breakdown + Landlord Enquiry */}
          <div className="lg:col-span-4 space-y-5">
            {/* Complete Financial Package Card */}
            <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-4 tabular-nums shadow-2xs">
              <span className="px-3 py-1 rounded-full bg-[#EAF6EE] text-[#16845B] text-xs font-bold">
                Full Move-In Cost Breakdown
              </span>
              <div>
                <div className="text-xs text-[#65716B]">Annual Rent</div>
                <div className="text-3xl font-extrabold text-[#123D32]">
                  {formatNaira(l.askingRent)}
                  <span className="text-xs font-medium text-[#65716B]"> / year</span>
                </div>
              </div>

              <div className="space-y-2 text-xs border-t border-b border-[#E2E7E4] py-3">
                <div className="flex justify-between">
                  <span className="text-[#65716B]">Service Charge</span>
                  <span className="font-semibold text-[#17211D]">
                    {formatNaira(l.serviceCharge || 0)}
                  </span>
                </div>
                {l.serviceChargeBreakdown && (
                  <p className="text-[11px] text-[#65716B] bg-[#F6F7F3] rounded-lg p-2">
                    Covers: {l.serviceChargeBreakdown}
                  </p>
                )}
                <div className="flex justify-between">
                  <span className="text-[#65716B]">Refundable Caution Deposit</span>
                  <span className="font-semibold text-[#17211D]">
                    {formatNaira(l.cautionDeposit || 0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#65716B]">Legal &amp; Agreement Fee</span>
                  <span className="font-semibold text-[#17211D]">
                    {formatNaira(l.legalFeeAmount || 0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#65716B]">Agency Fee</span>
                  <span className="font-semibold text-[#16845B]">
                    {(l.agencyFeeAmount || 0) === 0
                      ? '₦0 (Direct Landlord)'
                      : formatNaira(l.agencyFeeAmount)}
                  </span>
                </div>
              </div>

              <div className="flex items-baseline justify-between">
                <span className="text-xs font-bold text-[#17211D]">Total Initial Package</span>
                <span className="text-xl font-extrabold text-[#17211D]">
                  {formatNaira(totalInitialPackage)}
                </span>
              </div>
            </div>

            {/* Direct Landlord / Manager Inspection Request */}
            <div className="bg-white rounded-3xl border border-[#E2E7E4] p-6 space-y-4 sticky top-24 shadow-2xs">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#16845B]">
                <ShieldCheck className="w-4 h-4" /> {l.attributionName} (
                {humaniseEnum(l.attributionType)})
              </div>
              <h3 className="text-lg font-bold text-[#17211D]">
                Book Inspection or Message Landlord
              </h3>
              <form onSubmit={handleEnquiry} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#65716B] mb-1">
                    Preferred Inspection Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={preferredDate}
                    onChange={(e) => setPreferredDate(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65716B] mb-1">
                    Message to Landlord / Estate Manager
                  </label>
                  <textarea
                    rows={4}
                    value={enqMsg}
                    onChange={(e) => setEnqMsg(e.target.value)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#16845B] hover:bg-[#116B49] text-white text-sm font-semibold cursor-pointer"
                >
                  <Send className="w-4 h-4" /> Send Inspection Request
                </button>
              </form>
              <p className="text-[11px] text-[#65716B] leading-relaxed flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#16845B] shrink-0 mt-0.5" />
                <span>
                  Always inspect the apartment in person and confirm agreement terms on Oga-Landlord
                  before making payment.
                </span>
              </p>
            </div>
          </div>
        </div>
      </div>
      <PublicFooter />
      {styledPromptNode}
    </div>
  );
};
