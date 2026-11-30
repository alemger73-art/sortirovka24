/** Кабинет владельца on the district map: claim a place, keep its card, answer reviews (see routers/directory_owners.py). */
import { getAPIBaseURL } from '@/lib/config';
import { getAccountToken } from '@/lib/accountApi';
import type { Feature } from '@/lib/directoryExtras';

export type ClaimStatus = 'pending' | 'approved' | 'rejected';
export interface OwnerCard {
  phone: string; whatsapp: string; opening_hours: string; description: string; website: string;
  features: Feature[]; promo_title: string; promo_until: string;
}
export interface AdminClaim { id: number; entry_id: number; place: string; name: string; phone: string; note: string; status: ClaimStatus; at: string }

const base = () => `${getAPIBaseURL().replace(/\/$/, '')}/api/v1/directory-owners`;
function adminToken() { try { return localStorage.getItem('_sp924_token') || localStorage.getItem('token') || ''; } catch { return ''; } }
async function call<T>(path: string, init: RequestInit = {}, token = getAccountToken()): Promise<T> {
  const r = await fetch(`${base()}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!r.ok) {
    let msg = r.status >= 500 ? 'Сервер не ответил, попробуйте ещё раз' : `Ошибка ${r.status}`;
    try { const j = await r.json(); if (typeof j.detail === 'string') msg = j.detail; } catch { /* plain */ }
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return r.json() as Promise<T>;
}
const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const ownersApi = {
  mine: () => call<{ items: Record<string, ClaimStatus> }>('/mine'),
  claim: (id: number, note: string) => call<{ status: ClaimStatus }>(`/claim/${id}`, post({ note })),
  save: (id: number, card: OwnerCard) => call<unknown>(`/place/${id}`, { method: 'PUT', body: JSON.stringify(card) }),
  photo: (id: number, photo: string) => call<{ url: string }>(`/place/${id}/photo`, post({ photo })),
  reply: (reviewId: number, text: string) => call<{ reply: string | null }>(`/reply/${reviewId}`, post({ text })),
  admin: {
    list: (status: ClaimStatus) => call<{ items: AdminClaim[]; pending: number }>(`/admin?status=${status}`, {}, adminToken()),
    decide: (id: number, status: 'approved' | 'rejected') => call<{ ok: boolean }>(`/admin/${id}/status`, post({ status }), adminToken()),
  },
};
