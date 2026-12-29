/** Offers of the day in one row of low banners: words on the left, food on the right. Nothing to offer — no row. */
import { ChevronRight } from 'lucide-react';
import DamAlemImage from '@/components/damalem/DamAlemImage';
import { useStoreTranslations } from '@/i18n/storeTranslations';

export interface Offer { id: string; title: string; note?: string; action: string; image?: string; /** The photo is a poster with its own words: only its middle is shown. */ poster?: boolean; onOpen: () => void }

export default function Offers({ offers }: { offers: Offer[] }) {
  const st = useStoreTranslations();
  if (!offers.length) return null;
  return (
    <section className={`dm-offers${offers.length === 1 ? ' is-one' : ''}`} aria-label={st('Предложения')}>
      {offers.map((o) => (
        <button key={o.id} type="button" className="dm-offer" onClick={o.onOpen} data-testid={`food-banner-${o.id}`}>
          {o.image && <span className={o.poster ? 'dm-offer-photo is-poster' : 'dm-offer-photo'}><DamAlemImage src={o.image} alt="" width={640} /></span>}
          <span className="dm-offer-text"><b>{o.title}</b>{o.note && <small>{o.note}</small>}<span>{o.action}<ChevronRight aria-hidden="true" /></span></span>
        </button>
      ))}
    </section>
  );
}
