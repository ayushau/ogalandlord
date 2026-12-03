import React, { useEffect, useRef, useState } from 'react';

export type BannerTone = 'error' | 'success';

const POSITIVE_START_PATTERNS = [
  /^created\b/i,
  /^updated\b/i,
  /^added\b/i,
  /^saved\b/i,
  /^uploaded\b/i,
  /^published\b/i,
  /^staged\b/i,
  /^marked\b/i,
  /^confirmed\b/i,
  /^scheduled\b/i,
  /^payment submitted\b/i,
  /^dispute comment sent\b/i,
  /^deleted\b/i,
  /^removed\b/i,
  /^discarded\b/i,
  /^registered\b/i,
  /^renewed\b/i,
  /^cleared\b/i,
  /^copied\b/i,
  /^assigned\b/i,
  /^switched\b/i,
  /^synced\b/i,
  /^activated\b/i,
  /^enabled\b/i,
  /^disabled\b/i,
  /^tenancy created\b/i,
  /^tenancy closed\b/i,
  /^tenancy agreement\b/i,
  /^tenancy invitation accepted\b/i,
  /^tenancy invitation code deactivated\b/i,
  /^invitation accepted\b/i,
  /^successfully\b/i,
  /^notification preferences\b/i,
  /^your inspection enquiry\b/i,
  /^you have confirmed\b/i,
  /^annual subscription updated\b/i,
  /^background ai web scraping\b/i,
  /^connector\s+["'][^"']+["']\s+(enabled|disabled)\b/i,
  /^neighbourhood\s+["'][^"']+["']\b/i,
  /^state\s+["'][^"']+["']\s+(enabled|disabled)\b/i,
  /^lga\s+["'][^"']+["']\b/i,
  /^apartment\s+["'][^"']+["']\s+(enabled|disabled|deleted)\b/i,
  /^set\s+["'][^"']+["']\s+as\s+vacant\b/i,
  /^"[^"]+"\s+is\s+now\s+(active|disabled)\b/i,
];

const ERROR_PATTERNS = [
  /\bunable to\b/i,
  /\bcould not\b/i,
  /\bcannot\b/i,
  /\bcan't\b/i,
  /\bfailed\b/i,
  /\berror\b/i,
  /\binvalid\b/i,
  /\bmissing\b/i,
  /\bnot found\b/i,
  /\bdenied\b/i,
  /\bforbidden\b/i,
  /\bunauthori[sz]ed\b/i,
  /\bnot authori[sz]ed\b/i,
  /\bprohibited\b/i,
  /\bconflicting\b/i,
  /\bconflict\b/i,
  /\balready exists\b/i,
  /\balready been\b/i,
  /\bhas expired\b/i,
  /\bhas been deactivated\b/i,
  /\bexceeds\b/i,
  /\blimit reached\b/i,
  /\bmaximum of\b/i,
  /\bmust be\b/i,
  /\bis required\b/i,
  /\bare required\b/i,
  /\bcannot be\b/i,
  /^please\s+(enter|select|choose|upload|confirm|add|provide|correct|check|verify|ensure|complete)\b/i,
  /\btimed out\b/i,
  /\bunreachable\b/i,
  /\bunsupported\b/i,
  /\brejected\b/i,
  /\binsufficient\b/i,
  /\bis currently disabled\b/i,
  /\bis locked\b/i,
  /\bare locked\b/i,
];

export function detectBannerTone(message: string, explicitTone?: BannerTone): BannerTone {
  if (explicitTone) return explicitTone;
  const trimmed = (message || '').trim();
  if (!trimmed) return 'success';

  // Explicit hard failure markers always take priority
  if (/\b(unable to|could not|failed|unexpected.*error|server error|validation error|limit reached)\b/i.test(trimmed)) {
    return 'error';
  }

  if (POSITIVE_START_PATTERNS.some((re) => re.test(trimmed))) {
    return 'success';
  }

  if (ERROR_PATTERNS.some((re) => re.test(trimmed))) {
    return 'error';
  }

  return 'success';
}

export function parseApiErrorResponse(
  json: any,
  status: number,
  fallbackMessage = 'Unable to complete your request. Please check your entries and try again.'
): string {
  if (json && typeof json === 'object') {
    if (typeof json.message === 'string' && json.message.trim().length > 0) {
      return json.message.trim();
    }

    if (json.errors && typeof json.errors === 'object') {
      const parts: string[] = [];
      for (const [field, rawMsgs] of Object.entries(json.errors)) {
        const cleanField = field.replace(/^\$\.?/, '').trim();
        const msgs = Array.isArray(rawMsgs) ? rawMsgs : [rawMsgs];
        for (const m of msgs) {
          if (typeof m === 'string' && m.trim()) {
            const trimmed = m.trim();
            parts.push(
              cleanField && !trimmed.toLowerCase().includes(cleanField.toLowerCase())
                ? `${cleanField}: ${trimmed}`
                : trimmed
            );
          }
        }
      }
      if (parts.length > 0) {
        return `Please correct the following input error(s): ${parts.join(' ')}`;
      }
    }

    if (typeof json.detail === 'string' && json.detail.trim().length > 0) {
      return json.detail.trim();
    }
    if (typeof json.error === 'string' && json.error.trim().length > 0) {
      return json.error.trim();
    }
    if (typeof json.title === 'string' && json.title.trim().length > 0) {
      return json.title.trim();
    }
  }

  switch (status) {
    case 400:
      return `${fallbackMessage} (HTTP 400 — Invalid or incomplete input).`;
    case 401:
      return 'Your login session has expired or is invalid. Please sign in again to continue.';
    case 403:
      return 'Access denied — your account or active subscription package does not have permission for this action.';
    case 404:
      return 'The requested record or endpoint could not be found (HTTP 404).';
    case 409:
      return 'A conflicting or duplicate record already exists. Please review your entries and try again.';
    case 413:
      return 'The uploaded file exceeds the maximum allowed size (50 MB). Please select a smaller file.';
    case 429:
      return 'Too many requests in a short period. Please wait a few seconds and try again.';
    case 500:
    case 502:
    case 503:
    case 504:
      return `${fallbackMessage} The server returned HTTP ${status}. Please retry in a moment.`;
    default:
      return status > 0 ? `${fallbackMessage} (HTTP ${status}).` : fallbackMessage;
  }
}

export function formatErrorMessage(
  err: unknown,
  fallbackMessage = 'An error occurred while processing your request. Please try again.'
): string {
  if (!err) return fallbackMessage;
  const raw =
    typeof err === 'string'
      ? err.trim()
      : err instanceof Error
      ? (err.message || '').trim()
      : String((err as any)?.message || '').trim();

  if (!raw) return fallbackMessage;
  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    return 'Unable to connect to the Oga-Landlord server. Please check your network connection and ensure the API service is running, then try again.';
  }
  return raw;
}

export interface StatusBannerProps {
  message: string | null | undefined;
  tone?: BannerTone;
  onDismiss: () => void;
  className?: string;
}

export const StatusBanner: React.FC<StatusBannerProps> = ({
  message,
  tone,
  onDismiss,
  className = '',
}) => {
  const bannerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (message && detectBannerTone(message, tone) === 'error') {
      bannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [message, tone]);

  if (!message) return null;

  const resolvedTone = detectBannerTone(message, tone);
  const isError = resolvedTone === 'error';

  return (
    <div
      ref={bannerRef}
      role={isError ? 'alert' : 'status'}
      className={`rounded-2xl border px-4 py-3.5 text-xs flex items-start justify-between gap-3 shadow-2xs ${
        isError
          ? 'bg-red-50 border-[#C94B4B] text-[#991B1B]'
          : 'bg-[#E9F6EE] border-[#16845B] text-[#123D32]'
      } ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        {isError ? (
          <svg
            className="w-4 h-4 text-[#C94B4B] shrink-0 mt-0.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12.5" />
            <circle cx="12" cy="16" r="0.6" fill="currentColor" />
          </svg>
        ) : (
          <svg
            className="w-4 h-4 text-[#16845B] shrink-0 mt-0.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
        )}
        <div className="leading-relaxed break-words">
          {isError && <strong className="font-extrabold mr-1.5">Error:</strong>}
          <span className="font-semibold">{message}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className={`underline font-bold shrink-0 cursor-pointer ${
          isError ? 'text-[#991B1B] hover:text-red-950' : 'text-[#123D32] hover:text-[#16845B]'
        }`}
      >
        Dismiss
      </button>
    </div>
  );
};

export interface ModalErrorAlertProps {
  error: string | null | undefined;
  onDismiss?: () => void;
  title?: string;
}

export const ModalErrorAlert: React.FC<ModalErrorAlertProps> = ({
  error,
  onDismiss,
  title = 'Could Not Complete Action',
}) => {
  const alertRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (error) {
      alertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [error]);

  if (!error) return null;

  return (
    <div
      ref={alertRef}
      role="alert"
      aria-live="assertive"
      className="rounded-2xl bg-red-50 border-2 border-[#C94B4B] p-3.5 text-xs text-[#991B1B] shadow-xs flex items-start justify-between gap-3"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <svg
          className="w-4 h-4 text-[#C94B4B] shrink-0 mt-0.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12.5" />
          <circle cx="12" cy="16" r="0.6" fill="currentColor" />
        </svg>
        <div className="space-y-0.5 leading-relaxed break-words">
          <div className="font-extrabold text-[#991B1B]">{title}</div>
          <div className="font-medium text-[#7F1D1D]">{error}</div>
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-[#991B1B] hover:bg-red-100 px-2 py-0.5 rounded-lg font-bold shrink-0 cursor-pointer"
        >
          Dismiss
        </button>
      )}
    </div>
  );
};

/**
 * Global Styled Alert Interceptor — ensures even unexpected `window.alert(...)` calls
 * across the entire web frontend are rendered as a branded Oga-Landlord Styled Alert Modal.
 */
export const GlobalStyledAlertHost: React.FC = () => {
  const [queue, setQueue] = useState<string[]>([]);

  useEffect(() => {
    const originalAlert = window.alert.bind(window);
    window.alert = (msg?: any) => {
      const text = String(msg ?? '').trim() || 'Notification from Oga-Landlord';
      setQueue((prev) => [...prev, text]);
    };
    return () => {
      window.alert = originalAlert;
    };
  }, []);

  const activeMessage = queue[0] || null;
  const dismissCurrent = () => setQueue((prev) => prev.slice(1));

  useEffect(() => {
    if (!activeMessage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        dismissCurrent();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeMessage]);

  if (!activeMessage) return null;

  const isError = detectBannerTone(activeMessage) === 'error';

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      onClick={dismissCurrent}
      className="fixed inset-0 z-[100] bg-[#0F2922]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-[#E2E7E4]"
      >
        <div
          className={`h-1.5 w-full ${
            isError
              ? 'bg-gradient-to-r from-[#C94B4B] via-rose-500 to-amber-500'
              : 'bg-gradient-to-r from-[#123D32] via-[#16845B] to-[#00A884]'
          }`}
        />
        <div className="p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${
                isError
                  ? 'bg-red-50 border-red-200 text-[#C94B4B]'
                  : 'bg-[#E9F6EE] border-[#B8E6CC] text-[#16845B]'
              }`}
            >
              {isError ? '⚠' : '✓'}
            </div>
            <div className="space-y-1 min-w-0 flex-1">
              <span
                className={`inline-block text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                  isError ? 'bg-red-100/80 text-[#991B1B]' : 'bg-[#E9F6EE] text-[#123D32]'
                }`}
              >
                {isError ? 'Attention Required' : 'Oga-Landlord Notice'}
              </span>
              <p className="text-sm font-semibold text-[#17211D] leading-relaxed break-words">
                {activeMessage}
              </p>
            </div>
          </div>
          <div className="flex justify-end pt-2 border-t border-[#F0F3F1]">
            <button
              type="button"
              onClick={dismissCurrent}
              className={`px-5 py-2 rounded-xl text-xs font-extrabold text-white cursor-pointer transition-colors ${
                isError ? 'bg-[#C94B4B] hover:bg-[#AD3B3B]' : 'bg-[#16845B] hover:bg-[#123D32]'
              }`}
            >
              OK
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
