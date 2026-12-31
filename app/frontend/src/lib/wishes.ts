/** «Карта желаний»: the API and the unsaved draft of a guest. */
import { getAccountToken } from './accountApi';
import { getAPIBaseURL } from './config';

export interface Wish { id?: string; /** A picture, see wishIcons. */ icon: string; text: string; /** The owner's photo in place of the picture, see wishPhoto. */ photo?: string | null; done_at?: string | null }
export interface WishMap { name: string; /** «world:seed», see wishWorld. */ theme: string; wishes: Wish[] }
export const MAX_WISHES = 9;

const DRAFT = 's24_wish_map';
export function readDraft(): WishMap | null {
  try {
    const map = JSON.parse(localStorage.getItem(DRAFT) || 'null') as WishMap | null;
    return Array.isArray(map?.wishes) && map.wishes.length && map.wishes.every((w) => typeof w.icon === 'string' && typeof w.text === 'string') ? map : null;
  } catch { return null; }
}
export function writeDraft(map: WishMap | null) {
  try { if (map) localStorage.setItem(DRAFT, JSON.stringify(map)); else localStorage.removeItem(DRAFT); } catch { /* private window */ }
}

/** `preview` is the secret key of a look before the section is opened. */
async function call<T>(preview: string, path = '', method = 'GET', body?: unknown): Promise<T> {
  const token = getAccountToken();
  const r = await fetch(`${getAPIBaseURL().replace(/\/$/, '')}/api/v1/wishes${path}${preview ? `?preview=${encodeURIComponent(preview)}` : ''}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => null) as (T & { detail?: unknown }) | null;
  if (!r.ok || !data) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Сервер не ответил, попробуйте ещё раз');
  return data;
}
export const wishesApi = {
  view: (preview = '') => call<{ open: boolean; map: WishMap | null }>(preview),
  /** A photo the server already has (`known`) is not sent again. */
  save: (preview: string, map: WishMap, known: WishMap | null) => call<WishMap>(preview, '', 'PUT', {
    ...map, wishes: map.wishes.map((w) => (w.photo && known?.wishes.some((k) => k.id === w.id && k.photo === w.photo) ? { ...w, photo: 'keep' } : w)) }),
  mark: (preview: string, id: string, done: boolean) => call<WishMap>(preview, `/${id}`, 'POST', { done }),
  remove: (preview: string) => call<{ ok: boolean }>(preview, '', 'DELETE'),
};
