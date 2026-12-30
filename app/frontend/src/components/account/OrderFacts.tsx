/** Contents, receiving and money of one order. Rows without a value are not shown. */
import { Clock3, CreditCard, HandCoins, MapPin, MessageSquareText, Truck, Store, type LucideIcon } from 'lucide-react';
import { OrderPhoto } from './OrderCard';
import { useSay } from '@/hooks/useSay';
import { bonusNumber } from '@/lib/loyalty';
import { menuMoney } from '@/lib/damMenu';
import { dayTime } from '@/lib/dates';
import { orderLineQuantity, orderLineTotal, parseOrderItems } from '@/lib/orderRoutes';
import { isCancelled, isFinished, isPickup } from '@/lib/orderStatus';
import { readDeliveryAddress } from '@/lib/repeatOrder';

type Say = ReturnType<typeof useSay>;

const PAYMENTS: Record<string, [string, string]> = {
  cash: ['Наличные', 'Қолма-қол'], kaspi_transfer: ['Перевод Kaspi', 'Kaspi аударымы'], kaspi_qr: ['Kaspi', 'Kaspi'], halyk_qr: ['Halyk', 'Halyk'], card: ['Карта', 'Карта'],
};

function paymentState(o: any, say: Say): string | null {
  if (o.payment_status === 'refunded' || o.settlement_state === 'REFUNDED') return say('Деньги возвращены', 'Ақша қайтарылды');
  if (o.settlement_state === 'REFUND_REQUIRED') return say('Ожидается возврат', 'Қайтару күтілуде');
  if (o.payment_status === 'paid') return say('Оплачено', 'Төленді');
  if (o.is_debt) return say('Ожидается оплата', 'Төлем күтілуде');
  if (isFinished(o)) return null;
  return o.payment_method === 'cash' ? say('При получении', 'Алған кезде') : say('Ожидает оплаты', 'Төлем күтілуде');
}

export function OrderItems({ order }: { order: any }) {
  const say = useSay();
  const items = parseOrderItems(order.order_items);
  if (!items.length) return <p className="dm-note">{say('Состав этого заказа не сохранён', 'Бұл тапсырыстың құрамы сақталмаған')}</p>;
  return (
    <ul className="ac-items">
      {items.map((item, i) => {
        const quantity = orderLineQuantity(item);
        const total = orderLineTotal(item);
        const extras = parseOrderItems(item.modifiers).map((m) => `${m.name || m.title || ''}${Number(m.quantity) > 1 ? ` ×${m.quantity}` : ''}`).filter(Boolean);
        const parts = parseOrderItems(item.combo_components);
        const photo = order.item_images?.[String(item.id)] || (typeof item.image === 'string' ? item.image : null);
        return (
          <li key={i}>
            <OrderPhoto src={photo} food={order.type === 'food' || order.type === 'park'} />
            <div>
              <b>{String(item.name || item.title || say('Товар', 'Тауар'))}</b>
              {extras.length > 0 && <small>{extras.join(', ')}</small>}
              {item.is_gift ? <p>{say('Подарок', 'Сыйлық')}</p> : total > 0 && <p>{quantity > 1 && <><span>{quantity} × {menuMoney(total / quantity)}</span> = </>}<span>{menuMoney(total)}</span></p>}
              {parts.length > 0 && <details><summary>{say('Что входит', 'Құрамы')}</summary><small>{parts.map((p) => `${p.name || ''}${Number(p.quantity) > 1 ? ` ×${p.quantity}` : ''}`).join(', ')}</small></details>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function OrderFacts({ order }: { order: any }) {
  const say = useSay();
  const kz = say('', 'kz') === 'kz';
  const pickup = isPickup(order);
  const { address, door } = readDeliveryAddress(order.customer_address || order.delivery_address);
  const payment = PAYMENTS[order.payment_method];
  const rows: [LucideIcon, string, string | null | undefined | false][] = [
    [pickup ? Store : Truck, say('Получение', 'Алу тәсілі'), order.delivery_method === 'dine_in' ? say('В зале', 'Залда') : pickup ? say('Самовывоз', 'Өзі алып кету') : (order.delivery_method || address) && say('Доставка', 'Жеткізу')],
    [MapPin, say('Адрес', 'Мекенжай'), !pickup && address],
    [MapPin, say('Куда', 'Қайда'), door && (door === 'flat' ? say('До квартиры', 'Пәтерге дейін') : say('До подъезда', 'Кіреберіске дейін'))],
    [Clock3, say('Ко времени', 'Уақыты'), order.scheduled_for && dayTime(order.scheduled_for, kz)],
    [CreditCard, say('Оплата', 'Төлем'), payment && say(...payment)],
    [HandCoins, say('Статус оплаты', 'Төлем күйі'), order.payment_status !== undefined && paymentState(order, say)],
    [MessageSquareText, say('Комментарий', 'Түсініктеме'), order.comment],
  ];
  return <dl className="ac-facts">{rows.map(([Icon, name, value]) => value && <div key={name}><Icon aria-hidden="true" /><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

export function OrderSum({ order }: { order: any }) {
  const say = useSay();
  const r = order.receipt;
  const bonus = Number(order.bonus_used || 0);
  const promo = Number(order.promo_discount || 0);
  const discount = Math.max(0, Number(r?.discount || 0) - bonus - promo);
  const minus = (v: number) => v > 0 && `−${menuMoney(v)}`;
  const rows: [string, string | false][] = r ? [
    [say('Товары', 'Тауарлар'), menuMoney(r.subtotal)],
    [say('Обслуживание', 'Қызмет көрсету'), Number(r.service_fee) > 0 && menuMoney(r.service_fee)],
    [say('Доставка', 'Жеткізу'), !isPickup(order) && (Number(r.delivery_fee) > 0 ? menuMoney(r.delivery_fee) : say('Бесплатно', 'Тегін'))],
    [say('Скидка', 'Жеңілдік'), minus(discount)],
    [`${say('Промокод', 'Промокод')}${order.promo_code ? ` ${order.promo_code}` : ''}`, minus(promo)],
    [say('Списано бонусов', 'Жұмсалған бонустар'), minus(bonus)],
  ] : [];
  const earned = Number(order.bonus_earned || 0);
  return (
    <dl className="ac-sum">
      {rows.map(([name, value]) => value && <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      {earned > 0 && !isCancelled(order) && <div className="is-gold"><dt>{say('Начислено бонусов', 'Есептелген бонустар')}</dt><dd>+{bonusNumber(earned)}</dd></div>}
      <div className="is-total"><dt>{say('Итого', 'Барлығы')}</dt><dd>{menuMoney(order.amount ?? 0)}</dd></div>
    </dl>
  );
}
