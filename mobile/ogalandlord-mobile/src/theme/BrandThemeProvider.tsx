import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { mobileApiFetch } from '../lib/api';
import { applyMobileBrandColors } from './colors';

export interface MobileBrandTheme {
  brandName: string;
  tagline: string;
  logoMode: 'default-web-logo' | 'custom';
  customLogoUrl?: string | null;
  themeName: string;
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

export const DEFAULT_MOBILE_BRAND_THEME: MobileBrandTheme = {
  brandName: 'Oga-Landlord',
  tagline: 'Property & Rental Intelligence',
  logoMode: 'default-web-logo',
  customLogoUrl: null,
  themeName: 'Oga-Landlord Executive Forest (Default)',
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
  updatedAtUtc: null,
};

const STORAGE_KEY = 'ogl_mobile_brand_theme_v1';

interface BrandThemeContextValue {
  brand: MobileBrandTheme;
  themeVersion: number;
  refreshBrandTheme: () => Promise<void>;
}

const BrandThemeContext = createContext<BrandThemeContextValue>({
  brand: DEFAULT_MOBILE_BRAND_THEME,
  themeVersion: 0,
  refreshBrandTheme: async () => {},
});

function normalizeTheme(raw: Partial<MobileBrandTheme> | null | undefined): MobileBrandTheme {
  if (!raw || typeof raw !== 'object') return DEFAULT_MOBILE_BRAND_THEME;
  return {
    brandName: raw.brandName?.trim() || DEFAULT_MOBILE_BRAND_THEME.brandName,
    tagline: raw.tagline?.trim() || DEFAULT_MOBILE_BRAND_THEME.tagline,
    logoMode: raw.logoMode === 'custom' && raw.customLogoUrl ? 'custom' : 'default-web-logo',
    customLogoUrl: raw.customLogoUrl || null,
    themeName: raw.themeName?.trim() || DEFAULT_MOBILE_BRAND_THEME.themeName,
    primaryColor: raw.primaryColor || DEFAULT_MOBILE_BRAND_THEME.primaryColor,
    secondaryColor: raw.secondaryColor || DEFAULT_MOBILE_BRAND_THEME.secondaryColor,
    deepAccentColor: raw.deepAccentColor || DEFAULT_MOBILE_BRAND_THEME.deepAccentColor,
    lightMintColor: raw.lightMintColor || DEFAULT_MOBILE_BRAND_THEME.lightMintColor,
    mintAccentColor: raw.mintAccentColor || DEFAULT_MOBILE_BRAND_THEME.mintAccentColor,
    backgroundColor: raw.backgroundColor || DEFAULT_MOBILE_BRAND_THEME.backgroundColor,
    surfaceColor: raw.surfaceColor || DEFAULT_MOBILE_BRAND_THEME.surfaceColor,
    accentGoldColor: raw.accentGoldColor || DEFAULT_MOBILE_BRAND_THEME.accentGoldColor,
    textPrimaryColor: raw.textPrimaryColor || DEFAULT_MOBILE_BRAND_THEME.textPrimaryColor,
    textSecondaryColor: raw.textSecondaryColor || DEFAULT_MOBILE_BRAND_THEME.textSecondaryColor,
    isDefault: Boolean(raw.isDefault),
    updatedAtUtc: raw.updatedAtUtc || null,
  };
}

function hexToRgbaTriplet(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '18,61,50';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r},${g},${b}`;
}

function applyWebCssVariablesIfNeeded(theme: MobileBrandTheme): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--ogl-primary', theme.primaryColor);
  root.style.setProperty('--ogl-secondary', theme.secondaryColor);
  root.style.setProperty('--ogl-deep', theme.deepAccentColor);
  root.style.setProperty('--ogl-light-mint', theme.lightMintColor);
  root.style.setProperty('--ogl-mint-accent', theme.mintAccentColor);
  root.style.setProperty('--ogl-surface', theme.backgroundColor);
  root.style.setProperty('--ogl-card', theme.surfaceColor);
  root.style.setProperty('--ogl-gold', theme.accentGoldColor);
  root.style.setProperty('--ogl-text', theme.textPrimaryColor);
  root.style.setProperty('--ogl-muted', theme.textSecondaryColor);

  // Override react-native-web StyleSheet atomic rules for the default Executive Forest tokens
  // so every screen (Landing, Auth, Landlord, Tenant) adopts the live Admin theme immediately.
  const styleId = 'ogl-mobile-dynamic-brand-theme';
  let overrideEl = document.getElementById(styleId) as HTMLStyleElement | null;
  if (!overrideEl) {
    overrideEl = document.createElement('style');
    overrideEl.id = styleId;
    document.head.appendChild(overrideEl);
  }

  const isDefault =
    theme.primaryColor.toUpperCase() === DEFAULT_MOBILE_BRAND_THEME.primaryColor &&
    theme.secondaryColor.toUpperCase() === DEFAULT_MOBILE_BRAND_THEME.secondaryColor &&
    theme.deepAccentColor.toUpperCase() === DEFAULT_MOBILE_BRAND_THEME.deepAccentColor &&
    theme.lightMintColor.toUpperCase() === DEFAULT_MOBILE_BRAND_THEME.lightMintColor &&
    theme.mintAccentColor.toUpperCase() === DEFAULT_MOBILE_BRAND_THEME.mintAccentColor &&
    theme.backgroundColor.toUpperCase() === DEFAULT_MOBILE_BRAND_THEME.backgroundColor &&
    theme.surfaceColor.toUpperCase() === DEFAULT_MOBILE_BRAND_THEME.surfaceColor &&
    theme.accentGoldColor.toUpperCase() === DEFAULT_MOBILE_BRAND_THEME.accentGoldColor &&
    theme.textPrimaryColor.toUpperCase() === DEFAULT_MOBILE_BRAND_THEME.textPrimaryColor &&
    theme.textSecondaryColor.toUpperCase() === DEFAULT_MOBILE_BRAND_THEME.textSecondaryColor;

  if (isDefault) {
    overrideEl.textContent = '';
    return;
  }

  const replacements: Array<[RegExp, string]> = [
    [/rgba\(\s*18\s*,\s*61\s*,\s*50\s*,\s*1(?:\.00?)?\s*\)/gi, theme.primaryColor],
    [/rgb\(\s*18\s*,\s*61\s*,\s*50\s*\)/gi, theme.primaryColor],
    [/#123D32/gi, theme.primaryColor],
    [/#174B3E/gi, theme.primaryColor],
    [/#0E3128/gi, theme.deepAccentColor],
    [/rgba\(\s*22\s*,\s*132\s*,\s*91\s*,\s*1(?:\.00?)?\s*\)/gi, theme.secondaryColor],
    [/rgb\(\s*22\s*,\s*132\s*,\s*91\s*\)/gi, theme.secondaryColor],
    [/#16845B/gi, theme.secondaryColor],
    [/rgba\(\s*7\s*,\s*91\s*,\s*61\s*,\s*1(?:\.00?)?\s*\)/gi, theme.deepAccentColor],
    [/rgb\(\s*7\s*,\s*91\s*,\s*61\s*\)/gi, theme.deepAccentColor],
    [/#075B3D/gi, theme.deepAccentColor],
    [/#0D6E4A/gi, theme.deepAccentColor],
    [/rgba\(\s*217\s*,\s*242\s*,\s*228\s*,\s*1(?:\.00?)?\s*\)/gi, theme.lightMintColor],
    [/rgba\(\s*233\s*,\s*246\s*,\s*238\s*,\s*1(?:\.00?)?\s*\)/gi, theme.lightMintColor],
    [/#D9F2E4/gi, theme.lightMintColor],
    [/#E9F6EE/gi, theme.lightMintColor],
    [/rgba\(\s*110\s*,\s*231\s*,\s*183\s*,\s*1(?:\.00?)?\s*\)/gi, theme.mintAccentColor],
    [/#6EE7B7/gi, theme.mintAccentColor],
    [/rgba\(\s*246\s*,\s*247\s*,\s*243\s*,\s*1(?:\.00?)?\s*\)/gi, theme.backgroundColor],
    [/#F6F7F3/gi, theme.backgroundColor],
    [/rgba\(\s*217\s*,\s*164\s*,\s*65\s*,\s*1(?:\.00?)?\s*\)/gi, theme.accentGoldColor],
    [/#D9A441/gi, theme.accentGoldColor],
    [/rgba\(\s*23\s*,\s*33\s*,\s*29\s*,\s*1(?:\.00?)?\s*\)/gi, theme.textPrimaryColor],
    [/rgba\(\s*91\s*,\s*104\s*,\s*98\s*,\s*1(?:\.00?)?\s*\)/gi, theme.textSecondaryColor],
  ];

  const emitOverrides = () => {
    const rnSheet = document.getElementById('react-native-stylesheet') as HTMLStyleElement | null;
    if (!rnSheet?.sheet || !overrideEl) return;
    const out: string[] = [
      `body, #root { background-color: ${theme.backgroundColor} !important; }`,
    ];
    try {
      const rules = rnSheet.sheet.cssRules;
      for (let i = 0; i < rules.length; i++) {
        const cssText = rules[i].cssText;
        let replaced = cssText;
        let changed = false;
        for (const [pattern, target] of replacements) {
          if (pattern.test(replaced)) {
            pattern.lastIndex = 0;
            replaced = replaced.replace(pattern, target);
            changed = true;
          }
        }
        if (changed) {
          // Ensure override beats atomic class specificity
          out.push(replaced.replace(/;(\s*})/, ' !important;$1'));
        }
      }
    } catch {
      // ignore stylesheet access errors
    }
    const pRgb = hexToRgbaTriplet(theme.primaryColor);
    out.push(
      `[style*="rgba(18, 61, 50"] { background-color: rgba(${pRgb}, 0.85) !important; }`
    );
    overrideEl.textContent = out.join('\n');
  };

  emitOverrides();
  // Re-run briefly after initial React Native Web mount so lazily inserted atomic rules are also covered
  setTimeout(emitOverrides, 250);
  setTimeout(emitOverrides, 900);
}

export const BrandThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [brand, setBrand] = useState<MobileBrandTheme>(DEFAULT_MOBILE_BRAND_THEME);
  const [themeVersion, setThemeVersion] = useState(0);

  const commitTheme = useCallback((next: MobileBrandTheme) => {
    applyMobileBrandColors(next);
    applyWebCssVariablesIfNeeded(next);
    setBrand(next);
    setThemeVersion((v) => v + 1);
  }, []);

  const refreshBrandTheme = useCallback(async () => {
    try {
      const payload = await mobileApiFetch<Partial<MobileBrandTheme>>('/system/branding', {
        skipAuth: true,
      });
      if (payload) {
        const normalized = normalizeTheme(payload);
        commitTheme(normalized);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalized)).catch(() => {});
      }
    } catch {
      // Keep cached or default Executive Forest theme silently
    }
  }, [commitTheme]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const cached = await AsyncStorage.getItem(STORAGE_KEY);
        if (cached && active) {
          const parsed = normalizeTheme(JSON.parse(cached));
          commitTheme(parsed);
        }
      } catch {
        // Ignore corrupt cache
      }
      if (active) {
        await refreshBrandTheme();
      }
    })();

    return () => {
      active = false;
    };
  }, [commitTheme, refreshBrandTheme]);

  return (
    <BrandThemeContext.Provider value={{ brand, themeVersion, refreshBrandTheme }}>
      {children}
    </BrandThemeContext.Provider>
  );
};

export function useBrandTheme(): BrandThemeContextValue {
  return useContext(BrandThemeContext);
}
