import React, { useEffect, useState } from 'react';

export interface ActionButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void | Promise<any>;
  loading?: boolean;
  loadingText?: string;
  variant?: 'primary' | 'forest' | 'outline' | 'danger' | 'mint';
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
    primary: 'bg-[#16845B] hover:bg-[#116B49] text-white border border-transparent shadow-xs',
    forest: 'bg-[#123D32] hover:bg-[#0D2E25] text-white border border-transparent shadow-xs',
    outline: 'bg-white hover:bg-[#F6F7F3] text-[#17211D] border border-[#D8DFDC]',
    danger: 'bg-white hover:bg-red-50 text-[#C94B4B] border border-red-200',
    mint: 'bg-[#E9F6EE] hover:bg-[#D9F2E4] text-[#123D32] border border-[#D9F2E4]',
  };

  const sizeClasses: Record<string, string> = {
    xs: 'px-2.5 py-1 text-[11px] rounded-lg gap-1',
    sm: 'px-3.5 py-2 text-xs rounded-xl gap-1.5',
    md: 'px-5 py-2.5 text-sm rounded-xl gap-2',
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
      <span>{isBusy && loadingText ? loadingText : children}</span>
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
