import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FEATURE_LABELS, extrasApi, type Feature } from '@/lib/directoryExtras';

/** «Отметки и акция» of one place: what the map can filter by, and a promotion with its last day. */
export default function PlaceExtras({ entryId }: { entryId: number }) {
  const [features, setFeatures] = useState<Feature[]>([]);
  const [title, setTitle] = useState('');
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    extrasApi.all().then((r) => {
      const mine = r.items[String(entryId)];
      setFeatures(mine?.features || []); setTitle(mine?.promo?.title || ''); setUntil(mine?.promo?.until || '');
    }).catch(() => { /* empty form */ });
  }, [entryId]);
  const toggle = (f: Feature) => setFeatures((list) => (list.includes(f) ? list.filter((x) => x !== f) : [...list, f]));
  async function save() {
    setBusy(true); setNote('');
    try { await extrasApi.save(entryId, features, title, until); setNote('Отметки и акция сохранены'); }
    catch (e) { setNote((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <fieldset className="rounded-lg border p-3 space-y-3">
      <legend className="px-1 text-sm font-semibold">Отметки и акция на карте</legend>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(FEATURE_LABELS) as Feature[]).map((f) => (
          <label key={f} className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm"><input type="checkbox" checked={features.includes(f)} onChange={() => toggle(f)} />{FEATURE_LABELS[f].ru}</label>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_170px] gap-2">
        <label className="grid gap-1 text-sm">Акция<Input value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} placeholder="−10% на всё до конца недели" /></label>
        <label className="grid gap-1 text-sm">До какого дня<Input type="date" value={until} min={new Date().toLocaleDateString('sv-SE')} onChange={(e) => setUntil(e.target.value)} /></label>
      </div>
      <div className="flex items-center gap-3"><Button type="button" variant="outline" disabled={busy} onClick={() => void save()}>Сохранить отметки</Button>{note && <span className="text-sm" role="status">{note}</span>}</div>
    </fieldset>
  );
}
