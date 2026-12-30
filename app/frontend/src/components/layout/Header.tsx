import { useState, useCallback, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, Globe, Moon, Sun } from 'lucide-react';
import AppLogo from '@/components/AppLogo';
import ChristmasHeader from '@/components/seasonal/ChristmasHeader';
import { useModules } from '@/hooks/useModules';
import { moduleForPath } from '@/config/modules';
import PlatformCartDrawer, { PlatformCartButton } from '@/components/PlatformCartDrawer';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTheme } from '@/contexts/ThemeContext';
import { prefetchPage, routeToPage } from '@/lib/prefetch';
import { getCurrentUser, logoutLocalUser, onAuthChanged, refreshAccountProfile } from '@/lib/localAuth';

/** `wide` — only where there is room for them, from 1280 px. The rest is one tap away in «Все сервисы» and in the footer. */
const NAV_ITEMS: { path: string; key: string; wide?: boolean }[] = [
  { path: '/', key: 'nav.home' },
  { path: '/food', key: 'nav.food' },
  { path: '/announcements', key: 'nav.announcements' },
  { path: '/useful', key: 'nav.news' },
  { path: '/shops', key: 'nav.shops', wide: true },
  { path: '/masters', key: 'nav.masters', wide: true },
  { path: '/jobs', key: 'nav.jobs', wide: true },
  { path: '/complaints', key: 'nav.complaints', wide: true },
  { path: '/services', key: 'nav.services' },
];

export default function Header() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [user, setUser] = useState(getCurrentUser());
  const location = useLocation();
  const { lang, setLang, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const { isEnabled } = useModules();
  const navItems = NAV_ITEMS.filter(item => {
    const module = moduleForPath(item.path);
    return !module || isEnabled(module);
  });

  const toggleLang = () => setLang(lang === 'ru' ? 'kz' : 'ru');

  const handlePrefetch = useCallback((path: string) => {
    const page = routeToPage(path);
    if (page) prefetchPage(page);
  }, []);

  useEffect(() => {
    refreshAccountProfile().then((user) => setUser(user));
    return onAuthChanged(() => {
      setUser(getCurrentUser());
    });
  }, []);

  const isActivePath = useCallback(
    (itemPath: string) => {
      const current = location.pathname;
      if (itemPath === '/') return current === '/';
      if (itemPath === '/announcements' && current.startsWith('/ads')) return true;
      return current === itemPath || current.startsWith(`${itemPath}/`);
    },
    [location.pathname]
  );

  return (
    <header className="site-header relative z-50 border-b border-gray-200 bg-white shadow-[0_4px_20px_rgba(0,0,0,0.08)] transition-colors dark:border-[#1A2233] dark:bg-[#0B0F19] dark:shadow-[0_4px_20px_rgba(0,0,0,0.25)] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex min-h-16 max-w-7xl flex-nowrap items-center justify-between gap-2 px-4 py-2">
        <Link to="/" className="flex min-w-0 shrink items-center">
          <AppLogo size="sm" showText />
        </Link>

        <nav className="hidden items-center gap-1 lg:flex">
          {navItems.map((item) => {
            const active = isActivePath(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                onMouseEnter={() => handlePrefetch(item.path)}
                onFocus={() => handlePrefetch(item.path)}
                className={`${item.wide ? 'hidden xl:block ' : ''}whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'text-blue-700 dark:text-blue-300'
                    : 'text-gray-700 hover:text-blue-700 dark:text-white dark:hover:text-blue-300'
                }`}
              >
                {t(item.key)}
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5 sm:gap-2">
          <PlatformCartButton onClick={() => setCartOpen(true)} />
          {user ? (
            <>
              <Link
                to="/cabinet"
                className="hidden rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-black sm:inline-flex dark:bg-white dark:text-gray-900 dark:hover:bg-gray-100"
              >
                {t('cabinet.title')}
              </Link>
              <button
                onClick={logoutLocalUser}
                className="hidden rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-100 sm:inline-flex dark:border-[#2A3347] dark:text-white dark:hover:bg-[#141B2A]"
              >
                {t('auth.logout')}
              </button>
            </>
          ) : (
            <Link
              to="/login"
              className="hidden rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-black sm:inline-flex dark:bg-white dark:text-gray-900 dark:hover:bg-gray-100"
            >
              {t('auth.login')}
            </Link>
          )}
          <button
            onClick={toggleTheme}
            className="theme-toggle inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-2 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-100 dark:border-[#2A3347] dark:text-white dark:hover:bg-[#141B2A]"
            aria-label={theme === 'dark' ? t('theme.light') : t('theme.dark')}
            title={theme === 'dark' ? t('theme.light') : t('theme.dark')}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            onClick={toggleLang}
            className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-2 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-100 dark:border-[#2A3347] dark:text-white dark:hover:bg-[#141B2A]"
            aria-label={t('lang.switch')}
            title={lang === 'ru' ? t('lang.kz') : t('lang.ru')}
          >
            <Globe className="hidden h-4 w-4 sm:block" />
            {lang === 'ru' ? 'KZ' : 'RU'}
          </button>
          <button
            onClick={() => setMobileOpen((v) => !v)}
            className="rounded-lg p-2 text-gray-700 transition-colors hover:bg-gray-100 dark:text-white dark:hover:bg-white/10 lg:hidden"
            aria-label={t('header.openMenu')}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-gray-200 bg-white px-4 py-3 transition-colors dark:border-[#1A2233] dark:bg-[#0B0F19] lg:hidden">
          <nav className="space-y-1">
            {navItems.map((item) => {
              const active = isActivePath(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setMobileOpen(false)}
                  onMouseEnter={() => handlePrefetch(item.path)}
                  onFocus={() => handlePrefetch(item.path)}
                  className={`block rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? 'text-blue-700 dark:text-blue-300'
                      : 'text-gray-700 hover:text-blue-700 dark:text-white dark:hover:text-blue-300'
                  }`}
                >
                  {t(item.key)}
                </Link>
              );
            })}
            {user ? (
              <>
                <Link
                  to="/cabinet"
                  onClick={() => setMobileOpen(false)}
                  className="mt-2 block rounded-lg bg-gray-900 px-3 py-2.5 text-center text-sm font-semibold text-white transition-colors hover:bg-black dark:bg-white dark:text-gray-900 dark:hover:bg-gray-100"
                >
                  {t('cabinet.title')}
                </Link>
                <button
                  onClick={() => {
                    logoutLocalUser();
                    setMobileOpen(false);
                  }}
                  className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-center text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-100 dark:border-[#2A3347] dark:text-white dark:hover:bg-[#141B2A]"
                >
                  {t('auth.logout')}
                </button>
              </>
            ) : (
              <Link
                to="/login"
                onClick={() => setMobileOpen(false)}
                className="mt-2 block rounded-lg bg-gray-900 px-3 py-2.5 text-center text-sm font-semibold text-white transition-colors hover:bg-black dark:bg-white dark:text-gray-900 dark:hover:bg-gray-100"
              >
                {t('auth.login')}
              </Link>
            )}
          </nav>
        </div>
      )}
      <ChristmasHeader />
      <PlatformCartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
    </header>
  );
}
