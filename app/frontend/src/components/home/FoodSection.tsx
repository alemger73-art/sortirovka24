/** Dishes of DÄM ALEM with the kitchen's real state; «+» opens the dish in the menu, where options and the cart live. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Gift, Plus } from 'lucide-react';
import SectionHead from './SectionHead';
import StorageImg from '@/components/StorageImg';
import { useLanguage } from '@/contexts/LanguageContext';
import { useWideScreen } from '@/hooks/useWideScreen';
import { kitchenStatus, loadBonusShare, money, type HomeMenu, type KitchenStatus } from '@/lib/homeFood';

function statusText(k: KitchenStatus | null, kz: boolean): string {
  if (!k) return '';
  if (k.open) return kz ? `${k.closesAt} дейін ашық` : `Открыто до ${k.closesAt}`;
  if (k.preorder) return kz ? `Алдын ала тапсырыс, ${k.opensAt}-ден` : `Предзаказ, откроется в ${k.opensAt}`;
  return kz ? `${k.opensAt}-де ашылады` : `Откроется в ${k.opensAt}`;
}

export default function FoodSection({ menu }: { menu: HomeMenu | null }) {
  const kz = useLanguage().lang === 'kz';
  const shown = useWideScreen() ? 4 : 2;
  const [share, setShare] = useState<number | null>(null);
  useEffect(() => { loadBonusShare().then(setShare).catch(() => undefined); }, []);
  const kitchen = menu && kitchenStatus(menu.settings);
  const canOrder = !kitchen || kitchen.open || kitchen.preorder;
  const status = statusText(kitchen, kz);
  if (menu && !menu.dishes.length) return null;
  return (
    <section className="hm-section" aria-label={kz ? 'Тамақ' : 'Еда'}>
      <SectionHead title={kz ? 'Тамақ' : 'Еда'} note={<>DÄM ALEM 2.0{status && ` · ${status}`}</>} to="/food" more={kz ? 'Барлық мәзір' : 'Всё меню'} />
      <div className="hm-dishes">
        {menu
          ? menu.dishes.slice(0, shown).map((d) => (
            <Link key={d.id} to={`/food#product=${d.id}`} className="hm-dish">
              <span className="hm-dish-photo"><StorageImg objectKey={d.image} alt="" className="h-full w-full object-cover" /></span>
              <b>{d.name}</b>
              {d.portion && <small>{d.portion}</small>}
              <span className="hm-dish-price">{money(d.price)}
                {canOrder && <span className="hm-plus"><Plus aria-hidden="true" /><span className="sr-only">{kz ? 'Себетке' : 'В корзину'}</span></span>}
              </span>
            </Link>
          ))
          : [0, 1].map((k) => <div key={k} className="hm-dish" aria-hidden="true"><span className="hm-dish-photo is-empty" /><span className="hm-line is-empty" /><span className="hm-line is-short is-empty" /></div>)}
      </div>
      {share && <Link to="/food" className="hm-bonus"><Gift aria-hidden="true" /><span>{kz ? `Тапсырыстың ${share}%-ына дейін бонуспен` : `Бонусами до ${share}% заказа`}</span></Link>}
    </section>
  );
}
