import L from 'leaflet';

/** One colour per directory group, so a resident reads the map at a glance. */
export const GROUP_COLORS: Record<string, string> = {
  utilities: '#0e7490', health: '#dc2626', police: '#1d4ed8', akimat: '#7c3aed', gov: '#6d28d9', kids: '#ea580c',
  connect: '#0891b2', shops: '#16a34a', food: '#d97706', money: '#047857', beauty: '#db2777', auto: '#475569',
  leisure: '#9333ea', other: '#3864ed',
};
export const DISTRICT_CENTER: [number, number] = [49.9774, 73.2137];
export const DISTRICT_ZOOM = 14;
export const PLACE_ZOOM = 17;
export const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const iconCache = new Map<string, L.DivIcon>();

/** A white glyph inside the pin, like on 2ГИС: what kind of place it is, before the name is read. 24×24 strokes. */
const GLYPHS: Record<string, string> = {
  utilities: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  health: '<path d="M12 5v14M5 12h14"/>',
  police: '<path d="M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6z"/>',
  akimat: '<path d="M3 21h18M5 21V10m4 11V10m6 11V10m4 11V10M2 10l10-6 10 6z"/>',
  gov: '<path d="M7 3h7l4 4v14H7zM10 12h5M10 16h5"/>',
  kids: '<path d="M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5"/>',
  connect: '<path d="M2 9a15 15 0 0 1 20 0M5 13a10 10 0 0 1 14 0M8.5 16.5a5 5 0 0 1 7 0M12 20h.01"/>',
  shops: '<path d="M5 8h14l-1 13H6zM9 8a3 3 0 0 1 6 0"/>',
  food: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h2a2 2 0 0 1 0 4h-2M8 2v3M12 2v3"/>',
  money: '<path d="M6 4h12M6 8h12M12 8v12"/>',
  beauty: '<circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M8 16 18 3M16 16 6 3"/>',
  auto: '<path d="M5 16V11l2-5h10l2 5v5zM3 11h18M7 19v-3M17 19v-3"/>',
  leisure: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  other: '<circle cx="12" cy="12" r="3"/>',
};

/** Zoomed out, pins are small dots so a street full of places stays readable; close up they grow and show the glyph. */
export const GLYPH_ZOOM = 16;

export function placeIcon(group: string, selected: boolean, far = false): L.DivIcon {
  const key = `${group}:${selected}:${far}`;
  const cached = iconCache.get(key);
  if (cached) return cached;
  if (far && !selected) {
    const dot = L.divIcon({ className: '', html: `<span class="dmap-pin dmap-pin--far" style="--pin:${GROUP_COLORS[group] || GROUP_COLORS.other};width:16px;height:16px"></span>`, iconSize: [16, 16], iconAnchor: [8, 8] });
    iconCache.set(key, dot);
    return dot;
  }
  const size = selected ? 40 : 30;
  const color = GROUP_COLORS[group] || GROUP_COLORS.other;
  const glyph = GLYPHS[group] || GLYPHS.other;
  const icon = L.divIcon({
    className: '',
    html: `<span class="dmap-pin${selected ? ' dmap-pin--on' : ''}" style="--pin:${color};width:${size}px;height:${size}px">`
      + `<svg viewBox="0 0 24 24" width="${Math.round(size * 0.5)}" height="${Math.round(size * 0.5)}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyph}</svg></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
  iconCache.set(key, icon);
  return icon;
}

export const youAreHereIcon = L.divIcon({ className: '', html: '<span class="dmap-me"></span>', iconSize: [18, 18], iconAnchor: [9, 9] });
