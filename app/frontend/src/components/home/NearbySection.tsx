/** «Услуги рядом»: every published partner, the main one first, always marked as advertising. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Phone } from 'lucide-react';
import SectionHead from './SectionHead';
import StorageImg from '@/components/StorageImg';
import { useLanguage } from '@/contexts/LanguageContext';
import { track } from '@/lib/analytics';
import { phoneLink } from '@/lib/directoryContent';
import { partnerProfiles, type PartnerProfile } from '@/lib/partnerProfiles';

export default function NearbySection() {
  const kz = useLanguage().lang === 'kz';
  const [partners, setPartners] = useState<PartnerProfile[]>([]);
  useEffect(() => {
    let live = true;
    partnerProfiles.list().then((r) => { if (live) setPartners(r.items.filter((p) => p.published).sort((a, b) => Number(b.featured) - Number(a.featured))); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (!partners.length) return null;
  const click = (p: PartnerProfile, what: string) => track('promo_click', { promo: p.featured ? 'featured_partner' : 'partner', place: 'home', what, partner: p.slug });
  const mark = (p: PartnerProfile) => (p.featured ? (kz ? 'Жарнама · Басты серіктес' : 'Реклама · Главный партнёр') : (kz ? 'Жарнама' : 'Реклама'));
  return (
    <section className="hm-section" aria-label={kz ? 'Жақын қызметтер' : 'Услуги рядом'}>
      <SectionHead title={kz ? 'Жақын қызметтер' : 'Услуги рядом'} to="/partners" more={kz ? 'Барлығы' : 'Все'} />
      <div className="hm-stack">
        {partners.map((p) => {
          const phone = phoneLink(p.phone);
          return (
            <article key={p.slug} className="hm-partner">
              <Link to={`/partners/${p.slug}`} onClick={() => click(p, 'card')}>
                <span className="hm-partner-photo"><StorageImg objectKey={p.cover || p.logo} alt="" className="h-full w-full object-cover" /></span>
                <span className="hm-partner-text"><b>{p.name}</b><span>{p.category}</span><small>{mark(p)}</small></span>
              </Link>
              {phone && <a href={phone} className="hm-call" onClick={() => click(p, 'call')} aria-label={kz ? `${p.name}: қоңырау шалу` : `Позвонить: ${p.name}`}><Phone aria-hidden="true" /></a>}
            </article>
          );
        })}
      </div>
    </section>
  );
}
