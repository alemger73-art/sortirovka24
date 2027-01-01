/** Planned outages of today and tomorrow. Silence is not a promise: without them we say only that none were announced. */
import { Zap, ZapOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSay } from '@/hooks/useSay';
import type { Outage } from '@/lib/local';

export default function OutageList({ items }: { items: Outage[] }) {
  const say = useSay();
  if (!items.length) return (
    <p className="lc-calm" data-testid="outages-none"><Zap aria-hidden="true" /><span>{say('Об отключениях света и воды на сегодня и завтра не сообщали.', 'Бүгін мен ертеңге жарық пен су өшірулері туралы хабарланған жоқ.')}</span></p>
  );
  return (
    <div className="lc-places">
      {items.map((c) => (
        <Link key={c.slug} to={`/useful/${c.slug}`} className="lc-outage" data-testid="outage">
          <ZapOff aria-hidden="true" />
          <span><em>{c.when === 'today' ? say('Сегодня', 'Бүгін') : say('Завтра', 'Ертең')}</em><b>{c.title}</b>{c.addresses && <small>{c.addresses}</small>}</span>
        </Link>
      ))}
    </div>
  );
}
