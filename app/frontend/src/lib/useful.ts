/** «Новости Сортировки» (`/useful`): API client. */
import { getAPIBaseURL } from '@/lib/config';
import { getAccountToken } from '@/lib/accountApi';
import type { TopicId } from '@/lib/newsTopics';

export interface UsefulTeaser {
  slug: string; title: string; summary: string; badge: string; category: string; image_url: string; created_at: string;
  published_at?: string; topic?: TopicId; event_at?: string; valid_from?: string; valid_until?: string; addresses?: string;
  pin_until?: string; urgent_until?: string; edited_at?: string; cancelled_note?: string; update_slug?: string; poll_open?: boolean;
}
export type UsefulPoll = { question: string; options: string[]; closes_at?: string | null };
export type UsefulResults = { counts: number[]; total: number; mine: number | null };
export interface UsefulCard extends UsefulTeaser {
  changes: string[]; actions: string[]; phones: { number: string; label: string }[];
  source: { title: string; url: string } | null; poll: UsefulPoll | null; poll_results: UsefulResults;
  discussion_post_id: number | null; video_url?: string;
  body?: string; place?: string; route?: string; program?: { time: string; title: string }[]; image_caption?: string; image_author?: string;
}
export interface NewsPage { urgent: UsefulTeaser[]; pinned: UsefulTeaser | null; items: UsefulTeaser[]; total: number; next: string | null; stamp: string }
export interface NewsFilter { topics: TopicId[]; q: string }
export type AdminCard = UsefulCard & { published: boolean };
export type Marks = Partial<Record<'topic' | 'pin_until' | 'urgent_until' | 'cancelled_note' | 'update_slug', string | null>>;

async function call<T>(path: string, init?: RequestInit, token = getAccountToken()): Promise<T> {
  const res = await fetch(`${getAPIBaseURL()}/api/v1/useful${path}`, {
    ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(typeof data?.detail === 'string' ? data.detail : 'Не удалось загрузить'), { status: res.status });
  return data as T;
}

const adminToken = () => { try { return localStorage.getItem('_sp924_token') || localStorage.getItem('token') || ''; } catch { return ''; } };
const listOf = <T,>(r: { items?: T[] }) => (Array.isArray(r?.items) ? r.items : []);

export const useful = {
  list: () => call<{ items: UsefulTeaser[] }>('').then(listOf),
  feed: ({ topics, q }: NewsFilter, before = '') => call<NewsPage>(`/feed?${new URLSearchParams({ topics: topics.join(','), q, before })}`),
  saved: (slugs: string[]) => (slugs.length ? call<{ items: UsefulTeaser[] }>(`/saved?${new URLSearchParams({ slugs: slugs.join(',') })}`).then(listOf) : Promise.resolve([])),
  get: (slug: string) => call<UsefulCard>(`/${encodeURIComponent(slug)}`),
  vote: (slug: string, choice: number) => call<UsefulResults>(`/${encodeURIComponent(slug)}/vote`, { method: 'POST', body: JSON.stringify({ choice }) }),
  admin: {
    list: () => call<{ items: AdminCard[] }>('/admin', {}, adminToken()).then(listOf),
    mark: (slug: string, marks: Marks) => call<AdminCard>(`/admin/${encodeURIComponent(slug)}/marks`, { method: 'PATCH', body: JSON.stringify(marks) }, adminToken()),
  },
};

export function percent(results: UsefulResults, index: number): number {
  return results.total ? Math.round((results.counts[index] || 0) * 100 / results.total) : 0;
}

/** A mark with a term is over by itself, even on a page that has been open since yesterday. */
export const isOn = (until?: string | null) => !!until && Date.parse(until) > Date.now();
