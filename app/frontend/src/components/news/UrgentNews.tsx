/** Cut-offs, changed traffic and cancelled events that an editor marked as urgent; the mark ends by itself. */
import { ChevronRight, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSay } from '@/hooks/useSay';
import { newsMoment, term } from '@/lib/dates';
import type { UsefulTeaser } from '@/lib/useful';

export default function UrgentNews({ item }: { item: UsefulTeaser }) {
  const say = useSay();
  const kz = say('', 'kz') === 'kz';
  const until = term(item.valid_from, item.valid_until, kz) || newsMoment(item.event_at, kz) || item.badge;
  return (
    <Link className="nw-urgent" to={`/useful/${item.slug}`} data-testid="news-urgent">
      <TriangleAlert aria-hidden="true" />
      <span>
        <em>{say('Важно', 'Маңызды')}</em>
        <b>{item.title}</b>
        {item.addresses && <span>{item.addresses}</span>}
        {until && <span>{say('Срок', 'Мерзімі')}: {until}</span>}
        <small>{say('Обновлено', 'Жаңартылды')}: {newsMoment(item.edited_at || item.published_at || item.created_at, kz)}</small>
      </span>
      <ChevronRight aria-hidden="true" />
    </Link>
  );
}
