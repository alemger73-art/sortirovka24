import { Link } from 'react-router-dom';
import ServiceIcon from './ServiceIcon';
import { useLanguage } from '@/contexts/LanguageContext';
import { useModules } from '@/hooks/useModules';
import { prefetchPage, routeToPage } from '@/lib/prefetch';
import { availableServices, HOME_TILES, type Service } from '@/lib/services';

const CATALOGUE: Pick<Service, 'id' | 'ru' | 'kz' | 'to' | 'art'> = { id: 'all', ru: 'Все сервисы', kz: 'Барлығы', to: '/services', art: { picture: '/home/icons/all.webp' } };

/** The main services, 3 × 2 on a phone; a switched-off section leaves no hole. */
export default function ServiceGrid() {
  const kz = useLanguage().lang === 'kz';
  const { isEnabled, loading } = useModules();
  // Until the server says which sections are open the tiles keep their places but lead nowhere yet.
  const open = new Map(availableServices(loading ? () => true : isEnabled).map((s) => [s.id, s]));
  const tiles = [...HOME_TILES.flatMap((id) => open.get(id) ?? []), CATALOGUE];
  const prefetch = (to: string) => { const page = routeToPage(to); if (page) prefetchPage(page); };
  return (
    <nav className="hm-grid" aria-label={kz ? 'Қызметтер' : 'Сервисы'}>
      {tiles.map((s) => (loading && s !== CATALOGUE ? (
        <span key={s.id} className="hm-tile"><ServiceIcon art={s.art} /><span>{kz ? s.kz : s.ru}</span></span>
      ) : (
        <Link key={s.id} to={s.to} className="hm-tile" onPointerDown={() => prefetch(s.to)} onFocus={() => prefetch(s.to)}>
          <ServiceIcon art={s.art} /><span>{kz ? s.kz : s.ru}</span>
        </Link>
      )))}
    </nav>
  );
}
