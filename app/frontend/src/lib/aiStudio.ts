/** ИИ-студия: types and calls (see backend services/ai_studio.py). */
import { getAPIBaseURL } from '@/lib/config';
import { getAccountToken } from '@/lib/accountApi';

export type TemplateId = 'ded_moroz' | 'animate' | 'card';
export type ModelKind = 'image' | 'video' | 'upscale';

export interface StudioModel {
  id: string; title: string; kind: ModelKind; about: string; aspects: string[]; durations: number[]; audio: boolean; tags: string[];
  /** Can start from text / from the resident's picture. */
  text: boolean; ref: boolean;
  /** Credits by duration ("0" for pictures): without and with sound. */
  prices: Record<string, { silent: number; audio: number }>;
}
export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface Template {
  id: TemplateId; title: string; price: number; kind: 'image' | 'video'; about: string;
  deeds?: { id: string; boy: string; girl: string }[]; motions?: string[]; styles?: string[];
}
export interface Preset { id: string; group: string; title: string; about: string; kind: 'image' | 'video'; price: number; cover: string | null; uses: number; badge: '' | 'hit' | 'new' }
export interface Job {
  id: number; template: TemplateId | 'free' | 'preset'; title: string; kind: 'image' | 'video'; status: JobStatus; status_ru: string;
  cost: number; result_url: string | null; error: string | null; created_at: string; params: Record<string, string>;
  /** While it runs: the steps in words, the current one, about how many seconds are left. */
  progress: { steps?: string[]; step?: number; eta?: number };
}
export interface Topup { id: number; amount: number; credits: number; status: 'pending' | 'paid' | 'rejected'; code: string; at?: string;
  kaspi_phone?: string; kaspi_name?: string }
export interface StudioView {
  open: boolean; owner_test: boolean; free: boolean; catalog: Template[]; presets: Preset[]; models: StudioModel[]; packs: [number, number][];
  kaspi: { phone: string; name: string }; signed_in: boolean;
  mine: { balance: number; jobs: Job[]; topups: Topup[] } | null;
  /** Credits given right now for the first visit (0 when not this time), and the size of that present. */
  welcome: number; welcome_credits: number;
}

const root = () => getAPIBaseURL().replace(/\/$/, '');
const base = () => `${root()}/api/v1/ai-studio`;

/** The key of a result picture (/api/v1/ai-studio/files/<key>.jpg), to start a new generation from it. */
export const resultKey = (url: string | null) => (url && /\/files\/([0-9a-f]{16})\.jpg$/.exec(url)?.[1]) || '';

/** A link that works outside the site too (WhatsApp, stories). */
export const absoluteUrl = (url: string) => new URL(resultUrl(url), window.location.origin).href;

/** Results come as site paths (cards) or full links (videos). */
export const resultUrl = (url: string) => (url.startsWith('/') ? `${root()}${url}` : url);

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
const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const studioApi = {
  view: () => call<StudioView>(''),
  uploadPhoto: (image: string) => call<{ key: string }>('/photos', post({ image })),
  improve: (idea: string, kind: string) => call<{ prompt: string }>('/prompt/improve', post({ idea, kind })),
  topup: (amount: number) => call<Topup>('/topups', post({ amount })),
  setCover: (preset: string, jobId: number) => call<unknown>('/admin/cover', { method: 'PUT', body: JSON.stringify({ preset, job_id: jobId }) }),
  order: (template: TemplateId | 'free' | 'preset', params: Record<string, unknown>) => call<Job>('/orders', post({ template, params })),
};
