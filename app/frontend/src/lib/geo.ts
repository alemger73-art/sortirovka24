/** Distances on the district map: how far a place is from the resident. */
export type Point = [number, number];

export function metersBetween([lat1, lon1]: Point, [lat2, lon2]: Point): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** «350 м», «1,2 км», «14 км». */
export function distanceText(meters: number, kz = false): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} ${kz ? 'м' : 'м'}`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1).replace('.', ',') : Math.round(km)} км`;
}

/** A route in 2GIS — the map app most residents of Karaganda have. */
export function routeLink([lat, lon]: Point, from?: Point | null): string {
  const start = from ? `${from[1]}%2C${from[0]}` : '';   // empty start = where the phone is
  return `https://2gis.kz/karaganda/directions/points/${start}%7C${lon}%2C${lat}`;
}
