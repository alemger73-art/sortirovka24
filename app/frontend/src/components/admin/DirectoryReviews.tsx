import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { reviewsApi, type AdminReview, type ReviewStatus } from '@/lib/directoryReviews';

const TABS: [ReviewStatus, string][] = [['pending', 'На проверке'], ['published', 'Опубликованы'], ['hidden', 'Скрыты']];

/** Отзывы о местах на карте: the owner publishes or hides each one; only published ones make the stars. */
export default function DirectoryReviews() {
  const [tab, setTab] = useState<ReviewStatus>('pending');
  const [items, setItems] = useState<AdminReview[]>([]);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(0);

  const load = useCallback(async () => {
    setError('');
    try { const r = await reviewsApi.admin.list(tab); setItems(r.items); setPending(r.pending); }
    catch (e) { setError((e as Error).message); }
  }, [tab]);
  useEffect(() => { void load(); }, [load]);

  async function decide(id: number, status: 'published' | 'hidden') {
    setBusy(id);
    try { await reviewsApi.admin.status(id, status); await load(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(0); }
  }

  return (
    <section className="rounded-xl border p-4 space-y-3" aria-label="Отзывы на карте">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-bold text-lg mr-auto">Отзывы на карте{pending ? <span className="ml-2 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-sm">{pending} на проверке</span> : null}</h2>
        {TABS.map(([id, label]) => <Button key={id} size="sm" variant={tab === id ? 'default' : 'outline'} onClick={() => setTab(id)}>{label}</Button>)}
      </div>
      {error && <p role="alert" className="text-sm text-red-700 bg-red-50 p-3 rounded-lg">{error}</p>}
      {!error && !items.length && <p className="text-sm text-slate-500">{tab === 'pending' ? 'Новых отзывов нет.' : 'Пусто.'}</p>}
      {items.map((r) => (
        <article key={r.id} className="rounded-lg border p-3 text-sm space-y-1">
          <div className="flex flex-wrap gap-x-3 gap-y-1"><b>{r.place}</b><span className="text-amber-600">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span><span className="text-slate-500">{r.author} · {new Date(r.at).toLocaleString('ru-RU')}</span></div>
          {r.text ? <p className="whitespace-pre-wrap break-words">{r.text}</p> : <p className="text-slate-500">Только звёзды, без текста</p>}
          <div className="flex gap-2 pt-1">
            {r.status !== 'published' && <Button size="sm" disabled={busy === r.id} onClick={() => void decide(r.id, 'published')}>Опубликовать</Button>}
            {r.status !== 'hidden' && <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => void decide(r.id, 'hidden')}>Скрыть</Button>}
          </div>
        </article>
      ))}
    </section>
  );
}
