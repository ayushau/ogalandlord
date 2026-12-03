import React, { useState } from 'react';
import {
  ImageBackground,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  COLORS,
  FLAT_GLOSS,
  useResponsiveLayout,
} from '../theme/colors';
import { useBrandTheme } from '../theme/BrandThemeProvider';
import { LANGUAGE_OPTIONS, usePreferences } from '../i18n/translations';
import {
  AppIcon,
  ComplianceCalloutBanner,
  LanguageAndAccessibilityModal,
  MobileSubScreenHeader,
  OgaHouseLogo,
  PrimaryButton,
  SecondaryButton,
} from '../design-system/DesignSystem';
import { TenantDirectoryAndFairRentView } from '../features/shared/AiAndDiscoveryViews';
import { ESTATE_HERO_IMAGE as HERO_BANNER } from '../design-system/EstateHeroBackground';

export type LandingAuthRole = 'OrganisationOwner' | 'Tenant' | 'ProspectiveTenant';

const MOBILE_FAQS = [
  {
    q: 'How are existing tenants different from house hunters?',
    a: 'Invited tenants access their Tenancy Portal free of charge to view agreements, upload service bill receipts, and track repairs. Prospective house hunters browse verified listings free and optionally purchase pay-as-you-go AI Credits.',
  },
  {
    q: 'Are rent or service bills collected inside the app?',
    a: 'No. Rent, caution deposits, and recurring utility/service bills are settled directly between tenant and landlord off-platform. Oga-Landlord records receipts, confirmations, and analytics.',
  },
  {
    q: 'What can landlords track in Portfolio Analytics?',
    a: 'Landlords can filter by period (30 days to 12 months or custom dates) to review occupancy, contracted rent, recurring tenant bills (tracked separately from rent), and repair & maintenance costs.',
  },
];

export const MobileLandingScreen: React.FC<{
  onOpenAuth: (mode: 'login' | 'register', role?: LandingAuthRole) => void;
}> = ({ onOpenAuth }) => {
  const { language, textScale, fs } = usePreferences();
  const { brand } = useBrandTheme();
  const { isUltraNarrow } = useResponsiveLayout();
  const [subScreen, setSubScreen] = useState<'none' | 'language' | 'directory' | 'fair_rent'>('none');
  const [audienceTab, setAudienceTab] = useState<'landlord' | 'tenant'>('landlord');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const activeLangObj = LANGUAGE_OPTIONS.find((l) => l.code === language) || LANGUAGE_OPTIONS[0];

  if (subScreen === 'language') {
    return (
      <SafeAreaView style={styles.safeRoot}>
        <ScrollView contentContainerStyle={styles.subScreenBody}>
          <LanguageAndAccessibilityModal
            visible
            onClose={() => setSubScreen('none')}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (subScreen === 'directory' || subScreen === 'fair_rent') {
    return (
      <SafeAreaView style={styles.safeRoot}>
        <ScrollView contentContainerStyle={styles.subScreenBody} keyboardShouldPersistTaps="handled">
          <MobileSubScreenHeader
            title={
              subScreen === 'directory'
                ? 'Verified Rental Directory'
                : 'Instant Fair-Rent Benchmark Checker'
            }
            subtitle="Explore public verified rentals or benchmark any quoted annual rent"
            backLabel="Home"
            onBack={() => setSubScreen('none')}
            rightElement={
              <PrimaryButton
                icon="lock"
                label="Sign In"
                onPress={() => onOpenAuth('login')}
              />
            }
          />
          <TenantDirectoryAndFairRentView initialMode={subScreen} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeRoot}>
      {/* Top Executive Navigation Bar */}
      <View style={[styles.topNav, { backgroundColor: brand.primaryColor }]}>
        <View style={styles.brandRow}>
          <OgaHouseLogo size={36} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.brandTitle, { fontSize: fs(16) }]} numberOfLines={1}>
              {brand.brandName}®
            </Text>
            <Text style={[styles.brandSub, { fontSize: fs(10.5), color: brand.lightMintColor }]} numberOfLines={1}>
              {brand.tagline}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Language and text size settings"
            onPress={() => setSubScreen('language')}
            style={styles.topActionPill}
          >
            <AppIcon name="globe" size={13} color={COLORS.lightMint} />
            <Text style={{ color: COLORS.lightMint, fontWeight: '700', fontSize: fs(11) }}>
              {activeLangObj.code.toUpperCase()}
              {textScale === 'large' ? ' · A+' : ''}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Sign in"
            onPress={() => onOpenAuth('login')}
            style={styles.signInNavBtn}
          >
            <Text style={{ color: COLORS.forest, fontWeight: '800', fontSize: fs(12) }}>
              Sign In
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
        {/* Executive Gloss Hero Section */}
        <ImageBackground
          source={HERO_BANNER}
          resizeMode="cover"
          style={styles.heroPanel}
          imageStyle={styles.heroImage}
          accessible={false}
        >
          {/* Brand gradient: light over the photo, deepening to solid forest beneath the header text */}
          <LinearGradient
            pointerEvents="none"
            colors={[
              'rgba(18,61,50,0.15)',
              'rgba(18,61,50,0.55)',
              'rgba(18,61,50,0.85)',
              COLORS.forest,
            ]}
            locations={[0, 0.2, 0.45, 0.72]}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(18,61,50,0.55)', 'rgba(18,61,50,0)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.heroGlossOverlay} pointerEvents="none" />

          {/* Spacer reveals the photograph above the headline */}
          <View style={{ height: isUltraNarrow ? 36 : 48 }} />

          <Text style={[styles.heroHeadline, { fontSize: fs(isUltraNarrow ? 21 : 24) }]}>
            {'Manage Properties.\nFind Better Homes.\nMake Smarter Decisions.'}
          </Text>

          <Text style={[styles.heroLead, { fontSize: fs(13) }]}>
            One intelligent property platform for landlords, property managers and tenants — combining property management, AI-powered house hunting and rental price intelligence.
          </Text>

          {/* Primary & Secondary CTAs */}
          <View style={{ flexDirection: isUltraNarrow ? 'column' : 'row', gap: 8, marginTop: 4 }}>
            <TouchableOpacity
              onPress={() => onOpenAuth('login')}
              activeOpacity={0.88}
              style={[styles.heroPrimaryCta, { flex: isUltraNarrow ? undefined : 1 }]}
            >
              <AppIcon name="lock" size={15} color={COLORS.forest} />
              <Text style={{ color: COLORS.forest, fontWeight: '800', fontSize: fs(13.5) }}>
                Sign In
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => onOpenAuth('register', 'OrganisationOwner')}
              activeOpacity={0.88}
              style={[styles.heroSecondaryCta, { flex: isUltraNarrow ? undefined : 1 }]}
            >
              <AppIcon name="user-plus" size={15} color={COLORS.white} />
              <Text style={{ color: COLORS.white, fontWeight: '800', fontSize: fs(13.5) }}>
                Sign Up
              </Text>
            </TouchableOpacity>
          </View>

          {/* 3-Column Institutional Metric Strip */}
          <View style={styles.heroMetricsStrip}>
            <View style={styles.heroMetricItem}>
              <Text style={[styles.heroMetricVal, { fontSize: fs(15) }]}>36 + FCT</Text>
              <Text style={[styles.heroMetricLbl, { fontSize: fs(10.5) }]}>States &amp; 774 LGAs</Text>
            </View>
            <View style={[styles.heroMetricDivider]} />
            <View style={styles.heroMetricItem}>
              <Text style={[styles.heroMetricVal, { fontSize: fs(15) }]}>100% Direct</Text>
              <Text style={[styles.heroMetricLbl, { fontSize: fs(10.5) }]}>Off-App Settlement</Text>
            </View>
            <View style={[styles.heroMetricDivider]} />
            <View style={styles.heroMetricItem}>
              <Text style={[styles.heroMetricVal, { fontSize: fs(15) }]}>Live AI</Text>
              <Text style={[styles.heroMetricLbl, { fontSize: fs(10.5) }]}>Rent Benchmarks</Text>
            </View>
          </View>
        </ImageBackground>

        <View style={styles.contentStack}>
          {/* Audience Tabs: Landlords | Tenants */}
          <View style={styles.sectionCard}>
            <View style={styles.audienceTabs} accessibilityRole="tablist">
              {(
                [
                  ['landlord', 'layers', 'Landlords'],
                  ['tenant', 'home', 'Tenants'],
                ] as const
              ).map(([key, icon, label]) => {
                const active = audienceTab === key;
                return (
                  <TouchableOpacity
                    key={key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    activeOpacity={0.88}
                    onPress={() => setAudienceTab(key)}
                    style={[styles.audienceTabBtn, active && styles.audienceTabBtnActive]}
                  >
                    <AppIcon name={icon} size={15} color={active ? COLORS.white : COLORS.forest} />
                    <Text
                      style={{
                        fontSize: fs(13),
                        fontWeight: '800',
                        color: active ? COLORS.white : COLORS.forest,
                      }}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {audienceTab === 'landlord' ? (
              <>
                <View>
                  <Text style={[styles.sectionEyebrow, { fontSize: fs(10.5) }]}>
                    FOR LANDLORDS &amp; PROPERTY MANAGERS
                  </Text>
                  <Text style={[styles.sectionTitle, { fontSize: fs(15.5) }]}>
                    Complete Portfolio Control &amp; Analytics
                  </Text>
                </View>

                <View style={{ gap: 8 }}>
                  {[
                    ['check-circle', 'Properties, Apartments & Signed Tenancy Agreements Vault'],
                    ['credit-card', 'Upcoming Receivables & Tenant Service Bills (Separate from Rent)'],
                    ['tool', 'Repair Work Orders, Completion Cost Lock & Cost Adjustments'],
                    ['bar-chart-2', 'Period-Filtered Portfolio Analytics & Landlord AI Assistant'],
                  ].map(([icon, text]) => (
                    <View key={text} style={styles.featureRow}>
                      <AppIcon name={icon} size={15} color={COLORS.emerald} />
                      <Text style={[styles.featureText, { fontSize: fs(12.5) }]}>{text}</Text>
                    </View>
                  ))}
                </View>

                <PrimaryButton
                  icon="arrow-right"
                  label="Get Started as Landlord"
                  onPress={() => onOpenAuth('register', 'OrganisationOwner')}
                />
              </>
            ) : (
              <>
                <View>
                  <Text style={[styles.sectionEyebrow, { fontSize: fs(10.5) }]}>
                    FOR TENANTS &amp; HOUSE HUNTERS
                  </Text>
                  <Text style={[styles.sectionTitle, { fontSize: fs(15.5) }]}>
                    Transparent Tenancies &amp; Verified Home Search
                  </Text>
                </View>

                <View style={{ gap: 8 }}>
                  {[
                    ['key', 'Free Invited Tenancy Portal — Confirm Agreements & Lease Dates'],
                    ['file-text', 'Upload Service Bill Payment Receipts & Track Confirmations'],
                    ['message-square', 'Direct Landlord Chat, Community Rooms & Repair Updates'],
                    ['cpu', 'AI House-Hunting Search with Strict Nigerian State Lock'],
                  ].map(([icon, text]) => (
                    <View key={text} style={styles.featureRow}>
                      <AppIcon name={icon} size={15} color={COLORS.deepGreen} />
                      <Text style={[styles.featureText, { fontSize: fs(12.5) }]}>{text}</Text>
                    </View>
                  ))}
                </View>

                <View style={{ flexDirection: isUltraNarrow ? 'column' : 'row', gap: 8 }}>
                  <SecondaryButton
                    icon="key"
                    label="I Have an Invite Code"
                    onPress={() => onOpenAuth('register', 'Tenant')}
                    style={{ flex: isUltraNarrow ? undefined : 1 }}
                  />
                  <SecondaryButton
                    icon="compass"
                    label="House Hunter Account"
                    onPress={() => onOpenAuth('register', 'ProspectiveTenant')}
                    style={{ flex: isUltraNarrow ? undefined : 1 }}
                  />
                </View>
                <SecondaryButton
                  icon="search"
                  label="Browse Public Rentals"
                  onPress={() => setSubScreen('directory')}
                />
              </>
            )}
          </View>

          {/* Direct-Settlement Compliance Assurance */}
          <ComplianceCalloutBanner message="Rent, caution deposits, and service/utility bills are paid directly between tenant and landlord — never collected or held in-app." />

          {/* Frequently Asked Questions */}
          <View style={styles.sectionCard}>
            <Text style={[styles.sectionTitle, { fontSize: fs(15) }]}>
              Frequently Asked Questions
            </Text>
            <View style={{ gap: 8 }}>
              {MOBILE_FAQS.map((item, idx) => {
                const expanded = openFaqIdx === idx;
                return (
                  <TouchableOpacity
                    key={item.q}
                    activeOpacity={0.85}
                    onPress={() => setOpenFaqIdx(expanded ? null : idx)}
                    style={styles.faqCard}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <Text style={{ flex: 1, fontSize: fs(12.5), fontWeight: '700', color: COLORS.charcoal }}>
                        {item.q}
                      </Text>
                      <AppIcon
                        name={expanded ? 'chevron-up' : 'chevron-down'}
                        size={15}
                        color={COLORS.slate}
                      />
                    </View>
                    {expanded ? (
                      <Text style={{ fontSize: fs(12), color: COLORS.slate, lineHeight: 18, marginTop: 6 }}>
                        {item.a}
                      </Text>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Clean Footer CTA */}
          <View style={styles.footerBar}>
            <Text style={{ fontSize: fs(11.5), color: COLORS.slate, textAlign: 'center' }}>
              © {new Date().getFullYear()} Oga-Landlord · Built for Nigerian Property Owners &amp; Residents
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeRoot: {
    flex: 1,
    backgroundColor: COLORS.warmIvory,
  },
  subScreenBody: {
    padding: 14,
    paddingBottom: 32,
    gap: 12,
  },
  topNav: {
    backgroundColor: COLORS.forest,
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'android' ? 12 : 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  brandTitle: {
    color: COLORS.white,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  brandSub: {
    color: COLORS.lightMint,
  },
  topActionPill: {
    minHeight: 34,
    paddingHorizontal: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    ...FLAT_GLOSS.darkHeaderPill,
  },
  signInNavBtn: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroPanel: {
    backgroundColor: COLORS.forest,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 20,
    gap: 12,
    position: 'relative',
    overflow: 'hidden',
    borderBottomWidth: 1,
    borderBottomColor: '#0C2D24',
  },
  heroImage: {
    // Photo fills the whole hero so the text sits directly on the banner
    height: '100%',
    top: 0,
  },
  heroGlossOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 76,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  heroHeadline: {
    color: COLORS.white,
    fontWeight: '800',
    lineHeight: 30,
    letterSpacing: -0.3,
  },
  heroLead: {
    color: 'rgba(246,247,243,0.88)',
    lineHeight: 20,
  },
  heroPrimaryCta: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 6,
    backgroundColor: COLORS.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  heroSecondaryCta: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 6,
    backgroundColor: COLORS.emerald,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  heroMetricsStrip: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroMetricItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  heroMetricDivider: {
    width: 1,
    height: 26,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  heroMetricVal: {
    color: COLORS.white,
    fontWeight: '800',
  },
  heroMetricLbl: {
    color: COLORS.lightMint,
    textAlign: 'center',
  },
  contentStack: {
    padding: 14,
    gap: 12,
  },
  sectionCard: {
    padding: 14,
    gap: 12,
    ...FLAT_GLOSS.card,
  },
  audienceTabs: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: 8,
    backgroundColor: '#EEF3F0',
    borderWidth: 1,
    borderColor: '#DCE5E0',
  },
  audienceTabBtn: {
    flex: 1,
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 6,
  },
  audienceTabBtnActive: {
    backgroundColor: COLORS.forest,
  },
  sectionEyebrow: {
    fontWeight: '800',
    letterSpacing: 0.5,
    color: COLORS.deepGreen,
  },
  sectionTitle: {
    fontWeight: '800',
    color: COLORS.charcoal,
    marginTop: 1,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  featureText: {
    flex: 1,
    color: COLORS.charcoal,
    lineHeight: 18,
    fontWeight: '500',
  },
  faqCard: {
    padding: 11,
    ...FLAT_GLOSS.subCard,
  },
  footerBar: {
    paddingVertical: 8,
    alignItems: 'center',
  },
});
