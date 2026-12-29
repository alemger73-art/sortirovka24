import { Link, useLocation } from 'react-router-dom';
import { Heart, House, UserRound, Utensils } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useModules } from '@/hooks/useModules';
import { activeTab, type TabId } from '@/lib/appShell';
import { prefetchPage, routeToPage } from '@/lib/prefetch';
import '@fontsource-variable/onest';
import '@/styles/bottom-nav.css';

const TABS: { id: TabId; to: string; ru: string; kz: string; icon: typeof House }[] = [
  { id: 'home', to: '/', ru: 'Главная', kz: 'Басты бет', icon: House },
  { id: 'food', to: '/food', ru: 'Дам Алем', kz: 'Дам Алем', icon: Utensils },
  { id: 'favorites', to: '/favorites', ru: 'Избранное', kz: 'Таңдаулы', icon: Heart },
  { id: 'profile', to: '/cabinet', ru: 'Профиль', kz: 'Профиль', icon: UserRound },
];

export default function MobileBottomNav() {
  const { pathname, search } = useLocation();
  const { t, lang } = useLanguage();
  const { isEnabled, loading } = useModules();
  const tabs = TABS.filter((tab) => tab.id !== 'food' || loading || isEnabled('food'));
  const current = activeTab(pathname);
  const prefetch = (path: string) => {
    const page = routeToPage(path.split('?')[0]);
    if (page) prefetchPage(page);
  };
  /** A second press on the open tab scrolls it up instead of loading it again. */
  const press = (e: React.MouseEvent, to: string) => {
    if (`${pathname}${search}` !== to) return;
    e.preventDefault();
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: calm ? 'instant' : 'smooth' });
  };

  return (
    <nav className="site-bottom-nav" aria-label={t('nav.bottomBar')} data-bottom-nav>
      {tabs.map(({ id, to, ru, kz, icon: Icon }) => (
        <Link key={id} to={to} state={{ tab: true }} onClick={(e) => press(e, to)} onFocus={() => prefetch(to)} onPointerDown={() => prefetch(to)}
          aria-current={current === id ? 'page' : undefined}>
          <Icon aria-hidden /><span>{lang === 'kz' ? kz : ru}</span>
        </Link>
      ))}
    </nav>
  );
}
