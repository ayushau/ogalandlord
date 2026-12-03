import React, { useCallback, useEffect, useState } from 'react';

const AlertTriangleSvg: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
  </svg>
);

const Trash2Svg: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M3 6h18" />
    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    <line x1="10" x2="10" y1="11" y2="17" />
    <line x1="14" x2="14" y1="11" y2="17" />
  </svg>
);

const LoaderSvg: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5 animate-spin' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
  </svg>
);

const CloseSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </svg>
);

export interface WarningConfirmOptions {
  title: string;
  description: string;
  itemLabel?: string;
  warningNote?: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'warning';
  onConfirm: () => void | Promise<void>;
}

export interface WarningConfirmDialogProps extends Omit<WarningConfirmOptions, 'onConfirm'> {
  open: boolean;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Branded Oga-Landlord warning & delete confirmation modal replacing native browser `window.confirm` / `alert`.
 */
export const WarningConfirmDialog: React.FC<WarningConfirmDialogProps> = ({
  open,
  title,
  description,
  itemLabel,
  warningNote,
  confirmText = 'Delete',
  cancelText = 'Cancel',
  tone = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const isWarning = tone === 'warning';

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="ogl-warning-dialog-title"
      aria-describedby="ogl-warning-dialog-desc"
      onClick={() => {
        if (!loading) onCancel();
      }}
      className="fixed inset-0 z-[90] bg-[#0F2922]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-[#E2E7E4] animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Top Accent Warning Bar */}
        <div
          className={`h-1.5 w-full ${
            isWarning
              ? 'bg-gradient-to-r from-amber-500 via-[#D9A441] to-amber-600'
              : 'bg-gradient-to-r from-[#C94B4B] via-rose-500 to-amber-500'
          }`}
        />

        <div className="p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border ${
                  isWarning
                    ? 'bg-amber-50 border-amber-200 text-amber-700'
                    : 'bg-red-50 border-red-200 text-[#C94B4B]'
                }`}
              >
                <AlertTriangleSvg className="w-5 h-5" />
              </div>

              <div className="space-y-1 pt-0.5">
                <span
                  className={`inline-block text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                    isWarning
                      ? 'bg-amber-100/80 text-amber-900'
                      : 'bg-red-100/80 text-[#991B1B]'
                  }`}
                >
                  {isWarning ? 'Action Warning' : 'Destructive Action Warning'}
                </span>
                <h3
                  id="ogl-warning-dialog-title"
                  className="text-base font-extrabold text-[#17211D] leading-snug"
                >
                  {title}
                </h3>
              </div>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={onCancel}
              aria-label="Close warning dialog"
              className="p-1.5 rounded-xl text-[#65716B] hover:text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer disabled:opacity-40 transition-colors"
            >
              <CloseSvg className="w-4 h-4" />
            </button>
          </div>

          {itemLabel && (
            <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-[#65716B] font-semibold shrink-0">Target:</span>
              <strong className="text-[#123D32] font-extrabold truncate">{itemLabel}</strong>
            </div>
          )}

          <p
            id="ogl-warning-dialog-desc"
            className="text-xs sm:text-sm text-[#4A5550] leading-relaxed"
          >
            {description}
          </p>

          {warningNote && (
            <div
              className={`rounded-2xl p-3.5 flex items-start gap-2.5 text-xs leading-relaxed border ${
                isWarning
                  ? 'bg-amber-50/90 border-amber-200 text-amber-950'
                  : 'bg-red-50/80 border-red-200 text-[#7F1D1D]'
              }`}
            >
              <AlertTriangleSvg
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  isWarning ? 'text-amber-700' : 'text-[#C94B4B]'
                }`}
              />
              <span className="font-medium">{warningNote}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#F0F3F1]">
            <button
              type="button"
              disabled={loading}
              onClick={onCancel}
              className="px-4 py-2.5 rounded-xl border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] text-xs font-bold text-[#17211D] cursor-pointer disabled:opacity-50 transition-colors"
            >
              {cancelText}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={onConfirm}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold text-white shadow-xs cursor-pointer disabled:opacity-60 transition-colors ${
                isWarning
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-[#C94B4B] hover:bg-[#AD3B3B]'
              }`}
            >
              {loading ? (
                <>
                  <LoaderSvg className="w-3.5 h-3.5 animate-spin" />
                  <span>Processing…</span>
                </>
              ) : (
                <>
                  <Trash2Svg className="w-3.5 h-3.5" />
                  <span>{confirmText}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Reusable hook to trigger `<WarningConfirmDialog />` from any delete/remove handler.
 */
export function useWarningConfirm() {
  const [dialogState, setDialogState] = useState<WarningConfirmOptions | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  const requestWarningConfirm = useCallback((options: WarningConfirmOptions) => {
    setBusy(false);
    setDialogState(options);
  }, []);

  const closeDialog = useCallback(() => {
    if (busy) return;
    setDialogState(null);
  }, [busy]);

  const handleConfirm = useCallback(async () => {
    if (!dialogState || busy) return;
    setBusy(true);
    try {
      await dialogState.onConfirm();
      setDialogState(null);
    } finally {
      setBusy(false);
    }
  }, [dialogState, busy]);

  const warningDialogNode = (
    <WarningConfirmDialog
      open={Boolean(dialogState)}
      title={dialogState?.title || ''}
      description={dialogState?.description || ''}
      itemLabel={dialogState?.itemLabel}
      warningNote={dialogState?.warningNote}
      confirmText={dialogState?.confirmText}
      cancelText={dialogState?.cancelText}
      tone={dialogState?.tone}
      loading={busy}
      onCancel={closeDialog}
      onConfirm={handleConfirm}
    />
  );

  return { requestWarningConfirm, warningDialogNode };
}

/* ============================================================================
   BRANDED STYLED INPUT / PROMPT MODAL (REPLACES ALL NATIVE `window.prompt`)
   ============================================================================ */

export interface StyledPromptField {
  key: string;
  label: string;
  defaultValue?: string;
  placeholder?: string;
  type?: 'text' | 'number' | 'textarea';
  required?: boolean;
}

export interface StyledPromptOptions {
  title: string;
  description?: string;
  badgeLabel?: string;
  tone?: 'emerald' | 'warning' | 'danger';
  confirmText?: string;
  cancelText?: string;
  fields: StyledPromptField[];
  onSubmit: (values: Record<string, string>) => void | Promise<void>;
}

export const StyledPromptDialog: React.FC<{
  options: StyledPromptOptions | null;
  loading?: boolean;
  onCancel: () => void;
  onSubmit: (values: Record<string, string>) => void | Promise<void>;
}> = ({ options, loading = false, onCancel, onSubmit }) => {
  const [values, setValues] = useState<Record<string, string>>({});
  const [validationErr, setValidationErr] = useState<string | null>(null);

  useEffect(() => {
    if (!options) return;
    const init: Record<string, string> = {};
    for (const f of options.fields) {
      init[f.key] = f.defaultValue ?? '';
    }
    setValues(init);
    setValidationErr(null);
  }, [options]);

  useEffect(() => {
    if (!options) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [options, loading, onCancel]);

  if (!options) return null;

  const tone = options.tone || 'emerald';
  const topBarClass =
    tone === 'danger'
      ? 'bg-gradient-to-r from-[#C94B4B] via-rose-500 to-amber-500'
      : tone === 'warning'
        ? 'bg-gradient-to-r from-amber-500 via-[#D9A441] to-amber-600'
        : 'bg-gradient-to-r from-[#123D32] via-[#16845B] to-[#00A884]';
  const badgeClass =
    tone === 'danger'
      ? 'bg-red-100/80 text-[#991B1B]'
      : tone === 'warning'
        ? 'bg-amber-100/80 text-amber-900'
        : 'bg-[#E9F6EE] text-[#123D32]';
  const confirmBtnClass =
    tone === 'danger'
      ? 'bg-[#C94B4B] hover:bg-[#AD3B3B]'
      : tone === 'warning'
        ? 'bg-amber-600 hover:bg-amber-700'
        : 'bg-[#16845B] hover:bg-[#123D32]';

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    for (const f of options.fields) {
      if (f.required !== false && !(values[f.key] || '').trim()) {
        setValidationErr(`Please fill in "${f.label}".`);
        return;
      }
    }
    setValidationErr(null);
    await onSubmit(values);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={() => {
        if (!loading) onCancel();
      }}
      className="fixed inset-0 z-[95] bg-[#0F2922]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-[#E2E7E4]"
      >
        <div className={`h-1.5 w-full ${topBarClass}`} />

        <form onSubmit={handleFormSubmit} className="p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <span
                className={`inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${badgeClass}`}
              >
                {options.badgeLabel ||
                  (tone === 'danger'
                    ? 'Action Confirmation'
                    : tone === 'warning'
                      ? 'Review Required'
                      : 'Oga-Landlord Action')}
              </span>
              <h3 className="text-base font-extrabold text-[#17211D] leading-snug">
                {options.title}
              </h3>
              {options.description && (
                <p className="text-xs text-[#65716B] leading-relaxed">{options.description}</p>
              )}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={onCancel}
              aria-label="Close dialog"
              className="p-1.5 rounded-xl text-[#65716B] hover:text-[#17211D] hover:bg-[#F6F7F3] cursor-pointer disabled:opacity-40"
            >
              <CloseSvg className="w-4 h-4" />
            </button>
          </div>

          {validationErr && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-[#C94B4B] px-3 py-2 text-xs font-semibold text-[#991B1B]"
            >
              {validationErr}
            </div>
          )}

          <div className="space-y-3">
            {options.fields.map((field, idx) => (
              <div key={field.key} className="space-y-1">
                <label className="block text-xs font-bold text-[#17211D]">{field.label}</label>
                {field.type === 'textarea' ? (
                  <textarea
                    rows={3}
                    autoFocus={idx === 0}
                    value={values[field.key] ?? ''}
                    placeholder={field.placeholder}
                    onChange={(e) =>
                      setValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#D8DFDC] focus:border-[#16845B] outline-none px-3.5 py-2.5 text-xs sm:text-sm text-[#17211D]"
                  />
                ) : (
                  <input
                    type={field.type === 'number' ? 'number' : 'text'}
                    autoFocus={idx === 0}
                    value={values[field.key] ?? ''}
                    placeholder={field.placeholder}
                    onChange={(e) =>
                      setValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#D8DFDC] focus:border-[#16845B] outline-none px-3.5 py-2.5 text-xs sm:text-sm text-[#17211D]"
                  />
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#F0F3F1]">
            <button
              type="button"
              disabled={loading}
              onClick={onCancel}
              className="px-4 py-2.5 rounded-xl border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] text-xs font-bold text-[#17211D] cursor-pointer disabled:opacity-50"
            >
              {options.cancelText || 'Cancel'}
            </button>

            <button
              type="submit"
              disabled={loading}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold text-white shadow-xs cursor-pointer disabled:opacity-60 transition-colors ${confirmBtnClass}`}
            >
              {loading ? (
                <>
                  <LoaderSvg className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving…</span>
                </>
              ) : (
                <span>{options.confirmText || 'Confirm'}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export function useStyledPrompt() {
  const [promptState, setPromptState] = useState<StyledPromptOptions | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  const requestStyledPrompt = useCallback((options: StyledPromptOptions) => {
    setBusy(false);
    setPromptState(options);
  }, []);

  const closePrompt = useCallback(() => {
    if (busy) return;
    setPromptState(null);
  }, [busy]);

  const handleSubmit = useCallback(
    async (vals: Record<string, string>) => {
      if (!promptState || busy) return;
      setBusy(true);
      try {
        await promptState.onSubmit(vals);
        setPromptState(null);
      } finally {
        setBusy(false);
      }
    },
    [promptState, busy]
  );

  const styledPromptNode = (
    <StyledPromptDialog
      options={promptState}
      loading={busy}
      onCancel={closePrompt}
      onSubmit={handleSubmit}
    />
  );

  return { requestStyledPrompt, styledPromptNode };
}
