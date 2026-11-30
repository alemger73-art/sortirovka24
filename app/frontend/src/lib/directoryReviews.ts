/** Отзывы о местах на карте Сортировки: stars for the list, reviews in the card, the owner's queue. */
import { getAPIBaseURL } from '@/lib/config';
import { getAccountToken } from '@/lib/accountApi';

export type Stars = { rating: number; count: number };
export type Review = { id: number; author: string; rating: number; text: string; at: string; reply?: string | null };
export type PlaceReviews = { rating: number | null; count: number; items: Review[]; mine: { rating: number; text: string; status: string } | null };
export type ReviewStatus = 'pending' | 'published' | 'hidden';
export type AdminReview = { id: number; entry_id: number; place: string; author: string; rating: number; text: string; status: ReviewStatus; at: string };

const base = () => `${getAPIBaseURL().replace(/\/$/, '')}/api/v1/directory-reviews`;
function adminToken() {
  try { return localStorage.getItem('_sp924_token') || localStorage.getItem('token') || ''; } catch { return ''; }
}
async function call<T>(path: string, init: RequestInit = {}, token = getAccountToken()): Promise<T> {
  const r = await fetch(`${base()}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!r.ok) {
    let msg = r.status >= 500 ? 'Сервер не ответил, попробуйте ещё раз' : `Ошибка ${r.status}`;
    try { const j = await r.json(); if (typeof j.detail === 'string') msg = j.detail; } catch { /* plain */ }
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return r.json() as Promise<T>;
}

export const reviewsApi = {
  summary: () => call<{ items: Record<string, Stars> }>('/summary'),
  place: (id: number) => call<PlaceReviews>(`/place/${id}`),
  write: (id: number, rating: number, text: string) => call<{ status: string }>(`/place/${id}`, { method: 'POST', body: JSON.stringify({ rating, text }) }),
  admin: {
    list: (status: ReviewStatus) => call<{ items: AdminReview[]; pending: number }>(`/admin?status=${status}`, {}, adminToken()),
    status: (id: number, status: 'published' | 'hidden') => call<{ ok: boolean }>(`/admin/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }, adminToken()),
  },
};
