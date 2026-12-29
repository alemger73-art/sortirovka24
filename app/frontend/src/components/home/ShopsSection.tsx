import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import SectionHead from './SectionHead';
import { useLanguage } from '@/contexts/LanguageContext';
import { partnerShop, type ShopSummary } from '@/lib/partnerShop';

/** Partner shops in slim rows: what they sell and where the delivery is free. */
export default function ShopsSection() {
  const kz = useLanguage().lang === 'kz';
  const [shops, setShops] = useState<ShopSummary[]>([]);
  useEffect(() => {
    let live = true;
    partnerShop.list().then((s) => { if (live) setShops(s.filter((x) => x.products > 0).slice(0, 2)); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (!shops.length) return null;
  return (
    <section className="hm-section" aria-label={kz ? 'Дүкендер' : 'Магазины'}>
      <SectionHead title={kz ? 'Дүкендер' : 'Магазины'} to="/shops" more={kz ? 'Барлығы' : 'Все'} />
      <div className="hm-stack">
        {shops.map((s) => (
          <Link key={s.slug} to={`/shop/${s.slug}`} className="hm-shop">
            <img src={s.photos[0] || s.logo} alt="" loading="lazy" width={76} height={54} />
            <span><b>{s.name}</b><small>{s.headline}</small></span>
            <ChevronRight aria-hidden="true" />
          </Link>
        ))}
      </div>
    </section>
  );
}
