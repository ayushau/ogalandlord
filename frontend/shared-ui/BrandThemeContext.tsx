import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export interface PlatformBrandTheme {
  themeName: string;
  brandName: string;
  tagline: string;
  logoMode: 'default-web-logo' | 'custom';
  customLogoUrl: string | null;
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
  isDefault: boolean;
  updatedAtUtc?: string | null;
}

export const DEFAULT_BRAND_THEME: PlatformBrandTheme = {
  themeName: 'Oga-Landlord Executive Forest (Default)',
  brandName: 'Oga-Landlord',
  tagline: 'Smarter Property Decisions. Better Rental Experiences.',
  logoMode: 'default-web-logo',
  customLogoUrl: null,
  primaryColor: '#123D32',
  secondaryColor: '#16845B',
  deepAccentColor: '#075B3D',
  lightMintColor: '#D9F2E4',
  mintAccentColor: '#6EE7B7',
  backgroundColor: '#F6F7F3',
  surfaceColor: '#FFFFFF',
  accentGoldColor: '#D9A441',
  textPrimaryColor: '#17211D',
  textSecondaryColor: '#65716B',
  isDefault: true,
};

const STORAGE_KEY = 'ogl_brand_theme_cache_v1';

function hexToRgb(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '18, 61, 50';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

export function applyBrandThemeToDocument(theme: PlatformBrandTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--ogl-forest', theme.primaryColor);
  root.style.setProperty('--ogl-emerald', theme.secondaryColor);
  root.style.setProperty('--ogl-emerald-hover', theme.deepAccentColor);
  root.style.setProperty('--ogl-deep-green', theme.deepAccentColor);
  root.style.setProperty('--ogl-mint-light', theme.lightMintColor);
  root.style.setProperty('--ogl-light-mint', theme.lightMintColor);
  root.style.setProperty('--ogl-soft-mint', theme.lightMintColor);
  root.style.setProperty('--ogl-mint-accent', theme.mintAccentColor);
  root.style.setProperty('--ogl-ivory', theme.backgroundColor);
  root.style.setProperty('--ogl-warm-ivory', theme.backgroundColor);
  root.style.setProperty('--ogl-white', theme.surfaceColor);
  root.style.setProperty('--ogl-gold', theme.accentGoldColor);
  root.style.setProperty('--ogl-muted-gold', theme.accentGoldColor);
  root.style.setProperty('--ogl-charcoal', theme.textPrimaryColor);
  root.style.setProperty('--ogl-slate', theme.textSecondaryColor);
  root.style.setProperty('--ogl-success', theme.secondaryColor);

  const pRgb = hexToRgb(theme.primaryColor);
  const sRgb = hexToRgb(theme.secondaryColor);
  const styleId = 'ogl-dynamic-brand-theme';
  let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }

  const isDefaultPalette =
    theme.primaryColor.toUpperCase() === DEFAULT_BRAND_THEME.primaryColor &&
    theme.secondaryColor.toUpperCase() === DEFAULT_BRAND_THEME.secondaryColor &&
    theme.deepAccentColor.toUpperCase() === DEFAULT_BRAND_THEME.deepAccentColor &&
    theme.lightMintColor.toUpperCase() === DEFAULT_BRAND_THEME.lightMintColor &&
    theme.mintAccentColor.toUpperCase() === DEFAULT_BRAND_THEME.mintAccentColor &&
    theme.backgroundColor.toUpperCase() === DEFAULT_BRAND_THEME.backgroundColor &&
    theme.surfaceColor.toUpperCase() === DEFAULT_BRAND_THEME.surfaceColor &&
    theme.accentGoldColor.toUpperCase() === DEFAULT_BRAND_THEME.accentGoldColor &&
    theme.textPrimaryColor.toUpperCase() === DEFAULT_BRAND_THEME.textPrimaryColor &&
    theme.textSecondaryColor.toUpperCase() === DEFAULT_BRAND_THEME.textSecondaryColor;

  if (isDefaultPalette) {
    styleEl.textContent = '';
    return;
  }

  styleEl.textContent = `
    body { background-color: ${theme.backgroundColor} !important; color: ${theme.textPrimaryColor} !important; }
    .bg-\\[\\#123D32\\], .bg-\\[\\#0E3128\\], .bg-\\[\\#0D2E25\\] { background-color: ${theme.primaryColor} !important; }
    .text-\\[\\#123D32\\] { color: ${theme.primaryColor} !important; }
    .border-\\[\\#123D32\\] { border-color: ${theme.primaryColor} !important; }
    .bg-\\[\\#16845B\\] { background-color: ${theme.secondaryColor} !important; }
    .text-\\[\\#16845B\\] { color: ${theme.secondaryColor} !important; }
    .border-\\[\\#16845B\\] { border-color: ${theme.secondaryColor} !important; }
    .bg-\\[\\#075B3D\\] { background-color: ${theme.deepAccentColor} !important; }
    .text-\\[\\#075B3D\\] { color: ${theme.deepAccentColor} !important; }
    .border-\\[\\#075B3D\\] { border-color: ${theme.deepAccentColor} !important; }
    .bg-\\[\\#F6F7F3\\] { background-color: ${theme.backgroundColor} !important; }
    .bg-\\[\\#E9F6EE\\], .bg-\\[\\#D9F2E4\\] { background-color: ${theme.lightMintColor} !important; }
    .text-\\[\\#D9F2E4\\] { color: ${theme.lightMintColor} !important; }
    .text-\\[\\#6EE7B7\\], .text-\\[\\#34D399\\] { color: ${theme.mintAccentColor} !important; }
    .bg-\\[\\#6EE7B7\\] { background-color: ${theme.mintAccentColor} !important; }
    .text-\\[\\#D9A441\\] { color: ${theme.accentGoldColor} !important; }
    .bg-\\[\\#D9A441\\] { background-color: ${theme.accentGoldColor} !important; }
    .text-\\[\\#17211D\\] { color: ${theme.textPrimaryColor} !important; }
    .text-\\[\\#5B6862\\], .text-\\[\\#65716B\\] { color: ${theme.textSecondaryColor} !important; }
    .ogl-exec-sidebar {
      background-color: ${theme.primaryColor} !important;
      background-image: linear-gradient(180deg, ${theme.primaryColor} 0%, ${theme.deepAccentColor} 100%) !important;
    }
    .ogl-hero-gradient {
      background-color: ${theme.primaryColor} !important;
      background-image:
        radial-gradient(ellipse 65% 55% at 15% 20%, rgba(${sRgb}, 0.24) 0%, transparent 60%),
        linear-gradient(135deg, ${theme.primaryColor} 0%, ${theme.deepAccentColor} 65%, ${theme.secondaryColor} 100%) !important;
    }
    .ogl-gloss-primary {
      background-color: ${theme.deepAccentColor} !important;
      background-image: linear-gradient(180deg, ${theme.secondaryColor} 0%, ${theme.deepAccentColor} 100%) !important;
      border-color: ${theme.deepAccentColor} !important;
    }
    .ogl-gloss-primary:hover:not(:disabled) {
      background-color: ${theme.primaryColor} !important;
      background-image: linear-gradient(180deg, ${theme.deepAccentColor} 0%, ${theme.primaryColor} 100%) !important;
    }
    .ogl-gloss-forest {
      background-color: ${theme.primaryColor} !important;
      background-image: linear-gradient(180deg, ${theme.primaryColor} 0%, ${theme.deepAccentColor} 100%) !important;
    }
    .ogl-public-canvas {
      background-color: ${theme.backgroundColor} !important;
    }
    .ogl-panel {
      background-color: ${theme.surfaceColor} !important;
    }
    .ogl-compliance-callout {
      border-left-color: ${theme.accentGoldColor} !important;
    }
    .ogl-estate-hero {
      background-color: ${theme.primaryColor} !important;
      background-image:
        linear-gradient(90deg, rgba(${pRgb}, 0.62) 0%, rgba(${pRgb}, 0) 70%),
        linear-gradient(180deg, rgba(${pRgb}, 0.35) 0%, rgba(${pRgb}, 0.72) 35%, rgba(${pRgb}, 0.90) 70%, ${theme.primaryColor} 100%),
        url('/images/estate-hero.jpg') !important;
    }
  `;
}

interface BrandThemeContextValue {
  brand: PlatformBrandTheme;
  refreshBrand: () => Promise<void>;
  applyBrand: (next: PlatformBrandTheme) => void;
}

const BrandThemeContext = createContext<BrandThemeContextValue>({
  brand: DEFAULT_BRAND_THEME,
  refreshBrand: async () => {},
  applyBrand: () => {},
});

function loadCachedBrand(): PlatformBrandTheme {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.primaryColor) return { ...DEFAULT_BRAND_THEME, ...parsed };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_BRAND_THEME;
}

export const BrandThemeProvider: React.FC<{
  apiBaseUrl: string;
  children: React.ReactNode;
}> = ({ apiBaseUrl, children }) => {
  const [brand, setBrand] = useState<PlatformBrandTheme>(() => {
    const initial = loadCachedBrand();
    applyBrandThemeToDocument(initial);
    return initial;
  });

  const applyBrand = useCallback((next: PlatformBrandTheme) => {
    const merged = { ...DEFAULT_BRAND_THEME, ...next };
    setBrand(merged);
    applyBrandThemeToDocument(merged);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // ignore
    }
  }, []);

  const refreshBrand = useCallback(async () => {
    try {
      const base = apiBaseUrl.replace(/\/$/, '');
      const res = await fetch(`${base}/system/branding`, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return;
      const json = await res.json();
      const data = json?.data;
      if (data && data.primaryColor) {
        applyBrand(data);
      }
    } catch {
      // keep cached or default theme
    }
  }, [apiBaseUrl, applyBrand]);

  useEffect(() => {
    void refreshBrand();
  }, [refreshBrand]);

  return (
    <BrandThemeContext.Provider value={{ brand, refreshBrand, applyBrand }}>
      {children}
    </BrandThemeContext.Provider>
  );
};

export function useBrandTheme() {
  return useContext(BrandThemeContext);
}
