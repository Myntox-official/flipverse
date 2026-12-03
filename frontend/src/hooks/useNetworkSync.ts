import { useEffect, useRef, useState } from 'react';

export type CrossTabEvent =
  | { type: 'AUTH_SIGNED_OUT' }
  | { type: 'AUTH_SESSION_EXPIRED' }
  | { type: 'ORG_SWITCHED'; orgId: string | null };

const CHANNEL_NAME = 'flipverse-session-sync';
const STORAGE_FALLBACK_KEY = 'flipverse:session-sync-event';

export function broadcastCrossTabEvent(evt: CrossTabEvent): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(evt);
      ch.close();
      return;
    }
  } catch {
    // Fallback to localStorage below
  }
  try {
    window.localStorage.setItem(STORAGE_FALLBACK_KEY, JSON.stringify({ evt, ts: Date.now() }));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts
  }
}

export function useNetworkAndTabSync(handlers?: {
  onSessionExpired?: () => void;
  onOrgSwitched?: (orgId: string | null) => void;
}) {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const handleEvent = (evt: CrossTabEvent) => {
      if (evt.type === 'AUTH_SIGNED_OUT' || evt.type === 'AUTH_SESSION_EXPIRED') {
        handlersRef.current?.onSessionExpired?.();
      } else if (evt.type === 'ORG_SWITCHED') {
        handlersRef.current?.onOrgSwitched?.(evt.orgId);
      }
    };

    let ch: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = (msg) => {
        if (msg?.data && typeof msg.data.type === 'string') {
          handleEvent(msg.data as CrossTabEvent);
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_FALLBACK_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue) as { evt?: CrossTabEvent };
        if (parsed?.evt) handleEvent(parsed.evt);
      } catch {
        // Ignore malformed storage payload
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('storage', onStorage);
      ch?.close();
    };
  }, []);

  return { isOnline };
}
