/** First screen of the personal cabinet on a phone: who I am, my bonuses, my shop and every section as one list. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2, CarFront, ChevronRight, CircleAlert, Coins, MapPin, Megaphone, Menu, Moon, Package, Pencil, Settings, Sun, UserRound, Wrench, Bell, Sparkles,
  ArrowRight, type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import MyShopCards from '@/components/home/MyShopCards';
import PushPromptCard from '@/components/PushPromptCard';
import { useSeasonal } from '@/components/seasonal/SeasonalThemeProvider';
import type { CabinetTabId } from '@/config/cabinetTabs';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useScrollMemory } from '@/hooks/useScrollMemory';
import { unitForm } from '@/lib/countdown';
import { maskedPhone } from '@/lib/maskedPhone';
import { wishesApi } from '@/lib/wishes';
import '@/styles/home.css';
import '@/styles/profile-hub.css';

const ICONS: Record<CabinetTabId, LucideIcon> = {
  orders: Package, notifications: Bell, addresses: MapPin, announcements: Megaphone, realEstate: Building2, masterRequests: Wrench,
  taxi: CarFront, complaints: CircleAlert, work: Wrench, profile: UserRound, settings: Settings, bonuses: Coins,
};
/** Everyday sections first, the account itself last; «Бонусы» are the card above the list. */
const ORDER = Object.keys(ICONS).filter((id) => id !== 'bonuses') as CabinetTabId[];

interface Props {
  profile?: { name?: string; phone?: string; avatar?: string } | null;
  tabs: { id: CabinetTabId; label: string }[];
  orders: number;
  unread: number;
  /** null while the balance is unknown or the number is not confirmed yet. */
  bonuses: number | null;
  onOpen: (tab: CabinetTabId) => void;
}

function TopBar() {
  const { lang, setLang } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const { active } = useSeasonal();
  const kz = lang === 'kz';
  const switchTheme = () => {
    toggleTheme();
    const light = theme === 'dark';
    toast.success(light ? (kz ? 'Қалған беттер ашық түсте' : 'Остальные страницы теперь светлые') : (kz ? 'Қалған беттер қараңғы түсте' : 'Остальные страницы теперь тёмные'));
  };
  return (
    <div className="ph-bar">
      <Link to="/" className="hm-brand" aria-label="Сортировка 24">
        <span className="hm-logo" aria-hidden="true">S24{active && <img src="/seasonal/santa-hat.webp" alt="" />}</span>
        <span className="hm-brand-name">Сортировка 24</span>
      </Link>
      <button type="button" className="ph-switch" onClick={switchTheme} aria-label={theme === 'dark' ? (kz ? 'Ашық түс' : 'Светлая тема') : (kz ? 'Қараңғы түс' : 'Тёмная тема')}>
        <span>{theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}</span>
      </button>
      <button type="button" className="ph-switch" onClick={() => setLang(kz ? 'ru' : 'kz')} aria-label={kz ? 'Русский язык' : 'Қазақ тілі'}><span>{kz ? 'RU' : 'KZ'}</span></button>
      <Link to="/services" className="ph-switch is-bare" aria-label={kz ? 'Барлық қызметтер' : 'Все сервисы'}><Menu aria-hidden="true" /></Link>
    </div>
  );
}

/** «Карта желаний» is in the list once it is opened to residents. */
function useWishesOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => { let live = true; wishesApi.view().then((v) => { if (live) setOpen(v.open); }, () => { /* the cabinet works without it */ }); return () => { live = false; }; }, []);
  return open;
}

export default function ProfileHub({ profile, tabs, orders, unread, bonuses, onOpen }: Props) {
  const { lang, t } = useLanguage();
  const { active } = useSeasonal();
  useScrollMemory('profile');
  const wishes = useWishesOpen();
  const kz = lang === 'kz';
  const name = profile?.name?.trim() || (kz ? 'Тұрғын' : 'Житель');
  const count: Partial<Record<CabinetTabId, number>> = { orders, notifications: unread };
  const rows = ORDER.flatMap((id) => tabs.find((tab) => tab.id === id) ?? []);
  const canSpend = tabs.some((tab) => tab.id === 'bonuses');
  const bonusTitle = bonuses === null
    ? (kz ? 'Бонустар' : 'Бонусы')
    : `${bonuses.toLocaleString('ru-RU')} ${kz ? 'бонус' : unitForm('бонус|бонуса|бонусов', bonuses)}`;

  return (
    <div className="hm ph">
      <header className={active ? 'ph-top is-winter' : 'ph-top'}>
        <TopBar />
        <div className="ph-person">
          {profile?.avatar ? <img className="ph-avatar" src={profile.avatar} alt="" /> : <span className="ph-avatar" aria-hidden="true">{name[0].toUpperCase()}</span>}
          <div><h1>{name}</h1><p>{maskedPhone(profile?.phone)}</p></div>
          <button type="button" className="ph-edit" onClick={() => onOpen('profile')} aria-label={kz ? 'Деректерді өзгерту' : 'Изменить данные'}><span><Pencil aria-hidden="true" /></span></button>
        </div>
      </header>
      <div className="hm-page">
        {canSpend && (
          <button type="button" className="ph-bonus" onClick={() => onOpen('bonuses')} aria-label={`${t('cabinet.tab.bonuses')}: ${bonusTitle}`}>
            <b>{bonusTitle}</b><span>{kz ? 'Қалай жұмсауға болады' : 'Как потратить'}<ArrowRight aria-hidden="true" /></span>
          </button>
        )}
        <MyShopCards />
        <section className="hm-section">
          <h2>{kz ? 'Жеке кабинет' : 'Личный кабинет'}</h2>
          <nav className="hm-list" aria-label={t('public.CabinetNav.text311')}>
            {wishes && <Link className="hm-row ph-row" to="/zhelaniya"><Sparkles aria-hidden="true" /><span>{kz ? 'Тілек картасы 2027' : 'Карта желаний 2027'}</span><ChevronRight aria-hidden="true" /></Link>}
            {rows.map(({ id, label }) => {
              const Icon = ICONS[id];
              const n = count[id] ?? 0;
              return (
                <button key={id} type="button" className="hm-row ph-row" onClick={() => onOpen(id)}>
                  <Icon aria-hidden="true" /><span>{id === 'profile' ? t('cabinet.profileData') : label}</span>
                  {n > 0 && <i className={id === 'notifications' ? 'is-new' : undefined}>{n > 99 ? '99+' : n}</i>}
                  <ChevronRight aria-hidden="true" />
                </button>
              );
            })}
          </nav>
        </section>
        <PushPromptCard reason="cabinet" className="mt-6" />
      </div>
    </div>
  );
}
