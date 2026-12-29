/** Top of the home page: the winter panorama with a live New Year clock; outside the season — a compact district photo. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Bell, CircleUserRound, ShoppingBag, Snowflake } from 'lucide-react';
import PlatformCartDrawer from '@/components/PlatformCartDrawer';
import SnowEffect from '@/components/seasonal/SnowEffect';
import { useSeasonal } from '@/components/seasonal/SeasonalThemeProvider';
import { useLanguage } from '@/contexts/LanguageContext';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { timeLeft, unitForm } from '@/lib/countdown';
import { getPlatformCartSegments, PLATFORM_CART_CHANGED_EVENT, platformCartTotalCount } from '@/lib/platformCart';
import { NEW_YEAR_AT } from '@/lib/seasonal';

const DISTRICT_PHOTO = 'https://res.cloudinary.com/djpdmlkr9/image/upload/w_1400,q_auto,f_auto/v1792505696/legacy-images/9ee7277f8db9a4a5521e.png';

/** Ticks on whole seconds of the target and catches up at once when the app returns from the background. */
function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    let timer = 0;
    const tick = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      setNow(Date.now());
      timer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', tick); };
  }, [running]);
  return now;
}

function useCartCount(): number {
  const [count, setCount] = useState(() => platformCartTotalCount(getPlatformCartSegments()));
  useEffect(() => {
    const refresh = () => setCount(platformCartTotalCount(getPlatformCartSegments()));
    window.addEventListener('storage', refresh);
    window.addEventListener(PLATFORM_CART_CHANGED_EVENT, refresh);
    return () => { window.removeEventListener('storage', refresh); window.removeEventListener(PLATFORM_CART_CHANGED_EVENT, refresh); };
  }, []);
  return count;
}

function Toolbar() {
  const { lang } = useLanguage();
  const kz = lang === 'kz';
  const unread = useUnreadNotifications();
  const cart = useCartCount();
  const [cartOpen, setCartOpen] = useState(false);
  return (
    <div className="hm-bar">
      <Link to="/" className="hm-brand" aria-label="Сортировка 24">
        <span className="hm-logo" aria-hidden="true">S24</span>
        <span className="hm-brand-name">Сортировка 24</span>
      </Link>
      {cart > 0 && (
        <button type="button" className="hm-round" onClick={() => setCartOpen(true)} aria-label={kz ? `Себет: ${cart}` : `Корзина: ${cart}`}>
          <ShoppingBag aria-hidden="true" /><b className="hm-badge">{cart > 9 ? '9+' : cart}</b>
        </button>
      )}
      <Link to="/cabinet?tab=notifications" className="hm-round" aria-label={kz ? 'Хабарламалар' : 'Уведомления'}>
        <Bell aria-hidden="true" />{unread > 0 && <b className="hm-badge">{unread > 9 ? '9+' : unread}</b>}
      </Link>
      <Link to="/cabinet" className="hm-round" aria-label={kz ? 'Профиль' : 'Профиль'}><CircleUserRound aria-hidden="true" /></Link>
      {/* outside the panorama, or its snow button and the bottom bar would lie over the cart */}
      {createPortal(<PlatformCartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />, document.body)}
    </div>
  );
}

function Clock({ greeting }: { greeting: string }) {
  const { t, lang } = useLanguage();
  const [finished, setFinished] = useState(() => Date.now() >= NEW_YEAR_AT);
  const now = useNow(!finished);
  useEffect(() => { if (now >= NEW_YEAR_AT) setFinished(true); }, [now]);
  if (finished) return <p className="hm-greeting">{greeting}</p>;

  const left = timeLeft(NEW_YEAR_AT - now);
  const cells = [
    { value: left.days, unit: unitForm(t('ny.unit.days'), left.days) },
    { value: left.hours, unit: unitForm(t('ny.unit.hours'), left.hours) },
    { value: left.minutes, unit: t('ny.unit.minutes') },
    { value: left.seconds, unit: t('ny.unit.seconds') },
  ];
  return (
    <>
      <h1 className="hm-until">{lang === 'kz' ? 'Жаңа жылға дейін' : 'До Нового года'}</h1>
      <div className="hm-clock" role="timer" aria-live="off">
        {cells.map((c, i) => (
          <span key={i} className="hm-cell"><b>{String(c.value).padStart(2, '0')}</b><small>{c.unit}</small></span>
        ))}
      </div>
    </>
  );
}

export default function HomeHero() {
  const { active, settings, userStill, setUserStill } = useSeasonal();
  const { t, lang } = useLanguage();
  const ref = useRef<HTMLElement>(null);
  if (!active) {
    return (
      <header className="hm-hero is-plain">
        <img className="hm-photo" src={DISTRICT_PHOTO} alt="" fetchPriority="high" />
        <Toolbar />
      </header>
    );
  }
  return (
    <header ref={ref} className="hm-hero">
      <picture className="hm-scene">
        <source media="(min-width: 720px)" srcSet="/home/winter-wide.webp" />
        <img src="/home/winter-900.webp" srcSet="/home/winter-900.webp 900w, /home/winter-1400.webp 1400w" sizes="100vw" alt="" width={1400} height={928} fetchPriority="high" />
      </picture>
      <span className="hm-candle" aria-hidden="true" />
      <SnowEffect within={ref} />
      <Toolbar />
      <div className="hm-center">
        {settings.countdown ? <Clock greeting={lang === 'kz' ? settings.greeting_kz : settings.greeting_ru} /> : <p className="hm-greeting">{lang === 'kz' ? settings.title_kz : settings.title_ru}</p>}
      </div>
      {settings.snow && (
        <button type="button" className="hm-still" onClick={() => setUserStill(!userStill)} aria-pressed={userStill} aria-label={userStill ? t('ny.motion.on') : t('ny.motion.off')} title={userStill ? t('ny.motion.on') : t('ny.motion.off')}>
          <span><Snowflake aria-hidden="true" /></span>
        </button>
      )}
    </header>
  );
}
