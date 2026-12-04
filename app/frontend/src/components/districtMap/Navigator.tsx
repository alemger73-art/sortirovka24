/**
 * «Поехали»: the district map turns into a navigator. It follows the phone's GPS, shows and says the next turn,
 * the speed and the town limit, warns about speed cameras, builds the route again when the driver leaves it,
 * and keeps the screen awake. Lives inside the map (react-leaflet), so it can move the map and draw on it.
 */
import { useEffect, useRef, useState } from 'react';
import { Marker, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import { ArrowLeft, ArrowRight, ArrowUp, Camera as CameraIcon, CornerUpLeft, CornerUpRight, Flag, RotateCw, Undo2, Volume2, VolumeX, X } from 'lucide-react';
import { apiUrl } from '@/lib/config';
import { distanceText, metersBetween, type Point } from '@/lib/geo';
import { durationText, type Mode } from '@/lib/routing';
import {
  OFF_ROUTE_M, TOWN_LIMIT_KMH, cameraAhead, dueAnnouncement, fetchGuide, progress, speedKmh, spokenDistance,
  type Camera, type Guide, type Progress, type Turn,
} from '@/lib/navigation';

interface Props { to: { label: string; point: Point }; mode: Mode; kz: boolean; onExit: () => void }
interface Fix { point: Point; at: number }

const REROUTE_PAUSE_MS = 8000;
const SPEED_WARN_EVERY_MS = 60000;
const OVER_BY_KMH = 5;

const TURN_ICONS: Record<Turn, typeof ArrowUp> = {
  left: ArrowLeft, right: ArrowRight, 'slight-left': CornerUpLeft, 'slight-right': CornerUpRight, 'sharp-left': ArrowLeft, 'sharp-right': ArrowRight,
  straight: ArrowUp, uturn: Undo2, roundabout: RotateCw, arrive: Flag,
};

const arrowIcons = new Map<number, L.DivIcon>();
function arrowIcon(heading: number): L.DivIcon {
  const deg = Math.round(heading / 10) * 10 % 360;
  if (!arrowIcons.has(deg)) {
    arrowIcons.set(deg, L.divIcon({ className: '', iconSize: [36, 36], iconAnchor: [18, 18],
      html: `<span class="dmap-nav-me" style="transform:rotate(${deg}deg)"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 2 20 21 12 16 4 21z" fill="#fff"/></svg></span>` }));
  }
  return arrowIcons.get(deg)!;
}

function bearing([lat1, lon1]: Point, [lat2, lon2]: Point): number {
  const r = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * r) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return ((Math.atan2(y, x) / r) + 360) % 360;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export default function Navigator({ to, mode, kz, onExit }: Props) {
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const map = useMap();
  const box = useRef<HTMLDivElement>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [here, setHere] = useState<Point | null>(null);
  const [heading, setHeading] = useState(0);
  const [kmh, setKmh] = useState<number | null>(null);
  const [prog, setProg] = useState<Progress | null>(null);
  const [camNear, setCamNear] = useState<{ camera: Camera; meters: number } | null>(null);
  const [muted, setMuted] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [rerouting, setRerouting] = useState(false);
  const [arrived, setArrived] = useState(false);
  const live = useRef({
    guide: null as Guide | null, cameras: [] as Camera[], last: null as Fix | null, off: 0, lastReroute: 0, building: false,
    said: new Map<number, Set<number>>(), warnedCams: new Set<number>(), lastSpeedWarn: 0, muted: false, done: false,
  });

  function speak(text: string) {
    if (live.current.muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = kz ? 'kk-KZ' : 'ru-RU';
    window.speechSynthesis.speak(u);
  }

  async function build(from: Point, again: boolean) {
    const s = live.current;
    if (s.building) return;
    s.building = true; setRerouting(again); s.lastReroute = Date.now(); s.off = 0;
    try {
      const g = await fetchGuide(mode, from, to.point);
      s.guide = g; s.said = new Map(); setGuide(g); setProblem(null);
      const first = g.steps.find((st) => st.turn !== 'arrive');
      if (first) s.said.set(first.along, new Set([500, 150, 30].filter((at) => at > 30 && first.along <= at)));   // just said with «Маршрут построен»
      if (!again) speak(say('Маршрут построен. ', 'Бағыт құрылды. ') + (first ? `${say('Через', 'Кейін')} ${spokenDistance(first.along)} ${lowerFirst(first.text)}` : ''));
      else speak(say('Маршрут перестроен', 'Бағыт қайта құрылды'));
    } catch {
      setProblem(say('Маршрут не построился. Проверьте интернет — попробуем снова на следующей точке.', 'Бағыт құрылмады. Интернетті тексеріңіз.'));
    } finally {
      s.building = false; setRerouting(false);
    }
  }

  function onFix(pos: GeolocationPosition) {
    const s = live.current;
    if (s.done) return;
    const point: Point = [pos.coords.latitude, pos.coords.longitude];
    const fix = { point, at: pos.timestamp || Date.now(), speed: pos.coords.speed };
    const v = speedKmh(fix, s.last);
    if (s.last && metersBetween(s.last.point, point) > 4) setHeading(pos.coords.heading ?? bearing(s.last.point, point));
    if (!s.last) setProblem(null);   // the first fix clears «ищем спутники»
    s.last = { point, at: fix.at };
    setHere(point); setKmh(v);
    map.setView(point, Math.max(map.getZoom(), 17), { animate: true });
    if (!s.guide) { void build(point, false); return; }

    const p = progress(s.guide, point);
    setProg(p);
    if (p.arrived) { s.done = true; setArrived(true); speak(say('Вы приехали', 'Сіз келдіңіз')); return; }

    s.off = p.off > OFF_ROUTE_M ? s.off + 1 : 0;
    if (s.off >= 2 && Date.now() - s.lastReroute > REROUTE_PAUSE_MS) { void build(point, true); return; }

    if (p.next) {
      const said = s.said.get(p.next.along) || new Set<number>();
      const due = dueAnnouncement(p.toNext, said);
      if (due != null) {
        for (const at of [500, 150, 30]) if (p.toNext <= at) said.add(at);   // a turn first seen at 120 m is not announced «at 500» afterwards
        s.said.set(p.next.along, said);
        if (p.next.turn === 'arrive') {   // «Вы приехали» is said on arrival itself; before it — how far the place is
          if (due !== 30) speak(`${say('Через', 'Кейін')} ${spokenDistance(p.toNext)} ${say('— место назначения', '— межелі орын')}`);
        } else speak(due === 30 ? p.next.text : `${say('Через', 'Кейін')} ${spokenDistance(p.toNext)} ${lowerFirst(p.next.text)}`);
      }
    }

    const cam = cameraAhead(s.guide, p.along, s.cameras);
    setCamNear(cam);
    if (cam && !s.warnedCams.has(cam.camera.id)) {
      s.warnedCams.add(cam.camera.id);
      speak(`${say('Камера через', 'Камера')} ${spokenDistance(cam.meters)}${cam.camera.max_speed ? `, ${say('ограничение', 'шектеу')} ${cam.camera.max_speed}` : ''}`);
    }
    const limit = cam?.camera.max_speed || TOWN_LIMIT_KMH;
    if (mode === 'car' && v != null && v > limit + OVER_BY_KMH && Date.now() - s.lastSpeedWarn > SPEED_WARN_EVERY_MS) {
      s.lastSpeedWarn = Date.now();
      speak(say('Превышение скорости', 'Жылдамдық асып кетті'));
    }
  }

  useEffect(() => { if (box.current) { L.DomEvent.disableClickPropagation(box.current); L.DomEvent.disableScrollPropagation(box.current); } }, []);
  useEffect(() => { live.current.muted = muted; if (muted && 'speechSynthesis' in window) window.speechSynthesis.cancel(); }, [muted]);

  useEffect(() => {
    fetch(apiUrl('/api/v1/nav-cameras')).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => { live.current.cameras = d.items || []; }).catch(() => undefined);
    let lock: { release: () => Promise<void> } | null = null;
    const awake = () => {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
      nav.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => undefined);   // the screen stays on while driving
    };
    awake();
    const back = () => { if (document.visibilityState === 'visible') awake(); };
    document.addEventListener('visibilitychange', back);
    if (!navigator.geolocation) { setProblem(say('Телефон не даёт геолокацию — навигатор не может работать.', 'Телефон геолокацияны бермейді.')); return undefined; }
    const watch = navigator.geolocation.watchPosition(onFix,
      (err) => {   // a single timeout under a bridge is not news; a refusal, or no fix at all yet, is
        if (err.code === err.PERMISSION_DENIED) setProblem(say('Разрешите доступ к геолокации, иначе навигатор не видит, где вы.', 'Геолокацияға рұқсат беріңіз.'));
        else if (!live.current.last) setProblem(say('Ищем спутники… Выйдите на открытое место.', 'Спутниктерді іздеп жатырмыз…'));
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
    return () => {
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener('visibilitychange', back);
      void lock?.release().catch(() => undefined);
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const next = prog?.next;
  const Icon = next ? TURN_ICONS[next.turn] : ArrowUp;
  const limit = camNear?.camera.max_speed || TOWN_LIMIT_KMH;
  const over = mode === 'car' && kmh != null && kmh > limit + OVER_BY_KMH;
  const eta = prog ? new Date(Date.now() + prog.leftSeconds * 1000).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : null;

  return (
    <>
      {guide && <Polyline positions={guide.line} pathOptions={{ color: mode === 'car' ? '#3864ed' : '#0f9d58', weight: 8, opacity: 0.9, lineCap: 'round' }} />}
      {here && <Marker position={here} icon={arrowIcon(heading)} interactive={false} zIndexOffset={2000} />}
      <div className="dmap-nav" ref={box} data-testid="dmap-nav">
        <div className={`dmap-nav-next${arrived ? ' dmap-nav-next--done' : ''}`} role="status" aria-live="polite">
          {arrived ? <><Flag size={34} aria-hidden="true" /><div><b>{say('Вы приехали', 'Сіз келдіңіз')}</b><span>{to.label}</span></div></>
            : problem ? <div><b>{problem}</b></div>
              : !guide || rerouting ? <div><b>{rerouting ? say('Перестраиваю маршрут…', 'Бағыт қайта құрылуда…') : say('Ищем вас на карте…', 'Сізді картадан іздеп жатырмыз…')}</b></div>
                : next ? <><Icon size={40} aria-hidden="true" /><div><b>{distanceText(prog!.toNext, kz)}</b><span>{next.text}</span></div></>
                  : <><ArrowUp size={40} aria-hidden="true" /><div><b>{distanceText(prog?.left ?? 0, kz)}</b><span>{say('Прямо до места', 'Тура орынға дейін')}</span></div></>}
        </div>
        {camNear && !arrived && (
          <div className="dmap-nav-camera" role="alert"><CameraIcon size={20} aria-hidden="true" />
            {say('Камера через', 'Камера')} {distanceText(camNear.meters, kz)}{camNear.camera.max_speed ? ` · ${camNear.camera.max_speed} км/ч` : ''}</div>
        )}
        <div className="dmap-nav-bar">
          {mode === 'car' && (
            <div className={`dmap-nav-speed${over ? ' dmap-nav-speed--over' : ''}`} aria-label={say('Скорость', 'Жылдамдық')}>
              <b>{kmh == null ? '—' : Math.round(kmh)}</b><small>{say('км/ч', 'км/сағ')}</small>
              <i title={say('Ограничение', 'Шектеу')}>{limit}</i>
            </div>
          )}
          <div className="dmap-nav-left">
            {prog && !arrived ? <><b>{durationText(prog.leftSeconds, kz)}</b><span>{distanceText(prog.left, kz)} · {say('прибытие', 'келу')} {eta}</span></>
              : <b>{to.label}</b>}
          </div>
          <button type="button" className="dmap-icon" onClick={() => setMuted((m) => !m)} aria-pressed={muted}
            aria-label={muted ? say('Включить голос', 'Дауысты қосу') : say('Выключить голос', 'Дауысты өшіру')}>{muted ? <VolumeX size={20} /> : <Volume2 size={20} />}</button>
          <button type="button" className="dmap-nav-stop" onClick={onExit}><X size={18} aria-hidden="true" /><span>{arrived ? say('Готово', 'Дайын') : say('Завершить', 'Аяқтау')}</span></button>
        </div>
      </div>
    </>
  );
}

