import { Link } from 'react-router-dom';
import { ArrowLeft, Clock, Globe, Heart, MapPin, MessageCircle, Navigation, Phone, Share2, X } from 'lucide-react';
import { toast } from 'sonner';
import { httpsLink, phoneLink, whatsappLink, type DirectoryEntry } from '@/lib/directoryContent';
import { openStatus } from '@/lib/openingHours';
import { distanceText } from '@/lib/geo';
import type { Stars } from '@/lib/directoryReviews';
import StarsLine from './StarsLine';
import ReviewsBlock from './ReviewsBlock';
import PhotoStrip from './PhotoStrip';
import OwnerBox from './OwnerBox';
import type { ClaimStatus } from '@/lib/directoryOwners';
import { FEATURE_LABELS, type Extras } from '@/lib/directoryExtras';
import { Tag } from 'lucide-react';

interface Props {
  place: DirectoryEntry & { latitude: number; longitude: number };
  groupLabel: string; kz: boolean; onClose: () => void;
  stars?: Stars | null; meters?: number | null;
  onRoute: () => void; saved: boolean; onSave: () => void; extras?: Extras;
  ownerStatus?: ClaimStatus; onOwnerStatus: (s: ClaimStatus) => void; onOwnerSaved: () => void;
}

/** The organisation card: who, is it open, how far — then call, route, WhatsApp, share; reviews below. */
export default function PlaceCard({ place, groupLabel, kz, onClose, stars, meters, onRoute, saved, onSave, extras, ownerStatus, onOwnerStatus, onOwnerSaved }: Props) {
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const phone = phoneLink(place.phone);
  const whatsapp = whatsappLink(place.whatsapp);
  const site = httpsLink(place.website);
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
      <h2>{place.entry_name}</h2>
      <p className="dmap-card-sub">{groupLabel}</p>
      <div className="dmap-card-facts">
        <StarsLine stars={stars} kz={kz} />
        {statusText && <span className={`dmap-status${status?.open ? ' dmap-status--open' : ''}`}>{statusText}</span>}
        {meters != null && <span className="dmap-dist">{distanceText(meters, kz)}</span>}
      </div>

      {extras?.promo && <p className="dmap-promo"><Tag size={16} aria-hidden="true" /><span><b>{say('Акция', 'Акция')}:</b> {extras.promo.title}{extras.promo.until && <small> · {say('до', 'дейін')} {new Date(`${extras.promo.until}T00:00:00`).toLocaleDateString(kz ? 'kk-KZ' : 'ru-RU', { day: 'numeric', month: 'long' })}</small>}</span></p>}
      {!!extras?.features.length && <ul className="dmap-features">{extras.features.map((f) => <li key={f}>{kz ? FEATURE_LABELS[f].kz : FEATURE_LABELS[f].ru}</li>)}</ul>}
      <div className="dmap-actions">
        {phone && <a className="dmap-primary" href={phone}><Phone size={18} aria-hidden="true" />{say('Позвонить', 'Қоңырау шалу')}</a>}
        <button type="button" onClick={onRoute}><Navigation size={18} aria-hidden="true" />{say('Маршрут', 'Бағыт')}</button>
        {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} aria-hidden="true" />WhatsApp</a>}
        <button type="button" aria-pressed={saved} onClick={onSave}><Heart size={18} aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />{saved ? say('Сохранено', 'Сақталды') : say('Сохранить', 'Сақтау')}</button>
        <button type="button" onClick={() => void share()}><Share2 size={18} aria-hidden="true" />{say('Поделиться', 'Бөлісу')}</button>
      </div>

      <PhotoStrip placeId={place.id} mainPhoto={place.photo_url} kz={kz} />
      <div className="dmap-info">
        {place.address && <p className="dmap-line"><MapPin size={16} aria-hidden="true" />{place.address}</p>}
        {place.opening_hours && <p className="dmap-line"><Clock size={16} aria-hidden="true" />{place.opening_hours}</p>}
        {place.phone && <p className="dmap-line"><Phone size={16} aria-hidden="true" />{phone ? <a href={phone}>{place.phone}</a> : place.phone}</p>}
        {site && <p className="dmap-line"><Globe size={16} aria-hidden="true" /><a href={site} target="_blank" rel="noopener noreferrer">{new URL(site).hostname}</a></p>}
        {place.description && <p className="dmap-about">{place.description}</p>}
      </div>

      <ReviewsBlock placeId={place.id} kz={kz} canReply={ownerStatus === 'approved'} />
      <OwnerBox key={place.id} place={place} status={ownerStatus} extras={extras} kz={kz} onStatus={onOwnerStatus} onSaved={onOwnerSaved} />
      <Link className="dmap-report" to="/report-problem">{say('Нашли ошибку? Сообщите нам', 'Қате таптыңыз ба? Бізге хабарлаңыз')}</Link>
    </article>
  );
}
