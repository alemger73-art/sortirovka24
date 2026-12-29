/** The way of a food order: done, now and still ahead. */
import { Check } from 'lucide-react';
import { useSay } from '@/hooks/useSay';
import type { CabinetOrderRow } from '@/lib/orderRoutes';
import { isFinished, orderStages } from '@/lib/orderStatus';

export default function OrderStages({ order }: { order: CabinetOrderRow }) {
  const say = useSay();
  const way = orderStages(order);
  if (!way || isFinished(order)) return null;
  return (
    <ol className="dm-stages ac-stages" aria-label={say('Ход заказа', 'Тапсырыс барысы')}>
      {way.stages.map((s, i) => <li key={s.ru} className={i < way.now ? 'is-past' : i === way.now ? 'is-now' : undefined} aria-current={i === way.now ? 'step' : undefined}><i>{i < way.now && <Check aria-hidden="true" />}</i>{say(s.ru, s.kz)}</li>)}
    </ol>
  );
}
