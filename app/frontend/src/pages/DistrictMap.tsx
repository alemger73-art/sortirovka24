/**
 * «Карта Сортировки» — the district in a map app: search and quick filters over the map, sections as tiles,
 * results with stars, «open now» and distance, and a card with call, route, share and reviews.
 * Places are the published directory entries that have a point. On a phone the list is a sheet over the
 * map (peek / half / full); on a wide screen it is a panel on the left.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Briefcase, ChevronLeft, Clock, Heart, Home, LocateFixed, MapPin, Minus, Navigation, Navigation2, Plus, Search, Star, Tag, X } from 'lucide-react';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import PlaceCard from '@/components/districtMap/PlaceCard';
import RoutePlanner, { type End, type Trip } from '@/components/districtMap/RoutePlanner';
import Navigator from '@/components/districtMap/Navigator';
import SpotCard, { type Spot } from '@/components/districtMap/SpotCard';
import RubricGrid from '@/components/districtMap/RubricGrid';
import StarsLine from '@/components/districtMap/StarsLine';
import { DISTRICT_CENTER, DISTRICT_ZOOM, GLYPH_ZOOM, PLACE_ZOOM, TILE_ATTRIBUTION, TILE_URL, placeIcon, youAreHereIcon } from '@/components/districtMap/markers';
import { client, withRetry, sortDirectoryEntries } from '@/lib/api';
import { track } from '@/lib/analytics';
import { useLanguage } from '@/contexts/LanguageContext';
import { hasPoint, readyForDirectory, type DirectoryEntry } from '@/lib/directoryContent';
import { GROUPS, OTHER_GROUP, groupOf, smartMatch } from '@/lib/directorySituations';
import { openStatus } from '@/lib/openingHours';
import { reviewsApi, type Stars } from '@/lib/directoryReviews';
import { distanceText, metersBetween, type Point } from '@/lib/geo';
import { route as buildRoute, type Mode } from '@/lib/routing';
import { findAddress, nameOfPoint, type Spot as Address } from '@/lib/geocode';
import { readFavorites, togglePlace, writeFavorites, type Favorites } from '@/lib/mapFavorites';
import { extrasApi, type ExtrasMap } from '@/lib/directoryExtras';
import { ownersApi, type ClaimStatus } from '@/lib/directoryOwners';
import { getAccountToken } from '@/lib/accountApi';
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

/** First look at the map: all the places at once, above the sheet — not a fixed corner where half of them hide. */
function FitPlaces({ points, skip }: { points: Point[]; skip: boolean }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || skip || points.length < 2) return;
    done.current = true;
    const phone = window.innerWidth < 960;
    map.fitBounds(points, { paddingTopLeft: [24, phone ? 130 : 40], paddingBottomRight: [24, phone ? map.getSize().y * 0.5 : 40], maxZoom: 16, animate: false });
    map.fire('zoomend');   // a jump without animation may not announce itself; the pins must learn the new zoom
  }, [map, points, skip]);
  return null;
}

/** «+» and «−» like on 2ГИС: not everybody pinches, and on a computer the mouse wheel is not obvious. */
function ZoomButtons({ kz }: { kz: boolean }) {
  const map = useMap();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (box.current) { L.DomEvent.disableClickPropagation(box.current); L.DomEvent.disableScrollPropagation(box.current); } }, []);
  return (
    <div className="dmap-zoom" ref={box}>
      <button type="button" onClick={() => map.zoomIn()} aria-label={kz ? 'Жақындату' : 'Приблизить'}><Plus size={20} /></button>
      <button type="button" onClick={() => map.zoomOut()} aria-label={kz ? 'Алыстату' : 'Отдалить'}><Minus size={20} /></button>
    </div>
  );
}

/** Tells the page the zoom, so pins can be dots from afar and glyphs up close.
 * One listener for the map's whole life: re-attached on every render it would miss the first fit, which lands between renders. */
function WatchZoom({ onZoom }: { onZoom: (zoom: number) => void }) {
  const map = useMap();
  const latest = useRef(onZoom);
  latest.current = onZoom;
  useEffect(() => {
    const tell = () => { map.getContainer().dataset.zoom = String(map.getZoom()); latest.current(map.getZoom()); };   // data-zoom: also read by the tests
    map.on('zoomend moveend', tell);
    tell();
    return () => { map.off('zoomend moveend', tell); };
  }, [map]);
  return null;
}

/** A tap on the map: sets «Откуда»/«Куда» while choosing a route, otherwise asks «что здесь?». */
function TapOnMap({ onPick }: { onPick: (point: Point) => void }) {
  useMapEvents({ click: (e) => onPick([e.latlng.lat, e.latlng.lng]) });
  return null;
}

const endIcon = (letter: 'A' | 'B') => L.divIcon({ className: '', html: `<span class="dmap-end-pin dmap-end-pin--${letter}"><b>${letter}</b></span>`, iconSize: [30, 30], iconAnchor: [15, 36] });   // the tip of the pin sits on the point
const END_ICONS = { from: endIcon('A'), to: endIcon('B') };
const spotIcon = L.divIcon({ className: '', html: '<span class="dmap-end-pin dmap-end-pin--spot"><b></b></span>', iconSize: [30, 30], iconAnchor: [15, 36] });
const ADDRESS_DELAY_MS = 400;
/** The first look shows Сортировка itself; city offices (акимат района, ЦОН in the centre) stay on the map, a pan away. */
const DISTRICT_RADIUS_M = 3500;
const NEARBY_METERS = 200;

/** The map box changes size (the side panel, the sheet, a rotated phone); Leaflet must hear it, or it draws only a strip. */
function KeepSize() {
  const map = useMap();
  useEffect(() => {
    const box = map.getContainer();
    const watcher = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    watcher.observe(box);
    return () => watcher.disconnect();
  }, [map]);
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
  const filters = new Set((params.get('f') || '').split(',').filter(Boolean));
  const [places, setPlaces] = useState<Place[]>([]);
  const [stars, setStars] = useState<Record<string, Stars>>({});
  const [extras, setExtras] = useState<ExtrasMap>({});
  const [owned, setOwned] = useState<Record<string, ClaimStatus>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [me, setMe] = useState<Point | null>(null);
  const [flyTarget, setFlyTarget] = useState<Point | null>(null);
  const [zoom, setZoom] = useState(DISTRICT_ZOOM);
  const [sheet, setSheet] = useState<Sheet>('half');
  const [planning, setPlanning] = useState(false);
  const [ends, setEnds] = useState<{ from: End | null; to: End | null }>({ from: null, to: null });
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [driving, setDriving] = useState<{ to: End; mode: Mode } | null>(null);   // the navigator is on
  const [mode, setMode] = useState<Mode>('foot');
  const [trip, setTrip] = useState<Trip | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [favorites, setFavorites] = useState<Favorites>(() => readFavorites());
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
    extrasApi.all().then((r) => setExtras(r.items || {})).catch(() => { /* and without features */ });
    if (getAccountToken()) ownersApi.mine().then((r) => setOwned(r.items || {})).catch(() => { /* not an owner */ });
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
      && [...filters].every((f) => passes(place, f))
      && smartMatch([place.entry_name, place.category, place.address, place.description, place.phone].join(' '), query));
    return nearby && me ? [...found].sort((a, b) => metersBetween(me, [a.latitude, a.longitude]) - metersBetween(me, [b.latitude, b.longitude])) : found;
  }, [places, group, query, openNow, nearby, me, params.get('f'), stars, extras]); // eslint-disable-line react-hooks/exhaustive-deps
  function passes(place: Place, filter: string): boolean {
    const more = extras[String(place.id)];
    if (filter === 'rating4') return (stars[String(place.id)]?.rating ?? 0) >= 4;
    if (filter === 'allday') return openStatus(place.opening_hours)?.allDay === true;
    if (filter === 'promo') return !!more?.promo;
    return !!more?.features.includes(filter as never);
  }
  const toggleFilter = (f: string) => { const next = new Set(filters); if (next.has(f)) next.delete(f); else next.add(f); set({ f: [...next].join(','), id: '' }); };
  const FILTERS: [string, string, string][] = [['promo', 'Акции', 'Акциялар'], ['rating4', 'Рейтинг 4+', 'Рейтинг 4+'], ['allday', 'Круглосуточно', 'Тәулік бойы'],
    ['delivery', 'Доставка', 'Жеткізу'], ['kaspi', 'Kaspi QR', 'Kaspi QR'], ['card', 'Оплата картой', 'Картамен']];
  // A filter shows only when some place on the map can pass it — an empty «Акции» chip promises what is not there.
  const usableFilters = FILTERS.filter(([f]) => filters.has(f) || places.some((place) => passes(place, f)));
  const hoursKnown = openNow || places.some((place) => openStatus(place.opening_hours) != null);
  const rubrics = useMemo(() => ALL_GROUPS
    .map((item) => ({ id: item.id, label: kz ? item.kz : item.ru, count: places.filter((place) => groupOf(place.category) === item.id).length }))
    .filter((item) => item.count), [places, kz]);
  const selected = places.find((place) => place.id === selectedId) || null;
  const browsing = !query && !group && !openNow && !nearby && !filters.size;

  useEffect(() => {
    if (selected) { setFlyTarget([selected.latitude, selected.longitude]); setSheet((s) => (s === 'peek' ? 'half' : s)); }
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const text = query.trim();
    if (text.length < 3 || !places.length) return;
    const timer = window.setTimeout(() => track('search', { area: 'карта', q: text.slice(0, 60), results: shown.length }), SEARCH_TRACK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query, places.length]); // eslint-disable-line react-hooks/exhaustive-deps

  function locateMe(then?: () => void, withPoint?: (point: Point) => void, quiet = false) {
    if (!navigator.geolocation) return void toast.error(say('Телефон не дал определить место', 'Телефон орныңызды анықтауға рұқсат бермеді'));
    navigator.geolocation.getCurrentPosition(
      (position) => { const point: Point = [position.coords.latitude, position.coords.longitude]; setMe(point); if (!withPoint) setFlyTarget(point); then?.(); withPoint?.(point); },
      () => { if (!quiet) toast.error(say('Разрешите доступ к геолокации, чтобы увидеть себя на карте', 'Картадан өзіңізді көру үшін геолокацияға рұқсат беріңіз')); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }
  const mine = (point: Point): End => ({ label: say('Моё местоположение', 'Менің орным'), point, mine: true });
  /** «Маршрут»: the planner opens; from where the resident stands (if the phone tells), to the place if one is chosen. */
  function openPlanner(place?: Place) {
    setPlanning(true); setPicking(null); setSheet('half');
    setEnds((e) => ({ from: e.from || (me ? mine(me) : null), to: place ? { label: place.entry_name, point: [place.latitude, place.longitude] } : e.to }));
    if (!me) locateMe(undefined, (point) => setEnds((e) => (e.from ? e : { ...e, from: mine(point) })), true);
  }
  function closePlanner() { setPlanning(false); setPicking(null); setTrip(null); setEnds({ from: null, to: null }); }
  function setEnd(which: 'from' | 'to', end: End | null) { setEnds((e) => ({ ...e, [which]: end })); setPicking(null); }
  async function pickPoint(point: Point) {
    const which = picking; if (!which) return;
    setEnd(which, { label: say('Точка на карте', 'Картадағы нүкте'), point }); setSheet('half');
    const label = await nameOfPoint(point);
    setEnds((e) => (e[which]?.point === point ? { ...e, [which]: { label, point } } : e));
  }
  useEffect(() => {
    const { from, to } = ends;
    if (!planning || !from || !to) { setTrip(null); return; }
    const abort = new AbortController();
    setTrip({ loading: true, error: false });
    Promise.allSettled([buildRoute('foot', from.point, to.point, abort.signal), buildRoute('car', from.point, to.point, abort.signal)]).then(([foot, car]) => {
      if (abort.signal.aborted) return;
      const f = foot.status === 'fulfilled' ? foot.value : undefined;
      const c = car.status === 'fulfilled' ? car.value : undefined;
      setTrip({ foot: f, car: c, loading: false, error: !f && !c });
      setMode(f && f.meters <= 2500 ? 'foot' : c ? 'car' : 'foot');
    });
    return () => abort.abort();
  }, [planning, ends.from?.point, ends.to?.point]); // eslint-disable-line react-hooks/exhaustive-deps
  const tripLine = planning && trip && !trip.loading ? trip[mode]?.line ?? null : null;

  // one search box for places and addresses, like a map app
  useEffect(() => {
    const text = query.trim();
    if (text.length < 3) { setAddresses([]); return; }
    const abort = new AbortController();
    const timer = window.setTimeout(() => { findAddress(text, me || undefined, abort.signal).then(setAddresses).catch(() => setAddresses([])); }, ADDRESS_DELAY_MS);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  function showSpot(next: Spot) {
    setSpot(next); setFlyTarget(next.point); setSheet('half');
    if (selectedId) set({ id: '' });
  }
  async function tapMap(point: Point) {
    if (planning && picking) return void pickPoint(point);
    if (planning) return;
    const label = say('Точка на карте', 'Картадағы нүкте');
    setSpot({ label, point }); setSheet('half'); if (selectedId) set({ id: '' });
    const named = await nameOfPoint(point);
    setSpot((s) => (s?.point === point ? { ...s, label: named } : s));
  }
  const spotNearby = spot ? places.map((p) => ({ id: p.id, entry_name: p.entry_name, group: groupLabel(groupOf(p.category)), meters: metersBetween(spot.point, [p.latitude, p.longitude]) }))
    .filter((p) => p.meters <= NEARBY_METERS).sort((a, b) => a.meters - b.meters).slice(0, 8) : [];
  const sameSpot = (saved: { point: Point } | null) => !!(saved && spot && metersBetween(saved.point, spot.point) < 15);
  function saveAs(kind: 'home' | 'work') {
    if (!spot) return;
    setFavorites((f) => writeFavorites({ ...f, [kind]: sameSpot(f[kind]) ? null : { label: spot.label, point: spot.point } }));
  }
  function routeTo(end: End) { openPlanner(); setEnds((e) => ({ ...e, to: end })); setSpot(null); }
  const favPlaces = favorites.places.map((id) => places.find((p) => p.id === id)).filter((p): p is Place => !!p);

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
                  {extras[String(place.id)]?.promo && <span className="dmap-row-promo"><Tag size={12} aria-hidden="true" /> {extras[String(place.id)]!.promo!.title}</span>}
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
      <div className={`dir dmap dmap--${sheet}${selected ? ' dmap--card' : ''}${picking ? ' dmap--picking' : ''}${driving ? ' dmap--driving' : ''}`} ref={shell}>
        <div className="dmap-search-bar">
          <div className="dmap-search-row">
            <Link to="/directory" className="dmap-icon" aria-label={say('Справочник', 'Анықтамалық')}><ChevronLeft size={20} /></Link>
            <label className="dmap-search">
              <Search size={18} aria-hidden="true" />
              <input value={query} onChange={(event) => set({ q: event.target.value, id: '' })} onFocus={() => setSheet('full')}
                aria-label={say('Поиск по карте', 'Картадан іздеу')} placeholder={say('Поиск по карте', 'Картадан іздеу')} />
              {query && <button type="button" onClick={() => set({ q: '' })} aria-label={say('Очистить поиск', 'Іздеуді тазалау')}><X size={16} /></button>}
            </label>
            <button type="button" className="dmap-icon dmap-icon--accent" onClick={() => (planning ? closePlanner() : openPlanner())} aria-pressed={planning} aria-label={say('Маршрут от адреса до адреса', 'Мекенжайдан мекенжайға бағыт')}><Navigation size={20} /></button>
            <Link to="/map/add" className="dmap-icon" aria-label={say('Добавить организацию', 'Ұйым қосу')}><Plus size={20} /></Link>
          </div>
          <div className="dmap-chips" role="group" aria-label={say('Фильтры и разделы', 'Сүзгілер мен бөлімдер')}>
            {hoursKnown && <button type="button" aria-pressed={openNow} onClick={() => set({ open: openNow ? '' : '1' })}><Clock size={14} aria-hidden="true" />{say('Открыто сейчас', 'Қазір ашық')}</button>}
            <button type="button" aria-pressed={nearby} onClick={toggleNearby}><Navigation2 size={14} aria-hidden="true" />{say('Рядом', 'Жақын')}</button>
            {usableFilters.map(([f, ru, kk]) => <button key={f} type="button" aria-pressed={filters.has(f)} onClick={() => toggleFilter(f)}>{f === 'promo' ? <Tag size={14} aria-hidden="true" /> : f === 'rating4' ? <Star size={14} aria-hidden="true" /> : null}{kz ? kk : ru}</button>)}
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
            <KeepSize />
            <FitPlaces points={places.map((p) => [p.latitude, p.longitude] as Point).filter((pt) => metersBetween(DISTRICT_CENTER, pt) <= DISTRICT_RADIUS_M)}
              skip={!!selectedId || !!params.get('q') || !!params.get('g')} />
            <FlyTo target={flyTarget} />
            <FitRoute line={tripLine} />
            {driving && <Navigator to={driving.to} mode={driving.mode} kz={kz} onExit={() => setDriving(null)} />}
            {tripLine && <Polyline positions={tripLine} pathOptions={{ color: mode === 'car' ? '#3864ed' : '#0f9d58', weight: 6, opacity: 0.85, dashArray: mode === 'foot' ? '2 10' : undefined, lineCap: 'round' }} />}
            <TapOnMap onPick={(point) => void tapMap(point)} />
            <ZoomButtons kz={kz} />
            <WatchZoom onZoom={setZoom} />
            {spot && !planning && !selected && <Marker position={spot.point} icon={spotIcon} interactive={false} />}
            {planning && ends.from && !ends.from.mine && <Marker position={ends.from.point} icon={END_ICONS.from} interactive={false} />}
            {planning && ends.to && <Marker position={ends.to.point} icon={END_ICONS.to} interactive={false} />}
            {shown.filter((place) => !(planning && [ends.from, ends.to].some((end) => end && end.point[0] === place.latitude && end.point[1] === place.longitude))).map((place) => (
              <Marker key={place.id} position={[place.latitude, place.longitude]} icon={placeIcon(groupOf(place.category), place.id === selectedId, zoom < GLYPH_ZOOM)} zIndexOffset={place.id === selectedId ? 1000 : 0}
                title={place.entry_name} alt={place.entry_name} eventHandlers={{ click: () => set({ id: String(place.id) }) }} />
            ))}
            {me && !driving && <Marker position={me} icon={youAreHereIcon} interactive={false} />}
          </MapContainer>
          <button type="button" className="dmap-locate" onClick={() => locateMe()} aria-label={say('Где я', 'Мен қайдамын')}><LocateFixed size={20} /></button>
          {picking && <div className="dmap-picking" role="status">{picking === 'from' ? say('Нажмите на карту — здесь будет «Откуда»', 'Картаны басыңыз — «Қайдан» осы жерде болады') : say('Нажмите на карту — здесь будет «Куда»', 'Картаны басыңыз — «Қайда» осы жерде болады')}<button type="button" onClick={() => { setPicking(null); setSheet('half'); }}>{say('Отмена', 'Бас тарту')}</button></div>}
        </div>

        <aside className="dmap-sheet" aria-label={say('Организации', 'Ұйымдар')}>
          <div className="dmap-handle" role="button" tabIndex={0} aria-label={say('Развернуть или свернуть список', 'Тізімді ашу немесе жабу')}
            onPointerDown={onHandleDown} onPointerUp={onHandleUp}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSheet(SHEETS[(SHEETS.indexOf(sheet) + 1) % 3]); }}><i /></div>
          <div className="dmap-sheet-body" aria-live="polite">
            {planning ? (
              <RoutePlanner from={ends.from} to={ends.to} trip={trip} mode={mode} picking={picking} kz={kz} places={places} near={me}
                saved={[...(favorites.home ? [{ label: say('Дом', 'Үй'), point: favorites.home.point }] : []), ...(favorites.work ? [{ label: say('Работа', 'Жұмыс'), point: favorites.work.point }] : [])]}
                onSet={setEnd} onPick={(which) => { setPicking(which); if (which) setSheet('peek'); }}
                onMine={(which) => (me ? setEnd(which, mine(me)) : locateMe(undefined, (point) => setEnd(which, mine(point))))}
                onSwap={() => setEnds((e) => ({ from: e.to, to: e.from }))} onMode={setMode} onClose={closePlanner}
                onGo={() => { if (ends.to) { setDriving({ to: ends.to, mode }); closePlanner(); } }} />
            ) : spot && !selected ? (
              <SpotCard spot={spot} kz={kz} nearby={spotNearby} isHome={sameSpot(favorites.home)} isWork={sameSpot(favorites.work)}
                onClose={() => setSpot(null)} onRoute={() => routeTo({ label: spot.label, point: spot.point })}
                onOpen={(id) => { setSpot(null); set({ id: String(id) }); }} onHome={() => saveAs('home')} onWork={() => saveAs('work')} />
            ) : selected ? (
              <PlaceCard place={selected} groupLabel={selected.category || groupLabel(groupOf(selected.category))} kz={kz} onClose={() => set({ id: '' })}
                stars={stars[String(selected.id)]} meters={distance(selected)} onRoute={() => openPlanner(selected)}
                saved={favorites.places.includes(selected.id)} onSave={() => setFavorites((f) => togglePlace(f, selected.id))} extras={extras[String(selected.id)]}
                ownerStatus={owned[String(selected.id)]} onOwnerStatus={(st) => setOwned((o) => ({ ...o, [String(selected.id)]: st }))}
                onOwnerSaved={() => { void load(); extrasApi.all().then((r) => setExtras(r.items || {})).catch(() => undefined); }} />
            ) : (
              <>
                <h1>{say('Карта Сортировки', 'Сортировка картасы')}</h1>
                {browsing && (favorites.home || favorites.work || favPlaces.length > 0) && (
                  <section className="dmap-mine" aria-label={say('Мои места', 'Менің орындарым')}>
                    <h2>{say('Мои места', 'Менің орындарым')}</h2>
                    <div>
                      {favorites.home && <button type="button" onClick={() => routeTo({ label: say('Дом', 'Үй'), point: favorites.home!.point })}><Home size={16} aria-hidden="true" />{say('Домой', 'Үйге')}</button>}
                      {favorites.work && <button type="button" onClick={() => routeTo({ label: say('Работа', 'Жұмыс'), point: favorites.work!.point })}><Briefcase size={16} aria-hidden="true" />{say('На работу', 'Жұмысқа')}</button>}
                      {favPlaces.map((p) => <button key={p.id} type="button" onClick={() => set({ id: String(p.id) })}><Heart size={16} aria-hidden="true" />{p.entry_name}</button>)}
                    </div>
                  </section>
                )}
                {browsing && rubrics.length > 1 && <RubricGrid rubrics={rubrics} kz={kz} onPick={(id) => { set({ g: id }); setSheet('half'); }} />}
                {list}
                {addresses.length > 0 && (
                  <section className="dmap-addresses" aria-label={say('Адреса', 'Мекенжайлар')}>
                    <h2>{say('Адреса', 'Мекенжайлар')}</h2>
                    <ul className="dmap-results">
                      {addresses.map((a) => (
                        <li key={`${a.point}`}><button type="button" data-testid="dmap-address" onClick={() => showSpot({ label: a.label, sub: a.sub, point: a.point })}>
                          <span className="dmap-row-top"><b><MapPin size={14} aria-hidden="true" /> {a.label}</b>{me && <em>{distanceText(metersBetween(me, a.point), kz)}</em>}</span>
                          {a.sub && <span>{a.sub}</span>}
                        </button></li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </Layout>
  );
}
