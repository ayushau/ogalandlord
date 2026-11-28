/**
 * Official OgaLandLord Brand Palette & Design Tokens
 * Exact 1-to-1 match with frontend/shared-ui/tokens.css
 */
export const COLORS = {
  // Primary Brand Greens
  forest: '#123D32',
  deepGreen: '#075B3D',
  emerald: '#16845B',
  emeraldHover: '#116B49',
  lightMint: '#D9F2E4',
  softMint: '#E9F6EE',
  mintAccent: '#6EE7B7',

  // Surfaces & Neutrals
  warmIvory: '#F6F7F3',
  warmSand: '#F7F3EA',
  cardBg: '#FFFFFF',
  subtleSurface: '#FAFBF9',
  white: '#FFFFFF',

  // Accents & Typography
  mutedGold: '#D9A441',
  charcoal: '#17211D',
  slate: '#65716B',
  mutedText: '#7D8983',
  border: '#E2E7E4',
  inputBorder: '#D8DFDC',

  // Functional Feedback Colours
  success: '#16845B',
  successBg: '#E9F6EE',
  warning: '#D99A27',
  warningBg: '#FEF7E6',
  error: '#C94B4B',
  errorBg: '#FDF2F2',
  info: '#3977B8',
  infoBg: '#EEF5FC',
} as const;

export const formatNaira = (amount?: number | string | null): string => {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₦0';
  return `₦${Math.round(num).toLocaleString('en-NG')}`;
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
