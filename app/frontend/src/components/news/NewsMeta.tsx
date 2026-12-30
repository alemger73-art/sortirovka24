/** «События · Сегодня» and, apart from it, when the event takes place or how long the news is in force. */
import { useSay } from '@/hooks/useSay';
import { newsDay, newsMoment, term } from '@/lib/dates';
import { TOPICS } from '@/lib/newsTopics';
import type { UsefulTeaser } from '@/lib/useful';

export function NewsMeta({ item, updated = false }: { item: UsefulTeaser; updated?: boolean }) {
  const say = useSay();
  const kz = say('', 'kz') === 'kz';
  const topic = TOPICS.find((t) => t.id === item.topic);
  const published = item.published_at || item.created_at;
  return (
    <p className="nw-meta">
      <b>{topic ? say(topic.ru, topic.kz) : item.category || say('Новости', 'Жаңалықтар')}</b>
      <time dateTime={published}>{newsDay(published, kz)}</time>
      {updated && item.edited_at && <span>{say('Обновлено', 'Жаңартылды')}: {newsMoment(item.edited_at, kz)}</span>}
    </p>
  );
}

export function NewsWhen({ item }: { item: UsefulTeaser }) {
  const say = useSay();
  const kz = say('', 'kz') === 'kz';
  const period = term(item.valid_from, item.valid_until, kz);
  const text = item.event_at ? `${say('Когда', 'Қашан')}: ${newsMoment(item.event_at, kz)}` : period ? `${say('Действует', 'Қолданылады')}: ${period}` : item.badge;
  return text ? <p className="nw-when">{text}</p> : null;
}
