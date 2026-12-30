/** Last look before the order leaves: every part opens its own editor and nothing else is lost. */
import { useState, type ReactNode } from 'react';
import { ArrowLeft, CalendarClock, MapPin, MessageSquare, Plus, Store, TicketPercent, UserRound, type LucideIcon } from 'lucide-react';
import DamAlemImage from '@/components/damalem/DamAlemImage';
import CashChange from './CashChange';
import Row from './Row';
import Segmented from './Segmented';
import SummaryCard, { type SummaryLine } from './SummaryCard';
import type { CartLineView } from './CartScreen';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import type { PaymentMethod, ReceiveMethod } from '@/lib/damTypes';

interface Part { title: string; note?: ReactNode; warn?: boolean; onClick?: () => void }
interface Props {
  lines: CartLineView[];
  method: ReceiveMethod;
  place: Part; time: Part; contact: Part;
  payment: PaymentMethod; onPayment: (p: PaymentMethod) => void;
  totalAmount: number; cash: string; onCash: (v: string) => void;
  promo: { value: string; applied: string | null; note?: string; busy: boolean; onChange: (v: string) => void; onApply: () => void; onClear: () => void };
  comment: string; onComment: (v: string) => void;
  bonus: ReactNode;
  summary: SummaryLine[]; total: { label: string; value: string };
  cashback?: string; legal: ReactNode;
  block: string | null; submitting: boolean; submitLabel: string; onSubmit: () => void;
  whatsapp: { href: string; onClick: () => void } | null;
  onBack: () => void;
}

/** «Промокод +», «Комментарий +»: closed until somebody needs it. */
function Fold({ icon: Icon, title, open: start, children, testId }: { icon: LucideIcon; title: string; open: boolean; children: ReactNode; testId?: string }) {
  const [open, setOpen] = useState(start);
  return (
    <section className={`dm-fold${open ? ' is-open' : ''}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} data-testid={testId}><Icon aria-hidden="true" /><b>{title}</b><Plus aria-hidden="true" /></button>
      {open && <div>{children}</div>}
    </section>
  );
}

export default function CheckoutScreen(p: Props) {
  const st = useStoreTranslations();
  const [change, setChange] = useState(p.cash !== '');
  return (
    <main className="dm-page dm-checkout" data-testid="dam-checkout">
      <header className="dm-back"><button type="button" className="dm-icon" onClick={p.onBack} aria-label={st('Назад в корзину')}><ArrowLeft aria-hidden="true" /></button><h1>{st('Оформление')}</h1></header>

      <div className="dm-col">
      <ul className="dm-review">
        {p.lines.map((l) => <li key={l.key}><DamAlemImage src={l.image} alt="" width={240} /><span><b>{l.name}{l.quantity > 1 && <em> × {l.quantity}</em>}</b>{l.note && <small>{l.note}</small>}</span><strong>{l.price}</strong></li>)}
      </ul>

      <h2>{p.method === 'delivery' ? st('Доставка') : st('Самовывоз')}</h2>
      <div className="dm-rows">
        <Row icon={p.method === 'delivery' ? MapPin : Store} title={p.place.title} note={p.place.note} tone={p.place.warn ? 'warn' : undefined} onClick={p.place.onClick} testId="dam-row-place" />
        <Row icon={CalendarClock} title={p.time.title} note={p.time.note} onClick={p.time.onClick} testId="dam-row-time" />
        <Row icon={UserRound} title={p.contact.title} note={p.contact.note} tone={p.contact.warn ? 'warn' : undefined} onClick={p.contact.onClick} testId="dam-contact-card" />
      </div>

      <h2>{st('Оплата при получении')}</h2>
      <Segmented<PaymentMethod> label={st('Оплата')} value={p.payment} onChange={p.onPayment} options={[{ id: 'cash', label: st('Наличными') }, { id: 'kaspi_transfer', label: st('Kaspi переводом') }]} />
      {p.payment === 'cash' && (change
        ? <CashChange total={p.totalAmount} value={p.cash} onChange={p.onCash} />
        : <button type="button" className="dm-link" onClick={() => setChange(true)}>{st('Нужна сдача?')}</button>)}

      <div className="dm-folds">
        <Fold icon={TicketPercent} title={p.promo.applied ? st('Промокод {0}', [p.promo.applied]) : st('Промокод')} open={!!p.promo.applied} testId="dam-promo-toggle">
          <div className="dm-inline">
            <input id="dam-promo" aria-label={st('Промокод')} value={p.promo.value} disabled={!!p.promo.applied} placeholder={st('Введите код')} autoComplete="off" onChange={(e) => p.promo.onChange(e.target.value.toUpperCase())} />
            {p.promo.applied ? <button type="button" onClick={p.promo.onClear}>{st('Сбросить')}</button> : <button type="button" disabled={p.promo.busy || !p.promo.value.trim()} onClick={p.promo.onApply}>{p.promo.busy ? '…' : st('Применить')}</button>}
          </div>
          {p.promo.note && <p className="dm-note" role="status">{p.promo.note}</p>}
        </Fold>
        <Fold icon={MessageSquare} title={st('Комментарий')} open={!!p.comment}>
          <textarea id="dam-comment" rows={2} maxLength={1000} aria-label={st('Комментарий')} value={p.comment} onChange={(e) => p.onComment(e.target.value)} placeholder={st('Без лука, побольше соуса…')} />
        </Fold>
      </div>
      </div>
      <div className="dm-col">
      {p.bonus}
      <SummaryCard lines={p.summary} total={p.total} />
      {p.cashback && <p className="dm-cashback" data-testid="dam-cashback">{p.cashback}</p>}
      <footer className="dm-send">
        {p.block && !p.submitting && <p className="dm-note is-gold" data-testid="dam-checkout-block-reason">{p.block}</p>}
        <button type="button" className="dm-cta" disabled={p.submitting} onClick={p.onSubmit} data-testid="dam-checkout-submit">{p.submitting ? st('Отправляем заказ…') : p.submitLabel}</button>
        {p.whatsapp && <a className="dm-link" href={p.whatsapp.href} target="_blank" rel="noopener noreferrer" onClick={p.whatsapp.onClick} data-testid="dam-whatsapp-order">{st('Заказать через WhatsApp')}</a>}
        {p.legal}
      </footer>
      </div>
    </main>
  );
}
