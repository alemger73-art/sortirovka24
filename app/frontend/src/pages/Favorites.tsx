/** «Избранное»: the hearts people already put on ads and dishes, gathered in one place (kept on this phone). */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import AdRow from '@/components/home/AdRow';
import SectionHead from '@/components/home/SectionHead';
import StorageImg from '@/components/StorageImg';
import Layout from '@/components/Layout';
import { useLanguage } from '@/contexts/LanguageContext';
import { useModules } from '@/hooks/useModules';
import { useScrollMemory } from '@/hooks/useScrollMemory';
import { filterPublicAnnouncements, loadAnnFavorites, toggleAnnFavorite } from '@/lib/announcements';
import { client, withRetry } from '@/lib/api';
import { loadFavoriteIds, toggleFavoriteId } from '@/lib/foodFavorites';
import { money } from '@/lib/homeFood';
import '@/styles/home.css';

const load = async (fetchOne: (id: number) => Promise<any>, ids: number[]) =>
  (await Promise.allSettled(ids.map((id) => withRetry(() => fetchOne(id))))).flatMap((r) => (r.status === 'fulfilled' && r.value?.data ? [r.value.data] : []));

export default function Favorites() {
  const kz = useLanguage().lang === 'kz';
  const say = (ru: string, k: string) => (kz ? k : ru);
  const { isEnabled, loading } = useModules();
  useScrollMemory('favorites');
  const [adIds, setAdIds] = useState(loadAnnFavorites);
  const [dishIds, setDishIds] = useState(loadFavoriteIds);
  const [ads, setAds] = useState<any[]>([]);
  const [dishes, setDishes] = useState<any[]>([]);
  const [ready, setReady] = useState(false);
  const adsOn = isEnabled('announcements');
  const foodOn = isEnabled('food');

  useEffect(() => {
    if (loading) return;
    let live = true;
    Promise.all([
      adsOn ? load((id) => client.entities.announcements.get({ id: String(id) }), loadAnnFavorites()) : [],
      foodOn ? load((id) => client.entities.food_items.get({ id: String(id) }), loadFavoriteIds()) : [],
    ]).then(([a, d]) => {
      if (!live) return;
      setAds(filterPublicAnnouncements(a));
      setDishes(d.filter((i) => i.is_active !== false && i.available !== false));
      setReady(true);
    });
    return () => { live = false; };
  }, [loading, adsOn, foodOn]);

  const keptAds = ads.filter((a) => adIds.includes(Number(a.id)));
  const keptDishes = dishes.filter((d) => dishIds.includes(Number(d.id)));
  return (
    <Layout tone="night">
      <div className="hm hm-catalogue">
        <div className="hm-sticky"><div className="hm-title is-root"><h1>{say('Избранное', 'Таңдаулылар')}</h1></div></div>
        <div className="hm-page">
          {!ready && <div className="hm-section" aria-busy="true">{[0, 1, 2].map((k) => <div key={k} className="hm-story"><span className="hm-thumb is-empty" /><span className="hm-line is-empty" /></div>)}</div>}
          {ready && !keptAds.length && !keptDishes.length && (
            <div className="hm-blank"><Heart aria-hidden="true" /><b>{say('Здесь пока пусто', 'Әзірге бос')}</b><p>{say('Нажмите на сердечко у объявления или блюда — оно сохранится здесь.', 'Хабарландырудағы немесе тағамдағы жүрекшені басыңыз — ол осында сақталады.')}</p>
              {adsOn && <Link to="/announcements" className="hm-button">{say('К объявлениям', 'Хабарландыруларға')}</Link>}</div>
          )}
          {keptAds.length > 0 && (
            <section className="hm-section"><SectionHead title={say('Объявления', 'Хабарландырулар')} />
              {keptAds.map((ad) => <AdRow key={ad.id} ad={ad} favorite onFavorite={(id) => setAdIds(toggleAnnFavorite(id))} />)}</section>
          )}
          {keptDishes.length > 0 && (
            <section className="hm-section"><SectionHead title={say('Блюда', 'Тағамдар')} />
              {keptDishes.map((d) => (
                <article key={d.id} className="hm-ad">
                  <Link to={`/food#product=${d.id}`}><span className="hm-ad-photo"><StorageImg objectKey={d.image_url} alt="" className="h-full w-full object-cover" /></span><span className="hm-ad-text"><b>{d.name}</b><span>{money(Number(d.price))}</span></span></Link>
                  <button type="button" aria-pressed onClick={() => setDishIds(toggleFavoriteId(Number(d.id)))} aria-label={say('Убрать из избранного', 'Таңдаулыдан алу')}><Heart aria-hidden="true" /></button>
                </article>
              ))}</section>
          )}
        </div>
      </div>
    </Layout>
  );
}
