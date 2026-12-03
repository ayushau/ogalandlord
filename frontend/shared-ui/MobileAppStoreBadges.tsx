import React from 'react';

export const DEFAULT_GOOGLE_PLAY_URL =
  'https://play.google.com/store/apps/details?id=ng.ogalandlord.app';
export const DEFAULT_APPLE_APP_STORE_URL =
  'https://apps.apple.com/app/ogalandlord/id6730000000';

/**
 * Iconic Android Robot Mascot ("Bugdroid") in signature Android green (#3DDC84).
 * Pure inline SVG (safe for shared-ui without external icon dependencies).
 */
export const AndroidMascotIcon: React.FC<{ className?: string }> = ({
  className = 'w-6 h-6 shrink-0',
}) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    {/* Antennae */}
    <line
      x1="8.3"
      y1="4.4"
      x2="6.6"
      y2="1.8"
      stroke="#3DDC84"
      strokeWidth="1.35"
      strokeLinecap="round"
    />
    <line
      x1="15.7"
      y1="4.4"
      x2="17.4"
      y2="1.8"
      stroke="#3DDC84"
      strokeWidth="1.35"
      strokeLinecap="round"
    />
    {/* Head Dome */}
    <path d="M6.55 9.1C6.55 6.05 8.99 3.6 12 3.6C15.01 3.6 17.45 6.05 17.45 9.1H6.55Z" fill="#3DDC84" />
    {/* Eyes */}
    <circle cx="9.5" cy="6.75" r="0.82" fill="#111827" />
    <circle cx="14.5" cy="6.75" r="0.82" fill="#111827" />
    {/* Torso */}
    <path
      d="M6.55 9.95H17.45V16.85C17.45 17.65 16.8 18.3 16 18.3H8C7.2 18.3 6.55 17.65 6.55 16.85V9.95Z"
      fill="#3DDC84"
    />
    {/* Arms */}
    <rect x="3.2" y="10.0" width="2.45" height="6.8" rx="1.22" fill="#3DDC84" />
    <rect x="18.35" y="10.0" width="2.45" height="6.8" rx="1.22" fill="#3DDC84" />
    {/* Legs */}
    <rect x="8.25" y="17.5" width="2.5" height="4.8" rx="1.25" fill="#3DDC84" />
    <rect x="13.25" y="17.5" width="2.5" height="4.8" rx="1.25" fill="#3DDC84" />
  </svg>
);

/**
 * Iconic Apple Logo in crisp vector silhouette.
 */
export const AppleBrandIcon: React.FC<{ className?: string }> = ({
  className = 'w-5 h-5 shrink-0',
}) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="currentColor"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path d="M18.71 19.5C17.88 20.74 17 21.95 15.66 21.97C14.32 22 13.89 21.18 12.37 21.18C10.84 21.18 10.37 21.95 9.1 22C7.79 22.05 6.8 20.68 5.96 19.47C4.25 17 2.94 12.45 4.7 9.39C5.57 7.87 7.13 6.91 8.82 6.88C10.1 6.86 11.32 7.75 12.1 7.75C12.89 7.75 14.37 6.68 15.92 6.84C16.57 6.87 18.39 7.1 19.56 8.82C19.47 8.88 17.39 10.1 17.41 12.63C17.44 15.65 20.06 16.66 20.09 16.67C20.06 16.74 19.67 18.11 18.71 19.5ZM13 3.5C13.73 2.67 14.94 2.04 15.94 2C16.07 3.17 15.6 4.35 14.9 5.19C14.21 6.04 13.07 6.7 11.95 6.61C11.8 5.46 12.36 4.26 13 3.5Z" />
  </svg>
);

export interface MobileAppStoreBadgesProps {
  googlePlayUrl?: string | null;
  appleAppStoreUrl?: string | null;
  variant?: 'dark' | 'glass' | 'light';
  size?: 'sm' | 'md';
  className?: string;
}

export const MobileAppStoreBadges: React.FC<MobileAppStoreBadgesProps> = ({
  googlePlayUrl,
  appleAppStoreUrl,
  variant = 'dark',
  size = 'md',
  className = '',
}) => {
  const playHref = (googlePlayUrl && googlePlayUrl.trim()) || DEFAULT_GOOGLE_PLAY_URL;
  const appleHref = (appleAppStoreUrl && appleAppStoreUrl.trim()) || DEFAULT_APPLE_APP_STORE_URL;

  const badgeStyle =
    variant === 'glass'
      ? 'bg-[#09221A]/80 hover:bg-[#09221A] text-white border border-white/25 shadow-md backdrop-blur-xs'
      : variant === 'light'
        ? 'bg-white hover:bg-[#F6F7F3] text-[#17211D] border border-[#D8DFDC] shadow-2xs'
        : 'bg-[#111827] hover:bg-black text-white border border-[#1F2937] shadow-sm';

  const eyebrowColor = variant === 'light' ? 'text-[#65716B]' : 'text-gray-300';
  const paddingCls = size === 'sm' ? 'px-3.5 py-2 rounded-xl gap-2.5' : 'px-4 py-2.5 rounded-xl gap-3';
  const titleCls = size === 'sm' ? 'text-xs font-extrabold' : 'text-sm font-extrabold';
  const iconSize = size === 'sm' ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0';

  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`}>
      <a
        href={playHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Download Oga-Landlord for Android on Google Play"
        className={`inline-flex items-center transition-all ${paddingCls} ${badgeStyle}`}
      >
        <AndroidMascotIcon className={iconSize} />
        <span className="text-left leading-tight">
          <span className={`block text-[9px] font-bold uppercase tracking-wider ${eyebrowColor}`}>
            ANDROID · GET IT ON
          </span>
          <span className={`block ${titleCls}`}>Google Play</span>
        </span>
      </a>

      <a
        href={appleHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Download Oga-Landlord for iOS on the Apple App Store"
        className={`inline-flex items-center transition-all ${paddingCls} ${badgeStyle}`}
      >
        <AppleBrandIcon className={iconSize} />
        <span className="text-left leading-tight">
          <span className={`block text-[9px] font-bold uppercase tracking-wider ${eyebrowColor}`}>
            IOS · DOWNLOAD ON THE
          </span>
          <span className={`block ${titleCls}`}>App Store</span>
        </span>
      </a>
    </div>
  );
};
