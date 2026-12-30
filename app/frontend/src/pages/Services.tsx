/** «Все сервисы»: every open section in groups, planned ones without a link, then the account, settings and help from «Ещё». */
import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Bell, ChevronLeft, ChevronRight, Globe, Heart, Info, Megaphone, MessageCircle, Moon, Package, PlayCircle, Sun, type LucideIcon } from 'lucide-react';
import ServiceIcon from '@/components/home/ServiceIcon';
import ServiceSearch from '@/components/home/ServiceSearch';
import InstallAppBanner from '@/components/InstallAppBanner';
import Layout from '@/components/Layout';
import MyShopCards from '@/components/home/MyShopCards';
import { getLegalDocuments } from '@/content/legal';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useModules } from '@/hooks/useModules';
import { useScrollMemory } from '@/hooks/useScrollMemory';
import { useTaxiEnabled } from '@/hooks/useTaxiEnabled';
import { panelAdminToken } from '@/lib/panelAdmin';
import { availableServices, findServices, PLANNED, upcomingServices, type Service, type ServiceGroup } from '@/lib/services';
import '@/styles/home.css';
import '@/styles/profile-hub.css';

const GROUPS: { id: ServiceGroup; ru: string; kz: string }[] = [
  { id: 'shopping', ru: 'Покупки', kz: 'Сатып алу' },
  { id: 'district', ru: 'В районе', kz: 'Ауданда' },
  { id: 'home', ru: 'Для дома и семьи', kz: 'Үй мен отбасына' },
  { id: 'project', ru: 'Бизнес и проект', kz: 'Бизнес және жоба' },
];
const SUPPORT_WA = 'https://wa.me/77004280280';

function Row({ service, kz }: { service: Service; kz: boolean }) {
  return <Link to={service.to} className="hm-row"><ServiceIcon art={service.art} /><span>{kz ? service.kz : service.ru}</span><ChevronRight aria-hidden="true" /></Link>;
}

export default function Services() {
  const { lang, setLang } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const { isEnabled } = useModules();
  const taxiOn = useTaxiEnabled() === true;
  useScrollMemory('services');
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const kz = lang === 'kz';
  const say = (ru: string, k: string) => (kz ? k : ru);
  const query = params.get('q') || '';
  // The query lives in the address, so «назад» from a section returns to the same results.
  const setQuery = (q: string) => setParams(q ? { q } : {}, { replace: true });

  useEffect(() => { document.title = say('Все сервисы — Сортировка 24', 'Барлық қызметтер — Сортировка 24'); });

  const services: Service[] = [
    ...availableServices(isEnabled),
    ...(taxiOn ? [{ ...PLANNED[0], to: '/taxi', group: 'district' as const, art: { picture: PLANNED[0].picture }, words: 'машина поездка көлік' }] : []),
    ...(panelAdminToken() ? [{ id: 'map', ru: 'Карта района (видно только вам)', kz: 'Аудан картасы (тек сізге)', to: '/map', group: 'district' as const, art: { picture: '/home/icons/directory.webp' }, words: 'карта навигатор маршрут' }] : []),
  ];
  const planned = PLANNED.filter((p) => (p.live === 'taxi' ? !taxiOn : !isEnabled(p.live)));
  const upcoming = upcomingServices(isEnabled);
  const found = findServices(services, query);

  const link = (to: string, Icon: LucideIcon, title: string) => <Link key={to} to={to} className="hm-row is-plain"><Icon aria-hidden="true" /><span>{title}</span><ChevronRight aria-hidden="true" /></Link>;
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/'));
  return (
    <Layout tone="night">
      <div className="hm hm-catalogue">
        <div className="hm-sticky">
          <div className="hm-title"><button type="button" onClick={back} aria-label={say('Назад', 'Артқа')}><ChevronLeft aria-hidden="true" /></button><h1>{say('Все сервисы', 'Барлық қызметтер')}</h1></div>
          <ServiceSearch value={query} onChange={setQuery} />
        </div>
        <div className="hm-page">
          {query.trim() ? (
            <section className="hm-section" aria-live="polite">
              {found.length > 0
                ? <div className="hm-list">{found.map((s) => <Row key={s.id} service={s} kz={kz} />)}</div>
                : <p className="hm-nothing">{say('Такого сервиса нет', 'Мұндай қызмет жоқ')}<button type="button" onClick={() => setQuery('')}>{say('Показать все', 'Барлығын көрсету')}</button></p>}
            </section>
          ) : (
            <>
              <div className="hm-groups">
              {GROUPS.map((g) => {
                const items = services.filter((s) => s.group === g.id);
                return items.length > 0 && <section key={g.id} className="hm-section"><h2>{kz ? g.kz : g.ru}</h2><div className="hm-list">{items.map((s) => <Row key={s.id} service={s} kz={kz} />)}</div></section>;
              })}
              {(planned.length > 0 || upcoming.length > 0) && (
                <section className="hm-section"><h2>{say('В планах', 'Жоспарда')}</h2><div className="hm-list">
                  {planned.map((p) => <div key={p.id} className="hm-row"><ServiceIcon art={{ picture: p.picture }} /><span>{kz ? p.kz : p.ru}</span><small>{say('Скоро', 'Жақында')}</small></div>)}
                  {upcoming.map((s) => <div key={s.id} className="hm-row"><ServiceIcon art={s.art} /><span>{kz ? s.kz : s.ru}</span><small>{say('Скоро', 'Жақында')}</small></div>)}
                </div></section>
              )}
              <section className="hm-section"><h2>{say('Моё', 'Менікі')}</h2><MyShopCards /><div className="hm-list">
                {link('/cabinet?tab=orders', Package, say('Мои заказы', 'Тапсырыстарым'))}
                {isEnabled('announcements') && link('/cabinet?tab=announcements', Megaphone, say('Мои объявления', 'Хабарландыруларым'))}
                {link('/cabinet?tab=notifications', Bell, say('Уведомления', 'Хабарламалар'))}
                {link('/favorites', Heart, say('Избранное', 'Таңдаулылар'))}
              </div></section>
              <section className="hm-section"><h2>{say('Настройки и помощь', 'Баптаулар мен көмек')}</h2><div className="hm-list">
                <button type="button" className="hm-row is-plain" onClick={() => setLang(kz ? 'ru' : 'kz')}><Globe aria-hidden="true" /><span>{say('Язык', 'Тіл')}</span><small>{say('Русский', 'Қазақша')}</small></button>
                <button type="button" className="hm-row is-plain" onClick={toggleTheme}>{theme === 'dark' ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}<span>{say('Тема остальных страниц', 'Басқа беттердің түсі')}</span><small>{theme === 'dark' ? say('Тёмная', 'Қараңғы') : say('Светлая', 'Ашық')}</small></button>
                {link('/instructions', PlayCircle, say('Видеоинструкции', 'Бейне нұсқаулықтар'))}
                {link('/support', Info, say('О проекте', 'Жоба туралы'))}
                <a href={SUPPORT_WA} target="_blank" rel="noopener noreferrer" className="hm-row is-plain"><MessageCircle aria-hidden="true" /><span>{say('Написать в поддержку', 'Қолдауға жазу')}</span><small>WhatsApp</small></a>
              </div></section>
              </div>
              <div className="hm-install dark"><InstallAppBanner manual /></div>
              <nav className="hm-legal" aria-label={say('Документы', 'Құжаттар')}>
                {Object.entries(getLegalDocuments(lang)).map(([key, doc]) => <Link key={key} to={`/legal/${key}`}>{doc.title}</Link>)}
              </nav>
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}
