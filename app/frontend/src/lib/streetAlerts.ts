/** The street whose electricity and water cut-offs the resident wants to hear about. */
import { getAccountToken } from '@/lib/accountApi';
import { getAPIBaseURL } from '@/lib/config';

type Mine = { street: string | null; suggested?: string | null };

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const token = getAccountToken();
  const res = await fetch(`${getAPIBaseURL()}/api/v1/${path}`, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Не получилось, попробуйте ещё раз');
  return data as T;
}

export const streetAlerts = {
  mine: () => call<Mine>('street-alerts/me'),
  choose: (street: string) => call<Mine>('street-alerts/me', 'PUT', { street }),
  leave: () => call<Mine>('street-alerts/me', 'DELETE'),
  streets: () => call<{ streets?: string[] }>('neighbors/streets').then((r) => (Array.isArray(r.streets) ? r.streets : [])),
};
