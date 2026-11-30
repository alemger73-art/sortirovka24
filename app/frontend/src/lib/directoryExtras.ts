/** Features, promotions and photos of places on the district map (see services/directory_extras.py, directory_photos.py). */
import { getAPIBaseURL } from '@/lib/config';
import { getAccountToken } from '@/lib/accountApi';

export type Feature = 'delivery' | 'card' | 'kaspi' | 'parking' | 'wifi' | 'kids';
export interface Extras { features: Feature[]; promo: { title: string; until: string | null } | null }
export type ExtrasMap = Record<string, Extras>;
export interface AdminPhoto { key: string; entry_id: number; place: string; author: string; status: string; image: string; at: string }

export const FEATURE_LABELS: Record<Feature, { ru: string; kz: string }> = {
  delivery: { ru: 'Доставка', kz: 'Жеткізу' }, card: { ru: 'Оплата картой', kz: 'Картамен төлеу' }, kaspi: { ru: 'Kaspi QR', kz: 'Kaspi QR' },
  parking: { ru: 'Парковка', kz: 'Тұрақ' }, wifi: { ru: 'Wi-Fi', kz: 'Wi-Fi' }, kids: { ru: 'Детская комната', kz: 'Балалар бөлмесі' },
};

const root = () => getAPIBaseURL().replace(/\/$/, '');
function adminToken() { try { return localStorage.getItem('_sp924_token') || localStorage.getItem('token') || ''; } catch { return ''; } }
async function call<T>(path: string, init: RequestInit = {}, token = getAccountToken()): Promise<T> {
  const r = await fetch(`${root()}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!r.ok) {
    let msg = r.status >= 500 ? 'Сервер не ответил, попробуйте ещё раз' : `Ошибка ${r.status}`;
    try { const j = await r.json(); if (typeof j.detail === 'string') msg = j.detail; } catch { /* plain */ }
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return r.json() as Promise<T>;
}

export const extrasApi = {
  all: () => call<{ items: ExtrasMap }>('/api/v1/directory-extras'),
  save: (id: number, features: Feature[], promoTitle: string, promoUntil: string) =>
    call<Extras>(`/api/v1/directory-extras/${id}`, { method: 'PUT', body: JSON.stringify({ features, promo_title: promoTitle, promo_until: promoUntil }) }, adminToken()),
};

export const photosApi = {
  ofPlace: (id: number) => call<{ items: string[] }>(`/api/v1/directory-photos/place/${id}`),
  add: (id: number, photo: string) => call<{ status: string }>(`/api/v1/directory-photos/place/${id}`, { method: 'POST', body: JSON.stringify({ photo }) }),
  admin: {
    list: (status = 'pending') => call<{ items: AdminPhoto[]; pending: number }>(`/api/v1/directory-photos/admin?status=${status}`, {}, adminToken()),
    status: (key: string, status: 'published' | 'hidden') => call<{ ok: boolean }>(`/api/v1/directory-photos/admin/${key}/status`, { method: 'POST', body: JSON.stringify({ status }) }, adminToken()),
  },
};
