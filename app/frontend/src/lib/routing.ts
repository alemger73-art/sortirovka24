/**
 * Routes on the district map — on foot or by car, drawn on our own map. The roads are OpenStreetMap's;
 * the route is computed by the free OSRM servers of FOSSGIS (routing.openstreetmap.de).
 */
import type { Point } from '@/lib/geo';

export type Mode = 'foot' | 'car';
export interface Leg { line: Point[]; meters: number; seconds: number }

const SERVER = 'https://routing.openstreetmap.de';
export const ROUTING_CREDIT = 'Маршрут: OSRM, FOSSGIS · дороги © OpenStreetMap';

export async function route(mode: Mode, [fromLat, fromLon]: Point, [toLat, toLon]: Point, signal?: AbortSignal): Promise<Leg> {
  const url = `${SERVER}/routed-${mode}/route/v1/driving/${fromLon},${fromLat};${toLon},${toLat}?overview=full&geometries=geojson`;
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`routing ${r.status}`);
  const data = await r.json();
  const best = data?.routes?.[0];
  if (data?.code !== 'Ok' || !best) throw new Error('no route');
  return { line: best.geometry.coordinates.map(([lon, lat]: [number, number]) => [lat, lon] as Point), meters: best.distance, seconds: best.duration };
}

/** «7 мин», «1 ч 05 мин». */
export function durationText(seconds: number, kz = false): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} ${kz ? 'мин' : 'мин'}`;
  return `${Math.floor(minutes / 60)} ${kz ? 'сағ' : 'ч'} ${String(minutes % 60).padStart(2, '0')} мин`;
}
