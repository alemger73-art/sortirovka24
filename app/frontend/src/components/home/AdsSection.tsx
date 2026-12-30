import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import AdRow from './AdRow';
import SectionHead from './SectionHead';
import { useLanguage } from '@/contexts/LanguageContext';
import { useWideScreen } from '@/hooks/useWideScreen';
import { track } from '@/lib/analytics';
import { client, withRetry } from '@/lib/api';
import { filterPublicAnnouncements, loadAnnFavorites, toggleAnnFavorite } from '@/lib/announcements';
import { fetchWithCache } from '@/lib/cache';

/** Fresh ads (two on a phone, four on a computer) and the button to post one's own; the button stays even when the list did not load. */
export default function AdsSection() {
  const kz = useLanguage().lang === 'kz';
  const shown = useWideScreen() ? 4 : 2;
  const [ads, setAds] = useState<any[]>([]);
  const [favorites, setFavorites] = useState(loadAnnFavorites);
  useEffect(() => {
    fetchWithCache('index_ads', () => withRetry(() => client.entities.announcements.query({ sort: '-created_at', limit: 30 })), 60 * 1000)
      .then((res: any) => setAds(filterPublicAnnouncements(res?.data?.items ?? res?.items ?? []).slice(0, 4)))
      .catch(() => setAds([]));
  }, []);
  return (
    <section className="hm-section" aria-label={kz ? 'Хабарландырулар' : 'Объявления'}>
      <SectionHead title={kz ? 'Хабарландырулар' : 'Объявления'} to="/announcements" more={kz ? 'Барлығы' : 'Все'} />
      <div className="hm-ads">{ads.slice(0, shown).map((ad) => <AdRow key={ad.id} ad={ad} favorite={favorites.includes(Number(ad.id))} onFavorite={(id) => setFavorites(toggleAnnFavorite(id))} />)}</div>
      <Link to="/announcements/new" className="hm-button is-wide" data-testid="home-ad-post" onClick={() => track('ad_home_post')}>
        <Plus aria-hidden="true" />{kz ? 'Хабарландыру беру' : 'Подать объявление'}
      </Link>
    </section>
  );
}
