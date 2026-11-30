/**
 * «Карта Сортировки» — the district in a map app: search and quick filters over the map, sections as tiles,
 * results with stars, «open now» and distance, and a card with call, route, share and reviews.
 * Places are the published directory entries that have a point. On a phone the list is a sheet over the
 * map (peek / half / full); on a wide screen it is a panel on the left.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapContainer, Marker, Polyline, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { ChevronLeft, Clock, LocateFixed, Navigation2, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import PlaceCard, { type RouteState } from '@/components/districtMap/PlaceCard';
import RubricGrid from '@/components/districtMap/RubricGrid';
import StarsLine from '@/components/districtMap/StarsLine';
import { DISTRICT_CENTER, DISTRICT_ZOOM, PLACE_ZOOM, TILE_ATTRIBUTION, TILE_URL, placeIcon, youAreHereIcon } from '@/components/districtMap/markers';
import { client, withRetry, sortDirectoryEntries } from '@/lib/api';
import { track } from '@/lib/analytics';
import { useLanguage } from '@/contexts/LanguageContext';
import { hasPoint, readyForDirectory, type DirectoryEntry } from '@/lib/directoryContent';
import { GROUPS, OTHER_GROUP, groupOf, smartMatch } from '@/lib/directorySituations';
import { openStatus } from '@/lib/openingHours';
import { reviewsApi, type Stars } from '@/lib/directoryReviews';
import { distanceText, metersBetween, type Point } from '@/lib/geo';
import { route as buildRoute, type Mode } from '@/lib/routing';
import '@/styles/dir.css';
import '@/styles/district-map.css';

const PAGE_SIZE = 200;
const SEARCH_TRACK_DELAY_MS = 1500;
type Place = DirectoryEntry & { latitude: number; longitude: number };
type Sheet = 'peek' | 'half' | 'full';
const ALL_GROUPS = [...GROUPS, OTHER_GROUP];
const SHEETS: Sheet[] = ['peek', 'half', 'full'];

/** Shows the whole route: from the resident to the place. */
function FitRoute({ line }: { line: Point[] | null }) {
  const map = useMap();
  useEffect(() => {
    if (!line || line.length < 2) return;
    const phone = window.innerWidth < 960;   // on a phone the search sits on top and the sheet covers the lower half
    map.fitBounds(line, { paddingTopLeft: [30, phone ? 130 : 40], paddingBottomRight: [30, phone ? map.getSize().y * 0.55 : 40], maxZoom: 17 });
  }, [map, line]);
  return null;
}

function FlyTo({ target }: { target: Point | null }) {
  const map = useMap();
  useEffect(() => { if (target) map.flyTo(target, Math.max(map.getZoom(), PLACE_ZOOM), { duration: 0.6 }); }, [map, target]);
  return null;
}

/** Only the map-data credit stays in the corner. */
function MapDataCredit() {
  const map = useMap();
  useEffect(() => { map.attributionControl?.setPrefix(false); }, [map]);
  return null;
}

/** The map fills what the header and the phone's tab bar leave. */
function useFillHeight(ref: React.RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      const main = el.closest('main');
      const below = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      el.style.height = `${Math.max(480, window.innerHeight - el.getBoundingClientRect().top - window.scrollY - below)}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [ref]);
}

export default function DistrictMap() {
  const { lang } = useLanguage();
  const kz = lang === 'kz';
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const group = params.get('g') || '';
  const openNow = params.get('open') === '1';
  const nearby = params.get('near') === '1';
  const selectedId = Number(params.get('id')) || 0;
  const [places, setPlaces] = useState<Place[]>([]);
  const [stars, setStars] = useState<Record<string, Stars>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [me, setMe] = useState<Point | null>(null);
  const [flyTarget, setFlyTarget] = useState<Point | null>(null);
  const [sheet, setSheet] = useState<Sheet>('half');
  const [trip, setTrip] = useState<(RouteState & { placeId: number }) | null>(null);
  const tripAbort = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const shell = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; sheet: Sheet } | null>(null);
  useFillHeight(shell);

  async function load() {
    const version = ++generation.current; setLoading(true); setError(false);
    try {
      const all: DirectoryEntry[] = [];
      for (let skip = 0; ; skip += PAGE_SIZE) {
        const res = await withRetry(() => client.entities.directory_entries.query({ sort: 'id', skip, limit: PAGE_SIZE }));
        const page: DirectoryEntry[] = res.data?.items || []; all.push(...page);
        if (page.length < PAGE_SIZE || all.length >= (res.data?.total ?? Infinity)) break;
      }
      if (version === generation.current) setPlaces(sortDirectoryEntries(all.filter(readyForDirectory)).filter((entry): entry is Place => hasPoint(entry)));
    } catch { if (version === generation.current) setError(true); } finally { if (version === generation.current) setLoading(false); }
  }
  useEffect(() => {
    void load();
    reviewsApi.summary().then((r) => setStars(r.items || {})).catch(() => { /* the map works without stars */ });
    return () => { generation.current++; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) { if (value) next.set(key, value); else next.delete(key); }
    setParams(next, { replace: true });
  };
  const groupLabel = (id: string) => { const found = ALL_GROUPS.find((item) => item.id === id) || OTHER_GROUP; return kz ? found.kz : found.ru; };
  const distance = (place: Place) => (me ? metersBetween(me, [place.latitude, place.longitude]) : null);
  const shown = useMemo(() => {
    const found = places.filter((place) => (!group || groupOf(place.category) === group)
      && (!openNow || openStatus(place.opening_hours)?.open === true)
      && smartMatch([place.entry_name, place.category, place.address, place.description, place.phone].join(' '), query));
    return nearby && me ? [...found].sort((a, b) => metersBetween(me, [a.latitude, a.longitude]) - metersBetween(me, [b.latitude, b.longitude])) : found;
  }, [places, group, query, openNow, nearby, me]);
  const rubrics = useMemo(() => ALL_GROUPS
    .map((item) => ({ id: item.id, label: kz ? item.kz : item.ru, count: places.filter((place) => groupOf(place.category) === item.id).length }))
    .filter((item) => item.count), [places, kz]);
  const selected = places.find((place) => place.id === selectedId) || null;
  const browsing = !query && !group && !openNow && !nearby;

  useEffect(() => {
    if (trip && trip.placeId !== selectedId) { tripAbort.current?.abort(); setTrip(null); }
    if (selected) { setFlyTarget([selected.latitude, selected.longitude]); setSheet((s) => (s === 'peek' ? 'half' : s)); }
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const text = query.trim();
    if (text.length < 3 || !places.length) return;
    const timer = window.setTimeout(() => track('search', { area: 'карта', q: text.slice(0, 60), results: shown.length }), SEARCH_TRACK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query, places.length]); // eslint-disable-line react-hooks/exhaustive-deps

  function locateMe(then?: () => void, withPoint?: (point: Point) => void) {
    if (!navigator.geolocation) return void toast.error(say('Телефон не дал определить место', 'Телефон орныңызды анықтауға рұқсат бермеді'));
    navigator.geolocation.getCurrentPosition(
      (position) => { const point: Point = [position.coords.latitude, position.coords.longitude]; setMe(point); if (!withPoint) setFlyTarget(point); then?.(); withPoint?.(point); },
      () => toast.error(say('Разрешите доступ к геолокации, чтобы увидеть себя на карте', 'Картадан өзіңізді көру үшін геолокацияға рұқсат беріңіз')),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }
  /** «Маршрут»: from where the resident stands, on foot and by car at once; the faster sensible one is shown. */
  function startRoute(place: Place) {
    if (trip?.placeId === place.id) { tripAbort.current?.abort(); return setTrip(null); }
    const go = (from: Point) => {
      tripAbort.current?.abort();
      const abort = new AbortController(); tripAbort.current = abort;
      setTrip({ placeId: place.id, mode: 'foot', loading: true, error: false });
      const to: Point = [place.latitude, place.longitude];
      Promise.allSettled([buildRoute('foot', from, to, abort.signal), buildRoute('car', from, to, abort.signal)]).then(([foot, car]) => {
        if (abort.signal.aborted) return;
        const f = foot.status === 'fulfilled' ? foot.value : undefined;
        const c = car.status === 'fulfilled' ? car.value : undefined;
        setTrip({ placeId: place.id, foot: f, car: c, mode: f && f.meters <= 2500 ? 'foot' : c ? 'car' : 'foot', loading: false, error: !f && !c });
      });
    };
    if (me) go(me); else locateMe(undefined, go);
  }
  const tripLine = trip && !trip.loading && trip.placeId === selectedId ? trip[trip.mode]?.line ?? null : null;

  const toggleNearby = () => {
    if (nearby) return set({ near: '' });
    if (me) set({ near: '1' }); else locateMe(() => set({ near: '1' }));
  };

  // the sheet follows a finger: up opens it more, down tucks it away; a tap on the handle steps through
  const onHandleDown = (e: React.PointerEvent) => { drag.current = { y: e.clientY, sheet }; (e.target as Element).setPointerCapture?.(e.pointerId); };
  const onHandleUp = (e: React.PointerEvent) => {
    const start = drag.current; drag.current = null;
    if (!start) return;
    const moved = e.clientY - start.y;
    const at = SHEETS.indexOf(start.sheet);
    if (Math.abs(moved) < 8) setSheet(SHEETS[(at + 1) % SHEETS.length]);
    else setSheet(SHEETS[Math.max(0, Math.min(2, at + (moved < 0 ? 1 : -1) * (Math.abs(moved) > 220 ? 2 : 1)))]);
  };

  const list = loading ? <p className="dir-state">{say('Загружаем карту…', 'Карта жүктелуде…')}</p>
    : error ? (
      <div className="dir-state" role="alert">
        <b>{say('Не удалось загрузить организации', 'Ұйымдар жүктелмеді')}</b>
        <button type="button" onClick={() => void load()}>{say('Повторить', 'Қайталау')}</button>
      </div>
    ) : !shown.length ? (
      <div className="dir-state">
        <b>{places.length ? say('Ничего не найдено', 'Ештеңе табылмады') : say('Организации скоро появятся на карте', 'Ұйымдар жақында картада пайда болады')}</b>
        {!browsing && <button type="button" onClick={() => setParams({}, { replace: true })}>{say('Показать все', 'Барлығын көрсету')}</button>}
        <Link to="/map/add" className="dmap-add-link"><Plus size={16} aria-hidden="true" />{say('Добавить организацию', 'Ұйым қосу')}</Link>
      </div>
    ) : (
      <>
        <p className="dmap-count">{browsing ? say('Все места', 'Барлық орындар') : say('Нашлось', 'Табылды')}: {shown.length}{nearby && me ? say(' · ближе — выше', ' · жақыны — жоғарыда') : ''}</p>
        <ul className="dmap-results">
          {shown.map((place) => {
            const status = openStatus(place.opening_hours);
            const meters = distance(place);
            return (
              <li key={place.id}>
                <button type="button" data-testid="dmap-row" aria-pressed={place.id === selectedId} onClick={() => set({ id: String(place.id) })}>
                  <span className="dmap-row-top"><b>{place.entry_name}</b>{meters != null && <em>{distanceText(meters, kz)}</em>}</span>
                  <StarsLine stars={stars[String(place.id)]} kz={kz} />
                  <span>{[groupLabel(groupOf(place.category)), place.address].filter(Boolean).join(' · ')}</span>
                  {status && <i className={status.open ? 'dmap-status--open' : ''}>{status.open ? (status.allDay ? say('Круглосуточно', 'Тәулік бойы') : say(`Открыто до ${status.closesAt}`, `${status.closesAt} дейін ашық`)) : say('Закрыто', 'Жабық')}</i>}
                </button>
              </li>
            );
          })}
        </ul>
      </>
    );

  return (
    <Layout hideFooter>
      <div className={`dir dmap dmap--${sheet}${selected ? ' dmap--card' : ''}`} ref={shell}>
        <div className="dmap-search-bar">
          <div className="dmap-search-row">
            <Link to="/directory" className="dmap-icon" aria-label={say('Справочник', 'Анықтамалық')}><ChevronLeft size={20} /></Link>
            <label className="dmap-search">
              <Search size={18} aria-hidden="true" />
              <input value={query} onChange={(event) => set({ q: event.target.value, id: '' })} onFocus={() => setSheet('full')}
                aria-label={say('Поиск по карте', 'Картадан іздеу')} placeholder={say('Аптека, банкомат, кафе…', 'Дәріхана, банкомат, кафе…')} />
              {query && <button type="button" onClick={() => set({ q: '' })} aria-label={say('Очистить поиск', 'Іздеуді тазалау')}><X size={16} /></button>}
            </label>
            <Link to="/map/add" className="dmap-icon dmap-icon--accent" aria-label={say('Добавить организацию', 'Ұйым қосу')}><Plus size={20} /></Link>
          </div>
          <div className="dmap-chips" role="group" aria-label={say('Фильтры и разделы', 'Сүзгілер мен бөлімдер')}>
            <button type="button" aria-pressed={openNow} onClick={() => set({ open: openNow ? '' : '1' })}><Clock size={14} aria-hidden="true" />{say('Открыто сейчас', 'Қазір ашық')}</button>
            <button type="button" aria-pressed={nearby} onClick={toggleNearby}><Navigation2 size={14} aria-hidden="true" />{say('Рядом', 'Жақын')}</button>
            {rubrics.length > 1 && <>
              <button type="button" aria-pressed={!group} onClick={() => set({ g: '' })}>{say('Все', 'Барлығы')}</button>
              {rubrics.map((item) => <button key={item.id} type="button" aria-pressed={group === item.id} onClick={() => set({ g: group === item.id ? '' : item.id, id: '' })}>{item.label}</button>)}
            </>}
          </div>
        </div>

        <div className="dmap-map">
          <MapContainer center={DISTRICT_CENTER} zoom={DISTRICT_ZOOM} scrollWheelZoom zoomControl={false} style={{ height: '100%', width: '100%' }}>
            <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} />
            <MapDataCredit />
            <FlyTo target={flyTarget} />
            <FitRoute line={tripLine} />
            {tripLine && <Polyline positions={tripLine} pathOptions={{ color: trip?.mode === 'car' ? '#3864ed' : '#0f9d58', weight: 6, opacity: 0.85, dashArray: trip?.mode === 'foot' ? '2 10' : undefined, lineCap: 'round' }} />}
            {shown.map((place) => (
              <Marker key={place.id} position={[place.latitude, place.longitude]} icon={placeIcon(groupOf(place.category), place.id === selectedId)} zIndexOffset={place.id === selectedId ? 1000 : 0}
                title={place.entry_name} alt={place.entry_name} eventHandlers={{ click: () => set({ id: String(place.id) }) }} />
            ))}
            {me && <Marker position={me} icon={youAreHereIcon} interactive={false} />}
          </MapContainer>
          <button type="button" className="dmap-locate" onClick={() => locateMe()} aria-label={say('Где я', 'Мен қайдамын')}><LocateFixed size={20} /></button>
        </div>

        <aside className="dmap-sheet" aria-label={say('Организации', 'Ұйымдар')}>
          <div className="dmap-handle" role="button" tabIndex={0} aria-label={say('Развернуть или свернуть список', 'Тізімді ашу немесе жабу')}
            onPointerDown={onHandleDown} onPointerUp={onHandleUp}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSheet(SHEETS[(SHEETS.indexOf(sheet) + 1) % 3]); }}><i /></div>
          <div className="dmap-sheet-body" aria-live="polite">
            {selected ? (
              <PlaceCard place={selected} groupLabel={groupLabel(groupOf(selected.category))} kz={kz} onClose={() => { setTrip(null); set({ id: '' }); }}
                stars={stars[String(selected.id)]} meters={distance(selected)}
                route={trip?.placeId === selected.id ? trip : null} onRoute={() => startRoute(selected)}
                onMode={(mode: Mode) => setTrip((t) => (t ? { ...t, mode } : t))} />
            ) : (
              <>
                <h1>{say('Карта Сортировки', 'Сортировка картасы')}</h1>
                {browsing && rubrics.length > 1 && <RubricGrid rubrics={rubrics} kz={kz} onPick={(id) => { set({ g: id }); setSheet('half'); }} />}
                {list}
              </>
            )}
          </div>
        </aside>
      </div>
    </Layout>
  );
}
