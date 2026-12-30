/** Saved news, newest first; kept on this phone like the hearts on ads and dishes, so no sign-in is needed. */
import { useSyncExternalStore } from 'react';

const KEY = 's24_news_saved_v1';
const listeners = new Set<() => void>();
let saved: string[] | null = null;

function read(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string') : [];
  } catch { return []; }
}
export const loadNewsBookmarks = (): string[] => (saved ??= read());
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function toggleNewsBookmark(slug: string): void {
  saved = loadNewsBookmarks().includes(slug) ? loadNewsBookmarks().filter((s) => s !== slug) : [slug, ...loadNewsBookmarks()];
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode: until the page is closed */ }
  listeners.forEach((fn) => fn());
}

export const useNewsBookmarks = (): string[] => useSyncExternalStore(subscribe, loadNewsBookmarks);
