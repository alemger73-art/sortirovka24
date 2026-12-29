/** «Ваш заказ»: while a DÄM ALEM order is on its way, its state is the first thing under the panorama. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Utensils } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { accountApi, getAccountToken } from '@/lib/accountApi';
import { foodOrderStatusKey } from '@/lib/foodOrderStatus';
import { cabinetOrderDetailPath, orderDetailId, type CabinetOrderRow } from '@/lib/orderRoutes';

const ON_THE_WAY = new Set(['new', 'confirmed', 'preparing', 'ready', 'in_progress']);
const RECENT_MS = 24 * 60 * 60 * 1000;
const REFRESH_MS = 30_000;

const current = (orders: CabinetOrderRow[]) => orders.find((o) =>
  o.type === 'food' && ON_THE_WAY.has(o.status || '') && Date.now() - new Date(o.created_at || 0).getTime() < RECENT_MS);

export default function ActiveOrder() {
  const { t, lang } = useLanguage();
  const [order, setOrder] = useState<CabinetOrderRow>();
  const waiting = Boolean(order);

  useEffect(() => {
    if (!getAccountToken()) return;
    let live = true;
    const load = () => {
      if (document.hidden) return;
      accountApi.cabinet().then((r) => { if (live) setOrder(current(Array.isArray(r?.orders) ? r.orders : [])); }).catch(() => undefined);
    };
    load();
    // Only somebody who waits for an order keeps asking.
    const timer = waiting ? window.setInterval(load, REFRESH_MS) : 0;
    document.addEventListener('visibilitychange', load);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [waiting]);

  const id = order && orderDetailId(order);
  if (!order || !id) return null;
  return (
    <Link to={cabinetOrderDetailPath(id.source, id.id)} className="hm-order" data-testid="home-order">
      <Utensils aria-hidden="true" />
      <span><b>{t(foodOrderStatusKey(order.status || '', order.delivery_method))}</b><small>{lang === 'kz' ? 'Тапсырыс' : 'Заказ'} №{id.id} · DÄM ALEM</small></span>
      <ChevronRight aria-hidden="true" />
    </Link>
  );
}
