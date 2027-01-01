import { getLegalDocuments, LEGAL_OPERATOR } from '@/content/legal';
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Home, Wrench, Newspaper, AlertTriangle, BookOpen, Megaphone, Briefcase, HelpCircle, Utensils, Bus, Car, Heart, Bug, Shield, Store } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { prefetchPage, routeToPage } from '@/lib/prefetch';
import Header from '@/components/layout/Header';
import { AUTH_PROMPT_EVENT } from '@/lib/localAuth';
import AuthPromptModal from '@/components/ui/AuthPromptModal';
import { useTaxiEnabled } from '@/hooks/useTaxiEnabled';

import { InstallFromLink } from '@/components/InstallAppBanner';
import AfterSignInOffer from '@/components/AfterSignInOffer';
import WelcomeBonusCard, { welcomeBonusDue } from '@/components/WelcomeBonusCard';
import PushOfferFloat from '@/components/PushOfferFloat';
import { refreshWebPushSubscription } from '@/lib/pushNotifications';
import { getAccountToken } from '@/lib/accountApi';
import MobileBottomNav from '@/components/MobileBottomNav';
import SnowEffect from '@/components/seasonal/SnowEffect';
import OfflineBanner from '@/components/OfflineBanner';
import SafetyTipBar from '@/components/SafetyTipBar';
import { useSupportSettings } from '@/hooks/useSupportSettings';
import { useModules } from '@/hooks/useModules';
import { moduleForPath } from '@/config/modules';
import { shouldShowBottomNav } from '@/lib/appShell';
import '@/styles/desktop.css';

const NAV_KEYS = [
  { path: '/', key: 'nav.home', icon: Home },
  { path: '/masters', key: 'nav.masters', icon: Wrench },
  { path: '/food', key: 'nav.food', icon: Utensils },
  { path: '/shops', key: 'nav.shops', icon: Store },
  { path: '/useful', key: 'nav.news', icon: Newspaper },
  { path: '/complaints', key: 'nav.complaints', icon: AlertTriangle },
  { path: '/announcements', key: 'nav.announcements', icon: Megaphone },
  { path: '/jobs', key: 'nav.jobs', icon: Briefcase },
  { path: '/questions', key: 'nav.questions', icon: HelpCircle },
  { path: '/taxi', key: 'nav.taxi', icon: Car },
  { path: '/transport', key: 'nav.transport', icon: Bus },
  { path: '/directory', key: 'nav.directory', icon: BookOpen },
  { path: '/business', key: 'banner.forBusiness', icon: Briefcase },
];

export default function Layout({
  children,
  hideHeader = false,
  hideFooter = false,
  hideBottomNav = false,
  tone = 'theme',
}: {
  children: React.ReactNode;
  hideHeader?: boolean;
  hideFooter?: boolean;
  hideBottomNav?: boolean;
  /** `night` — the dark home design, whatever theme is chosen for the inner pages. */
  tone?: 'theme' | 'night';
}) {
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const taxiEnabled = useTaxiEnabled();
  const { promoEnabled: supportPromoEnabled } = useSupportSettings();
  const { isEnabled } = useModules();
  const [authPromptOpen, setAuthPromptOpen] = useState(false);
  // A guest is first offered the registration bonus; the install banner comes after (or once that is put off).
  const [welcomeDue, setWelcomeDue] = useState(welcomeBonusDue);
  useEffect(() => { setWelcomeDue(welcomeBonusDue()); }, [pathname]); // signed in meanwhile → no offer
  // Keep a signed-in phone's notification subscription deliverable (once per visit; see refreshWebPushSubscription).
  useEffect(() => { if (getAccountToken()) void refreshWebPushSubscription(); }, [pathname]);
  const closeWelcome = useCallback(() => setWelcomeDue(false), []);
  const [authRedirectTo, setAuthRedirectTo] = useState('/login');
  const [authMessage, setAuthMessage] = useState<{ title: string; text: string } | null>(null);

  const navItems = NAV_KEYS.filter((item) => {
    if (item.path === '/taxi') return taxiEnabled === true;
    return isEnabled(moduleForPath(item.path));
  });
  const showBottomNav = !hideBottomNav && shouldShowBottomNav(pathname);
  const showInstallBanner = !['/more', '/cabinet', '/account', '/login', '/register', '/partner', '/admin', '/food'].some(
    path => pathname === path || pathname.startsWith(`${path}/`),
  );

  /** Prefetch page data on link hover/focus for instant transitions */
  const handlePrefetch = useCallback((path: string) => {
    const page = routeToPage(path);
    if (page) prefetchPage(page);
  }, []);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      const detail = (event as CustomEvent<{ redirectTo?: string; message?: { title: string; text: string } }>).detail;
      setAuthRedirectTo(detail?.redirectTo || '/login');
      setAuthMessage(detail?.message || null);
      setAuthPromptOpen(true);
    };
    window.addEventListener(AUTH_PROMPT_EVENT, onPrompt as EventListener);
    return () => window.removeEventListener(AUTH_PROMPT_EVENT, onPrompt as EventListener);
  }, []);

  return (
    <div className={`s24-shell min-h-screen bg-[#F8FAFC] dark:bg-gray-950 flex flex-col transition-colors duration-300 ${showBottomNav ? 'has-bottom-nav' : ''} ${tone === 'night' ? 'is-night' : ''}`}>
      <OfflineBanner />
      {tone !== 'night' && <SnowEffect light />}
      {/* Header */}
      {!hideHeader && (tone === 'night' ? <div className="dark hidden md:block"><Header /></div> : <Header />)}
      {isEnabled('inspectors') && isEnabled('complaints') && <SafetyTipBar />}

      {/* Main content */}
      <main className="flex-1">{children}</main>

      <AuthPromptModal
        open={authPromptOpen}
        onClose={() => setAuthPromptOpen(false)}
        message={authMessage}
        onAuth={() => {
          setAuthPromptOpen(false);
          navigate(authRedirectTo);
        }}
      />

      {/* Footer — compact on mobile when bottom tab bar is visible */}
      {!hideFooter && <div className={tone === 'night' ? 'dark' : undefined}><footer className={`bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 transition-colors duration-300 pb-[env(safe-area-inset-bottom)] ${showBottomNav ? 'hidden md:block mt-12' : 'mt-12'}`}>
        <div className="max-w-7xl mx-auto px-4 py-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <img src="/icon-192-v4.png" alt="S24" className="w-8 h-8 rounded-lg object-cover" />
                <span className="font-bold text-gray-900 dark:text-white">{t('footer.portalTitle')}</span>
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {t('footer.portalDescription')}
              </p>
              <p className="mt-2 text-xs text-gray-400 dark:text-gray-500">{t('footer.founder')}</p>
              <div className="flex flex-col items-start">
              <Link
                to="/support"
                onMouseEnter={() => handlePrefetch('/support')}
                onFocus={() => handlePrefetch('/support')}
                className="inline-flex items-center gap-1.5 mt-3 text-sm text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 transition-colors"
              >
                <Heart className="w-3.5 h-3.5" />
                {supportPromoEnabled ? t('footer.support') : t('footer.aboutProject')}
              </Link>
              {isEnabled("inspectors") && <Link
                to="/inspectors#safety-tips"
                onMouseEnter={() => handlePrefetch('/inspectors')}
                onFocus={() => handlePrefetch('/inspectors')}
                className="inline-flex items-center gap-1.5 mt-2 text-sm text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
              >
                <Shield className="w-3.5 h-3.5" />
                {t('footer.safety')}
              </Link>}
              <Link
                to="/report-problem"
                onMouseEnter={() => handlePrefetch('/report-problem')}
                onFocus={() => handlePrefetch('/report-problem')}
                className="inline-flex items-center gap-1.5 mt-2 text-sm text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors"
              >
                <Bug className="w-3.5 h-3.5" />
                {t('footer.reportProblem')}
              </Link>
              </div>
            </div>
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white mb-3">{t('footer.sections')}</h4>
              <div className="grid grid-cols-2 gap-2">
                {navItems.map(item => (
                  <Link
                    key={item.path}
                    to={item.path}
                    onMouseEnter={() => handlePrefetch(item.path)}
                    onFocus={() => handlePrefetch(item.path)}
                    className="text-sm text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    {t(item.key)}
                  </Link>
                ))}
              </div>
            </div>
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white mb-3">{t('footer.contacts')}</h4>
              <div className="space-y-2 text-sm text-gray-500 dark:text-gray-400">
                <p>{LEGAL_OPERATOR.name}</p>
                <a className="block" href={`tel:${LEGAL_OPERATOR.phoneHref}`}>{LEGAL_OPERATOR.phone}</a>
                <a className="block" href={`mailto:${LEGAL_OPERATOR.email}`}>{LEGAL_OPERATOR.email}</a>
                {Object.entries(getLegalDocuments(lang)).map(([key, item]) => <Link key={key} className="block underline" to={`/legal/${key}`}>{item.title}</Link>)}
              </div>
            </div>
          </div>
          <div className="border-t border-gray-100 dark:border-gray-800 mt-6 pt-6 text-center text-sm text-gray-400 dark:text-gray-500">
            {t('footer.rights').replace('{year}', String(new Date().getFullYear()))}
          </div>
        </div>
      </footer></div>}

      {showBottomNav && <MobileBottomNav />}
      {showInstallBanner && (welcomeDue ? <WelcomeBonusCard onClose={closeWelcome} /> : <PushOfferFloat />)}
      <InstallFromLink />
      <AfterSignInOffer />
    </div>
  );
}
