import { Link } from 'react-router-dom';
import { ArrowLeft, Car, Clock, Footprints, Globe, MapPin, MessageCircle, Navigation, Phone, Share2, X } from 'lucide-react';
import { toast } from 'sonner';
import { httpsLink, phoneLink, whatsappLink, type DirectoryEntry } from '@/lib/directoryContent';
import { openStatus } from '@/lib/openingHours';
import { distanceText, routeLink } from '@/lib/geo';
import { ROUTING_CREDIT, durationText, type Leg, type Mode } from '@/lib/routing';
import type { Stars } from '@/lib/directoryReviews';
import StarsLine from './StarsLine';
import ReviewsBlock from './ReviewsBlock';

interface Props {
  place: DirectoryEntry & { latitude: number; longitude: number };
  groupLabel: string; kz: boolean; onClose: () => void;
  stars?: Stars | null; meters?: number | null;
  route?: RouteState | null; onRoute: () => void; onMode: (mode: Mode) => void;
}
export interface RouteState { mode: Mode; foot?: Leg; car?: Leg; loading: boolean; error: boolean }

/** The organisation card: who, is it open, how far — then call, route, WhatsApp, share; reviews below. */
export default function PlaceCard({ place, groupLabel, kz, onClose, stars, meters, route, onRoute, onMode }: Props) {
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const phone = phoneLink(place.phone);
  const whatsapp = whatsappLink(place.whatsapp);
  const site = httpsLink(place.website);
  const photo = httpsLink(place.photo_url);
  const status = openStatus(place.opening_hours);
  const statusText = !status ? ''
    : !status.open ? say('Закрыто', 'Жабық')
      : status.allDay ? say('Открыто круглосуточно', 'Тәулік бойы ашық')
        : say(`Открыто до ${status.closesAt}`, `${status.closesAt} дейін ашық`);

  async function share() {
    const url = `${window.location.origin}/map?id=${place.id}`;
    try {
      if (navigator.share) await navigator.share({ title: place.entry_name, text: `${place.entry_name} — ${say('на карте Сортировки', 'Сортировка картасында')}`, url });
      else { await navigator.clipboard.writeText(url); toast.success(say('Ссылка скопирована', 'Сілтеме көшірілді')); }
    } catch { /* the resident closed the share sheet */ }
  }

  return (
    <article className="dmap-card" data-testid="dmap-card" aria-label={place.entry_name}>
      <div className="dmap-card-bar">
        <button type="button" className="dmap-icon" onClick={onClose} aria-label={say('К списку', 'Тізімге')}><ArrowLeft size={18} /></button>
        <button type="button" className="dmap-icon" onClick={onClose} aria-label={say('Закрыть', 'Жабу')}><X size={18} /></button>
      </div>
      {photo && <img className="dmap-card-photo" src={photo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
      <h2>{place.entry_name}</h2>
      <p className="dmap-card-sub">{groupLabel}</p>
      <div className="dmap-card-facts">
        <StarsLine stars={stars} kz={kz} />
        {statusText && <span className={`dmap-status${status?.open ? ' dmap-status--open' : ''}`}>{statusText}</span>}
        {meters != null && <span className="dmap-dist">{distanceText(meters, kz)}</span>}
      </div>

      <div className="dmap-actions">
        {phone && <a className="dmap-primary" href={phone}><Phone size={18} aria-hidden="true" />{say('Позвонить', 'Қоңырау шалу')}</a>}
        <button type="button" aria-pressed={!!route} onClick={onRoute}><Navigation size={18} aria-hidden="true" />{say('Маршрут', 'Бағыт')}</button>
        {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} aria-hidden="true" />WhatsApp</a>}
        <button type="button" onClick={() => void share()}><Share2 size={18} aria-hidden="true" />{say('Поделиться', 'Бөлісу')}</button>
      </div>

      {route && (
        <section className="dmap-route" aria-label={say('Маршрут', 'Бағыт')} data-testid="dmap-route">
          {route.loading ? <p className="dmap-muted">{say('Строим маршрут от вас…', 'Сізден бағыт құрылуда…')}</p>
            : route.error ? <p className="dmap-error" role="alert">{say('Маршрут не построился. Откройте в 2ГИС — там тоже покажет.', 'Бағыт құрылмады. 2ГИС-те ашыңыз.')}</p>
              : (
                <div className="dmap-route-modes">
                  {([['foot', Footprints, say('Пешком', 'Жаяу')], ['car', Car, say('На машине', 'Көлікпен')]] as const).map(([mode, Icon, label]) => {
                    const leg = route[mode];
                    return (
                      <button key={mode} type="button" aria-pressed={route.mode === mode} disabled={!leg} onClick={() => onMode(mode)}>
                        <Icon size={18} aria-hidden="true" /><b>{leg ? durationText(leg.seconds, kz) : '—'}</b><small>{label}{leg ? ` · ${distanceText(leg.meters, kz)}` : ''}</small>
                      </button>
                    );
                  })}
                </div>
              )}
          <a className="dmap-route-out" href={routeLink([place.latitude, place.longitude])} target="_blank" rel="noopener noreferrer">{say('Вести по маршруту в 2ГИС', '2ГИС-те бағыт бойынша жүру')}</a>
          <small className="dmap-credit">{ROUTING_CREDIT}</small>
        </section>
      )}

      <div className="dmap-info">
        {place.address && <p className="dmap-line"><MapPin size={16} aria-hidden="true" />{place.address}</p>}
        {place.opening_hours && <p className="dmap-line"><Clock size={16} aria-hidden="true" />{place.opening_hours}</p>}
        {place.phone && <p className="dmap-line"><Phone size={16} aria-hidden="true" />{phone ? <a href={phone}>{place.phone}</a> : place.phone}</p>}
        {site && <p className="dmap-line"><Globe size={16} aria-hidden="true" /><a href={site} target="_blank" rel="noopener noreferrer">{new URL(site).hostname}</a></p>}
        {place.description && <p className="dmap-about">{place.description}</p>}
      </div>

      <ReviewsBlock placeId={place.id} kz={kz} />
      <Link className="dmap-report" to="/report-problem">{say('Нашли ошибку? Сообщите нам', 'Қате таптыңыз ба? Бізге хабарлаңыз')}</Link>
    </article>
  );
}
