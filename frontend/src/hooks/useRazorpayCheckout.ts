import { useCallback, useState } from 'react';
import { api } from '../services/api';
import { useAccessControl } from './useAccessControl';
import type { BillingInterval } from '../types/auth.types';
import type { PlanTier } from '../types';
import { clientEnv } from '../lib/env';

interface RazorpayHandlerResponse {
  razorpay_payment_id: string;
  razorpay_subscription_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (payload: { error?: { description?: string } }) => void) => void;
}

interface RazorpayConstructor {
  new (options: Record<string, unknown>): RazorpayInstance;
}

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Checkout is only available in the browser.'));
  }
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Razorpay Checkout.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Razorpay Checkout script.'));
    document.body.appendChild(script);
  });
}

export interface StartCheckoutParams {
  plan: Exclude<PlanTier, 'free'>;
  interval: BillingInterval;
  userName?: string;
  userEmail?: string;
  onSuccess?: (result: { plan: PlanTier; role: string }) => void;
  onError?: (message: string) => void;
}

export function useRazorpayCheckout() {
  const { refreshAccess } = useAccessControl();
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startCheckout = useCallback(
    async (params: StartCheckoutParams) => {
      setIsProcessing(true);
      setError(null);
      try {
        const sub = await api.createBillingSubscription(params.plan, params.interval);
        await loadRazorpayCheckoutScript();
        if (!window.Razorpay) {
          throw new Error('Razorpay Checkout failed to initialize.');
        }

        const key = sub.keyId || clientEnv.razorpayKeyId;
        if (!key) {
          throw new Error('Razorpay key ID is not configured.');
        }

        const rzp = new window.Razorpay({
          key,
          subscription_id: sub.subscriptionId,
          name: 'Flipverse',
          description: `${params.plan.toUpperCase()} (${params.interval === 'year' ? 'Annual' : 'Monthly'})`,
          theme: { color: '#0145F2' },
          prefill: {
            name: params.userName || sub.userName || '',
            email: params.userEmail || sub.userEmail || ''
          },
          modal: {
            ondismiss: () => {
              setIsProcessing(false);
            }
          },
          handler: async (response: RazorpayHandlerResponse) => {
            try {
              const verified = await api.verifyBillingPayment(response);
              await refreshAccess();
              setIsProcessing(false);
              params.onSuccess?.({ plan: verified.plan, role: verified.role });
            } catch (verifyErr: unknown) {
              const msg = verifyErr instanceof Error ? verifyErr.message : 'Payment verification failed.';
              setError(msg);
              setIsProcessing(false);
              params.onError?.(msg);
            }
          }
        });

        rzp.on('payment.failed', (failure) => {
          const msg = failure.error?.description || 'Payment failed. Please try another method.';
          setError(msg);
          setIsProcessing(false);
          params.onError?.(msg);
        });

        rzp.open();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to start Razorpay checkout.';
        setError(msg);
        setIsProcessing(false);
        params.onError?.(msg);
      }
    },
    [refreshAccess]
  );

  return {
    startCheckout,
    isProcessing,
    error,
    clearError: () => setError(null)
  };
}
