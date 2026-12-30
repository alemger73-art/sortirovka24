/** One line of the feed. The whole line opens the article; «Голосовать» leads straight to the poll inside it. */
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import BookmarkButton from './BookmarkButton';
import { NewsMeta, NewsWhen } from './NewsMeta';
import NewsPhoto from './NewsPhoto';
import { useSay } from '@/hooks/useSay';
import { track } from '@/lib/analytics';
import type { UsefulTeaser } from '@/lib/useful';

const open = (item: UsefulTeaser) => track('useful_open', { card: item.slug });

export default function NewsRow({ item, saved = false }: { item: UsefulTeaser; /** In «Избранное» the bookmark takes the news off. */ saved?: boolean }) {
  const say = useSay();
  return (
    <article className="nw-row" data-testid="news-row">
      <div>
        <NewsMeta item={item} />
        <h3><Link to={`/useful/${item.slug}`} onClick={() => open(item)}>{item.title}</Link></h3>
        {item.cancelled_note ? <p className="nw-when is-off">{say('Отменено', 'Тоқтатылды')}</p> : <NewsWhen item={item} />}
        {item.topic === 'polls' && item.poll_open && <Link className="nw-vote" to={`/useful/${item.slug}#poll`} onClick={() => open(item)}>{say('Голосовать', 'Дауыс беру')}<ArrowRight aria-hidden="true" /></Link>}
      </div>
      <NewsPhoto item={item} className="nw-thumb" />
      {saved && <BookmarkButton slug={item.slug} className="nw-save" />}
    </article>
  );
}

export function PinnedNews({ item }: { item: UsefulTeaser }) {
  return (
    <article className="nw-pinned" data-testid="news-pinned">
      <NewsPhoto item={item} className="nw-wide" />
      <div className="nw-top"><NewsMeta item={item} /><BookmarkButton slug={item.slug} className="nw-save" /></div>
      <h2><Link to={`/useful/${item.slug}`} onClick={() => open(item)}>{item.title}</Link></h2>
      {item.summary && <p>{item.summary}</p>}
      <NewsWhen item={item} />
    </article>
  );
}
