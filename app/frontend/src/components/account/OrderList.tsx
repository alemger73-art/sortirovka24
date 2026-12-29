/** «Мои заказы»: every purchase of the account, newest first, in pages. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import Notice from './Notice';
import OrderCard from './OrderCard';
import PageHead from './PageHead';
import Skeleton from './Skeleton';
import Segmented from '@/components/dam/Segmented';
import { useModules } from '@/hooks/useModules';
import { useSay } from '@/hooks/useSay';
import { useScrollMemory } from '@/hooks/useScrollMemory';
import { accountApi, getAccountToken } from '@/lib/accountApi';
import type { CabinetOrderRow } from '@/lib/orderRoutes';

type State = 'all' | 'active' | 'finished';
interface Page { items: CabinetOrderRow[]; total: number }

const PAGE = 10;
/** The largest page the server gives. */
const MAX_PAGE = 50;
const REFRESH_MS = 10_000;
const FILTER_KEY = 's24_orders_filter';

/** «Назад» from an order shows the same list at once. The key carries the account. */
const remembered = new Map<string, Page>();
const memoryKey = (state: State) => `${getAccountToken()}|${state}`;
const savedFilter = (): State => { const v = sessionStorage.getItem(FILTER_KEY); return v === 'active' || v === 'finished' ? v : 'all'; };

export default function OrderList({ phoneVerified = true }: { phoneVerified?: boolean }) {
  const say = useSay();
  const { isEnabled } = useModules();
  const [state, setState] = useState<State>(savedFilter);
  const [page, setPage] = useState<Page | null>(() => remembered.get(memoryKey(state)) ?? null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const shown = useRef(state);
  useScrollMemory('orders');

  const keep = useCallback((of: State, next: Page) => { remembered.set(memoryKey(of), next); if (shown.current === of) setPage(next); }, []);

  /** Asks again for everything that is open now, so a new order never doubles or hides another. */
  const refresh = useCallback(async () => {
    const old = remembered.get(memoryKey(state));
    const size = Math.min(MAX_PAGE, Math.max(PAGE, old?.items.length ?? 0));
    try {
      const { items, total } = await accountApi.orders({ state, limit: size });
      const tail = (old?.items ?? []).slice(size).filter((o) => !items.some((n) => n.id === o.id));
      keep(state, { items: [...items, ...tail], total });
      setFailed(false);
    } catch { setFailed(true); }
  }, [keep, state]);

  useEffect(() => {
    shown.current = state;
    setPage(remembered.get(memoryKey(state)) ?? null);
    void refresh();
    const again = () => { if (!document.hidden) void refresh(); };
    const timer = window.setInterval(again, REFRESH_MS);
    window.addEventListener('focus', again);
    window.addEventListener('online', again);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', again); window.removeEventListener('online', again); };
  }, [refresh, state]);

  const loadMore = async () => {
    if (more || !page) return;
    setMore(true);
    try {
      const { items, total } = await accountApi.orders({ state, offset: page.items.length, limit: PAGE });
      const now = remembered.get(memoryKey(state))?.items ?? page.items;
      keep(state, { items: [...now, ...items.filter((o) => !now.some((n) => n.id === o.id))], total });
      setFailed(false);
    } catch { setFailed(true); }
    finally { setMore(false); }
  };

  const choose = (next: State) => { sessionStorage.setItem(FILTER_KEY, next); setState(next); };
  const empty = page?.items.length === 0;

  return (
    <>
      <PageHead title={say('Мои заказы', 'Тапсырыстарым')} />
      <main className="ac-page">
        <div className="ac-tabs">
          <Segmented<State> label={say('Какие заказы', 'Қандай тапсырыстар')} value={state} onChange={choose} options={[
            { id: 'all', label: say('Все', 'Барлығы') }, { id: 'active', label: say('Активные', 'Белсенді') }, { id: 'finished', label: say('Завершённые', 'Аяқталған') }]} />
        </div>
        {failed && <Notice onRetry={() => void refresh()} />}
        {!page && !failed && <Skeleton rows={3} height={172} />}
        {empty && !phoneVerified && <div className="dm-tip"><p>{say('Прежние заказы по номеру телефона появятся, когда вы его подтвердите.', 'Телефон нөмірі бойынша бұрынғы тапсырыстар оны растағаннан кейін шығады.')}</p><Link className="dm-link" to="/cabinet?tab=settings">{say('Подтвердить номер', 'Нөмірді растау')}</Link></div>}
        {empty && (
          <div className="dm-empty is-small"><ShoppingBag aria-hidden="true" />
            <h2>{state === 'active' ? say('Сейчас нет активных заказов', 'Қазір белсенді тапсырыс жоқ') : state === 'finished' ? say('Завершённых заказов пока нет', 'Аяқталған тапсырыс әзірге жоқ') : say('У вас пока нет заказов', 'Сізде әзірге тапсырыс жоқ')}</h2>
            {state === 'all' && <p>{say('Здесь появятся ваши покупки и история заказов', 'Мұнда сатып алуларыңыз бен тапсырыстар тарихы көрінеді')}</p>}
            {isEnabled('food') && <Link className="dm-cta" to="/food">{say('Перейти в меню', 'Мәзірге өту')}</Link>}
          </div>
        )}
        <div className="ac-list">{page?.items.map((o) => <OrderCard key={o.id} order={o} />)}</div>
        {page && page.items.length < page.total && <div className="ac-more"><button type="button" className="dm-soft" disabled={more} onClick={() => void loadMore()} data-testid="orders-more">{more ? say('Загружаем…', 'Жүктелуде…') : say('Показать ещё', 'Тағы көрсету')}</button></div>}
      </main>
    </>
  );
}
