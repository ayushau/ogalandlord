import React, { useEffect, useState } from 'react';

export interface ActionButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void | Promise<any>;
  loading?: boolean;
  loadingText?: string;
  variant?: 'primary' | 'forest' | 'outline' | 'tertiary' | 'danger' | 'mint';
  size?: 'xs' | 'sm' | 'md';
}

export const ActionButton: React.FC<ActionButtonProps> = ({
  onClick,
  loading = false,
  loadingText,
  variant = 'primary',
  size = 'sm',
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}) => {
  const [internalBusy, setInternalBusy] = useState(false);
  const isBusy = loading || internalBusy;

  const variantClasses: Record<string, string> = {
    primary: 'ogl-gloss-primary text-white border border-[#054830]',
    forest: 'ogl-gloss-forest text-white border border-[#0D2E25]',
    outline:
      'bg-white hover:bg-[#F6F7F3] text-[#075B3D] border border-[#8AB5A2] shadow-[0_1px_1px_rgba(18,61,50,0.04)]',
    tertiary: 'bg-transparent hover:bg-[#E9F6EE]/60 text-[#075B3D] border border-transparent',
    danger: 'bg-white hover:bg-[#FDF2F2] text-[#C94B4B] border border-[#E5B8B8]',
    mint: 'bg-[#E9F6EE] hover:bg-[#D9F2E4] text-[#075B3D] border border-[#B7E1C9]',
  };

  const sizeClasses: Record<string, string> = {
    xs: 'min-h-[32px] px-2.5 py-1 text-[11.5px] rounded-[6px] gap-1',
    sm: 'min-h-[38px] px-3.5 py-1.5 text-xs rounded-[6px] gap-1.5',
    md: 'min-h-[42px] px-4.5 py-2 text-sm rounded-[6px] gap-2',
  };

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (isBusy || disabled || !onClick) return;
    const started = Date.now();
    try {
      const maybePromise = onClick(e);
      if (maybePromise && typeof (maybePromise as Promise<any>).then === 'function') {
        setInternalBusy(true);
        await maybePromise;
        const elapsed = Date.now() - started;
        if (elapsed < 220) {
          await new Promise((r) => setTimeout(r, 220 - elapsed));
        }
      }
    } finally {
      setInternalBusy(false);
    }
  };

  return (
    <button
      type={type}
      disabled={disabled || isBusy}
      aria-busy={isBusy}
      data-has-custom-spinner="true"
      onClick={onClick ? handleClick : undefined}
      className={`inline-flex items-center justify-center font-semibold cursor-pointer select-none ${variantClasses[variant]} ${sizeClasses[size]} ${
        isBusy ? 'opacity-80 cursor-wait ring-2 ring-[#16845B]/30' : ''
      } ${className}`}
      {...rest}
    >
      {isBusy && (
        <svg
          className="animate-spin h-3.5 w-3.5 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="3"
          />
          <path
            className="opacity-90"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
          />
        </svg>
      )}
      <span className="inline-flex items-center justify-center gap-1.5 leading-snug">
        {isBusy && loadingText ? loadingText : children}
      </span>
    </button>
  );
};

/**
 * Automatically decorates ANY clicked <button> or submitted <form> button with
 * unmistakable action-in-progress visual state (`data-action-busy="true"`) while
 * network `fetch()` calls triggered by that interaction are in flight!
 */
export const GlobalButtonProgressEnhancer: React.FC = () => {
  useEffect(() => {
    let lastActiveButton: HTMLButtonElement | null = null;
    let lastClickTimestamp = 0;

    const onPointerOrClick = (e: Event) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('button') as HTMLButtonElement | null;
      if (btn && !btn.disabled) {
        lastActiveButton = btn;
        lastClickTimestamp = Date.now();
      }
    };

    const onSubmit = (e: Event) => {
      const form = e.target as HTMLFormElement | null;
      const submitter =
        ((e as SubmitEvent).submitter as HTMLButtonElement | null) ||
        (form?.querySelector('button[type="submit"], button:not([type="button"])') as HTMLButtonElement | null);
      if (submitter) {
        lastActiveButton = submitter;
        lastClickTimestamp = Date.now();
      }
    };

    document.addEventListener('pointerdown', onPointerOrClick, true);
    document.addEventListener('click', onPointerOrClick, true);
    document.addEventListener('submit', onSubmit, true);

    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const btn =
        lastActiveButton && Date.now() - lastClickTimestamp < 600 ? lastActiveButton : null;
      const start = Date.now();

      if (btn && btn.isConnected) {
        btn.setAttribute('data-action-busy', 'true');
      }

      try {
        const res = await originalFetch(...args);
        const elapsed = Date.now() - start;
        if (btn && elapsed < 240) {
          await new Promise((r) => setTimeout(r, 240 - elapsed));
        }
        return res;
      } finally {
        if (btn) {
          btn.removeAttribute('data-action-busy');
        }
      }
    };

    return () => {
      document.removeEventListener('pointerdown', onPointerOrClick, true);
      document.removeEventListener('click', onPointerOrClick, true);
      document.removeEventListener('submit', onSubmit, true);
      window.fetch = originalFetch;
    };
  }, []);

  return null;
};
