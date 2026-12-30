import { useCallback, useEffect, useState } from 'react';
import { Ban, Check, ChefHat, Clock3, PackageCheck, ReceiptText, RotateCcw, Truck, type LucideIcon } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import PushPromptCard from '@/components/PushPromptCard';
import Notice from '@/components/account/Notice';
import { orderShop } from '@/components/account/OrderCard';
import { OrderFacts, OrderItems, OrderSum } from '@/components/account/OrderFacts';
import OrderStages from '@/components/account/OrderStages';
import PageHead from '@/components/account/PageHead';
import ReceiptSheet from '@/components/account/ReceiptSheet';
import Skeleton from '@/components/account/Skeleton';
import FoodReviewCard from '@/components/damalem/FoodReviewCard';
import OrderReceiptEditor from '@/components/damalem/OrderReceiptEditor';
import { useOverlay } from '@/hooks/useOverlay';
import { useSay } from '@/hooks/useSay';
import { accountApi, AccountApiError } from '@/lib/accountApi';
import { humanizeApiError } from '@/lib/apiErrors';
import { menuMoney } from '@/lib/damMenu';
import { dayTime } from '@/lib/dates';
import { isCancelled, isFinished, orderState, type Tone } from '@/lib/orderStatus';
import { canRepeat, prepareRepeat } from '@/lib/repeatOrder';
import '@/styles/dam-night.css';
import '@/styles/account.css';

const REFRESH_MS = 5000;
const ICONS: Record<Tone, LucideIcon> = { wait: Clock3, accepted: Check, cooking: ChefHat, ready: PackageCheck, courier: Truck, done: Check, cancelled: Ban, neutral: RotateCcw };

export default function CabinetOrderDetail() {
  const say = useSay();
  const kz = say('', 'kz') === 'kz';
  const navigate = useNavigate();
  const { source = '', orderId = '' } = useParams();
  const [order, setOrder] = useState<any>(null);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState<'edit' | 'request' | null>(null);
  const [sheet, openSheet, closeSheet] = useOverlay('sheet');

  const load = useCallback(async (alive: () => boolean = () => true) => {
    try {
      const fresh = await accountApi.orderDetail(source, orderId);
      if (!alive()) return;
      // An answer that was on the way while the order changed is older than what is shown.
      setOrder((shown: any) => (shown?.id === fresh.id && (shown.version || 0) > (fresh.version || 0) ? shown : fresh));
      setError('');
    } catch (e) {
      if (alive()) setError(e instanceof AccountApiError && e.status === 404 ? 'missing' : humanizeApiError(e));
    }
  }, [source, orderId]);

  const closed = order ? isFinished(order) : false;
  useEffect(() => { setOrder(null); setError(''); setEditor(null); }, [source, orderId]);
  useEffect(() => {
    let live = true;
    const refresh = () => { if (!document.hidden) void load(() => live); };
    void load(() => live);
    const timer = closed ? 0 : window.setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('online', refresh); };
  }, [load, closed]);

  const repeat = () => {
    const to = prepareRepeat(order);
    if (to) navigate(to); else toast.error(say('Не удалось повторить заказ', 'Тапсырысты қайталау мүмкін болмады'));
  };

  const number = Number(String(order?.food_order_id ?? order?.order_number ?? orderId).replace(/\D/g, ''));
  const isFood = order?.type === 'food';
  const state = order && orderState(order);
  const StateIcon = state ? ICONS[state.tone as Tone] : Clock3;
  const difference = isFood && order.paid_amount > 0 ? order.amount - order.paid_amount : 0;

  return (
    <Layout tone="night">
      <div className="dm ac">
        <PageHead title={`${say('Заказ', 'Тапсырыс')} №${number || orderId}`} home="/cabinet?tab=orders" />
        <main className="ac-page is-order">
          {error === 'missing' && !order && <div className="dm-empty is-small"><ReceiptText aria-hidden="true" /><h2>{say('Заказ не найден', 'Тапсырыс табылмады')}</h2><p>{say('Возможно, он оформлен с другого аккаунта', 'Ол басқа аккаунттан рәсімделген болуы мүмкін')}</p></div>}
          {error && error !== 'missing' && <Notice text={error} onRetry={() => void load()} />}
          {!order && !error && <Skeleton rows={3} height={150} />}
          {order && state && <>
            <section className={`ac-card is-${state.tone}`} aria-live="polite">
              <div className="ac-state"><span><StateIcon aria-hidden="true" /></span><div><h2>{say(state.ru, state.kz)}</h2><p>{orderShop(order)}</p><p>{dayTime(order.created_at, kz)}</p></div></div>
              <OrderStages order={order} />
            </section>
            {!closed && <div className="dark ac-gap"><PushPromptCard reason="order" /></div>}
            {!!order.receipt_revision && <p className="dm-tip ac-gap">{say('Состав заказа изменён', 'Тапсырыс құрамы өзгертілді')} · {dayTime(order.receipt_updated_at, kz)}</p>}
            {difference !== 0 && !closed && <p className="dm-tip ac-gap">{difference > 0 ? say('Осталось доплатить', 'Қосымша төлеу керек') : say('К возврату', 'Қайтарылады')}: {menuMoney(Math.abs(difference))}</p>}

            <section className="ac-card is-contents">
              <h3>{say('Состав заказа', 'Тапсырыс құрамы')}</h3>
              <OrderItems order={order} />
              <OrderFacts order={order} />
              <OrderSum order={order} />
              <div className="ac-buttons">
                <button type="button" className="ac-outline" onClick={() => openSheet('receipt')} data-testid="order-receipt"><ReceiptText aria-hidden="true" />{say('Открыть чек', 'Чекті ашу')}</button>
                {order.can_edit_receipt && <button type="button" className="dm-soft" onClick={() => setEditor('edit')}>{say('Изменить состав заказа', 'Тапсырыс құрамын өзгерту')}</button>}
                {order.can_request_receipt_change && <button type="button" className="dm-soft" onClick={() => setEditor('request')}>{say('Попросить изменить заказ', 'Тапсырысты өзгертуді сұрау')}</button>}
                {closed && canRepeat(order) && <button type="button" className="dm-cta" onClick={repeat} data-testid="order-repeat">{say('Повторить заказ', 'Тапсырысты қайталау')}</button>}
              </div>
            </section>
            {isFood && closed && !isCancelled(order) && number > 0 && <FoodReviewCard orderId={number} />}
          </>}
        </main>
      </div>
      {order && sheet === 'receipt' && <ReceiptSheet order={order} shop={orderShop(order)} when={dayTime(order.created_at, kz)} onClose={closeSheet} />}
      {editor && <OrderReceiptEditor order={{ ...order, id: number, total_amount: order.amount }} customerMode={editor} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); void load(); }} />}
    </Layout>
  );
}
