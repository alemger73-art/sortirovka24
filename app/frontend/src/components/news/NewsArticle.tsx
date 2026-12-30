/** One publication. Each kind shows what matters in it; blocks without data are left out. */
import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { ArrowUpRight, Bus, CalendarDays, Clock3, MapPin, MessageCircle, Newspaper, Phone, Share2, TriangleAlert, type LucideIcon } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import BookmarkButton from './BookmarkButton';
import { NewsMeta, NewsWhen } from './NewsMeta';
import NewsPoll from './NewsPoll';
import Notice from '@/components/account/Notice';
import PageHead from '@/components/account/PageHead';
import StreetAlertCard from '@/components/StreetAlertCard';
import Skeleton from '@/components/account/Skeleton';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useSay } from '@/hooks/useSay';
import { track } from '@/lib/analytics';
import { newsMoment, term } from '@/lib/dates';
import { useful, type UsefulCard } from '@/lib/useful';

type Row = { time: string; title: string };
/** «00:30–03:00 — концерт» in the points of an event is a line of its programme. */
const TIMED = /^(\d{1,2}:\d{2}(?:\s*[–—-]\s*\d{1,2}:\d{2})?)\s*[—–-]\s*(.+)$/;

function programOf(card: UsefulCard): { program: Row[]; points: string[] } {
  if (card.program?.length || card.topic !== 'events') return { program: card.program ?? [], points: card.changes };
  const program: Row[] = [];
  const points = card.changes.filter((line) => {
    const m = TIMED.exec(line);
    if (m) program.push({ time: m[1], title: m[2][0].toUpperCase() + m[2].slice(1) });
    return !m;
  });
  return { program, points };
}

export default function NewsArticle({ slug }: { slug: string }) {
  const say = useSay();
  const { hash } = useLocation();
  const [card, setCard] = useState<UsefulCard | null>(null);
  const [failed, setFailed] = useState<'' | 'missing' | 'error'>('');
  const load = useCallback(async () => {
    try { setCard(await useful.get(slug)); setFailed(''); }
    catch (e) { setFailed((e as { status?: number }).status === 404 ? 'missing' : 'error'); }
  }, [slug]);
  useLayoutEffect(() => { window.scrollTo(0, 0); setCard(null); setFailed(''); }, [slug]);
  useEffect(() => { void load(); }, [load]);
  const ready = card !== null;
  useEffect(() => { if (ready && hash === '#poll') document.getElementById('poll')?.scrollIntoView(); }, [ready, hash]);
  usePageSeo({ title: card ? `${card.title} — Сортировка 24` : undefined, description: card?.summary, image: card?.image_url, type: 'article' });

  const share = async () => {
    const url = `${window.location.origin}/useful/${slug}`;
    try {
      if (navigator.share) await navigator.share({ title: card?.title, url });
      else { await navigator.clipboard.writeText(url); toast.success(say('Ссылка скопирована', 'Сілтеме көшірілді')); }
    } catch (e) { if ((e as Error).name !== 'AbortError') toast.error(say('Не удалось поделиться', 'Бөлісу мүмкін болмады')); }
  };

  return (
    <div className="dm ac nw">
      <PageHead title={say('Новости Сортировки', 'Сортировка жаңалықтары')} home="/useful">
        <button type="button" className="ac-icon" onClick={() => void share()} aria-label={say('Поделиться', 'Бөлісу')} data-testid="news-share"><Share2 aria-hidden="true" /></button>
        <BookmarkButton slug={slug} />
      </PageHead>
      <main className="ac-page">
        {failed === 'missing' && <div className="dm-empty is-small"><Newspaper aria-hidden="true" /><h2>{say('Новость не найдена', 'Жаңалық табылмады')}</h2><p>{say('Возможно, её сняли с публикации', 'Ол жариялаудан алынған болуы мүмкін')}</p><Link className="dm-cta" to="/useful">{say('Все новости', 'Барлық жаңалықтар')}</Link></div>}
        {failed === 'error' && <Notice onRetry={() => void load()} />}
        {!card && !failed && <Skeleton rows={3} height={140} />}
        {card && <Body card={card} onCard={setCard} />}
      </main>
    </div>
  );
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return <section>{title && <h2>{title}</h2>}{children}</section>;
}

function Body({ card, onCard }: { card: UsefulCard; onCard: (card: UsefulCard) => void }) {
  const say = useSay();
  const kz = say('', 'kz') === 'kz';
  const memo = !card.topic || card.topic === 'useful';
  const { program, points } = programOf(card);
  const facts: [LucideIcon, string, string | undefined][] = [
    [CalendarDays, say('Когда', 'Қашан'), newsMoment(card.event_at, kz)],
    [Clock3, say('Действует', 'Қолданылады'), term(card.valid_from, card.valid_until, kz)],
    [MapPin, say('Место', 'Орны'), card.place],
    [Bus, say('Маршрут', 'Бағыт'), card.route],
    [MapPin, say('Адреса', 'Мекенжайлар'), card.addresses],
  ];
  const paragraphs = (card.body || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const caption = [card.image_caption, card.image_author && `${say('Фото', 'Фото')}: ${card.image_author}`].filter(Boolean).join('. ');
  return (
    <article className="nw-article">
      {card.cancelled_note && <div className="dm-alert" role="status"><p><TriangleAlert aria-hidden="true" /> <b>{say('Отменено', 'Тоқтатылды')}.</b> {card.cancelled_note}</p>
        {card.update_slug && <Link to={`/useful/${card.update_slug}`}>{say('Читать обновление', 'Жаңартуды оқу')}</Link>}</div>}
      <NewsMeta item={card} updated />
      <h1>{card.title}</h1>
      {/* Older cards keep the term as ready words. */}
      {!card.event_at && !card.valid_from && !card.valid_until && <NewsWhen item={card} />}
      {card.video_url
        ? <video src={card.video_url} poster={card.image_url || undefined} controls playsInline preload="metadata" onPlay={() => track('useful_video', { card: card.slug })} />
        : card.image_url && <figure><a href={card.image_url} target="_blank" rel="noopener noreferrer" aria-label={say('Открыть картинку целиком', 'Суретті толық ашу')}><img src={card.image_url} alt="" /></a>{caption && <figcaption>{caption}</figcaption>}</figure>}
      {card.summary && <p className="nw-lead">{card.summary}</p>}
      {facts.some(([, , value]) => value) && <dl className="ac-facts">{facts.map(([Icon, name, value]) => value && <div key={name}><Icon aria-hidden="true" /><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
      {program.length > 0 && <Section title={say('Программа', 'Бағдарлама')}><dl className="nw-program">{program.map((p) => <div key={p.time + p.title}><dt>{p.time}</dt><dd>{p.title}</dd></div>)}</dl></Section>}
      {paragraphs.length > 0 && <Section>{paragraphs.map((p, i) => <p key={i}>{p}</p>)}</Section>}
      {points.length > 0 && <Section title={memo ? say('Что изменится', 'Не өзгереді') : card.topic === 'transport' ? say('Изменения', 'Өзгерістер') : undefined}><ul>{points.map((x) => <li key={x}>{x}</li>)}</ul></Section>}
      {(card.actions.length > 0 || card.phones.length > 0) && (
        <Section title={memo ? say('Что делать', 'Не істеу керек') : say('Советы', 'Кеңестер')}>
          {card.actions.length > 0 && <ul>{card.actions.map((x) => <li key={x}>{x}</li>)}</ul>}
          {card.phones.map((p) => <a key={p.number} className="nw-phone" href={`tel:${p.number}`} onClick={() => track('useful_call', { card: card.slug, number: p.number })}><Phone aria-hidden="true" /><b>{p.number}</b><span>{p.label}</span></a>)}
        </Section>
      )}
      {card.topic === 'utilities' && !card.cancelled_note && <StreetAlertCard />}
      <NewsPoll card={card} onResults={(r) => onCard({ ...card, poll_results: r })} />
      {card.source && <p className="nw-source">{say('Источник', 'Дереккөз')}: {card.source.url
        ? <a href={card.source.url} target="_blank" rel="noopener noreferrer">{card.source.title}<ArrowUpRight aria-hidden="true" /></a> : card.source.title}</p>}
      {card.discussion_post_id && <Link className="dm-cta nw-discuss" to={`/dom/post/${card.discussion_post_id}`} onClick={() => track('useful_discuss', { card: card.slug })}><MessageCircle aria-hidden="true" />{say('Обсудить с соседями', 'Көршілермен талқылау')}</Link>}
    </article>
  );
}
