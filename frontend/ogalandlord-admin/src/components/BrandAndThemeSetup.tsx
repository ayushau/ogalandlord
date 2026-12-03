import React, { useEffect, useRef, useState } from 'react';
import { resolveRuntimeApiBase } from '@shared-ui/runtimeConfig';
import { Check, Palette, RotateCcw, Save, Sparkles, Upload } from 'lucide-react';
import {
  DEFAULT_BRAND_THEME,
  PlatformBrandTheme,
  useBrandTheme,
} from '@shared-ui/BrandThemeContext';
import { BrandLogo } from '@shared-ui/BrandLogo';

const THEME_PRESETS: Array<{
  id: string;
  label: string;
  note: string;
  patch: Partial<PlatformBrandTheme>;
}> = [
  {
    id: 'default',
    label: 'Oga-Landlord Executive Forest (Default)',
    note: 'Current production design theme',
    patch: { ...DEFAULT_BRAND_THEME },
  },
  {
    id: 'royal-navy',
    label: 'Royal Institutional Navy',
    note: 'Deep navy primary with teal action accents',
    patch: {
      themeName: 'Royal Institutional Navy',
      primaryColor: '#102A43',
      secondaryColor: '#0F766E',
      deepAccentColor: '#0B3B4C',
      lightMintColor: '#DDF3F0',
      mintAccentColor: '#5EEAD4',
      backgroundColor: '#F4F7FA',
      surfaceColor: '#FFFFFF',
      accentGoldColor: '#D9A441',
      textPrimaryColor: '#102A43',
      textSecondaryColor: '#52606D',
    },
  },
  {
    id: 'heritage-slate',
    label: 'Heritage Slate & Emerald',
    note: 'Charcoal slate header with emerald highlights',
    patch: {
      themeName: 'Heritage Slate & Emerald',
      primaryColor: '#1E293B',
      secondaryColor: '#16845B',
      deepAccentColor: '#0F172A',
      lightMintColor: '#E2F5EC',
      mintAccentColor: '#6EE7B7',
      backgroundColor: '#F8FAFC',
      surfaceColor: '#FFFFFF',
      accentGoldColor: '#EAB308',
      textPrimaryColor: '#0F172A',
      textSecondaryColor: '#64748B',
    },
  },
  {
    id: 'burgundy-gold',
    label: 'Sovereign Burgundy & Gold',
    note: 'Warm executive estate burgundy palette',
    patch: {
      themeName: 'Sovereign Burgundy & Gold',
      primaryColor: '#4A1525',
      secondaryColor: '#9B2C3E',
      deepAccentColor: '#360F1B',
      lightMintColor: '#FBECEF',
      mintAccentColor: '#F6C177',
      backgroundColor: '#FAF7F5',
      surfaceColor: '#FFFFFF',
      accentGoldColor: '#D9A441',
      textPrimaryColor: '#231418',
      textSecondaryColor: '#6B575D',
    },
  },
];

const COLOR_FIELDS: Array<{ key: keyof PlatformBrandTheme; label: string; hint: string }> = [
  { key: 'primaryColor', label: 'Primary (Forest)', hint: 'Headers, sidebars, hero gradient' },
  { key: 'secondaryColor', label: 'Secondary (Emerald)', hint: 'Primary CTAs, active tabs, highlights' },
  { key: 'deepAccentColor', label: 'Deep Accent', hint: 'Hover states & dark borders' },
  { key: 'lightMintColor', label: 'Soft Tint', hint: 'Supporting badges & soft panels' },
  { key: 'mintAccentColor', label: 'Bright Accent', hint: 'Text/icons on dark headers' },
  { key: 'backgroundColor', label: 'Page Background', hint: 'Main canvas surface' },
  { key: 'surfaceColor', label: 'Card Surface', hint: 'Cards & content panels' },
  { key: 'accentGoldColor', label: 'Premium Gold', hint: 'Badges & premium highlights' },
  { key: 'textPrimaryColor', label: 'Primary Text', hint: 'Headlines & primary copy' },
  { key: 'textSecondaryColor', label: 'Secondary Text', hint: 'Subtitles & helper labels' },
];

export const BrandAndThemeSetup: React.FC<{
  adminFetch: <T = any>(path: string, init?: RequestInit) => Promise<T>;
  onBanner: (msg: string) => void;
}> = ({ adminFetch, onBanner }) => {
  const { brand, applyBrand } = useBrandTheme();
  const [form, setForm] = useState<PlatformBrandTheme>(brand);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    adminFetch<PlatformBrandTheme>('/admin/branding')
      .then((res) => {
        if (active && res) {
          setForm({ ...DEFAULT_BRAND_THEME, ...res });
          applyBrand(res);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [adminFetch, applyBrand]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await adminFetch<PlatformBrandTheme>('/admin/branding', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setForm({ ...DEFAULT_BRAND_THEME, ...saved });
      applyBrand(saved);
      onBanner('Brand & design theme saved and applied across Web, Admin, and Mobile.');
    } catch (e: any) {
      setError(e?.message || 'Unable to save brand theme.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setError(null);
    try {
      const def = await adminFetch<PlatformBrandTheme>('/admin/branding/reset', {
        method: 'POST',
      });
      setForm({ ...DEFAULT_BRAND_THEME, ...def });
      applyBrand(def);
      onBanner('Restored default Oga-Landlord Executive Forest design theme & uniform logo.');
    } catch (e: any) {
      setError(e?.message || 'Unable to reset brand theme.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const token = sessionStorage.getItem('ogl_admin_token') || '';
      const base = resolveRuntimeApiBase(import.meta.env.VITE_API_BASE_URL, 'http://localhost:5088/api/v1');
      const resp = await fetch(`${base}/admin/branding/upload-logo`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.success) {
        throw new Error(json?.message || 'Logo upload failed.');
      }
      const nextBrand = json.data?.branding;
      if (nextBrand) {
        setForm({ ...DEFAULT_BRAND_THEME, ...nextBrand });
        applyBrand(nextBrand);
      }
      onBanner('Custom brand logo uploaded and active across Web, Admin, and Mobile.');
    } catch (err: any) {
      setError(err?.message || 'Unable to upload logo.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div
        className="rounded-2xl text-white p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        style={{ backgroundColor: form.primaryColor }}
      >
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-extrabold">
            <Palette className="w-3.5 h-3.5" style={{ color: form.mintAccentColor }} />
            UNIFORM BRAND &amp; DESIGN THEME MODULE
          </div>
          <h2 className="text-xl font-extrabold tracking-tight">
            Platform Brand Identity, Uniform Logo &amp; Global Theme
          </h2>
          <p className="text-xs text-white/85">
            Changes saved here apply uniformly across the Web Portal, Admin Console, and Android/iOS Mobile App.
            The current Oga-Landlord Executive Forest design theme is stored as the default.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleReset()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Default
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-[#123D32] text-xs font-extrabold cursor-pointer hover:bg-[#E9F6EE] disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving…' : 'Save & Apply System-Wide'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      {/* Uniform Logo Setup + Live Preview */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#DCE5E0] p-5 space-y-4">
          <div className="text-sm font-extrabold text-[#123D32]">Uniform Logo &amp; Identity Setup</div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-[#4A5550] mb-1">Brand Name</label>
              <input
                type="text"
                value={form.brandName}
                onChange={(e) => setForm({ ...form, brandName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#DCE5E0] text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[#4A5550] mb-1">Active Theme Name</label>
              <input
                type="text"
                value={form.themeName}
                onChange={(e) => setForm({ ...form, themeName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#DCE5E0] text-xs font-semibold"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#4A5550] mb-1">Brand Tagline</label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => setForm({ ...form, tagline: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#DCE5E0] text-xs"
            />
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="block text-[11px] font-bold text-[#4A5550]">Logo Mode (Web, Admin &amp; Mobile)</label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setForm({ ...form, logoMode: 'default-web-logo' })}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                  form.logoMode === 'default-web-logo'
                    ? 'bg-[#123D32] text-white border-[#123D32]'
                    : 'bg-white text-[#17211D] border-[#DCE5E0]'
                }`}
              >
                Uniform Oga-Landlord Web Logo (Default)
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, logoMode: 'custom' })}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                  form.logoMode === 'custom'
                    ? 'bg-[#123D32] text-white border-[#123D32]'
                    : 'bg-white text-[#17211D] border-[#DCE5E0]'
                }`}
              >
                Custom Uploaded / URL Logo
              </button>
            </div>

            {form.logoMode === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  placeholder="https://... or upload an image below"
                  value={form.customLogoUrl || ''}
                  onChange={(e) => setForm({ ...form, customLogoUrl: e.target.value })}
                  className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[#DCE5E0] text-xs"
                />
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleUploadLogo(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16845B] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Uploading…' : 'Upload Logo (PNG/WebP)'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Live Light & Dark Brand Preview */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#DCE5E0] p-5 space-y-3.5">
          <div className="text-sm font-extrabold text-[#123D32] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#16845B]" />
            Live Cross-Platform Preview
          </div>

          <div
            className="rounded-xl p-4 flex items-center justify-between"
            style={{ backgroundColor: form.primaryColor }}
          >
            <BrandLogo theme="dark" size="md" />
            <span
              className="px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold"
              style={{ backgroundColor: form.secondaryColor, color: '#FFFFFF' }}
            >
              Sign Up
            </span>
          </div>

          <div
            className="rounded-xl p-4 border space-y-3"
            style={{ backgroundColor: form.backgroundColor, borderColor: '#DCE5E0' }}
          >
            <div className="flex items-center justify-between">
              <BrandLogo theme="light" size="sm" />
              <span
                className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                style={{ backgroundColor: form.lightMintColor, color: form.deepAccentColor }}
              >
                Active Theme
              </span>
            </div>
            <div
              className="rounded-lg p-3 border text-xs space-y-1"
              style={{ backgroundColor: form.surfaceColor, borderColor: '#DCE5E0' }}
            >
              <div className="font-extrabold" style={{ color: form.textPrimaryColor }}>
                {form.brandName}® — {form.themeName}
              </div>
              <div style={{ color: form.textSecondaryColor }}>{form.tagline}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Theme Presets */}
      <div className="bg-white rounded-2xl border border-[#DCE5E0] p-5 space-y-3">
        <div className="text-sm font-extrabold text-[#123D32]">Quick Theme Presets</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {THEME_PRESETS.map((preset) => {
            const selected =
              form.primaryColor.toUpperCase() === preset.patch.primaryColor?.toUpperCase() &&
              form.secondaryColor.toUpperCase() === preset.patch.secondaryColor?.toUpperCase();
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  const next = { ...form, ...preset.patch };
                  setForm(next);
                  applyBrand(next);
                }}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer space-y-2 ${
                  selected ? 'border-[#16845B] ring-2 ring-[#16845B]/25 bg-[#F6FBF8]' : 'border-[#DCE5E0] hover:border-[#9CC3B0]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-md border border-black/10" style={{ backgroundColor: preset.patch.primaryColor }} />
                    <span className="w-5 h-5 rounded-md border border-black/10" style={{ backgroundColor: preset.patch.secondaryColor }} />
                    <span className="w-5 h-5 rounded-md border border-black/10" style={{ backgroundColor: preset.patch.lightMintColor }} />
                  </div>
                  {selected && <Check className="w-4 h-4 text-[#16845B]" />}
                </div>
                <div className="text-xs font-extrabold text-[#17211D]">{preset.label}</div>
                <div className="text-[11px] text-[#65716B]">{preset.note}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Full Colour Token Editor */}
      <div className="bg-white rounded-2xl border border-[#DCE5E0] p-5 space-y-3">
        <div className="text-sm font-extrabold text-[#123D32]">Design Theme Colour Tokens</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {COLOR_FIELDS.map(({ key, label, hint }) => {
            const val = String(form[key] || '#123D32');
            return (
              <div key={key} className="rounded-xl border border-[#E6ECE8] p-3 space-y-1.5">
                <div className="text-[11px] font-bold text-[#17211D]">{label}</div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={val}
                    onChange={(e) => {
                      const next = { ...form, [key]: e.target.value.toUpperCase() };
                      setForm(next);
                      applyBrand(next);
                    }}
                    className="w-8 h-8 rounded cursor-pointer border border-[#DCE5E0]"
                  />
                  <input
                    type="text"
                    value={val}
                    onChange={(e) => setForm({ ...form, [key]: e.target.value.toUpperCase() })}
                    className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-[#DCE5E0] text-xs font-mono"
                  />
                </div>
                <div className="text-[10px] text-[#65716B]">{hint}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
