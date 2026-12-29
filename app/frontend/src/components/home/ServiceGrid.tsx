import { Link } from 'react-router-dom';
import ServiceIcon from './ServiceIcon';
import { useLanguage } from '@/contexts/LanguageContext';
import { useModules } from '@/hooks/useModules';
import { prefetchPage, routeToPage } from '@/lib/prefetch';
import { availableServices, HOME_TILES, type Service } from '@/lib/services';

const CATALOGUE: Pick<Service, 'id' | 'ru' | 'kz' | 'to' | 'art'> = { id: 'all', ru: 'Все сервисы', kz: 'Барлығы', to: '/services', art: { picture: '/home/icons/all.webp' } };

/** The main services, 4 × 2; a switched-off section leaves no hole. */
export default function ServiceGrid() {
  const kz = useLanguage().lang === 'kz';
  const { isEnabled, loading } = useModules();
  // Until the server says which sections are open the tiles keep their places but lead nowhere yet.
  const open = new Map(availableServices(loading ? () => true : isEnabled).map((s) => [s.id, s]));
  const tiles = [...HOME_TILES.flatMap((id) => open.get(id) ?? []), CATALOGUE];
  // One long word (Kazakh «Хабарландыру») gets a slightly smaller size instead of a torn last letter.
  const name = (s: Pick<Service, 'ru' | 'kz'>) => { const text = kz ? s.kz : s.ru; return <span className={/\S{12}/.test(text) ? 'is-long' : undefined}>{text}</span>; };
  const prefetch = (to: string) => { const page = routeToPage(to); if (page) prefetchPage(page); };
  return (
    <nav className="hm-grid" aria-label={kz ? 'Қызметтер' : 'Сервисы'}>
      {tiles.map((s) => (loading && s !== CATALOGUE ? (
        <span key={s.id} className="hm-tile"><ServiceIcon art={s.art} />{name(s)}</span>
      ) : (
        <Link key={s.id} to={s.to} className="hm-tile" onPointerDown={() => prefetch(s.to)} onFocus={() => prefetch(s.to)}>
          <ServiceIcon art={s.art} />{name(s)}
        </Link>
      )))}
    </nav>
  );
}
