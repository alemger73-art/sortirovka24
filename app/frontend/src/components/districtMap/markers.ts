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

export function placeIcon(group: string, selected: boolean): L.DivIcon {
  const key = `${group}:${selected}`;
  const cached = iconCache.get(key);
  if (cached) return cached;
  const size = selected ? 34 : 22;
  const color = GROUP_COLORS[group] || GROUP_COLORS.other;
  const icon = L.divIcon({
    className: '',
    html: `<span class="dmap-pin${selected ? ' dmap-pin--on' : ''}" style="--pin:${color};width:${size}px;height:${size}px"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
  iconCache.set(key, icon);
  return icon;
}

export const youAreHereIcon = L.divIcon({ className: '', html: '<span class="dmap-me"></span>', iconSize: [18, 18], iconAnchor: [9, 9] });
