/** Баня: types and calls (see backend services/banya.py). */
import { getAPIBaseURL } from '@/lib/config';
import { getAccountToken } from '@/lib/accountApi';

export interface BanyaSettings {
  title: string; address: string; open: string; close: string; price_hour: number; people_included: number;
  extra_person_hour: number; people_max: number; min_hours: number; max_hours: number; cleaning_min: number;
  prepay_percent: number; hold_min: number; bonus_percent: number; free_cancel_hours: number; included: string[];
  phone: string; kaspi_phone: string; kaspi_name: string;
}
export type BookingStatus = 'pending' | 'confirmed' | 'done' | 'cancelled' | 'expired' | 'no_show';
export interface Booking {
  id: number; code: string; day: string; start: string; end: string; minutes: number; people: number; total: number;
  bonus: number; to_pay: number; prepay: number; rest: number; status: BookingStatus; status_ru: string; source: string;
  name: string; kaspi_phone: string; kaspi_name: string; hold_until: string | null; phone?: string;
}
export interface BanyaPage {
  settings: BanyaSettings; owner_test: boolean; owner: boolean; signed_in: boolean; today: string;
  mine: { bookings: Booking[]; bonus: number } | null; owner_day: Booking[] | null;
}
export interface Slot { start: number; time: string; free: boolean; max_minutes: number }
export interface Quote { total: number; bonus: number; to_pay: number; prepay: number; bonus_cap: number }

const base = () => `${getAPIBaseURL().replace(/\/$/, '')}/api/v1/banya`;

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAccountToken();
  const r = await fetch(`${base()}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!r.ok) {
    let msg = r.status >= 500 ? 'Сервер не ответил, попробуйте ещё раз' : `Ошибка ${r.status}`;
    try { const j = await r.json(); if (typeof j.detail === 'string') msg = j.detail; } catch { /* plain text */ }
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return r.json() as Promise<T>;
}

export const banyaApi = {
  page: () => call<BanyaPage>(''),
  day: (day: string) => call<{ day: string; slots: Slot[] }>(`/day/${day}`),
  quote: (people: number, minutes: number, bonus: number) => call<Quote>(`/quote?people=${people}&minutes=${minutes}&bonus=${bonus}`),
  book: (body: { day: string; start: number; minutes: number; people: number; bonus: number; note: string }) =>
    call<Booking>('/bookings', { method: 'POST', body: JSON.stringify(body) }),
  cancel: (id: number) => call<Booking>(`/bookings/${id}/cancel`, { method: 'POST' }),
};

export const tenge = (n: number) => `${n.toLocaleString('ru-RU')} ₸`;
export const hoursWord = (minutes: number) => {
  const h = minutes / 60;
  return `${String(h).replace('.', ',')} ч`;
};
