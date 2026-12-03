import { Platform, ViewStyle, useWindowDimensions } from 'react-native';

/**
 * Official Oga-Landlord Brand Palette — Concept A: Executive Gloss
 * Preserves Brand.docx green identity with institutional SaaS precision.
 */
export const COLORS = {
  // Primary Brand Greens (Section 3)
  forest: '#123D32',
  deepGreen: '#075B3D',
  emerald: '#16845B',
  emeraldHover: '#116B49',
  lightMint: '#D9F2E4',
  softMint: '#E9F6EE',
  mintAccent: '#6EE7B7',

  // Surfaces & Neutrals
  warmIvory: '#F6F7F3',
  warmSand: '#FBF8F0',
  cardBg: '#FFFFFF',
  subtleSurface: '#FAFBF9',
  white: '#FFFFFF',

  // Accents & Typography
  mutedGold: '#D9A441',
  gold: '#D9A441',
  charcoal: '#17211D',
  slate: '#5B6862',
  mutedText: '#73807A',
  border: '#DCE3DF',
  divider: '#E6ECE8',
  hairline: '#E6ECE8',
  inputBorder: '#C5D2CC',

  // Functional Feedback Colours (Red strictly for errors/overdue; Amber for cautionary/pending)
  success: '#16845B',
  successBg: '#E9F6EE',
  warning: '#B7791F',
  warningBg: '#FBF8F0',
  error: '#C94B4B',
  errorBg: '#FDF2F2',
  info: '#2B6CB0',
  infoBg: '#EEF5FC',
};

export interface MobileBrandColorTokens {
  primaryColor: string;
  secondaryColor: string;
  deepAccentColor: string;
  lightMintColor: string;
  mintAccentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  accentGoldColor: string;
  textPrimaryColor: string;
  textSecondaryColor: string;
}

/**
 * Synchronises the active Admin Brand & Design Theme into runtime mobile tokens.
 * Preserves Oga-Landlord Executive Forest defaults when unchanged.
 */
export function applyMobileBrandColors(tokens: MobileBrandColorTokens): void {
  COLORS.forest = tokens.primaryColor;
  COLORS.emerald = tokens.secondaryColor;
  COLORS.success = tokens.secondaryColor;
  COLORS.deepGreen = tokens.deepAccentColor;
  COLORS.lightMint = tokens.lightMintColor;
  COLORS.mintAccent = tokens.mintAccentColor;
  COLORS.warmIvory = tokens.backgroundColor;
  COLORS.cardBg = tokens.surfaceColor;
  COLORS.mutedGold = tokens.accentGoldColor;
  COLORS.gold = tokens.accentGoldColor;
  COLORS.charcoal = tokens.textPrimaryColor;
  COLORS.slate = tokens.textSecondaryColor;

  FLAT_GLOSS.card.backgroundColor = tokens.surfaceColor;
  FLAT_GLOSS.darkHero.backgroundColor = tokens.primaryColor;
  FLAT_GLOSS.primaryButton.backgroundColor = tokens.deepAccentColor;
  FLAT_GLOSS.pillActive.borderColor = tokens.secondaryColor;
  FLAT_GLOSS.segmentSolidActive.backgroundColor = tokens.deepAccentColor;
}

export const RADIUS = {
  xs: 4,
  sm: 6,
  md: 8,
  lg: 10,
} as const;

const webStyle = (css: Record<string, any>): ViewStyle =>
  Platform.OS === 'web' ? (css as unknown as ViewStyle) : {};

/**
 * Concept A — Executive Gloss Surface & Control Tokens
 * - Flat rectangular panels (6–8px radius)
 * - Thin crisp borders & hairline separators
 * - Subtle glossy highlights reserved strictly for primary brand surfaces & primary CTAs
 * - Restrained realistic shadows
 */
export const FLAT_GLOSS = {
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#DCE3DF',
    shadowColor: '#123D32',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
    ...webStyle({
      boxShadow: '0 1px 2px rgba(18, 61, 50, 0.04)',
    }),
  } as ViewStyle,

  subCard: {
    backgroundColor: '#FAFBF9',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E6ECE8',
    elevation: 0,
    shadowOpacity: 0,
  } as ViewStyle,

  darkHero: {
    backgroundColor: '#123D32',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#0D2E25',
    shadowColor: '#123D32',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
    ...webStyle({
      backgroundImage:
        'linear-gradient(180deg, #174B3E 0%, #123D32 52%, #0E3128 100%)',
      boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 2px 4px rgba(18, 61, 50, 0.10)',
    }),
  } as ViewStyle,

  darkHeaderPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    elevation: 0,
    shadowOpacity: 0,
    ...webStyle({
      boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.10)',
    }),
  } as ViewStyle,

  primaryButton: {
    backgroundColor: '#075B3D',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#054830',
    shadowColor: '#123D32',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
    elevation: 1,
    ...webStyle({
      backgroundImage:
        'linear-gradient(180deg, #16845B 0%, #0D6E4A 48%, #075B3D 100%)',
      boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.24), 0 1px 2px rgba(18, 61, 50, 0.12)',
    }),
  } as ViewStyle,

  secondaryButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#8AB5A2',
    elevation: 0,
    shadowOpacity: 0,
    ...webStyle({
      backgroundImage: 'linear-gradient(180deg, #FFFFFF 0%, #F9FBFA 100%)',
      boxShadow: 'inset 0 1px 0 #FFFFFF, 0 1px 1px rgba(18, 61, 50, 0.04)',
    }),
  } as ViewStyle,

  dangerButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E5B8B8',
    elevation: 0,
    shadowOpacity: 0,
    ...webStyle({
      boxShadow: '0 1px 1px rgba(201, 75, 75, 0.05)',
    }),
  } as ViewStyle,

  // Structured rectangular filter/tab controls (replaces capsule pills)
  pill: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#D4DDD8',
    elevation: 0,
    shadowOpacity: 0,
  } as ViewStyle,

  pillActive: {
    backgroundColor: '#E9F6EE',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#16845B',
    elevation: 0,
    shadowOpacity: 0,
  } as ViewStyle,

  segmentSolidActive: {
    backgroundColor: '#075B3D',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#054830',
    elevation: 0,
    shadowOpacity: 0,
    ...webStyle({
      backgroundImage: 'linear-gradient(180deg, #0E6E4B 0%, #075B3D 100%)',
      boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.18)',
    }),
  } as ViewStyle,

  input: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#C5D2CC',
    elevation: 0,
    shadowOpacity: 0,
  } as ViewStyle,
};

/**
 * Responsive viewport helper for Mobile (320–430px), Tablet (768px), and Desktop (1024–1440px).
 */
export const useResponsiveLayout = () => {
  const { width, height } = useWindowDimensions();
  const safeWidth = width || 375;
  return {
    width: safeWidth,
    height: height || 812,
    isUltraNarrow: safeWidth < 360, // e.g. 320px — stack 2-col grids & button pairs cleanly
    isNarrowMobile: safeWidth < 390,
    isTablet: safeWidth >= 768 && safeWidth < 1024,
    isDesktop: safeWidth >= 1024,
    isWideScreen: safeWidth >= 768,
    contentMaxWidth: safeWidth >= 1200 ? 1120 : safeWidth >= 768 ? 920 : undefined,
  };
};

export const formatNaira = (amount?: number | string | null): string => {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₦0';
  return `₦${Math.round(num).toLocaleString('en-NG')}`;
};

export const formatCompactNaira = (amount?: number | string | null): string => {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₦0';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}₦${(abs / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${sign}₦${(abs / 1_000_000).toFixed(2).replace(/\.00$/, '')}M`;
  if (abs >= 100_000) return `${sign}₦${Math.round(abs / 1_000)}k`;
  return `${sign}₦${Math.round(abs).toLocaleString('en-NG')}`;
};

export const formatShortDate = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

export const formatChatTime = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};
