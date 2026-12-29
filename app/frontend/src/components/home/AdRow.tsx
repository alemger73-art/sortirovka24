import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import AdTextCover from '@/components/AdTextCover';
import StorageImg from '@/components/StorageImg';
import { useLanguage } from '@/contexts/LanguageContext';
import { formatAdPrice, kindOf } from '@/lib/adKinds';
import { adEvent, observeImpression } from '@/lib/adStats';
import { getAnnouncementCover } from '@/lib/announcements';

const watched = new WeakSet<Element>();

/** One ad: photo, title, price and a heart that keeps it in «Избранное». */
export default function AdRow({ ad, favorite, onFavorite }: { ad: any; favorite: boolean; onFavorite: (id: number) => void }) {
  const kz = useLanguage().lang === 'kz';
  const id = Number(ad.id);
  // «Показы» for the owner's statistics: the row was really on screen.
  const seen = useCallback((el: HTMLElement | null) => {
    if (!el || watched.has(el)) return;
    watched.add(el);
    observeImpression(el, () => adEvent(id, 'impression'));
  }, [id]);
  const cover = getAnnouncementCover(ad);
  const kind = kindOf(ad);
  const price = formatAdPrice(ad.price) || (kind ? kind.title[kz ? 'kz' : 'ru'] : '');
  return (
    <article ref={seen} className="hm-ad">
      <Link to={`/announcements/${id}`}>
        <span className="hm-ad-photo">{cover ? <StorageImg objectKey={cover} alt="" className="h-full w-full object-cover" /> : <AdTextCover title={ad.title} kind={ad.ann_type} size="mini" />}</span>
        <span className="hm-ad-text"><b>{ad.title}</b><span>{price}</span></span>
      </Link>
      <button type="button" onClick={() => onFavorite(id)} aria-pressed={favorite} aria-label={favorite ? (kz ? 'Таңдаулыдан алу' : 'Убрать из избранного') : (kz ? 'Таңдаулыға' : 'В избранное')}>
        <Heart aria-hidden="true" />
      </button>
    </article>
  );
}
