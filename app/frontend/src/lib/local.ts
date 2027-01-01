/** Pages put together from the news and the directory (`/api/v1/local`): a topic of the directory, outages, «Сортировка сегодня». */
import { useCallback, useEffect, useState } from 'react';
import { getAPIBaseURL } from '@/lib/config';
import type { UsefulTeaser } from '@/lib/useful';

export interface Place { id: number; name: string; category: string; address: string; phone: string; phone_link: string; hours: string; always_open: boolean; website: string; on_map: boolean; checked_at: string }
export interface TopicLink { slug: string; name: string }
export interface DirectoryTopic extends TopicLink { heading: string; intro: string; places: Place[]; checked_at: string; topics: TopicLink[] }
export type Outage = UsefulTeaser & { when: 'today' | 'tomorrow' };
export interface OutagesData { date: string; now: Outage[]; past: UsefulTeaser[]; services: Place[] }
export interface ForecastDay { date: string; min: number; max: number; wind: number; words: string }
export interface TodayData {
  date: string; public: boolean; weather: { temp: number; feels: number; words: string; days: ForecastDay[] } | null; kitchen: string;
  outages: Outage[]; events: UsefulTeaser[]; valid: UsefulTeaser[]; fresh: UsefulTeaser[]; open_now: Place[]; services: Place[];
}

/** One GET request of a page: what came, whether it failed and how to repeat it. */
export function useLocal<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState<'' | 'missing' | 'error'>('');
  const load = useCallback(async (alive: () => boolean = () => true) => {
    setFailed('');
    try {
      const res = await fetch(`${getAPIBaseURL()}/api/v1/local/${path}`);
      if (!res.ok) { if (alive()) setFailed(res.status === 404 ? 'missing' : 'error'); return; }
      const body = await res.json() as T;
      if (alive()) setData(body);
    } catch { if (alive()) setFailed('error'); }
  }, [path]);
  useEffect(() => { let on = true; setData(null); void load(() => on); return () => { on = false; }; }, [load]);
  return { data, failed, reload: () => void load() };
}
