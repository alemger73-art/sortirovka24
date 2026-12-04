/**
 * The navigator of the district map: a route with its turns, where the driver is on it, what to say next.
 * Pure functions — the screen (Navigator.tsx) only feeds GPS fixes in and shows what comes out.
 * Turns and street names come from the same OSRM servers as the route (steps=true).
 */
import { metersBetween, type Point } from '@/lib/geo';
import type { Mode } from '@/lib/routing';

const SERVER = 'https://routing.openstreetmap.de';

/** By the traffic rules of Kazakhstan: 60 km/h in a town unless a sign says otherwise; the speed of a car only. */
export const TOWN_LIMIT_KMH = 60;
/** Off the line by more than this, twice in a row — the route is built again from where the driver is. */
export const OFF_ROUTE_M = 60;
export const ARRIVED_M = 25;
/** Spoken before a turn: far, near, now. */
export const SAY_AT_M = [500, 150, 30] as const;
export const CAMERA_AHEAD_M = 400;
/** GPS wobbles: a turn counts as passed only this far behind the driver. */
export const PASSED_M = 8;

export interface Step { at: Point; along: number; text: string; turn: Turn; street: string }
export type Turn = 'left' | 'right' | 'slight-left' | 'slight-right' | 'sharp-left' | 'sharp-right' | 'straight' | 'uturn' | 'roundabout' | 'arrive';
export interface Guide { line: Point[]; along: number[]; steps: Step[]; meters: number; seconds: number }
export interface Camera { id: number; latitude: number; longitude: number; max_speed: number | null; note?: string }

interface OsrmStep { name: string; distance: number; maneuver: { type: string; modifier?: string; exit?: number; location: [number, number] } }

const TURN_WORDS: Record<string, [Turn, string]> = {
  left: ['left', 'налево'], right: ['right', 'направо'], 'slight left': ['slight-left', 'плавно налево'], 'slight right': ['slight-right', 'плавно направо'],
  'sharp left': ['sharp-left', 'резко налево'], 'sharp right': ['sharp-right', 'резко направо'], straight: ['straight', 'прямо'], uturn: ['uturn', 'развернитесь'],
};

/** What the driver hears and reads for one manoeuvre, or null when there is nothing to do (the start, «continue» along the same road). */
export function instruction(step: OsrmStep): { turn: Turn; text: string } | null {
  const { type, modifier = 'straight', exit } = step.maneuver;
  const street = step.name ? `, ${step.name}` : '';
  if (type === 'depart') return null;
  if (type === 'arrive') return { turn: 'arrive', text: 'Вы приехали' };
  if (type === 'roundabout' || type === 'rotary') return { turn: 'roundabout', text: `На кольце — ${exit ?? 1}-й съезд${street}` };
  if (type === 'exit roundabout' || type === 'exit rotary') return null;
  const [turn, words] = TURN_WORDS[modifier] || TURN_WORDS.straight;
  if ((type === 'continue' || type === 'new name') && turn === 'straight') return null;
  if (turn === 'uturn') return { turn, text: `Развернитесь${street}` };
  if (turn === 'straight') return { turn, text: `Прямо${street}` };
  const verb = type === 'fork' ? 'Держитесь' : type === 'off ramp' || type === 'on ramp' ? 'Съезд' : 'Поверните';
  return { turn, text: `${verb} ${words}${street}` };
}

/** Distance from the start of the line to every vertex. */
function cumulative(line: Point[]): number[] {
  const out = [0];
  for (let i = 1; i < line.length; i++) out.push(out[i - 1] + metersBetween(line[i - 1], line[i]));
  return out;
}

/** Where a point falls on the line: how far along it and how far off it. Flat geometry is plenty inside one town. */
export function snap(line: Point[], along: number[], p: Point): { along: number; off: number; index: number } {
  let best = { along: 0, off: Infinity, index: 0 };
  const k = Math.cos((p[0] * Math.PI) / 180);
  for (let i = 0; i < line.length - 1; i++) {
    const [ay, ax] = [line[i][0], line[i][1] * k], [by, bx] = [line[i + 1][0], line[i + 1][1] * k], [py, px] = [p[0], p[1] * k];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const q: Point = [ay + t * dy, (ax + t * dx) / k];
    const off = metersBetween(p, q);
    if (off < best.off) best = { along: along[i] + t * (along[i + 1] - along[i]), off, index: i };
  }
  return best;
}

export function guideFrom(osrm: { geometry: { coordinates: [number, number][] }; distance: number; duration: number; legs: { steps: OsrmStep[] }[] }): Guide {
  const line = osrm.geometry.coordinates.map(([lon, lat]) => [lat, lon] as Point);
  const along = cumulative(line);
  const steps: Step[] = [];
  for (const raw of osrm.legs.flatMap((leg) => leg.steps)) {
    const said = instruction(raw);
    if (!said) continue;
    const at: Point = [raw.maneuver.location[1], raw.maneuver.location[0]];
    steps.push({ at, along: snap(line, along, at).along, text: said.text, turn: said.turn, street: raw.name || '' });
  }
  return { line, along, steps, meters: osrm.distance, seconds: osrm.duration };
}

export async function fetchGuide(mode: Mode, [fromLat, fromLon]: Point, [toLat, toLon]: Point, signal?: AbortSignal): Promise<Guide> {
  const url = `${SERVER}/routed-${mode}/route/v1/driving/${fromLon},${fromLat};${toLon},${toLat}?overview=full&geometries=geojson&steps=true`;
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`routing ${r.status}`);
  const data = await r.json();
  if (data?.code !== 'Ok' || !data.routes?.[0]) throw new Error('no route');
  return guideFrom(data.routes[0]);
}

/** «Через 200 метров поверните направо» — distances rounded the way a person says them. */
export function spokenDistance(meters: number): string {
  if (meters >= 1000) return `${(Math.round(meters / 100) / 10).toString().replace('.', ',')} километра`;
  const m = meters > 200 ? Math.round(meters / 100) * 100 : Math.max(10, Math.round(meters / 10) * 10);
  return `${m} метров`;
}

export interface Progress {
  along: number; off: number; next: Step | null; toNext: number; left: number; leftSeconds: number; arrived: boolean;
}

/** Where the driver is on the route and what comes next. */
export function progress(guide: Guide, p: Point): Progress {
  const s = snap(guide.line, guide.along, p);
  const total = guide.along[guide.along.length - 1] || 0;
  const next = guide.steps.find((st) => st.along > s.along - PASSED_M) || null;   // a turn stays «next» until it is a few metres behind
  const left = Math.max(0, total - s.along);
  const end = guide.line[guide.line.length - 1];
  return {
    along: s.along, off: s.off, next, toNext: next ? Math.max(0, next.along - s.along) : left, left,
    leftSeconds: total ? (left / total) * guide.seconds : 0,
    arrived: metersBetween(p, end) <= ARRIVED_M || left <= ARRIVED_M,
  };
}

/** Which of the spoken distances (500, 150, 30 m) the driver has just reached for this turn; null if none is due. */
export function dueAnnouncement(toNext: number, said: Set<number>): number | null {
  for (const at of SAY_AT_M) if (toNext <= at && !said.has(at)) return at;
  return null;
}

/** The camera ahead on the route within CAMERA_AHEAD_M, if any. */
export function cameraAhead(guide: Guide, along: number, cameras: Camera[]): { camera: Camera; meters: number } | null {
  let best: { camera: Camera; meters: number } | null = null;
  for (const camera of cameras) {
    const s = snap(guide.line, guide.along, [camera.latitude, camera.longitude]);
    if (s.off > 40) continue;   // a camera on another street
    const ahead = s.along - along;
    if (ahead > -10 && ahead <= CAMERA_AHEAD_M && (!best || ahead < best.meters)) best = { camera, meters: Math.max(0, ahead) };
  }
  return best;
}

/** Speed in km/h: the phone's own value when it gives one, otherwise from the last two fixes. */
export function speedKmh(fix: { point: Point; at: number; speed: number | null }, previous: { point: Point; at: number } | null): number | null {
  if (fix.speed != null && fix.speed >= 0) return fix.speed * 3.6;
  if (!previous || fix.at <= previous.at) return null;
  return (metersBetween(previous.point, fix.point) / ((fix.at - previous.at) / 1000)) * 3.6;
}
