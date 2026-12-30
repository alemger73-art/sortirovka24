/** One vocabulary of order states for the whole cabinet: words, a colour and the steps an order goes through. */
import type { CabinetOrderRow } from '@/lib/orderRoutes';

export type Tone = 'wait' | 'accepted' | 'cooking' | 'ready' | 'courier' | 'done' | 'cancelled' | 'neutral';
export interface OrderState { ru: string; kz: string; tone: Tone }
type Order = Pick<CabinetOrderRow, 'type' | 'status' | 'delivery_method'>;

const FINISHED = ['done', 'delivered', 'completed'];
const CANCELLED = ['cancelled', 'canceled'];

export const isPickup = (o: Order) => o.delivery_method === 'pickup' || o.delivery_method === 'dine_in';
export const isCancelled = (o: Order) => CANCELLED.includes(String(o.status));
/** The server closed the order: it is done, cancelled or refunded. Time alone never closes it. */
export const isFinished = (o: Order) => isCancelled(o) || FINISHED.includes(String(o.status)) || o.status === 'refunded';

const COMMON: Record<string, OrderState> = {
  new: { ru: 'Ожидает подтверждения', kz: 'Растауды күтуде', tone: 'wait' },
  confirmed: { ru: 'Принят', kz: 'Қабылданды', tone: 'accepted' },
  accepted: { ru: 'Принят', kz: 'Қабылданды', tone: 'accepted' },
  processing: { ru: 'Собирают', kz: 'Жиналуда', tone: 'cooking' },
  preparing: { ru: 'Готовится', kz: 'Дайындалуда', tone: 'cooking' },
  refunded: { ru: 'Возврат', kz: 'Қайтарылды', tone: 'neutral' },
};

export function orderState(o: Order): OrderState {
  const status = String(o.status || 'new');
  const food = o.type === 'food' || o.type === 'park';
  if (CANCELLED.includes(status)) return { ru: 'Отменён', kz: 'Бас тартылды', tone: 'cancelled' };
  if (FINISHED.includes(status)) {
    if (isPickup(o)) return { ru: 'Получен', kz: 'Алынды', tone: 'done' };
    return food || status === 'delivered' ? { ru: 'Доставлен', kz: 'Жеткізілді', tone: 'done' } : { ru: 'Выполнен', kz: 'Орындалды', tone: 'done' };
  }
  if (status === 'ready') return isPickup(o) ? { ru: 'Готов к выдаче', kz: 'Беруге дайын', tone: 'ready' } : { ru: 'Готов, ждёт отправки', kz: 'Дайын, жөнелтуді күтуде', tone: 'ready' };
  if (status === 'in_progress') {
    if (!food) return COMMON.processing;
    return isPickup(o) ? COMMON.preparing : { ru: 'Передан курьеру', kz: 'Курьерге берілді', tone: 'courier' };
  }
  return COMMON[status] ?? COMMON.new;
}

export interface Stage { ru: string; kz: string; statuses: string[] }
const START: Stage[] = [
  { ru: 'Заказ оформлен', kz: 'Тапсырыс рәсімделді', statuses: ['new'] },
  { ru: 'Заказ принят', kz: 'Тапсырыс қабылданды', statuses: ['confirmed', 'accepted'] },
];
const DELIVERY: Stage[] = [...START,
  { ru: 'Готовится', kz: 'Дайындалуда', statuses: ['preparing', 'ready'] },
  { ru: 'Передан курьеру', kz: 'Курьерге берілді', statuses: ['in_progress'] },
  { ru: 'Доставлен', kz: 'Жеткізілді', statuses: FINISHED },
];
const PICKUP: Stage[] = [...START,
  { ru: 'Готовится', kz: 'Дайындалуда', statuses: ['preparing', 'in_progress'] },
  { ru: 'Готов к выдаче', kz: 'Беруге дайын', statuses: ['ready'] },
  { ru: 'Получен', kz: 'Алынды', statuses: FINISHED },
];

/** Steps of a food order; shops report only «принят» and «выполнен», so they have no scale. */
export function orderStages(o: Order): { stages: Stage[]; now: number } | null {
  if (o.type !== 'food' || isCancelled(o)) return null;
  const stages = isPickup(o) ? PICKUP : DELIVERY;
  return { stages, now: Math.max(0, stages.findIndex((s) => s.statuses.includes(String(o.status || 'new')))) };
}
