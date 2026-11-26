import React, { useEffect, useRef, useState, useCallback, useImperativeHandle, forwardRef } from 'react';
import { ShieldCheck, ShieldAlert, RefreshCw } from 'lucide-react';

export interface TurnstileWidgetProps {
  siteKey?: string;
  onVerify: (token: string) => void;
  onError?: (error?: string) => void;
  onExpire?: () => void;
  theme?: 'light' | 'dark' | 'auto';
  size?: 'normal' | 'compact' | 'flexible';
  className?: string;
  testMode?: boolean;
}

export interface TurnstileWidgetRef {
  reset: () => void;
  remove: () => void;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: string | HTMLElement,
        options: {
          sitekey: string;
          callback?: (token: string) => void;
          'error-callback'?: (error?: unknown) => void;
          'expired-callback'?: () => void;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          [key: string]: unknown;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
      getResponse: (widgetId?: string) => string | undefined;
    };
    onloadTurnstileCallback?: () => void;
  }
}

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-script';
const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export const TurnstileWidget = forwardRef<TurnstileWidgetRef, TurnstileWidgetProps>(({
  siteKey,
  onVerify,
  onError,
  onExpire,
  theme = 'auto',
  size = 'normal',
  className = '',
  testMode = false
}, ref) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isBypassed, setIsBypassed] = useState<boolean>(false);

  const isDevOrTest = Boolean(
    testMode ||
    !siteKey ||
    siteKey === 'test' ||
    siteKey === 'dev' ||
    siteKey.startsWith('test_')
  );

  useEffect(() => {
    if (isDevOrTest) {
      setIsBypassed(true);
      onVerify('');
    }
  }, [isDevOrTest, onVerify]);

  const resetWidget = useCallback(() => {
    if (isDevOrTest) {
      onVerify('');
      return;
    }
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch (err) {
        console.warn('[Turnstile] Error resetting widget:', err);
      }
    }
  }, [isDevOrTest, onVerify]);

  const removeWidget = useCallback(() => {
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.remove(widgetIdRef.current);
      } catch (err) {
        console.warn('[Turnstile] Error removing widget:', err);
      }
      widgetIdRef.current = null;
    }
  }, []);

  useImperativeHandle(ref, () => ({
    reset: resetWidget,
    remove: removeWidget
  }), [resetWidget, removeWidget]);

  useEffect(() => {
    if (isDevOrTest) return;

    let isMounted = true;

    const renderWidget = () => {
      if (!isMounted || !containerRef.current || !window.turnstile || widgetIdRef.current) {
        return;
      }

      try {
        const id = window.turnstile.render(containerRef.current, {
          sitekey: siteKey!,
          callback: (token: string) => {
            if (isMounted) {
              setLoadError(null);
              onVerify(token);
            }
          },
          'error-callback': (err?: unknown) => {
            if (isMounted) {
              const errMsg = typeof err === 'string' ? err : 'Bot verification challenge failed';
              setLoadError(errMsg);
              onError?.(errMsg);
            }
          },
          'expired-callback': () => {
            if (isMounted) {
              onExpire?.();
            }
          },
          theme,
          size
        });
        widgetIdRef.current = id;
      } catch (err: unknown) {
        console.error('[Turnstile] Failed to render widget:', err);
        if (isMounted) {
          const errMsg = err instanceof Error ? err.message : 'Failed to initialize verification challenge';
          setLoadError(errMsg);
          onError?.(errMsg);
        }
      }
    };

    if (typeof window !== 'undefined') {
      if (window.turnstile) {
        renderWidget();
      } else {
        let script = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
        if (!script) {
          script = document.createElement('script');
          script.id = TURNSTILE_SCRIPT_ID;
          script.src = TURNSTILE_SRC;
          script.async = true;
          script.defer = true;
          document.head.appendChild(script);
        }

        const handleLoad = () => {
          renderWidget();
        };

        const handleError = () => {
          if (isMounted) {
            const msg = 'Failed to load Cloudflare Turnstile script';
            setLoadError(msg);
            onError?.(msg);
          }
        };

        script.addEventListener('load', handleLoad);
        script.addEventListener('error', handleError);

        const intervalId = setInterval(() => {
          if (window.turnstile) {
            clearInterval(intervalId);
            renderWidget();
          }
        }, 100);

        return () => {
          isMounted = false;
          clearInterval(intervalId);
          script?.removeEventListener('load', handleLoad);
          script?.removeEventListener('error', handleError);
          removeWidget();
        };
      }
    }

    return () => {
      isMounted = false;
      removeWidget();
    };
  }, [siteKey, isDevOrTest, theme, size, onVerify, onError, onExpire, removeWidget]);

  if (isDevOrTest) {
    return (
      <div
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-[#5A657D] text-xs font-medium select-none shadow-card ${className}`}
        title="Turnstile is automatically verified in development / test mode"
      >
        <ShieldCheck className="w-4 h-4 text-[#0145F2] shrink-0" />
        <span>Cloudflare Turnstile <span className="text-[#0145F2] font-semibold">(Dev Mode: Verified)</span></span>
        <button
          type="button"
          onClick={resetWidget}
          className="ml-1 text-[#5A657D] hover:text-[#0A1128] transition"
          title="Re-verify"
        >
          <RefreshCw className="w-3 h-3" />
        </button>
      </div>
    );
  }

  return (
    <div className={`turnstile-container my-2 ${className}`}>
      <div ref={containerRef} />
      {loadError && (
        <div className="flex items-center gap-1.5 mt-1.5 text-xs text-rose-600">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}
    </div>
  );
});

TurnstileWidget.displayName = 'TurnstileWidget';

export default TurnstileWidget;
