/**
 * «Обход района»: on the phone, walking down the street — the GPS sets the point, a photo of the sign,
 * name, section, phone and hours; one tap and the place is on the map. A check warns about doubles nearby.
 */
import { useEffect, useRef, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Camera, LocateFixed, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiUrl } from '@/lib/config';
import { nameOfPoint } from '@/lib/geocode';
import type { Point } from '@/lib/geo';
import { PLACE_CATEGORIES } from '@/components/districtMap/placeCategories';
import { DISTRICT_CENTER, TILE_ATTRIBUTION, TILE_URL, youAreHereIcon } from '@/components/districtMap/markers';

const MAX_SIDE = 1600;
interface Near { id: number; entry_name: string; category: string; is_published: boolean }

function token() { try { return localStorage.getItem('_sp924_token') || localStorage.getItem('token') || ''; } catch { return ''; } }
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(apiUrl(path), { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` } });
  if (!r.ok) {
    let msg = `Ошибка ${r.status}`;
    try { const j = await r.json(); msg = typeof j.detail === 'string' ? j.detail : Array.isArray(j.detail) ? 'Проверьте поля: точка должна быть в Караганде' : msg; } catch { /* plain */ }
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
}

/** A phone photo shrunk to 1600 px JPEG — small enough to send from the street. */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

function Follow({ point }: { point: Point | null }) {
  const map = useMap();
  useEffect(() => { if (point) map.setView(point, Math.max(map.getZoom(), 18)); }, [map, point?.[0], point?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function FieldRound({ onClose }: { onClose: () => void }) {
  const [point, setPoint] = useState<Point | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState('');
  const [near, setNear] = useState<Near[]>([]);
  const [form, setForm] = useState({ entry_name: '', category: '', phone: '', opening_hours: '', address: '', publish: true });
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  const held = useRef(false);   // after a manual drag the GPS no longer moves the pin
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!navigator.geolocation) { setGpsError('Телефон не даёт GPS'); return; }
    const watch = navigator.geolocation.watchPosition(
      (p) => { setGpsError(''); setAccuracy(Math.round(p.coords.accuracy)); if (!held.current) setPoint([p.coords.latitude, p.coords.longitude]); },
      () => setGpsError('Разрешите геолокацию для сайта — без неё точку не поставить'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, []);
  useEffect(() => {
    if (!point) return;
    const timer = window.setTimeout(() => {
      call<{ items: Near[] }>(`/api/v1/directory-field/nearby?lat=${point[0]}&lon=${point[1]}`).then((r) => setNear(r.items)).catch(() => setNear([]));
      if (!form.address) nameOfPoint(point).then((label) => setForm((f) => (f.address ? f : { ...f, address: label === 'Точка на карте' ? '' : label })));
    }, 700);
    return () => window.clearTimeout(timer);
  }, [point?.[0], point?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key: keyof typeof form, value: string | boolean) => setForm((f) => ({ ...f, [key]: value }));
  async function takePhoto(file?: File) {
    if (!file) return;
    try { setPhoto(await shrink(file)); } catch { setError('Фото не открылось — сделайте ещё раз'); }
  }
  async function save() {
    if (!point) return setError('Ждём GPS — подойдите к двери и подождите пару секунд');
    if (form.entry_name.trim().length < 2) return setError('Впишите название с вывески');
    if (!form.category) return setError('Выберите раздел');
    setBusy(true); setError('');
    try {
      const r = await call<{ entry_name: string }>('/api/v1/directory-field/places', { method: 'POST', body: JSON.stringify({
        ...form, latitude: point[0], longitude: point[1], photo: photo || undefined,
        phone: form.phone || undefined, opening_hours: form.opening_hours || undefined, address: form.address || undefined,
      }) });
      setAdded((a) => [r.entry_name, ...a]);
      setForm((f) => ({ entry_name: '', category: f.category, phone: '', opening_hours: '', address: '', publish: f.publish }));
      setPhoto(''); held.current = false;
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-[2000] overflow-y-auto bg-background" role="dialog" aria-label="Обход района">
      <div className="mx-auto max-w-xl p-3 pb-10 space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="mr-auto text-xl font-extrabold">Обход района</h2>
          {added.length > 0 && <span className="rounded-full bg-emerald-100 text-emerald-800 px-3 py-1 text-sm font-bold">Добавлено: {added.length}</span>}
          <Button variant="outline" size="icon" onClick={onClose} aria-label="Закончить обход"><X size={18} /></Button>
        </div>
        <div className="relative h-56 overflow-hidden rounded-xl border" style={{ isolation: 'isolate' }}>
          <MapContainer center={point || DISTRICT_CENTER} zoom={18} style={{ height: '100%', width: '100%' }}>
            <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} />
            <Follow point={point} />
            {point && <Marker position={point} draggable eventHandlers={{ dragend: (e) => { held.current = true; const ll = e.target.getLatLng(); setPoint([ll.lat, ll.lng]); } }} />}
          </MapContainer>
          <button type="button" className="absolute right-2 top-2 z-[500] rounded-full bg-white p-2 shadow" aria-label="Вернуть точку на GPS" onClick={() => { held.current = false; }}><LocateFixed size={18} /></button>
        </div>
        <p className="text-sm text-slate-600">{gpsError || (point ? `Точка по GPS${accuracy ? ` · точность ±${accuracy} м` : ''}. Неточно — перетащите метку на вход.` : 'Определяем место…')}</p>
        {near.length > 0 && <div className="rounded-lg bg-amber-50 text-amber-900 p-3 text-sm"><b>Рядом уже есть:</b> {near.map((n) => `${n.entry_name}${n.is_published ? '' : ' (черновик)'}`).join(', ')}. Проверьте, что это не она же.</div>}

        <button type="button" onClick={() => photoInput.current?.click()} className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 font-bold">
          {photo ? <img src={photo} alt="Фото вывески" className="max-h-40 rounded-lg" /> : <><Camera size={20} /> Сфотографировать вывеску</>}
        </button>
        <input ref={photoInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void takePhoto(e.target.files?.[0])} />

        <label className="grid gap-1 text-sm font-medium">Название с вывески *<Input value={form.entry_name} maxLength={200} onChange={(e) => set('entry_name', e.target.value)} placeholder="Магазин «Берёзка»" /></label>
        <label className="grid gap-1 text-sm font-medium">Раздел *
          <select className="h-10 rounded-md border bg-background px-3" value={form.category} onChange={(e) => set('category', e.target.value)}>
            <option value="">Выберите</option>
            {PLACE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.ru}</option>)}
          </select></label>
        <label className="grid gap-1 text-sm font-medium">Телефон<Input type="tel" value={form.phone} maxLength={40} onChange={(e) => set('phone', e.target.value)} placeholder="+7 701 …" /></label>
        <label className="grid gap-1 text-sm font-medium">Часы работы<Input value={form.opening_hours} maxLength={300} onChange={(e) => set('opening_hours', e.target.value)} placeholder="Пн–Сб 9:00–20:00, Вс 10:00–18:00" /></label>
        <label className="grid gap-1 text-sm font-medium">Адрес<Input value={form.address} maxLength={300} onChange={(e) => set('address', e.target.value)} placeholder="Подставится сам по точке" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.publish} onChange={(e) => set('publish', e.target.checked)} />Сразу показать на карте</label>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <Button className="h-12 w-full text-base" disabled={busy} onClick={() => void save()}>{busy ? 'Сохраняем…' : 'Добавить на карту'}</Button>
        {added.length > 0 && <p className="text-sm text-slate-600">Последние: {added.slice(0, 5).join(', ')}</p>}
      </div>
    </div>
  );
}
