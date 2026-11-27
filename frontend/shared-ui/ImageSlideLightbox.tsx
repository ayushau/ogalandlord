import React, { useEffect, useState } from 'react';

const IconClose = () => (
  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </svg>
);

const IconPrev = () => (
  <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="m15 18-6-6 6-6" />
  </svg>
);

const IconNext = () => (
  <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="m9 18 6-6-6-6" />
  </svg>
);

const IconExternal = () => (
  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M15 3h6v6" />
    <path d="M10 14 21 3" />
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
  </svg>
);

const IconExpand = () => (
  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" x2="14" y1="3" y2="10" />
    <line x1="3" x2="10" y1="21" y2="14" />
  </svg>
);

const IconShrink = () => (
  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="4 14 10 14 10 20" />
    <polyline points="20 10 14 10 14 4" />
    <line x1="14" x2="21" y1="10" y2="3" />
    <line x1="3" x2="10" y1="21" y2="14" />
  </svg>
);

export interface ImageSlideLightboxProps {
  open: boolean;
  images: string[];
  initialIndex?: number;
  title?: string;
  subtitle?: string;
  sourceUrl?: string;
  onClose: () => void;
}

export const ImageSlideLightbox: React.FC<ImageSlideLightboxProps> = ({
  open,
  images,
  initialIndex = 0,
  title,
  subtitle,
  sourceUrl,
  onClose,
}) => {
  const validImages = (images || []).filter(Boolean);
  const [currentIndex, setCurrentIndex] = useState<number>(initialIndex);
  const [zoomed, setZoomed] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      const clamped = Math.max(0, Math.min(initialIndex, Math.max(0, validImages.length - 1)));
      setCurrentIndex(clamped);
      setZoomed(false);
    }
  }, [open, initialIndex, validImages.length]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' && validImages.length > 1) {
        setZoomed(false);
        setCurrentIndex((prev) => (prev + 1) % validImages.length);
      } else if (e.key === 'ArrowLeft' && validImages.length > 1) {
        setZoomed(false);
        setCurrentIndex((prev) => (prev - 1 + validImages.length) % validImages.length);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, validImages.length, onClose]);

  if (!open || validImages.length === 0) return null;

  const activeUrl = validImages[currentIndex] || validImages[0];

  const goPrev = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setZoomed(false);
    setCurrentIndex((prev) => (prev - 1 + validImages.length) % validImages.length);
  };

  const goNext = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setZoomed(false);
    setCurrentIndex((prev) => (prev + 1) % validImages.length);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Property Photo Slideshow'}
      onClick={onClose}
      className="fixed inset-0 z-[140] bg-black/92 backdrop-blur-xs flex flex-col justify-between select-none"
    >
      {/* Top Header Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="px-4 sm:px-6 py-3.5 bg-gradient-to-b from-black/85 to-transparent flex flex-wrap items-center justify-between gap-3 text-white"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-0.5 rounded-full bg-[#16845B] text-white text-xs font-extrabold tabular-nums shrink-0">
              Slide {currentIndex + 1} / {validImages.length}
            </span>
            {title && (
              <h3 className="font-bold text-sm sm:text-base text-white truncate">{title}</h3>
            )}
          </div>
          {subtitle && (
            <p className="text-xs text-white/75 truncate mt-0.5">{subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/22 text-white text-xs font-semibold transition-colors"
            >
              Original Advert <IconExternal />
            </a>
          )}
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            title={zoomed ? 'Fit to screen' : 'Zoom photo'}
            className="p-2 rounded-xl bg-white/12 hover:bg-white/22 text-white cursor-pointer transition-colors"
          >
            {zoomed ? <IconShrink /> : <IconExpand />}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-red-600/80 text-white text-xs font-bold cursor-pointer transition-colors"
          >
            <IconClose /> Close
          </button>
        </div>
      </div>

      {/* Center Full-Screen Image Stage */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex-1 flex items-center justify-center px-3 sm:px-14 py-2 overflow-auto"
      >
        {validImages.length > 1 && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous photo"
            className="absolute left-3 sm:left-5 z-10 w-11 h-11 rounded-full bg-black/65 hover:bg-[#16845B] border border-white/20 text-white flex items-center justify-center cursor-pointer shadow-lg transition-colors"
          >
            <IconPrev />
          </button>
        )}

        <img
          src={activeUrl}
          alt={title ? `${title} — Photo ${currentIndex + 1}` : `Photo ${currentIndex + 1}`}
          referrerPolicy="no-referrer"
          onClick={() => setZoomed((z) => !z)}
          className={`rounded-xl shadow-2xl transition-transform duration-200 cursor-zoom-in ${
            zoomed
              ? 'max-w-none max-h-none scale-125 cursor-zoom-out'
              : 'max-h-[74vh] max-w-[90vw] object-contain'
          }`}
        />

        {validImages.length > 1 && (
          <button
            type="button"
            onClick={goNext}
            aria-label="Next photo"
            className="absolute right-3 sm:right-5 z-10 w-11 h-11 rounded-full bg-black/65 hover:bg-[#16845B] border border-white/20 text-white flex items-center justify-center cursor-pointer shadow-lg transition-colors"
          >
            <IconNext />
          </button>
        )}
      </div>

      {/* Bottom Thumbnail Strip */}
      {validImages.length > 1 && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="px-4 py-3 bg-black/80 border-t border-white/10 flex items-center justify-center gap-2 overflow-x-auto"
        >
          {validImages.map((imgUrl, idx) => (
            <button
              key={`${imgUrl}-${idx}`}
              type="button"
              onClick={() => {
                setZoomed(false);
                setCurrentIndex(idx);
              }}
              className={`relative w-16 h-12 rounded-lg overflow-hidden shrink-0 border-2 cursor-pointer transition-all ${
                idx === currentIndex
                  ? 'border-[#34D399] ring-2 ring-[#16845B] opacity-100 scale-105'
                  : 'border-white/20 opacity-60 hover:opacity-95'
              }`}
            >
              <img
                src={imgUrl}
                alt={`Thumbnail ${idx + 1}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 text-[9px] font-bold text-white">
                #{idx + 1}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
