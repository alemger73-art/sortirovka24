import { CircleMarker, MapContainer, Polygon, TileLayer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { ZONE_COLORS, type DeliveryZone } from '@/lib/gastronomDelivery';

export default function ZonesMap({ zones, store }: { zones: DeliveryZone[]; store: [number, number] }) {
  return (
    <MapContainer center={store} zoom={13} className="dm-map" scrollWheelZoom={false}>
      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="© OpenStreetMap" />
      {zones.filter((z) => z.polygon.length >= 3).map((z, i) => <Polygon key={z.id} positions={z.polygon.map(([lat, lng]) => [lat, lng] as [number, number])} pathOptions={{ color: ZONE_COLORS[i % ZONE_COLORS.length], fillOpacity: 0.22 }} />)}
      <CircleMarker center={store} radius={8} pathOptions={{ color: '#071525', fillColor: '#65C8FF', fillOpacity: 1 }} />
    </MapContainer>
  );
}
