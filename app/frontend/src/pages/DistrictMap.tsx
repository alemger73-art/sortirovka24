/**
 * «Карта Сортировки» — the district's organisations on a map: search, sections, a card with
 * hours and one-tap call. Places are the published directory entries that have a point.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { ChevronLeft, LocateFixed, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import PlaceCard from '@/components/districtMap/PlaceCard';
import { DISTRICT_CENTER, DISTRICT_ZOOM, PLACE_ZOOM, TILE_ATTRIBUTION, TILE_URL, placeIcon, youAreHereIcon } from '@/components/districtMap/markers';
import { client, withRetry, sortDirectoryEntries } from '@/lib/api';
import { track } from '@/lib/analytics';
import { useLanguage } from '@/contexts/LanguageContext';
import { hasPoint, readyForDirectory, type DirectoryEntry } from '@/lib/directoryContent';
import { GROUPS, OTHER_GROUP, groupOf, smartMatch } from '@/lib/directorySituations';
import { openStatus } from '@/lib/openingHours';
import '@/styles/dir.css';
import '@/styles/district-map.css';

const PAGE_SIZE = 200;
const SEARCH_TRACK_DELAY_MS = 1500;
type Place = DirectoryEntry & { latitude: number; longitude: number };
const ALL_GROUPS = [...GROUPS, OTHER_GROUP];

function FlyTo({ target }: { target: [number, number] | null }) {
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

export default function DistrictMap() {
  const { lang } = useLanguage();
  const kz = lang === 'kz';
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const group = params.get('g') || '';
  const selectedId = Number(params.get('id')) || 0;
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [me, setMe] = useState<[number, number] | null>(null);
  const [flyTarget, setFlyTarget] = useState<[number, number] | null>(null);
  const generation = useRef(0);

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
  useEffect(() => { void load(); return () => { generation.current++; }; }, []);

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };
  const groupLabel = (id: string) => { const found = ALL_GROUPS.find((item) => item.id === id) || OTHER_GROUP; return kz ? found.kz : found.ru; };
  const shown = useMemo(
    () => places.filter((place) => (!group || groupOf(place.category) === group) && smartMatch([place.entry_name, place.category, place.address, place.description, place.phone].join(' '), query)),
    [places, group, query],
  );
  const groupsUsed = useMemo(() => ALL_GROUPS.filter((item) => places.some((place) => groupOf(place.category) === item.id)), [places]);
  const selected = places.find((place) => place.id === selectedId) || null;

  useEffect(() => { if (selected) setFlyTarget([selected.latitude, selected.longitude]); }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const text = query.trim();
    if (text.length < 3 || !places.length) return;
    const timer = window.setTimeout(() => track('search', { area: 'карта', q: text.slice(0, 60), results: shown.length }), SEARCH_TRACK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query, places.length]); // eslint-disable-line react-hooks/exhaustive-deps

  function locateMe() {
    if (!navigator.geolocation) return void toast.error(say('Телефон не дал определить место', 'Телефон орныңызды анықтауға рұқсат бермеді'));
    navigator.geolocation.getCurrentPosition(
      (position) => { const point: [number, number] = [position.coords.latitude, position.coords.longitude]; setMe(point); setFlyTarget(point); },
      () => toast.error(say('Разрешите доступ к геолокации, чтобы увидеть себя на карте', 'Картадан өзіңізді көру үшін геолокацияға рұқсат беріңіз')),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <Layout>
      <div className="dir dmap">
        <div className="dmap-top dir-w">
          <Link to="/directory" className="dmap-back"><ChevronLeft size={18} aria-hidden="true" />{say('Справочник', 'Анықтамалық')}</Link>
          <div className="dmap-top-row">
            <h1>{say('Карта Сортировки', 'Сортировка картасы')}</h1>
            <Link to="/map/add" className="dmap-add-link"><Plus size={16} aria-hidden="true" />{say('Добавить организацию', 'Ұйым қосу')}</Link>
          </div>
          <label className="dir-search dmap-search">
            <Search size={18} aria-hidden="true" />
            <input value={query} onChange={(event) => set('q', event.target.value)} aria-label={say('Поиск по карте', 'Картадан іздеу')} placeholder={say('Аптека, банкомат, кафе…', 'Дәріхана, банкомат, кафе…')} />
            {query && <button type="button" onClick={() => set('q', '')} aria-label={say('Очистить поиск', 'Іздеуді тазалау')}><X size={16} /></button>}
          </label>
          {groupsUsed.length > 1 && (
            <div className="dir-chips" role="group" aria-label={say('Разделы', 'Бөлімдер')}>
              <button type="button" aria-pressed={!group} onClick={() => set('g', '')}>{say('Все', 'Барлығы')}</button>
              {groupsUsed.map((item) => <button key={item.id} type="button" aria-pressed={group === item.id} onClick={() => set('g', group === item.id ? '' : item.id)}>{kz ? item.kz : item.ru}</button>)}
            </div>
          )}
        </div>

        <div className="dmap-layout dir-w">
          <div className="dmap-map">
            <MapContainer center={DISTRICT_CENTER} zoom={DISTRICT_ZOOM} scrollWheelZoom style={{ height: '100%', width: '100%' }}>
              <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} />
              <MapDataCredit />
              <FlyTo target={flyTarget} />
              {shown.map((place) => (
                <Marker key={place.id} position={[place.latitude, place.longitude]} icon={placeIcon(groupOf(place.category), place.id === selectedId)} zIndexOffset={place.id === selectedId ? 1000 : 0}
                  title={place.entry_name} alt={place.entry_name} eventHandlers={{ click: () => set('id', String(place.id)) }} />
              ))}
              {me && <Marker position={me} icon={youAreHereIcon} interactive={false} />}
            </MapContainer>
            <button type="button" className="dmap-locate" onClick={locateMe} aria-label={say('Где я', 'Мен қайдамын')}><LocateFixed size={20} /></button>
            {selected && <PlaceCard place={selected} groupLabel={groupLabel(groupOf(selected.category))} kz={kz} onClose={() => set('id', '')} />}
          </div>

          <section className="dmap-list" aria-live="polite" aria-label={say('Организации', 'Ұйымдар')}>
            {loading ? <p className="dir-state">{say('Загружаем карту…', 'Карта жүктелуде…')}</p>
              : error ? (
                <div className="dir-state" role="alert">
                  <b>{say('Не удалось загрузить организации', 'Ұйымдар жүктелмеді')}</b>
                  <button type="button" onClick={() => void load()}>{say('Повторить', 'Қайталау')}</button>
                </div>
              ) : !shown.length ? (
                <div className="dir-state">
                  <b>{places.length ? say('Ничего не найдено', 'Ештеңе табылмады') : say('Организации скоро появятся на карте', 'Ұйымдар жақында картада пайда болады')}</b>
                  {(query || group) && <button type="button" onClick={() => setParams({}, { replace: true })}>{say('Показать все', 'Барлығын көрсету')}</button>}
                </div>
              ) : (
                <>
                  <p className="dmap-count">{say(`Мест на карте: ${shown.length}`, `Картадағы орындар: ${shown.length}`)}</p>
                  <ul>
                    {shown.map((place) => {
                      const status = openStatus(place.opening_hours);
                      return (
                        <li key={place.id}>
                          <button type="button" data-testid="dmap-row" aria-pressed={place.id === selectedId} onClick={() => set('id', String(place.id))}>
                            <b>{place.entry_name}</b>
                            <span>{[groupLabel(groupOf(place.category)), place.address].filter(Boolean).join(' · ')}</span>
                            {status && <i className={status.open ? 'dmap-status--open' : ''}>{status.open ? say('Открыто', 'Ашық') : say('Закрыто', 'Жабық')}</i>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
          </section>
        </div>
      </div>
    </Layout>
  );
}
