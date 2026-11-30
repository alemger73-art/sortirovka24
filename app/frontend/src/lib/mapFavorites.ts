/** «Мои места» on this phone: saved places, plus Дом and Работа for one-tap routes. Kept in the browser only. */
import type { Point } from '@/lib/geo';

export interface SavedSpot { label: string; point: Point }
export interface Favorites { places: number[]; home: SavedSpot | null; work: SavedSpot | null }

const KEY = 's24_map_favorites_v1';
const EMPTY: Favorites = { places: [], home: null, work: null };

export function readFavorites(): Favorites {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return raw && Array.isArray(raw.places) ? { places: raw.places.filter(Number.isInteger), home: raw.home || null, work: raw.work || null } : EMPTY;
  } catch { return EMPTY; }
}

export function writeFavorites(next: Favorites): Favorites {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: favourites live until reload */ }
  return next;
}

export function togglePlace(f: Favorites, id: number): Favorites {
  return writeFavorites({ ...f, places: f.places.includes(id) ? f.places.filter((x) => x !== id) : [id, ...f.places].slice(0, 100) });
}
