import { Briefcase, Home, MapPin, Navigation, X } from 'lucide-react';
import type { Point } from '@/lib/geo';
import { distanceText } from '@/lib/geo';

export interface Spot { label: string; sub?: string; point: Point }
interface Near { id: number; entry_name: string; meters: number; group: string }
interface Props {
  spot: Spot; kz: boolean; nearby: Near[]; isHome: boolean; isWork: boolean;
  onClose: () => void; onRoute: () => void; onOpen: (id: number) => void; onHome: () => void; onWork: () => void;
}

/** «Что здесь»: a tapped point or a found address — what it is, what is next to it, and a route there. */
export default function SpotCard({ spot, kz, nearby, isHome, isWork, onClose, onRoute, onOpen, onHome, onWork }: Props) {
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  return (
    <article className="dmap-card dmap-spot" data-testid="dmap-spot" aria-label={spot.label}>
      <div className="dmap-card-bar"><span /><button type="button" className="dmap-icon" onClick={onClose} aria-label={say('Закрыть', 'Жабу')}><X size={18} /></button></div>
      <h2><MapPin size={20} aria-hidden="true" /> {spot.label}</h2>
      {spot.sub && <p className="dmap-card-sub">{spot.sub}</p>}
      <div className="dmap-actions">
        <button type="button" className="dmap-primary" onClick={onRoute}><Navigation size={18} aria-hidden="true" />{say('Маршрут сюда', 'Осында бағыт')}</button>
        <button type="button" aria-pressed={isHome} onClick={onHome}><Home size={18} aria-hidden="true" />{isHome ? say('Это дом', 'Бұл үй') : say('Мой дом', 'Менің үйім')}</button>
        <button type="button" aria-pressed={isWork} onClick={onWork}><Briefcase size={18} aria-hidden="true" />{isWork ? say('Это работа', 'Бұл жұмыс') : say('Работа', 'Жұмыс')}</button>
      </div>
      <section className="dmap-nearby" aria-label={say('Рядом', 'Жақын')}>
        <h3>{say('Рядом', 'Жақын')}</h3>
        {nearby.length ? (
          <ul className="dmap-results">
            {nearby.map((n) => (
              <li key={n.id}><button type="button" onClick={() => onOpen(n.id)}>
                <span className="dmap-row-top"><b>{n.entry_name}</b><em>{distanceText(n.meters, kz)}</em></span><span>{n.group}</span>
              </button></li>
            ))}
          </ul>
        ) : <p className="dmap-muted">{say('Организаций рядом на карте пока нет.', 'Жақын маңда картада ұйымдар әзірге жоқ.')}</p>}
      </section>
    </article>
  );
}
