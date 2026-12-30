/** «Избранное»: the hearts people already put on ads and dishes, gathered in one place (kept on this phone). */
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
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
import { loadNewsBookmarks, useNewsBookmarks } from '@/lib/newsBookmarks';
import { useful, type UsefulTeaser } from '@/lib/useful';
import NewsRow from '@/components/news/NewsRow';
import '@/styles/district-news.css';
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
  const newsSlugs = useNewsBookmarks();
  const [news, setNews] = useState<UsefulTeaser[]>([]);
  const { hash } = useLocation();
  const adsOn = isEnabled('announcements');
  const foodOn = isEnabled('food');

  useEffect(() => {
    if (loading) return;
    let live = true;
    Promise.all([
      adsOn ? load((id) => client.entities.announcements.get({ id: String(id) }), loadAnnFavorites()) : [],
      foodOn ? load((id) => client.entities.food_items.get({ id: String(id) }), loadFavoriteIds()) : [],
      useful.saved(loadNewsBookmarks()).catch(() => []),
    ]).then(([a, d, n]) => {
      if (!live) return;
      setAds(filterPublicAnnouncements(a));
      setDishes(d.filter((i) => i.is_active !== false && i.available !== false));
      setNews(n);
      setReady(true);
    });
    return () => { live = false; };
  }, [loading, adsOn, foodOn]);

  // The bookmark on the news page leads to this section.
  useEffect(() => { if (ready && hash === '#news') document.getElementById('news')?.scrollIntoView(); }, [ready, hash]);

  const keptNews = news.filter((n) => newsSlugs.includes(n.slug));
  const keptAds = ads.filter((a) => adIds.includes(Number(a.id)));
  const keptDishes = dishes.filter((d) => dishIds.includes(Number(d.id)));
  return (
    <Layout tone="night">
      <div className="hm hm-catalogue">
        <div className="hm-sticky"><div className="hm-title is-root"><h1>{say('Избранное', 'Таңдаулылар')}</h1></div></div>
        <div className="hm-page">
          {!ready && <div className="hm-section" aria-busy="true">{[0, 1, 2].map((k) => <div key={k} className="hm-story"><span className="hm-thumb is-empty" /><span className="hm-line is-empty" /></div>)}</div>}
          {ready && !keptAds.length && !keptDishes.length && !keptNews.length && (
            <div className="hm-blank"><Heart aria-hidden="true" /><b>{say('Здесь пока пусто', 'Әзірге бос')}</b><p>{say('Нажмите на сердечко у объявления или блюда либо на закладку у новости — они сохранятся здесь.', 'Хабарландырудағы не тағамдағы жүрекшені немесе жаңалықтағы бетбелгіні басыңыз — олар осында сақталады.')}</p>
              {adsOn && <Link to="/announcements" className="hm-button">{say('К объявлениям', 'Хабарландыруларға')}</Link>}</div>
          )}
          {keptNews.length > 0 && (
            <section id="news" className="hm-section nw-saved"><SectionHead title={say('Новости', 'Жаңалықтар')} />
              {keptNews.map((n) => <NewsRow key={n.slug} item={n} saved />)}</section>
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
