/** The server has the order: its number, contents and real status, step by step. */
import { Link } from 'react-router-dom';
import { Check, MessageCircle, Phone } from 'lucide-react';
import { bonusWord } from './BonusSwitch';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import { menuMoney } from '@/lib/damMenu';
import type { ReceiveMethod } from '@/lib/damTypes';

export interface DoneOrder {
  id: number; total: number; payment: string; name: string; phone: string; address: string; method: ReceiveMethod;
  time: string; lines: { name: string; quantity: number }[]; gift?: string;
  /** Bonuses the order earns when it is completed. */
  cashback: number; guest: boolean;
}

/** Server statuses of a delivery and of a pickup in the order they come. */
const STAGES: Record<ReceiveMethod, { label: string; statuses: string[] }[]> = {
  delivery: [
    { label: 'Заказ получен', statuses: ['new'] }, { label: 'Заказ подтверждён', statuses: ['confirmed'] }, { label: 'Готовится', statuses: ['preparing', 'ready'] },
    { label: 'В пути к вам', statuses: ['in_progress'] }, { label: 'Доставлен', statuses: ['done', 'completed', 'delivered'] },
  ],
  pickup: [
    { label: 'Заказ получен', statuses: ['new'] }, { label: 'Заказ подтверждён', statuses: ['confirmed'] }, { label: 'Готовится', statuses: ['preparing', 'in_progress'] },
    { label: 'Готов к выдаче', statuses: ['ready'] }, { label: 'Выдан', statuses: ['done', 'completed', 'delivered'] },
  ],
};

export default function DoneScreen({ order, status, contact, onMenu, onLogin, onWhatsApp }: { order: DoneOrder; status: string; contact: string; onMenu: () => void; onLogin: () => void; onWhatsApp: () => void }) {
  const st = useStoreTranslations();
  const stages = STAGES[order.method];
  const now = Math.max(0, stages.findIndex((s) => s.statuses.includes(status)));
  const digits = contact.replace(/\D/g, '');
  return (
    <main className="dm-page dm-done" data-testid="dam-order-done">
      <span className="dm-tick" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="M15 27l8 8 15-17" /></svg></span>
      <h1>{st('Заказ оформлен!')}</h1>
      {order.id > 0 && <p className="dm-done-id">№ {order.id}</p>}

      {status === 'cancelled'
        ? <p className="dm-alert" role="status">{st('Заказ отменён')}</p>
        : !order.guest && (
          <ol className="dm-stages" aria-label={st('Статус заказа')}>
            {stages.map((s, i) => <li key={s.label} className={i < now || now === stages.length - 1 ? 'is-past' : i === now ? 'is-now' : undefined} aria-current={i === now ? 'step' : undefined}><i>{(i < now || now === stages.length - 1) && <Check aria-hidden="true" />}</i>{st(s.label)}</li>)}
          </ol>
        )}

      <dl className="dm-summary">
        {order.lines.map((l, i) => <div key={`${l.name}${i}`}><dt>{l.name}</dt><dd>× {l.quantity}</dd></div>)}
        {order.gift && <div><dt>{st('Подарок')}</dt><dd>{order.gift}</dd></div>}
        <div><dt>{order.method === 'delivery' ? st('Доставка') : st('Самовывоз')}</dt><dd>{order.address}</dd></div>
        <div><dt>{st('Время')}</dt><dd>{order.time}</dd></div>
        <div><dt>{st('Оплата при получении')}</dt><dd>{st(order.payment)}</dd></div>
        <div className="is-total"><dt>{st('Итого')}</dt><dd>{menuMoney(order.total)}</dd></div>
      </dl>

      {order.cashback > 0 && (order.guest
        ? <div className="dm-tip"><b>{st('Заберите {0} {1} за этот заказ — войдите', [order.cashback, bonusWord(order.cashback)])}</b><small>{st('Войдите с номером {0} — бонусы за заказ придут в кабинет.', [order.phone])}</small><button type="button" onClick={onLogin} data-testid="dam-done-login">{st('Войти')}</button></div>
        : <p className="dm-cashback">{st('После выполнения начислим {0} {1}', [order.cashback, bonusWord(order.cashback)])}</p>)}

      <div className="dm-pair">
        {digits && <a className="dm-soft" href={`tel:+${digits}`}><Phone aria-hidden="true" />{st('Позвонить')}</a>}
        <button type="button" className="dm-soft" onClick={onWhatsApp}><MessageCircle aria-hidden="true" />WhatsApp</button>
      </div>
      {!order.guest && order.id > 0 && <Link className="dm-cta" to={`/cabinet/orders/food/${order.id}`}>{st('Следить за заказом')}</Link>}
      <button type="button" className={order.guest ? 'dm-cta' : 'dm-soft is-wide'} onClick={onMenu}>{st('Вернуться в меню')}</button>
    </main>
  );
}
