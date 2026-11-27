export const BrandColors = {
  forestGreen: '#123D32',
  deepGreen: '#075B3D',
  emeraldGreen: '#16845B',
  lightMint: '#D9F2E4',
  warmIvory: '#F6F7F3',
  pureWhite: '#FFFFFF',
  mutedGold: '#D9A441',
  charcoal: '#17211D',
  slateGrey: '#65716B',
  success: '#16845B',
  warning: '#D99A27',
  error: '#C94B4B',
  info: '#3977B8',
} as const;

export function formatNaira(amount: number | null | undefined, showDecimals = false): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(amount);
}

export function formatCompactNaira(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  const abs = Math.abs(amount);
  if (abs >= 1_000_000) {
    const val = (amount / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 1);
    return `₦${val}m`;
  }
  if (abs >= 1_000) {
    return `₦${Math.round(amount / 1_000)}k`;
  }
  return `₦${amount}`;
}

export type PriceClassificationType = 'Low' | 'Moderate' | 'High' | 'VeryHigh' | 'InsufficientData';
export type ConfidenceType = 'High' | 'Medium' | 'Low' | 'InsufficientData';

export const ClassificationMeta: Record<
  PriceClassificationType,
  { label: string; badgeBg: string; badgeText: string; ring: string; description: string }
> = {
  Low: {
    label: 'Low (Below Market)',
    badgeBg: '#E0F7EF',
    badgeText: '#0D7A5F',
    ring: '#A7F3D0',
    description: 'More than 15% below comparable local median — verify condition & terms.',
  },
  Moderate: {
    label: 'Moderate',
    badgeBg: '#16845B',
    badgeText: '#FFFFFF',
    ring: '#16845B',
    description: 'Within ±15% of comparable properties in this neighbourhood.',
  },
  High: {
    label: 'High',
    badgeBg: '#FEF3C7',
    badgeText: '#92400E',
    ring: '#FCD34D',
    description: '15% to 30% above comparable local median — check value justification.',
  },
  VeryHigh: {
    label: 'Very High',
    badgeBg: '#FEE2E2',
    badgeText: '#991B1B',
    ring: '#FCA5A5',
    description: 'Over 30% above comparable local median.',
  },
  InsufficientData: {
    label: 'Insufficient Market Data',
    badgeBg: '#F1F5F9',
    badgeText: '#475569',
    ring: '#CBD5E1',
    description: 'Not enough verified local comparables to compute an authoritative benchmark.',
  },
};
