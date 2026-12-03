import React from 'react';
import { useBrandTheme } from './BrandThemeContext';

export interface BrandLogoProps {
  variant?: 'horizontal' | 'stacked' | 'icon-only';
  theme?: 'light' | 'dark' | 'monochrome';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'horizontal',
  theme = 'light',
  size = 'md',
  className = '',
}) => {
  const { brand } = useBrandTheme();
  const iconDim = size === 'sm' ? 28 : size === 'lg' ? 42 : 34;
  const textClass =
    size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-[21px]';

  const roofPrimary =
    theme === 'dark'
      ? brand.mintAccentColor || '#34D399'
      : theme === 'monochrome'
        ? 'currentColor'
        : brand.secondaryColor || '#16845B';
  const houseBase =
    theme === 'dark'
      ? '#FFFFFF'
      : theme === 'monochrome'
        ? 'currentColor'
        : brand.primaryColor || '#123D32';
  const wordColor =
    theme === 'dark'
      ? '#FFFFFF'
      : theme === 'monochrome'
        ? 'currentColor'
        : brand.textPrimaryColor || '#17211D';

  const brandName = brand.brandName || 'Oga-Landlord';
  const useCustomLogo = brand.logoMode === 'custom' && Boolean(brand.customLogoUrl);

  const iconEl = useCustomLogo ? (
    <img
      src={brand.customLogoUrl!}
      alt={`${brandName} logo`}
      width={iconDim}
      height={iconDim}
      style={{ width: iconDim, height: iconDim }}
      className="object-contain rounded-md shrink-0"
    />
  ) : (
    <svg
      width={iconDim}
      height={iconDim}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      {/* Uniform Oga-Landlord geometric house silhouette with upward-growth roof peak */}
      <path
        d="M5 19.5L20 6.5L35 19.5"
        stroke={roofPrimary}
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M27.5 8.5H33.5V14.5"
        stroke={roofPrimary}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 18.5V33.5H16.8V24.8C16.8 23.6954 17.6954 22.8 18.8 22.8H21.2C22.3046 22.8 23.2 23.6954 23.2 24.8V33.5H30.5V18.5"
        fill={houseBase}
      />
    </svg>
  );

  if (variant === 'icon-only') {
    return <span className={`inline-flex items-center ${className}`}>{iconEl}</span>;
  }

  return (
    <span
      className={`inline-flex ${
        variant === 'stacked' ? 'flex-col items-center gap-1.5' : 'items-center gap-2.5'
      } select-none ${className}`}
    >
      {iconEl}
      <span
        style={{ color: wordColor }}
        className={`font-extrabold tracking-tight leading-none ${textClass}`}
      >
        {brandName}
        <sup className="text-[10px] font-semibold ml-0.5 opacity-75">®</sup>
      </span>
    </span>
  );
};
