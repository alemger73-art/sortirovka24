import { useEffect } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { DISTRICT_CENTER, DISTRICT_ZOOM, PLACE_ZOOM, TILE_ATTRIBUTION, TILE_URL, placeIcon } from './markers';
import '@/styles/district-map.css';

interface Props { latitude?: number | null; longitude?: number | null; onPick: (latitude: number, longitude: number) => void }
const COORDINATE_DIGITS = 6;

function ClickToPlace({ onPick }: Pick<Props, 'onPick'>) {
  const map = useMap();
  useEffect(() => { map.attributionControl?.setPrefix(false); }, [map]);
  useMapEvents({ click: (event) => onPick(Number(event.latlng.lat.toFixed(COORDINATE_DIGITS)), Number(event.latlng.lng.toFixed(COORDINATE_DIGITS))) });
  return null;
}

/** Admin: tap the map to put the organisation where it really stands. */
export default function MapPointPicker({ latitude, longitude, onPick }: Props) {
  const placed = Number.isFinite(latitude) && Number.isFinite(longitude);
  const point: [number, number] = placed ? [latitude as number, longitude as number] : DISTRICT_CENTER;
  return (
    <div className="h-64 overflow-hidden rounded-lg border" style={{ isolation: 'isolate' }} data-testid="map-point-picker">
      <MapContainer center={point} zoom={placed ? PLACE_ZOOM : DISTRICT_ZOOM} scrollWheelZoom style={{ height: '100%', width: '100%' }}>
        <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} />
        <ClickToPlace onPick={onPick} />
        {placed && <Marker position={point} icon={placeIcon('other', true)} interactive={false} />}
      </MapContainer>
    </div>
  );
}
