import { useEffect, useState } from 'react';
import { accountApi, getAccountToken } from '@/lib/accountApi';

/** Number for the bell; guests and failed requests simply see no badge. */
export function useUnreadNotifications(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!getAccountToken()) return;
    let live = true;
    accountApi.notifications().then((r) => { if (live) setCount(Number(r?.unread_count) || 0); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return count;
}
