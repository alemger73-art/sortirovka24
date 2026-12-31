/** Home page: the seasonal top, direct doors to every service and a short living feed of the district. */
import { useEffect, useState } from 'react';
import ActiveOrder from '@/components/home/ActiveOrder';
import AdsSection from '@/components/home/AdsSection';
import ContestRow from '@/components/home/ContestRow';
import DistrictSection from '@/components/home/DistrictSection';
import FoodSection from '@/components/home/FoodSection';
import HomeHero from '@/components/home/HomeHero';
import NearbySection from '@/components/home/NearbySection';
import OfferSection from '@/components/home/OfferSection';
import ProjectLinks from '@/components/home/ProjectLinks';
import ServiceGrid from '@/components/home/ServiceGrid';
import ShopsSection from '@/components/home/ShopsSection';
import WishesRow from '@/components/home/WishesRow';
import Layout from '@/components/Layout';
import { useModules } from '@/hooks/useModules';
import { useScrollMemory } from '@/hooks/useScrollMemory';
import { warmupBackend } from '@/lib/api';
import { loadHomeMenu, type HomeMenu } from '@/lib/homeFood';
import { prefetchFromIndex } from '@/lib/prefetch';
import '@/styles/home.css';

const EMPTY_MENU: HomeMenu = { dishes: [], offer: null, settings: {} };

export default function Index() {
  const { isEnabled } = useModules();
  const [menu, setMenu] = useState<HomeMenu | null>(null);
  useScrollMemory('home');
  const foodOpen = isEnabled('food');

  useEffect(() => {
    warmupBackend();
    prefetchFromIndex();
  }, []);
  useEffect(() => {
    if (!foodOpen) return;
    let live = true;
    loadHomeMenu().then((m) => { if (live) setMenu(m); }).catch(() => { if (live) setMenu(EMPTY_MENU); });
    return () => { live = false; };
  }, [foodOpen]);

  return (
    <Layout tone="night">
      <div className="hm">
        <HomeHero />
        <div className="hm-safe" aria-hidden="true" />
        <div className="hm-page">
          {foodOpen && <ActiveOrder />}
          <ServiceGrid />
          <WishesRow />
          <ContestRow />
          <DistrictSection />
          {foodOpen && <FoodSection menu={menu} />}
          {isEnabled('business') && <ShopsSection />}
          {isEnabled('announcements') && <AdsSection />}
          {isEnabled('business') && <NearbySection />}
          {foodOpen && <OfferSection offer={menu?.offer ?? null} />}
          <ProjectLinks business={isEnabled('business')} />
        </div>
      </div>
    </Layout>
  );
}
