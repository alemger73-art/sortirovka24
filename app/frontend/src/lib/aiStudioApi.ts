import { getAccountToken } from '@/lib/accountApi';
import { apiUrl } from '@/lib/config';

export type StudioStyle = { id: string; ru: string; kz: string };
export type StudioService = {
  id: string; title_ru: string; title_kz: string;
  description_ru: string; description_kz: string;
  price_kzt: number; media: 'image' | 'video';
  reference_required: boolean; duration_seconds: number | null;
  model: string; styles: StudioStyle[];
};
export type StudioCatalogue = {
  mode: 'preview'; payments_enabled: boolean; generation_enabled: boolean;
  currency: 'KZT'; services: StudioService[];
};
export type StudioInput = {
  service_id: string; style_id: string; description: string;
  reference_present: boolean; reference_consent: boolean;
};
export type StudioDraft = Omit<StudioInput, 'reference_consent'> & {
  id: string; price_kzt: number; status: 'draft'; created_at: string;
};

async function studioRequest<T>(path: string, init?: RequestInit, auth = false): Promise<T> {
  const token = auth ? getAccountToken() : '';
  const response = await fetch(apiUrl('/api/v1/ai-studio' + path), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    cache: 'no-store',
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.detail === 'string' ? body.detail : 'request_failed');
  }
  return response.json() as Promise<T>;
}

export const aiStudioApi = {
  catalogue: () => studioRequest<StudioCatalogue>('/catalog'),
  quote: (input: StudioInput) => studioRequest<{price_kzt: number; mode: 'preview'}>(
    '/quote', { method: 'POST', body: JSON.stringify(input) }),
  drafts: () => studioRequest<StudioDraft[]>('/drafts', undefined, true),
  save: (input: StudioInput) => studioRequest<StudioDraft>(
    '/drafts', { method: 'POST', body: JSON.stringify(input) }, true),
  delete: (id: string) => studioRequest<{deleted: boolean}>(
    '/drafts/' + encodeURIComponent(id), { method: 'DELETE' }, true),
};
