/** Everything about the place in one sheet, so the menu itself stays about food. */
import { lazy, Suspense, useState } from 'react';
import { Clock3, Map, MapPin, MessageCircle, Phone, ShoppingBag, Truck } from 'lucide-react';
import Row from './Row';
import Sheet from './Sheet';
import SectionGuideLink from '@/components/SectionGuideLink';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import type { DeliveryZone } from '@/lib/gastronomDelivery';
import type { PickupLocation } from '@/components/damalem/PreorderFields';

const ZonesMap = lazy(() => import('./ZonesMap'));

interface Props {
  hours: string; pickup?: PickupLocation; phone: string; deliveryTime: string; deliveryPrice: string; freeFrom: string; minOrder: string;
  zones: DeliveryZone[]; store: [number, number]; money: (n: number) => string; onClose: () => void;
}

export default function InfoSheet({ hours, pickup, phone, deliveryTime, deliveryPrice, freeFrom, minOrder, zones, store, money, onClose }: Props) {
  const st = useStoreTranslations();
  const [map, setMap] = useState(false);
  const digits = phone.replace(/\D/g, '');
  return (
    <Sheet title={st('О заведении')} onClose={onClose} testId="dam-info-sheet">
      <div className="dm-rows">
        <Row icon={Clock3} title={hours} note={st('Принимаем заказы каждый день')} />
        {pickup && <Row icon={MapPin} title={pickup.address} note={pickup.instructions} />}
        <Row icon={Truck} title={`${st('Доставка')} ${deliveryPrice}`} note={[deliveryTime, freeFrom].filter(Boolean).join(' · ')} />
        {minOrder && <Row icon={ShoppingBag} title={st('Минимальный заказ {0}', [minOrder])} note={st('Самовывоз бесплатно')} />}
      </div>
      {digits && (
        <div className="dm-pair">
          <a className="dm-soft" href={`tel:+${digits}`}><Phone aria-hidden="true" />{st('Позвонить')}</a>
          <a className="dm-soft" href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden="true" />WhatsApp</a>
        </div>
      )}
      {zones.length > 0 && (
        <section className="dm-zones">
          <h3>{st('Зоны доставки')}</h3>
          <ul>{zones.map((z) => <li key={z.id}><span>{z.name}</span><b>{money(z.price)}</b></li>)}</ul>
          {map ? <Suspense fallback={<div className="dm-map" aria-busy="true" />}><ZonesMap zones={zones} store={store} /></Suspense>
            : <button type="button" className="dm-soft" onClick={() => setMap(true)}><Map aria-hidden="true" />{st('Показать на карте')}</button>}
        </section>
      )}
      <SectionGuideLink section="food" className="dm-guide" />
    </Sheet>
  );
}
