/** A contact of the directory: what it is, when it works, and a call in one tap. */
import { Clock3, MapPin, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSay } from '@/hooks/useSay';
import { track } from '@/lib/analytics';
import type { Place } from '@/lib/local';

const readable = (phone: string) => phone
  .replace(/^\+77212(\d{2})(\d{2})(\d{2})$/, '+7 (7212) $1-$2-$3')
  .replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 ($1) $2-$3-$4');

export default function PlaceRow({ place }: { place: Place }) {
  const say = useSay();
  return (
    <article className="lc-place" data-testid="local-place">
      <h3>{place.name}</h3>
      {place.address && <p><MapPin aria-hidden="true" />{place.address}{place.on_map && <Link to={`/map?id=${place.id}`}>{say('На карте', 'Картада')}</Link>}</p>}
      {place.hours && <p className={place.always_open ? 'is-open' : ''}><Clock3 aria-hidden="true" />{place.hours}</p>}
      {place.phone_link && <a className="lc-call" href={`tel:${place.phone_link}`} onClick={() => track('local_call', { place: place.id })}><Phone aria-hidden="true" />{readable(place.phone)}</a>}
    </article>
  );
}
