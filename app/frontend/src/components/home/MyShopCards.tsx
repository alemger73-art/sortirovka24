/** «Мой магазин» in the night design: one tap from the profile or the catalogue to the shop's cabinet. */
import { Link } from 'react-router-dom';
import { ChevronRight, Store } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useMyShops } from '@/hooks/useMyShops';

export default function MyShopCards() {
  const kz = useLanguage().lang === 'kz';
  return (
    <>
      {useMyShops().map((shop) => (
        <Link key={shop.slug} to={`/shop/${shop.slug}/cabinet`} className="hm-myshop">
          {shop.logo ? <img src={shop.logo} alt="" width={48} height={48} /> : <Store aria-hidden="true" />}
          <span><small>{kz ? 'Менің дүкенім' : 'Мой магазин'}</small><b>{shop.name} · {kz ? 'тапсырыстар мен тауарлар' : 'заказы и товары'}</b></span>
          <ChevronRight aria-hidden="true" />
        </Link>
      ))}
    </>
  );
}
