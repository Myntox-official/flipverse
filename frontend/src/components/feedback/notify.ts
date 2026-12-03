import { toast } from 'sonner';
import { getErrorMessage } from '../../utils/errors';

function extractErrorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return undefined;
}

export const notify = {
  success: (message: string, description?: string) =>
    toast.success(message, { description, duration: 3500 }),

  error: (message: string, description?: string) =>
    toast.error(message, { description, duration: 6000 }),

  info: (message: string, description?: string) =>
    toast.info(message, { description, duration: 3500 }),

  warning: (message: string, description?: string) =>
    toast.warning(message, { description, duration: 4500 }),

  undoable: (message: string, onUndo: () => void | Promise<void>, description?: string) =>
    toast.success(message, {
      description,
      duration: 8000,
      action: {
        label: 'Undo',
        onClick: () => {
          void Promise.resolve(onUndo()).catch(() => {
            toast.error('Unable to undo action.');
          });
        }
      }
    }),

  promise: <T,>(
    promise: Promise<T>,
    messages: { loading: string; success: string | ((data: T) => string); error?: string | ((err: unknown) => string) }
  ) =>
    toast.promise(promise, {
      loading: messages.loading,
      success: messages.success,
      error: (err) =>
        typeof messages.error === 'function'
          ? messages.error(err)
          : messages.error || getErrorMessage(err, 'Operation failed.')
    })
};

export interface ApiFeedbackOptions {
  fallbackMessage?: string;
  onOpenPricing?: () => void;
  onSuspended?: () => void;
}

/**
 * Centralized backend error mapper turning server-go structured errors into
 * consistent user-facing toasts, upgrade prompts, or suspension notices.
 */
export function handleApiFeedback(err: unknown, options: ApiFeedbackOptions = {}): string {
  const code = extractErrorCode(err);
  const msg = getErrorMessage(err, options.fallbackMessage || 'Something went wrong. Please try again.');

  if (code === 'ACCOUNT_SUSPENDED') {
    options.onSuspended?.();
    notify.error('Account suspended', msg);
    return msg;
  }

  if (code === 'PLAN_UPGRADE_REQUIRED' || code === 'PLAN_QUOTA_EXCEEDED') {
    notify.warning('Plan upgrade required', msg);
    options.onOpenPricing?.();
    return msg;
  }

  if (code === 'QUOTA_EXCEEDED') {
    notify.warning('Daily share quota reached', `${msg} Resets at 00:00 UTC.`);
    return msg;
  }

  notify.error(msg);
  return msg;
}
