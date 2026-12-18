import { AppError, normalizeResponseError, normalizeUnknownError } from '../lib/errors/appError';
import { ERROR_CODES } from '../lib/errors/errorCodes';
import { clientEnv } from '../lib/env';

export function resolveApiUrl(input: RequestInfo | URL): RequestInfo | URL {
  if (typeof input === 'string' && clientEnv.apiBaseUrl && input.startsWith('/api')) {
    return `${clientEnv.apiBaseUrl}${input}`;
  }
  return input;
}

function isFirstPartyApiUrl(resolved: RequestInfo | URL): boolean {
  const urlStr = typeof resolved === 'string' ? resolved : resolved instanceof URL ? resolved.toString() : resolved.url;
  if (urlStr.startsWith('/api/') || urlStr === '/api' || urlStr.startsWith('/api?')) return true;
  if (clientEnv.apiBaseUrl) {
    try {
      const apiOrigin = new URL(clientEnv.apiBaseUrl).origin;
      const fallbackBase = typeof window !== 'undefined' ? window.location.origin : apiOrigin;
      return new URL(urlStr, fallbackBase).origin === apiOrigin;
    } catch {
      return false;
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const target = new URL(urlStr, window.location.origin);
      return target.origin === window.location.origin && target.pathname.startsWith('/api');
    } catch {
      return false;
    }
  }
  return false;
}

export type TokenGetter = (forceRefresh?: boolean) => Promise<string | null>;

export interface ResilientFetchOptions extends RequestInit {
  timeoutMs?: number;
  maxRetries?: number;
  idempotencyKey?: string;
  skipAuthRefresh?: boolean;
  onSlowRequest?: (active: boolean) => void;
}

export interface HttpClientEvents {
  onSessionExpired?: () => void;
  onServiceUnavailable?: (err: AppError) => void;
  onSlowLoadingChange?: (isSlow: boolean, cancelCurrent?: () => void) => void;
}

export function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function backoffWithJitter(attempt: number, retryAfterSec?: number): number {
  if (retryAfterSec && retryAfterSec > 0) {
    return Math.min(retryAfterSec * 1000, 10_000);
  }
  const base = 300 * Math.pow(3, attempt); // 300ms, 900ms
  const jitter = Math.floor(Math.random() * 150);
  return Math.min(base + jitter, 5_000);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isIdempotentMethod(method?: string): boolean {
  const m = (method || 'GET').toUpperCase();
  return m === 'GET' || m === 'HEAD' || m === 'OPTIONS';
}

export function createResilientHttpClient(deps?: {
  fetchImpl?: typeof fetch;
  slowThresholdMs?: number;
  events?: HttpClientEvents;
}) {
  const doFetch = deps?.fetchImpl || ((...args: Parameters<typeof fetch>) => fetch(...args));
  const slowThresholdMs = deps?.slowThresholdMs ?? 12_000;
  let tokenGetter: TokenGetter | null = null;
  let activeOrgIdGetter: (() => string | null) | null = null;
  let singleFlightRefresh: Promise<string | null> | null = null;
  let slowInFlight = 0;

  const setSlow = (delta: number, cancelFn?: () => void) => {
    slowInFlight = Math.max(0, slowInFlight + delta);
    deps?.events?.onSlowLoadingChange?.(slowInFlight > 0, cancelFn);
  };

  async function refreshTokenSingleFlight(force: boolean): Promise<string | null> {
    if (!tokenGetter) return null;
    if (!force) {
      return tokenGetter(false);
    }
    if (!singleFlightRefresh) {
      singleFlightRefresh = tokenGetter(true).finally(() => {
        singleFlightRefresh = null;
      });
    }
    return singleFlightRefresh;
  }

  async function resilientFetch(input: RequestInfo | URL, options: ResilientFetchOptions = {}): Promise<Response> {
    const {
      timeoutMs = 25_000,
      maxRetries = 1,
      idempotencyKey,
      skipAuthRefresh = false,
      signal: callerSignal,
      ...init
    } = options;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new AppError({
        status: 0,
        code: ERROR_CODES.NETWORK_OFFLINE,
        message: 'You are currently offline. Check your connection and retry.',
        retryable: true,
        endpoint: String(input)
      });
    }

    const canRetry = isIdempotentMethod(init.method) || Boolean(idempotencyKey);
    const retryBudget = canRetry ? Math.max(0, maxRetries) : 0;

    let refreshedOn401 = false;

    for (let attempt = 0; attempt <= retryBudget; attempt++) {
      const headers = new Headers(init.headers);
      if (!headers.has('X-Request-ID')) {
        headers.set('X-Request-ID', generateRequestId());
      }
      if (idempotencyKey && !headers.has('Idempotency-Key')) {
        headers.set('Idempotency-Key', idempotencyKey);
      }

      const resolvedInput = resolveApiUrl(input);
      const sendAuth = isFirstPartyApiUrl(resolvedInput);

      if (sendAuth && tokenGetter && !headers.has('Authorization')) {
        try {
          const tok = await refreshTokenSingleFlight(false);
          if (tok) headers.set('Authorization', `Bearer ${tok}`);
        } catch {
          headers.delete('Authorization');
        }
      }

      const activeOrgId = activeOrgIdGetter?.() || null;
      if (sendAuth && activeOrgId && !headers.has('x-org-id')) {
        headers.set('x-org-id', activeOrgId);
      }

      const controller = new AbortController();
      const abortFromCaller = () => controller.abort(callerSignal?.reason);
      if (callerSignal) {
        if (callerSignal.aborted) {
          controller.abort(callerSignal.reason);
        } else {
          callerSignal.addEventListener('abort', abortFromCaller, { once: true });
        }
      }

      const timeoutTimer = timeoutMs > 0 ? setTimeout(() => controller.abort(new DOMException('Request timeout', 'AbortError')), timeoutMs) : null;
      let markedSlow = false;
      const slowTimer =
        slowThresholdMs > 0
          ? setTimeout(() => {
              markedSlow = true;
              setSlow(1, () => controller.abort());
            }, slowThresholdMs)
          : null;

      try {
        const res = await doFetch(resolvedInput, {
          ...init,
          headers,
          signal: controller.signal,
          credentials: init.credentials || 'include'
        });

        if (res.status === 401 && !skipAuthRefresh && !refreshedOn401 && tokenGetter) {
          refreshedOn401 = true;
          const prevAuth = headers.get('Authorization');
          const freshToken = await refreshTokenSingleFlight(true);
          if (freshToken && prevAuth !== `Bearer ${freshToken}`) {
            headers.set('Authorization', `Bearer ${freshToken}`);
            headers.set('X-Request-ID', generateRequestId());
            const retryRes = await doFetch(resolvedInput, {
              ...init,
              headers,
              signal: controller.signal,
              credentials: init.credentials || 'include'
            });
            if (retryRes.status !== 401) {
              return retryRes;
            }
          }
          deps?.events?.onSessionExpired?.();
          return res;
        }

        if (res.status === 503) {
          const cloned = res.clone();
          const err = await normalizeResponseError(cloned, String(input));
          deps?.events?.onServiceUnavailable?.(err);
        }

        if (attempt < retryBudget && isRetryableStatus(res.status)) {
          const retryAfterRaw = res.headers.get('retry-after');
          const retryAfter = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : undefined;
          await sleep(backoffWithJitter(attempt, retryAfter));
          continue;
        }

        return res;
      } catch (err) {
        if (callerSignal?.aborted) {
          throw normalizeUnknownError(err);
        }
        if (attempt < retryBudget) {
          await sleep(backoffWithJitter(attempt));
          continue;
        }
        throw normalizeUnknownError(err);
      } finally {
        if (timeoutTimer) clearTimeout(timeoutTimer);
        if (slowTimer) clearTimeout(slowTimer);
        if (markedSlow) setSlow(-1);
        if (callerSignal) callerSignal.removeEventListener('abort', abortFromCaller);
      }
    }

    throw new AppError({
      status: 503,
      code: ERROR_CODES.SERVICE_UNAVAILABLE,
      message: 'Service temporarily unreachable after retries.',
      retryable: true,
      endpoint: String(input)
    });
  }

  return {
    resilientFetch,
    setAuthTokenGetter(getter: TokenGetter | null) {
      tokenGetter = getter;
    },
    setActiveOrgIdGetter(getter: (() => string | null) | null) {
      activeOrgIdGetter = getter;
    },
    getHasTokenGetter() {
      return Boolean(tokenGetter);
    }
  };
}
