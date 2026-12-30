/** The cart: what, how, where, when and how much. One button at the bottom always names the next step. */
import type { ReactNode } from 'react';
import { CalendarClock, Gift, MapPin, Pencil, Plus, Store, X } from 'lucide-react';
import DamAlemImage from '@/components/damalem/DamAlemImage';
import Row from './Row';
import Segmented from './Segmented';
import Stepper from './Stepper';
import SummaryCard, { type SummaryLine } from './SummaryCard';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import type { ReceiveMethod } from '@/lib/damTypes';

export interface CartLineView { key: string; name: string; image: string; note?: string; quantity: number; price: string; editable: boolean }
export interface GiftView { title: string | null; canChange: boolean; left: string; progress: number }

interface Props {
  lines: CartLineView[];
  onQuantity: (index: number, delta: number) => void;
  onEdit: (index: number) => void;
  onMenu: () => void;
  notice?: string; onNoticeRead: () => void;
  guest: { text: string; onLogin: () => void } | null;
  resumed: boolean;
  method: ReceiveMethod; onMethod: (m: ReceiveMethod) => void;
  place: { title: string; note: ReactNode; warn?: boolean }; onPlace?: () => void;
  time: { title: string; note?: string }; onTime: () => void;
  gift: GiftView | null; onGift: () => void;
  bonus: ReactNode;
  summary: SummaryLine[]; total: { label: string; value: string };
  /** Why the button is not «К оформлению» yet, when the label alone is not enough. */
  hint?: string;
  action: { label: string; onClick: () => void; disabled?: boolean };
  nav: ReactNode;
}

export default function CartScreen(p: Props) {
  const st = useStoreTranslations();
  if (!p.lines.length) return (
    <main className="dm-empty" data-testid="dam-cart-empty">
      <img src="/food/dam/75.webp?v=1" alt="" width={220} height={165} />
      <h1>{st('В корзине пока пусто')}</h1>
      <p>{st('Выберите блюда в меню — «+» добавляет сразу.')}</p>
      <button type="button" className="dm-cta" onClick={p.onMenu}>{st('Перейти в меню')}</button>
    </main>
  );
  return (
    <main className="dm-page dm-cart" data-testid="dam-order-screen">
      <h1>{st('Корзина')}</h1>
      {p.notice && <div className="dm-alert" role="alert"><p>{p.notice}</p><button type="button" onClick={p.onNoticeRead}>{st('Понятно')}</button></div>}
      {p.resumed && <div className="dm-tip" role="status" data-testid="dam-signed-in-banner"><b>{st('Вы вошли. Заказ ещё не отправлен')}</b><small>{st('Проверьте корзину и нажмите кнопку внизу')}</small></div>}

      <div className="dm-col">
      <ul className="dm-lines">
        {p.lines.map((l, i) => (
          <li key={l.key} data-testid="dam-cart-line">
            <DamAlemImage src={l.image} alt="" width={240} />
            <div>
              <b>{l.name}</b>
              {l.note && <small>{l.note}</small>}
              {l.editable && <button type="button" className="dm-line-edit" onClick={() => p.onEdit(i)}><Pencil aria-hidden="true" />{st('Изменить')}</button>}
              <span><strong key={l.price}>{l.price}</strong><Stepper value={l.quantity} name={l.name} onChange={(d) => p.onQuantity(i, d)} /></span>
            </div>
            <button type="button" className="dm-line-drop" onClick={() => p.onQuantity(i, -l.quantity)} aria-label={st('Удалить: {0}', [l.name])}><X aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
      <button type="button" className="dm-more" onClick={p.onMenu}><Plus aria-hidden="true" />{st('Добавить ещё блюда')}</button>

      {p.gift && (p.gift.title
        ? <button type="button" className="dm-gift" disabled={!p.gift.canChange} onClick={p.onGift} data-testid="dam-gift"><Gift aria-hidden="true" /><span>{st('Ваш подарок: {0}', [p.gift.title])}</span>{p.gift.canChange && <u>{st('Сменить')}</u>}</button>
        : <div className="dm-gift" data-testid="dam-gift"><Gift aria-hidden="true" /><span>{st('Добавьте ещё на {0} — получите подарок', [p.gift.left])}<i aria-hidden="true"><i style={{ width: `${p.gift.progress}%` }} /></i></span></div>)}

      </div>
      <div className="dm-col">
      <Segmented<ReceiveMethod> label={st('Способ получения')} value={p.method} onChange={p.onMethod} options={[{ id: 'delivery', label: st('Доставка') }, { id: 'pickup', label: st('Самовывоз') }]} />
      <div className="dm-rows">
        <Row icon={p.method === 'delivery' ? MapPin : Store} title={p.place.title} note={p.place.note} tone={p.place.warn ? 'warn' : undefined} onClick={p.onPlace} testId="dam-row-place" />
        <Row icon={CalendarClock} title={p.time.title} note={p.time.note} onClick={p.onTime} testId="dam-row-time" />
      </div>
      {p.guest && <div className="dm-tip" data-testid="dam-guest-banner"><b>{p.guest.text}</b><small>{st('Можно заказать и без входа')}</small><button type="button" onClick={p.guest.onLogin} data-testid="dam-guest-login">{st('Войти')}</button></div>}
      {p.bonus}
      <SummaryCard lines={p.summary} total={p.total} />
      {p.hint && <p className="dm-note is-gold" role="status">{p.hint}</p>}
      </div>
      <footer className="dm-dock">
        <button type="button" className="dm-cta" disabled={p.action.disabled} onClick={p.action.onClick} data-testid="dam-cart-checkout">{p.action.label}</button>
        {p.nav}
      </footer>
    </main>
  );
}
