import { useEffect, useRef, useState } from 'react';
import { ArrowUpDown, Car, Footprints, LocateFixed, MapPin, MousePointerClick, Navigation, X } from 'lucide-react';
import { findAddress, type Spot } from '@/lib/geocode';
import { distanceText, routeLink, type Point } from '@/lib/geo';
import { ROUTING_CREDIT, durationText, type Leg, type Mode } from '@/lib/routing';
import { smartMatch } from '@/lib/directorySituations';

export interface End { label: string; point: Point; mine?: boolean }
export interface Trip { foot?: Leg; car?: Leg; loading: boolean; error: boolean }
interface PlaceLike { id: number; entry_name: string; address?: string; latitude: number; longitude: number }
type Which = 'from' | 'to';

interface FieldProps {
  which: Which; end: End | null; kz: boolean; places: PlaceLike[]; near: Point | null; saved: End[];
  onSet: (end: End | null) => void; onMine: () => void; onPickOnMap: () => void; picking: boolean;
  focus: boolean;   // the field to type into next: «Откуда» first, then «Куда»
}

const SEARCH_DELAY_MS = 350;

/** «Откуда» or «Куда»: my place, a point on the map, a place of the directory or any address of Karaganda. */
function EndField({ which, end, kz, places, near, saved, onSet, onMine, onPickOnMap, picking, focus }: FieldProps) {
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(!end);
  const [found, setFound] = useState<Spot[]>([]);
  const [searching, setSearching] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setEditing(!end); if (end) setText(''); }, [end]);
  useEffect(() => { if (focus && !end) input.current?.focus({ preventScroll: true }); }, [focus, end]);
  useEffect(() => {
    const q = text.trim();
    if (q.length < 3) { setFound([]); return; }
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      findAddress(q, near || undefined, abort.signal).then(setFound).catch(() => setFound([])).finally(() => setSearching(false));
    }, SEARCH_DELAY_MS);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [text, near]);
  const ours = text.trim().length >= 2 ? places.filter((p) => smartMatch(`${p.entry_name} ${p.address || ''}`, text)).slice(0, 3) : [];
  const label = which === 'from' ? say('Откуда', 'Қайдан') : say('Куда', 'Қайда');
  const dot = <i className={`dmap-end-dot dmap-end-dot--${which}`} aria-hidden="true">{which === 'from' ? 'A' : 'B'}</i>;

  if (end && !editing) {
    return (
      <div className="dmap-end">
        {dot}
        <button type="button" className="dmap-end-value" onClick={() => { setEditing(true); window.setTimeout(() => input.current?.focus(), 0); }} aria-label={`${label}: ${end.label}. ${say('Изменить', 'Өзгерту')}`}>
          <small>{label}</small><span>{end.label}</span>
        </button>
        <button type="button" className="dmap-end-clear" onClick={() => onSet(null)} aria-label={say(`Очистить «${label}»`, `«${label}» тазалау`)}><X size={16} /></button>
      </div>
    );
  }
  return (
    <div className="dmap-end dmap-end--edit">
      {dot}
      <div className="dmap-end-box">
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} aria-label={label}
          placeholder={which === 'from' ? say('Откуда: адрес или место', 'Қайдан: мекенжай немесе орын') : say('Куда: адрес или место', 'Қайда: мекенжай немесе орын')} />
        <ul className="dmap-suggest" role="listbox" aria-label={say('Варианты', 'Нұсқалар')}>
          <li><button type="button" role="option" onClick={onMine}><LocateFixed size={16} aria-hidden="true" />{say('Моё местоположение', 'Менің орным')}</button></li>
          <li><button type="button" role="option" aria-pressed={picking} onClick={onPickOnMap}><MousePointerClick size={16} aria-hidden="true" />{picking ? say('Нажмите на карту…', 'Картаны басыңыз…') : say('Указать на карте', 'Картадан көрсету')}</button></li>
          {!text.trim() && saved.map((s) => (
            <li key={s.label}><button type="button" role="option" onClick={() => onSet(s)}><MapPin size={16} aria-hidden="true" />{s.label}</button></li>
          ))}
          {ours.map((p) => (
            <li key={`p${p.id}`}><button type="button" role="option" onClick={() => onSet({ label: p.entry_name, point: [p.latitude, p.longitude] })}>
              <MapPin size={16} aria-hidden="true" /><span>{p.entry_name}{p.address && <small>{p.address}</small>}</span></button></li>
          ))}
          {found.map((s) => (
            <li key={`${s.point}`}><button type="button" role="option" onClick={() => onSet({ label: s.label, point: s.point })}>
              <MapPin size={16} aria-hidden="true" /><span>{s.label}{s.sub && <small>{s.sub}</small>}</span></button></li>
          ))}
          {searching && <li className="dmap-muted">{say('Ищем адрес…', 'Мекенжай ізделуде…')}</li>}
          {!searching && text.trim().length >= 3 && !found.length && !ours.length && <li className="dmap-muted">{say('Адрес не найден — попробуйте «улица, дом» или укажите на карте', 'Мекенжай табылмады — «көше, үй» деп жазыңыз немесе картадан көрсетіңіз')}</li>}
        </ul>
      </div>
      {end && <button type="button" className="dmap-end-clear" onClick={() => setEditing(false)} aria-label={say('Отмена', 'Бас тарту')}><X size={16} /></button>}
    </div>
  );
}

interface Props {
  from: End | null; to: End | null; trip: Trip | null; mode: Mode; picking: Which | null; kz: boolean;
  places: PlaceLike[]; near: Point | null; saved: End[];
  onSet: (which: Which, end: End | null) => void; onMine: (which: Which) => void; onPick: (which: Which | null) => void;
  onSwap: () => void; onMode: (mode: Mode) => void; onClose: () => void;
  onGo: () => void;   // «Поехали»: the navigator takes over
}

/** «Маршрут» from any address to any address, on foot or by car, drawn on the district map. */
export default function RoutePlanner({ from, to, trip, mode, picking, kz, places, near, saved, onSet, onMine, onPick, onSwap, onMode, onClose, onGo }: Props) {
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const field = (which: Which) => (
    <EndField which={which} end={which === 'from' ? from : to} kz={kz} places={places} near={near} saved={saved} picking={picking === which}
      focus={which === 'from' ? !from : !!from && !to}
      onSet={(end) => onSet(which, end)} onMine={() => onMine(which)} onPickOnMap={() => onPick(picking === which ? null : which)} />
  );
  return (
    <section className="dmap-planner" data-testid="dmap-planner" aria-label={say('Маршрут', 'Бағыт')}>
      <header><h2>{say('Маршрут', 'Бағыт')}</h2><button type="button" className="dmap-icon" onClick={onClose} aria-label={say('Закрыть маршрут', 'Бағытты жабу')}><X size={18} /></button></header>
      <div className="dmap-ends">
        {field('from')}
        {field('to')}
        <button type="button" className="dmap-swap" onClick={onSwap} aria-label={say('Поменять местами', 'Орнын ауыстыру')}><ArrowUpDown size={18} /></button>
      </div>
      {from && to && (
        <div className="dmap-route" data-testid="dmap-route">
          {trip?.loading ? <p className="dmap-muted">{say('Строим маршрут…', 'Бағыт құрылуда…')}</p>
            : trip?.error ? <p className="dmap-error" role="alert">{say('Маршрут не построился. Попробуйте другие точки или откройте в 2ГИС.', 'Бағыт құрылмады. Басқа нүктелерді таңдаңыз немесе 2ГИС-те ашыңыз.')}</p>
              : trip && (
                <div className="dmap-route-modes">
                  {([['foot', Footprints, say('Пешком', 'Жаяу')], ['car', Car, say('На машине', 'Көлікпен')]] as const).map(([m, Icon, label]) => {
                    const leg = trip[m];
                    return (
                      <button key={m} type="button" aria-pressed={mode === m} disabled={!leg} onClick={() => onMode(m)}>
                        <Icon size={18} aria-hidden="true" /><b>{leg ? durationText(leg.seconds, kz) : '—'}</b><small>{label}{leg ? ` · ${distanceText(leg.meters, kz)}` : ''}</small>
                      </button>
                    );
                  })}
                </div>
              )}
          {trip && !trip.loading && trip[mode] && (
            <button type="button" className="dmap-go" onClick={onGo}><Navigation size={20} aria-hidden="true" />{say('Поехали', 'Жүрдік')}</button>
          )}
          <a className="dmap-route-out" href={routeLink(to.point, from.mine ? null : from.point)} target="_blank" rel="noopener noreferrer">{say('Открыть этот маршрут в 2ГИС', 'Бұл бағытты 2ГИС-те ашу')}</a>
          <small className="dmap-credit">{ROUTING_CREDIT}</small>
        </div>
      )}
      {(!from || !to) && <p className="dmap-muted">{say('Выберите, откуда и куда: адрес, место из справочника, своё местоположение или точку на карте.', 'Қайдан және қайда екенін таңдаңыз: мекенжай, анықтамалықтағы орын, өз орныңыз немесе картадағы нүкте.')}</p>}
    </section>
  );
}
