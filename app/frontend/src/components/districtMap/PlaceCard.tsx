import { Link } from 'react-router-dom';
import { Clock, Globe, MapPin, MessageCircle, Phone, X } from 'lucide-react';
import { httpsLink, phoneLink, whatsappLink, type DirectoryEntry } from '@/lib/directoryContent';
import { openStatus } from '@/lib/openingHours';

interface Props { place: DirectoryEntry; groupLabel: string; kz: boolean; onClose: () => void }

/** The organisation card that opens over the map: who it is, is it open, and one tap to call. */
export default function PlaceCard({ place, groupLabel, kz, onClose }: Props) {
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
  return (
    <article className="dmap-card" data-testid="dmap-card" aria-label={place.entry_name}>
      <button type="button" className="dmap-card-close" onClick={onClose} aria-label={say('Закрыть', 'Жабу')}><X size={18} /></button>
      {photo && <img className="dmap-card-photo" src={photo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
      <small>{groupLabel}</small>
      <h2>{place.entry_name}</h2>
      {statusText && <p className={`dmap-status${status?.open ? ' dmap-status--open' : ''}`}>{statusText}</p>}
      {place.address && <p className="dmap-line"><MapPin size={15} aria-hidden="true" />{place.address}</p>}
      {place.opening_hours && <p className="dmap-line"><Clock size={15} aria-hidden="true" />{place.opening_hours}</p>}
      {place.description && <p className="dmap-about">{place.description}</p>}
      <div className="dmap-actions">
        {phone && <a className="dmap-primary" href={phone}><Phone size={16} aria-hidden="true" />{say('Позвонить', 'Қоңырау шалу')}</a>}
        {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} aria-hidden="true" />WhatsApp</a>}
        {site && <a href={site} target="_blank" rel="noopener noreferrer"><Globe size={16} aria-hidden="true" />{say('Сайт', 'Сайт')}</a>}
      </div>
      <Link className="dmap-report" to="/report-problem">{say('Нашли ошибку? Сообщите нам', 'Қате таптыңыз ба? Бізге хабарлаңыз')}</Link>
    </article>
  );
}
