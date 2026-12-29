/** One number of unread messages for the bell, the profile and the list itself. */
import { useEffect, useSyncExternalStore } from 'react';
import { accountApi, getAccountToken } from '@/lib/accountApi';

let count = 0;
let owner = '';
const listeners = new Set<() => void>();

export function setUnread(next: number): void {
  owner = getAccountToken();
  const value = Math.max(0, Math.floor(Number(next) || 0));
  if (value === count) return;
  count = value;
  listeners.forEach((tell) => tell());
}

const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
/** Another account (or nobody) is signed in now: the old number is not shown to them. */
const current = () => (owner && owner === getAccountToken() ? count : 0);

const EVERY_MS = 60_000;

/** Guests and failed requests simply see no badge. */
export function useUnread(): number {
  const value = useSyncExternalStore(subscribe, current, () => 0);
  useEffect(() => {
    const load = () => {
      if (getAccountToken() && !document.hidden) accountApi.notifications({ limit: 1 }).then((r) => setUnread(r.unread_count)).catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, EVERY_MS);
    return () => window.clearInterval(timer);
  }, []);
  return value;
}

/** 1…99 as it is, more as «99+». */
export const badge = (n: number): string => (n > 99 ? '99+' : String(n));
