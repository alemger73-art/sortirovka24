/** «Новости Сортировки»: urgent first, one pinned story, then everything by the time of publication.
 *  Topics and the search live in the address, so «назад» from an article returns to the same place of the same list. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Newspaper, Search, SlidersHorizontal, X } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import NewsRow, { PinnedNews } from './NewsRow';
import TopicSheet from './TopicSheet';
import UrgentNews from './UrgentNews';
import Notice from '@/components/account/Notice';
import PageHead from '@/components/account/PageHead';
import Skeleton from '@/components/account/Skeleton';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useSay } from '@/hooks/useSay';
import { useScrollMemory } from '@/hooks/useScrollMemory';
import { track } from '@/lib/analytics';
import { readTopics, TOPICS, type TopicId } from '@/lib/newsTopics';
import { isOn, useful, type NewsPage } from '@/lib/useful';

const REFRESH_MS = 60_000;
const TYPING_MS = 350;
const remembered = new Map<string, NewsPage>();

export default function NewsFeed() {
  const say = useSay();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const chosen = params.get('topics') || '';
  const q = params.get('q') || '';
  const topics = readTopics(chosen);
  const key = `${topics.join(',')}|${q}`;
  const [typed, setTyped] = useState(q);
  const [searching, setSearching] = useState(q !== '');
  const [picking, setPicking] = useState(false);
  const [page, setPage] = useState<NewsPage | null>(() => remembered.get(key) ?? null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [fresh, setFresh] = useState<NewsPage | null>(null);
  const asked = useRef(key);
  const tabs = useRef<HTMLDivElement>(null);
  useScrollMemory('news');
  usePageSeo({ title: 'Новости Сортировки — Сортировка 24', description: 'Новости района, транспорт, события, погода и памятки для жителей Сортировки.' });

  const keep = useCallback((of: string, next: NewsPage) => { remembered.set(of, next); if (asked.current === of) { setPage(next); setFailed(false); } }, []);

  /** Looks for news without touching the list that is being read. */
  const look = useCallback(async () => {
    const old = remembered.get(key);
    try {
      const next = await useful.feed({ topics: readTopics(chosen), q });
      if (asked.current !== key) return;
      if (!old) keep(key, next);
      else { setFailed(false); if (old.stamp !== next.stamp) setFresh(next); }
    } catch { if (asked.current === key) setFailed(true); }
  }, [chosen, keep, key, q]);

  useEffect(() => {
    asked.current = key;
    setPage(remembered.get(key) ?? null); setFresh(null); setFailed(false);
    void look();
    const again = () => { if (!document.hidden) void look(); };
    const timer = window.setInterval(again, REFRESH_MS);
    window.addEventListener('focus', again);
    window.addEventListener('online', again);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', again); window.removeEventListener('online', again); };
  }, [key, look]);

  const loadMore = async () => {
    if (more || !page?.next) return;
    setMore(true);
    try {
      const next = await useful.feed({ topics, q }, page.next);
      const known = new Set(page.items.map((i) => i.slug));
      keep(key, { ...page, items: [...page.items, ...next.items.filter((i) => !known.has(i.slug))], next: next.next });
    } catch { setFailed(true); }
    finally { setMore(false); }
  };

  const go = useCallback((to: { topics?: TopicId[]; q?: string }) => {
    setParams((old) => {
      const next = new URLSearchParams(old);
      for (const [name, value] of Object.entries({ ...(to.topics && { topics: to.topics.join(',') }), ...(to.q !== undefined && { q: to.q }) })) {
        if (value) next.set(name, value); else next.delete(name);
      }
      return next;
    }, { replace: true });
    window.scrollTo(0, 0);
  }, [setParams]);

  useEffect(() => {
    const next = typed.trim();
    if (next === q) return;
    const timer = window.setTimeout(() => { go({ q: next }); if (next.length > 1) track('search', { area: 'новости', q: next.slice(0, 60) }); }, TYPING_MS);
    return () => window.clearTimeout(timer);
  }, [typed, q, go]);

  // The chosen topic is always in sight, also after «назад».
  useEffect(() => {
    const row = tabs.current;
    const button = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && button) row.scrollTo({ left: button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2 });
  }, [chosen]);

  const reset = () => { setTyped(''); go({ topics: [], q: '' }); };
  const filtered = topics.length > 0 || q !== '';
  const urgent = page?.urgent.filter((u) => isOn(u.urgent_until)) ?? [];
  const pinned = page?.pinned && isOn(page.pinned.pin_until) ? page.pinned : null;
  // A mark that ended while the page was open: the card goes back to its line.
  const over = page ? [...page.urgent.filter((u) => !urgent.includes(u)), ...(page.pinned && !pinned ? [page.pinned] : [])] : [];
  const items = [...(page?.items ?? []), ...over].sort((a, b) => (over.length ? (b.published_at || '').localeCompare(a.published_at || '') : 0));
  const empty = page && !items.length && !urgent.length && !pinned;

  return (
    <div className="dm ac nw">
      <PageHead title={say('Новости Сортировки', 'Сортировка жаңалықтары')} home="/">
        <button type="button" className="ac-icon" aria-expanded={searching} onClick={() => { if (searching) setTyped(''); setSearching(!searching); }} aria-label={say('Поиск по новостям', 'Жаңалықтардан іздеу')} data-testid="news-search"><Search aria-hidden="true" /></button>
        <button type="button" className="ac-icon" onClick={() => navigate('/favorites#news')} aria-label={say('Сохранённые новости', 'Сақталған жаңалықтар')} data-testid="news-saved"><Bookmark aria-hidden="true" /></button>
      </PageHead>
      <div className="nw-bar">
        <div className="nw-tabs" ref={tabs} role="group" aria-label={say('Темы', 'Тақырыптар')}>
          <button type="button" aria-pressed={!topics.length} onClick={() => go({ topics: [] })}><span>{say('Все', 'Барлығы')}</span></button>
          {TOPICS.map((t) => <button key={t.id} type="button" aria-pressed={topics.includes(t.id)} onClick={() => go({ topics: [t.id] })}><span>{say(t.ru, t.kz)}</span></button>)}
        </div>
        <button type="button" className="nw-filter" onClick={() => setPicking(true)} aria-label={say('Выбрать темы', 'Тақырыптарды таңдау')} data-testid="news-filter">
          <SlidersHorizontal aria-hidden="true" />{topics.length > 0 && <i>{topics.length}</i>}</button>
      </div>
      <main className="ac-page is-feed">
        {searching && (
          <label className="dm-search"><Search aria-hidden="true" />
            <input autoFocus={!q} type="search" enterKeyHint="search" value={typed} maxLength={100} onChange={(e) => setTyped(e.target.value)} placeholder={say('Найти новость', 'Жаңалық табу')} aria-label={say('Найти новость', 'Жаңалық табу')} />
            {typed && <button type="button" onClick={() => setTyped('')} aria-label={say('Очистить', 'Тазарту')}><X aria-hidden="true" /></button>}
          </label>
        )}
        {fresh && <button type="button" className="nw-fresh" onClick={() => { keep(key, fresh); setFresh(null); window.scrollTo(0, 0); }} data-testid="news-fresh">{say('Новые новости', 'Жаңа жаңалықтар')}</button>}
        {failed && <Notice onRetry={() => void look()} />}
        {!page && !failed && <Skeleton rows={5} height={96} />}
        {urgent.map((item) => <UrgentNews key={item.slug} item={item} />)}
        {pinned && <PinnedNews item={pinned} />}
        {pinned && items.length > 0 && <h2 className="nw-title">{say('Другие новости', 'Басқа жаңалықтар')}</h2>}
        {items.map((item) => <NewsRow key={item.slug} item={item} />)}
        {empty && (
          <div className="dm-empty is-small"><Newspaper aria-hidden="true" />
            <h2>{filtered ? say('Ничего не найдено', 'Ештеңе табылмады') : say('Новостей пока нет', 'Әзірге жаңалық жоқ')}</h2>
            {filtered && <button type="button" className="dm-cta" onClick={reset}>{say('Сбросить фильтры', 'Сүзгілерді тазарту')}</button>}</div>
        )}
        {page?.next && <div className="ac-more"><button type="button" className="dm-soft" disabled={more} onClick={() => void loadMore()} data-testid="news-more">{more ? say('Загружаем…', 'Жүктелуде…') : say('Показать ещё', 'Тағы көрсету')}</button></div>}
      </main>
      {picking && <TopicSheet chosen={topics} onClose={() => setPicking(false)} onApply={(next) => { setPicking(false); go({ topics: next }); }} />}
    </div>
  );
}
