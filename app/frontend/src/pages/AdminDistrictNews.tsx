/** Admin: editorial marks of «Новости Сортировки» — topic, pinned story, urgent message, cancellation. The text itself is not touched here. */
import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TOPICS } from '@/lib/newsTopics';
import { isOn, useful, type AdminCard, type Marks } from '@/lib/useful';

const KARAGANDA = '+05:00';
const MARKS = ['topic', 'pin_until', 'urgent_until', 'cancelled_note', 'update_slug'] as const;
type Form = Record<(typeof MARKS)[number], string>;

/** Stored in UTC, edited by the clock of Karaganda. */
const toField = (iso?: string | null) => (iso ? new Date(Date.parse(iso) + 5 * 3_600_000).toISOString().slice(0, 16) : '');
const toIso = (field: string) => (field ? `${field}:00${KARAGANDA}` : null);
const formOf = (c: AdminCard): Form => ({ topic: c.topic || '', pin_until: toField(c.pin_until), urgent_until: toField(c.urgent_until), cancelled_note: c.cancelled_note || '', update_slug: c.update_slug || '' });

export default function AdminDistrictNews() {
  const [cards, setCards] = useState<AdminCard[] | null>(null);
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState('');
  useEffect(() => { useful.admin.list().then(setCards).catch((e) => setFailed((e as Error).message)); }, []);
  if (failed) return <p role="alert" className="py-10 text-center text-red-600">{failed}</p>;
  if (!cards) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-gray-400" /></div>;
  const shown = cards.filter((c) => `${c.title} ${c.slug}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="max-w-3xl space-y-4">
      <div><h1 className="text-xl font-bold">Новости Сортировки</h1>
        <p className="mt-1 text-sm text-gray-500">Рубрика, закрепление и срочные сообщения. Время — по Караганде. Закрепление и пометка «Важно» снимаются сами в указанный срок. Без рубрики: {cards.filter((c) => !c.topic).length}.</p></div>
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Найти по заголовку" aria-label="Найти по заголовку" />
      {shown.map((card) => <CardMarks key={card.slug} card={card} cards={cards} onSaved={(next) => setCards(cards.map((c) => (c.slug === next.slug ? next : c)))} />)}
      {shown.length === 0 && <p className="py-8 text-center text-gray-500">Ничего не найдено</p>}
    </div>
  );
}

function CardMarks({ card, cards, onSaved }: { card: AdminCard; cards: AdminCard[]; onSaved: (card: AdminCard) => void }) {
  const [form, setForm] = useState(() => formOf(card));
  const [busy, setBusy] = useState(false);
  const saved = formOf(card);
  const changed = MARKS.filter((k) => form[k] !== saved[k]);
  const field = (key: keyof Form) => ({ value: form[key], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [key]: e.target.value }) });
  const select = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm';

  const save = async () => {
    setBusy(true);
    try {
      const marks: Marks = Object.fromEntries(changed.map((k) => [k, k.endsWith('_until') ? toIso(form[k]) : form[k].trim() || null]));
      const next = await useful.admin.mark(card.slug, marks);
      onSaved(next); setForm(formOf(next));
      toast.success('Сохранено');
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900" data-testid="news-marks">
      <div className="flex items-start justify-between gap-3">
        <div><b>{card.title}</b>
          <p className="text-sm text-gray-500">{[!card.published && 'Черновик', isOn(card.pin_until) && 'Закреплена', isOn(card.urgent_until) && 'Важно', card.cancelled_note && 'Отменено'].filter(Boolean).join(' · ')}</p></div>
        <a href={`/useful/${card.slug}`} target="_blank" rel="noopener noreferrer" aria-label="Открыть на сайте" className="p-2 text-gray-500"><ExternalLink className="h-5 w-5" /></a>
      </div>
      <div className="grid gap-3 text-sm sm:grid-cols-3">
        <label>Рубрика<select className={select} {...field('topic')}><option value="">Без рубрики</option>{TOPICS.map((t) => <option key={t.id} value={t.id}>{t.ru}</option>)}</select></label>
        <label>Закрепить до<Input type="datetime-local" {...field('pin_until')} /></label>
        <label>«Важно» до<Input type="datetime-local" {...field('urgent_until')} /></label>
      </div>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <label>Отменено — причина<Input maxLength={300} placeholder="Пусто — событие в силе" {...field('cancelled_note')} /></label>
        <label>Новость с обновлением<select className={select} {...field('update_slug')}><option value="">Нет</option>{cards.filter((c) => c.published && c.slug !== card.slug).map((c) => <option key={c.slug} value={c.slug}>{c.title}</option>)}</select></label>
      </div>
      {changed.length > 0 && <Button onClick={() => void save()} disabled={busy}><Save className="mr-2 h-4 w-4" />{busy ? 'Сохраняем…' : 'Сохранить'}</Button>}
    </section>
  );
}
