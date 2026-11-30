/**
 * Addresses for the route planner: «Серова 75» → a point, a tap on the map → «Серова улица, 75».
 * OpenStreetMap data through Photon (photon.komoot.io), which allows search-as-you-type.
 */
import { DISTRICT_CENTER } from '@/components/districtMap/markers';
import type { Point } from '@/lib/geo';

export interface Spot { label: string; sub: string; point: Point }

const PHOTON = 'https://photon.komoot.io';
const KARAGANDA_BOX = '72.80,49.60,73.50,50.15'; // lon,lat,lon,lat — the city and its settlements

interface Feature { geometry: { coordinates: [number, number] }; properties: Record<string, string | undefined> }

function spotOf(f: Feature): Spot {
  const p = f.properties;
  const street = p.street ? `${p.street}${p.housenumber ? `, ${p.housenumber}` : ''}` : '';
  const label = p.name && p.name !== p.street ? (street ? `${p.name}, ${street}` : p.name) : street || p.name || p.locality || p.city || 'Точка на карте';
  const sub = [p.locality || p.district, p.city].filter((v, i, all) => v && all.indexOf(v) === i && !label.includes(v)).join(', ');
  const [lon, lat] = f.geometry.coordinates;
  return { label, sub, point: [lat, lon] };
}

export async function findAddress(text: string, near: Point = DISTRICT_CENTER, signal?: AbortSignal): Promise<Spot[]> {
  const q = text.trim();
  if (q.length < 3) return [];
  const url = `${PHOTON}/api/?q=${encodeURIComponent(q)}&lat=${near[0]}&lon=${near[1]}&bbox=${KARAGANDA_BOX}&limit=6`;
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`geocode ${r.status}`);
  const seen = new Set<string>();
  return ((await r.json()).features as Feature[]).map(spotOf).filter((s) => !seen.has(s.label) && seen.add(s.label));
}

export async function nameOfPoint([lat, lon]: Point, signal?: AbortSignal): Promise<string> {
  try {
    const r = await fetch(`${PHOTON}/reverse?lat=${lat}&lon=${lon}&limit=1`, { signal });
    const f = (await r.json()).features?.[0] as Feature | undefined;
    return f ? spotOf(f).label : 'Точка на карте';
  } catch { return 'Точка на карте'; }
}
