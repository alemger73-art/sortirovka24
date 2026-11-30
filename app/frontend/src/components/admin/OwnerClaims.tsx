import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ownersApi, type AdminClaim } from '@/lib/directoryOwners';

/** «Владельцы бизнеса»: call the person, then confirm — from then on he keeps his card himself. */
export default function OwnerClaims() {
  const [items, setItems] = useState<AdminClaim[]>([]);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(0);
  const load = useCallback(async () => {
    try { const r = await ownersApi.admin.list('pending'); setItems(r.items); setPending(r.pending); setError(''); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function decide(id: number, status: 'approved' | 'rejected') {
    setBusy(id);
    try { await ownersApi.admin.decide(id, status); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(0); }
  }
  if (!pending && !error) return null;
  return (
    <section className="rounded-xl border p-4 space-y-3" aria-label="Владельцы бизнеса">
      <h2 className="font-bold text-lg">Владельцы бизнеса <span className="ml-2 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-sm">{pending}</span></h2>
      <p className="text-sm text-slate-600">Позвоните по номеру и убедитесь, что это действительно владелец или сотрудник. После подтверждения он сам меняет часы, телефон, фото и акции, и отвечает на отзывы.</p>
      {error && <p role="alert" className="text-sm text-red-700 bg-red-50 p-3 rounded-lg">{error}</p>}
      {items.map((c) => (
        <article key={c.id} className="rounded-lg border p-3 text-sm space-y-1">
          <div><b>{c.place}</b> — {c.name || 'без имени'}, <a className="text-blue-600" href={`tel:${c.phone}`}>{c.phone}</a></div>
          {c.note && <p className="text-slate-600">{c.note}</p>}
          <div className="flex gap-2"><Button size="sm" disabled={busy === c.id} onClick={() => void decide(c.id, 'approved')}>Подтвердить</Button>
            <Button size="sm" variant="outline" disabled={busy === c.id} onClick={() => void decide(c.id, 'rejected')}>Отклонить</Button></div>
        </article>
      ))}
    </section>
  );
}
