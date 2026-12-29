/** One purchase in the list: photo, state, when, how much and one action. */
import { ChevronRight, RefreshCw, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useSay } from '@/hooks/useSay';
import { unitForm } from '@/lib/countdown';
import { menuMoney } from '@/lib/damMenu';
import { dayTime } from '@/lib/dates';
import { cabinetOrderDetailPath, orderDetailId, ORDER_SOURCE_LABELS, orderPhoto, parseOrderItems, type CabinetOrderRow, type OrderSource } from '@/lib/orderRoutes';
import { isFinished, orderState } from '@/lib/orderStatus';
import { canRepeat, prepareRepeat } from '@/lib/repeatOrder';

/** The shop as people know it; the kitchen's own banner title is not a name. */
export const orderShop = (o: Pick<CabinetOrderRow, 'type' | 'store_label' | 'details'>) =>
  (o.type === 'food' ? 'DAM ALEM' : o.store_label || ORDER_SOURCE_LABELS[o.type as OrderSource] || o.details || '');

export function OrderPhoto({ src, food }: { src?: string | null; food: boolean }) {
  const Icon = food ? UtensilsCrossed : ShoppingBag;
  return <div className="ac-thumb">{src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <Icon aria-hidden="true" />}</div>;
}

export default function OrderCard({ order }: { order: CabinetOrderRow }) {
  const say = useSay();
  const kz = say('', 'kz') === 'kz';
  const navigate = useNavigate();
  const state = orderState(order);
  const finished = isFinished(order);
  const detail = orderDetailId(order);
  const path = detail && cabinetOrderDetailPath(detail.source, detail.id);
  const count = parseOrderItems(order.order_items).length;
  const repeat = () => { const to = prepareRepeat(order); if (to) navigate(to); };
  return (
    <article className={`ac-order is-${state.tone}${finished ? '' : ' is-active'}`} data-testid="order-card">
      <OrderPhoto src={orderPhoto(order)} food={order.type === 'food' || order.type === 'park'} />
      <div>
        <span className="ac-tone">{say(state.ru, state.kz)}</span>
        <h2>{orderShop(order)}{order.order_number ? ` · №${order.order_number}` : ''}</h2>
        <p>{dayTime(order.created_at, kz)}{count > 1 && <> <span>· {count} {say(unitForm('позиция|позиции|позиций', count), 'позиция')}</span></>}</p>
        <strong>{menuMoney(order.amount ?? 0)}</strong>
        {finished && canRepeat(order)
          ? <button type="button" className="ac-again" onClick={repeat} data-testid="order-repeat"><RefreshCw aria-hidden="true" />{say('Повторить', 'Қайталау')}</button>
          : path && <Link className="ac-again is-soft" to={path}>{say('Подробнее', 'Толығырақ')}</Link>}
      </div>
      {path && <><Link to={path} aria-label={`${say('Заказ', 'Тапсырыс')} №${order.order_number}`} /><ChevronRight aria-hidden="true" /></>}
    </article>
  );
}
