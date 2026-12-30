import { Link } from 'react-router-dom';
import SectionHead from './SectionHead';
import StorageImg from '@/components/StorageImg';
import { useLanguage } from '@/contexts/LanguageContext';
import { money, type HomeOffer } from '@/lib/homeFood';

/** One current offer: the first set of the season, otherwise the owner's promo banner; with neither the section is absent. */
export default function OfferSection({ offer }: { offer: HomeOffer | null }) {
  const kz = useLanguage().lang === 'kz';
  if (!offer) return null;
  const card = (
    <>
      <span className="hm-offer-photo"><StorageImg objectKey={offer.image} alt="" className="h-full w-full object-cover" /></span>
      <span className="hm-offer-text"><b>{offer.title}</b>{offer.price !== null && <strong>{money(offer.price)}</strong>}<span className="hm-button">{offer.button || (kz ? 'Таңдау' : 'Выбрать')}</span></span>
    </>
  );
  return (
    <section className="hm-section" aria-label={kz ? 'Арнайы ұсыныс' : 'Спецпредложения'}>
      <SectionHead title={kz ? 'Арнайы ұсыныс' : 'Спецпредложения'} />
      {offer.to.startsWith('/')
        ? <Link to={offer.to} className="hm-offer">{card}</Link>
        : <a href={offer.to} target="_blank" rel="noopener noreferrer" className="hm-offer">{card}</a>}
    </section>
  );
}
