/** «В районе»: the freshest (two on a phone, four on a computer) «Полезно знать» cards as picture + headline. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SectionHead from './SectionHead';
import { useLanguage } from '@/contexts/LanguageContext';
import { useWideScreen } from '@/hooks/useWideScreen';
import { useful, type UsefulTeaser } from '@/lib/useful';

/** Covers are posters with text; a card may have a clean picture next to them in /useful/thumb. */
function Thumb({ item }: { item: UsefulTeaser }) {
  const [src, setSrc] = useState(`/useful/thumb/${item.slug}.webp`);
  return <img className="hm-thumb" src={src} alt="" width={82} height={64} onError={() => { if (src !== item.image_url) setSrc(item.image_url); }} />;
}

export default function DistrictSection() {
  const kz = useLanguage().lang === 'kz';
  const shown = useWideScreen() ? 4 : 2;
  const [items, setItems] = useState<UsefulTeaser[] | null>(null);
  useEffect(() => { useful.list().then((r) => setItems(r.slice(0, 4))).catch(() => setItems([])); }, []);
  if (items && !items.length) return null;
  return (
    <section className="hm-section" aria-label={kz ? 'Ауданда' : 'В районе'}>
      <SectionHead title={kz ? 'Ауданда' : 'В районе'} to="/useful" more={kz ? 'Барлығы' : 'Все'} />
      <div className="hm-stories">{items
        ? items.slice(0, shown).map((i) => <Link key={i.slug} to={`/useful/${i.slug}`} className="hm-story"><Thumb item={i} /><b>{i.title}</b></Link>)
        : [0, 1].map((k) => <div key={k} className="hm-story" aria-hidden="true"><span className="hm-thumb is-empty" /><span className="hm-line is-empty" /></div>)}</div>
    </section>
  );
}
