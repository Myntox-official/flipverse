import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export type ConfirmVariant = 'warning' | 'danger' | 'info';

export interface ConfirmOptions {
  title: string;
  description: string;
  note?: string;
  variant?: ConfirmVariant;
  confirmLabel?: string;
  cancelLabel?: string;
  requireTypedText?: string;
  onConfirm?: () => void | Promise<void>;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used inside <ConfirmDialogProvider>');
  }
  return ctx;
}

interface PendingConfirm {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

export const ConfirmDialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [typedText, setTypedText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const reducedMotion = useReducedMotion();

  const confirm = useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>((resolve) => {
      setTypedText('');
      setSubmitting(false);
      setPending({ options, resolve });
    });
  }, []);

  const closeWith = useCallback(
    (result: boolean) => {
      if (submitting) return;
      setPending((cur) => {
        cur?.resolve(result);
        return null;
      });
    },
    [submitting]
  );

  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 10);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        closeWith(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [closeWith, pending, submitting]);

  const handleConfirmClick = async () => {
    if (!pending || submitting) return;
    if (pending.options.onConfirm) {
      setSubmitting(true);
      try {
        await pending.options.onConfirm();
        setPending((cur) => {
          cur?.resolve(true);
          return null;
        });
      } catch {
        // Caller handles error toast; keep dialog open or close cleanly
      } finally {
        setSubmitting(false);
      }
      return;
    }
    closeWith(true);
  };

  const variant = pending?.options.variant || 'warning';
  const requireTyped = pending?.options.requireTypedText;
  const typedMatches = !requireTyped || typedText.trim() === requireTyped;

  const variantMeta =
    variant === 'danger'
      ? {
          iconBg: 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]',
          confirmBtn: 'bg-[#E11D48] hover:bg-[#BE123C] text-[#FFFFFF]',
          Icon: AlertCircle
        }
      : variant === 'info'
        ? {
            iconBg: 'bg-[#EEF3FF] border-[#D6E2FF] text-[#0145F2]',
            confirmBtn: 'bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF]',
            Icon: Info
          }
        : {
            iconBg: 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]',
            confirmBtn: 'bg-[#B45309] hover:bg-[#92400E] text-[#FFFFFF]',
            Icon: AlertTriangle
          };

  const Icon = variantMeta.Icon;

  const modal =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {pending && (
              <motion.div
                initial={reducedMotion ? { opacity: 1 } : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4"
                onClick={() => closeWith(false)}
              >
                <motion.div
                  role="alertdialog"
                  aria-modal="true"
                  aria-labelledby="confirm-dialog-title"
                  aria-describedby="confirm-dialog-desc"
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: 6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 4 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-2xl overflow-hidden"
                >
                  <div className="p-5 space-y-4">
                    <div className="flex items-start gap-3.5">
                      <div className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${variantMeta.iconBg}`}>
                        <Icon className="w-5 h-5" strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 id="confirm-dialog-title" className="text-sm font-extrabold text-[#0F172A]">
                          {pending.options.title}
                        </h3>
                        <p id="confirm-dialog-desc" className="text-xs text-[#475569] mt-1 leading-relaxed">
                          {pending.options.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => closeWith(false)}
                        aria-label="Close confirmation dialog"
                        className="p-1 rounded-lg text-[#5A657D] hover:text-[#0F172A] hover:bg-[#EDF1F5] transition disabled:opacity-40"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {pending.options.note && (
                      <div className="px-3.5 py-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-medium text-[#0F172A]">
                        {pending.options.note}
                      </div>
                    )}

                    {requireTyped && (
                      <div>
                        <label className="block text-[11px] font-bold text-[#475569] mb-1">
                          Type <span className="font-mono text-[#0F172A]">{requireTyped}</span> to confirm
                        </label>
                        <input
                          type="text"
                          value={typedText}
                          onChange={(e) => setTypedText(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] focus:outline-none focus:border-[#E11D48]"
                        />
                      </div>
                    )}
                  </div>

                  <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-[#E2E8F0] flex items-center justify-end gap-2">
                    <button
                      ref={cancelBtnRef}
                      type="button"
                      disabled={submitting}
                      onClick={() => closeWith(false)}
                      className="px-3.5 py-2 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] hover:bg-[#EDF1F5] text-xs font-bold text-[#0F172A] transition disabled:opacity-50"
                    >
                      {pending.options.cancelLabel || 'Cancel'}
                    </button>
                    <button
                      type="button"
                      disabled={submitting || !typedMatches}
                      onClick={() => void handleConfirmClick()}
                      className={`px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-2 transition disabled:opacity-50 ${variantMeta.confirmBtn}`}
                    >
                      {submitting && (
                        <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                      )}
                      <span>{pending.options.confirmLabel || 'Confirm'}</span>
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {modal}
    </ConfirmContext.Provider>
  );
};
