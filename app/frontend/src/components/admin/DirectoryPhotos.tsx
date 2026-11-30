import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { photosApi, type AdminPhoto } from '@/lib/directoryExtras';

/** Фото от жителей: the owner publishes or hides each one before it shows in a place's card. */
export default function DirectoryPhotos() {
  const [items, setItems] = useState<AdminPhoto[]>([]);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    try { const r = await photosApi.admin.list('pending'); setItems(r.items); setPending(r.pending); setError(''); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function decide(key: string, status: 'published' | 'hidden') {
    setBusy(key);
    try { await photosApi.admin.status(key, status); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  }
  if (!pending && !error) return null;
  return (
    <section className="rounded-xl border p-4 space-y-3" aria-label="Фото на проверке">
      <h2 className="font-bold text-lg">Фото на проверке <span className="ml-2 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-sm">{pending}</span></h2>
      {error && <p role="alert" className="text-sm text-red-700 bg-red-50 p-3 rounded-lg">{error}</p>}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {items.map((p) => (
          <figure key={p.key} className="rounded-lg border p-2 space-y-2 text-sm">
            <img src={p.image} alt={`Фото: ${p.place}`} className="h-32 w-full rounded object-cover" />
            <figcaption><b>{p.place}</b><br /><span className="text-slate-500">{p.author.replace(/ #.*/, '')}</span></figcaption>
            <div className="flex gap-1">
              <Button size="sm" disabled={busy === p.key} onClick={() => void decide(p.key, 'published')}>Опубликовать</Button>
              <Button size="sm" variant="outline" disabled={busy === p.key} onClick={() => void decide(p.key, 'hidden')}>Скрыть</Button>
            </div>
          </figure>
        ))}
      </div>
    </section>
  );
}
