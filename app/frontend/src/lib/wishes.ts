/** «Карта желаний»: the choices, the API and the unsaved draft of a guest. */
import { getAccountToken } from './accountApi';
import { getAPIBaseURL } from './config';

export interface Wish { id?: string; kind: string; text: string; done_at?: string | null }
export interface WishMap { name: string; theme: string; wishes: Wish[] }
export const MAX_WISHES = 9;

/** kind → [ru, kz, tile colours of the big map]. The first words a resident may rewrite. */
export const KINDS: Record<string, [string, string, string, string]> = {
  home: ['Свой дом', 'Өз үйім', '#2f9e72', '#14614a'], car: ['Новая машина', 'Жаңа көлік', '#3a7bea', '#1b3f9b'],
  travel: ['Путешествие', 'Саяхат', '#25a5d8', '#0f5c93'], family: ['Счастливая семья', 'Бақытты отбасы', '#f08a3c', '#b04a16'],
  health: ['Крепкое здоровье', 'Мықты денсаулық', '#ef5670', '#a3213f'], love: ['Любовь', 'Махаббат', '#d86bb4', '#8a2f78'],
  baby: ['Малыш', 'Сәби', '#f2b23d', '#b56f12'], work: ['Любимая работа', 'Сүйікті жұмыс', '#7a6be6', '#40329c'],
  money: ['Достаток', 'Молшылық', '#d9a02c', '#8c5b0c'], study: ['Выучиться', 'Оқу бітіру', '#5567d8', '#28348f'],
  sport: ['Победы в спорте', 'Спорттағы жеңіс', '#1fa7a0', '#0d5f66'], repair: ['Ремонт', 'Жөндеу', '#8b7a6a', '#54463a'],
  pet: ['Питомец', 'Үй жануары', '#b9814a', '#73471d'], hobby: ['Любимое дело', 'Сүйікті ісім', '#c65fd0', '#743089'],
  sea: ['Отдых на море', 'Теңізде демалу', '#22a7c9', '#0c5f86'], own: ['Моя мечта', 'Менің арманым', '#4a6cf0', '#2a2f96'],
};
export const THEMES: [string, string, string][] = [['rails', 'Станция', 'Станция'], ['city', 'Ночной район', 'Түнгі аудан'], ['snow', 'Зима', 'Қыс']];
export const wishIcon = (kind: string) => `/wishes/${kind}.webp`;
export const themeImage = (theme: string) => `/wishes/${theme}.webp`;

const DRAFT = 's24_wish_map';
export function readDraft(): WishMap | null {
  try {
    const map = JSON.parse(localStorage.getItem(DRAFT) || 'null') as WishMap | null;
    return Array.isArray(map?.wishes) && map.wishes.length && map.wishes.every((w) => w.kind in KINDS && typeof w.text === 'string') ? map : null;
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
  save: (preview: string, map: WishMap) => call<WishMap>(preview, '', 'PUT', map),
  mark: (preview: string, id: string, done: boolean) => call<WishMap>(preview, `/${id}`, 'POST', { done }),
  remove: (preview: string) => call<{ ok: boolean }>(preview, '', 'DELETE'),
};
