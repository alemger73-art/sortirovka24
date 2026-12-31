/** The living map of wishes: plays its birth with music and a bell for every wish, then keeps shining while it is on the screen. */
import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { WishMap } from '@/lib/wishes';
import { orchestra, pauseSound, type Orchestra } from '@/lib/wishSound';
import { prepareScene, SIZE, splitTheme } from '@/lib/wishWorld';

const FRAME = 1000 / 31;

/** `replay` grows when the birth is to be played again. */
export default function WishScene({ map, kz, sound, replay, label }: { map: WishMap; kz: boolean; sound: boolean; replay: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const loud = useRef(sound);
  const band = useRef<{ world: string; plays: Promise<Orchestra | null> } | null>(null);
  /** The world already born and its fulfilled wishes: a new «сбылось» redraws it without a new birth. */
  const born = useRef({ world: '', done: [] as boolean[] });
  const [ready, setReady] = useState(false);
  useEffect(() => { loud.current = sound; void band.current?.plays.then((o) => o?.loud(sound)); }, [sound]);
  useEffect(() => {
    const hide = () => pauseSound(document.hidden);
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); void band.current?.plays.then((o) => o?.stop()); band.current = null; };
  }, []);
  useEffect(() => {
    let live = true; let frame = 0; let visible = true;
    const node = canvas.current!;
    const watch = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    watch.observe(node);
    const world = `${replay}|${map.theme}|${map.wishes.map((w) => w.text).join('|')}`;
    if (band.current?.world !== world) {
      void band.current?.plays.then((o) => o?.stop());
      band.current = { world, plays: orchestra(splitTheme(map.theme).world) };
    }
    Promise.all([prepareScene(map, kz), band.current.plays]).then(([scene, sounds]) => {
      if (!live) return;
      const width = Math.min(SIZE.width, Math.round(Math.max(node.clientWidth, 320) * Math.min(window.devicePixelRatio || 1, 2)));
      node.width = width; node.height = Math.round(width * SIZE.height / SIZE.width);
      const c = node.getContext('2d')!;
      const paint = (time: number) => { c.setTransform(width / SIZE.width, 0, 0, width / SIZE.width, 0, 0); scene.draw(c, time); };
      setReady(true);
      const again = born.current.world === world; const before = born.current.done;
      born.current = { world, done: map.wishes.map((w) => !!w.done_at) };
      const fulfilled = again ? born.current.done.findIndex((done, i) => done && !before[i]) : -1;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { paint(scene.duration); node.dataset.born = 'true'; return; }
      sounds?.loud(loud.current); sounds?.music();
      let time = again ? scene.duration : 0; let last = performance.now();
      if (fulfilled >= 0) { scene.cheer(fulfilled, time); sounds?.finale(); }
      const events = again ? [] : [...scene.flights.map((at) => ({ at, play: () => sounds?.fly() })), ...scene.bursts.map((at, i) => ({ at, play: () => sounds?.ding(i) })),
        { at: scene.bursts[scene.bursts.length - 1] + .35, play: () => sounds?.finale() }].sort((a, b) => a.at - b.at);
      node.dataset.born = String(again);
      const step = (now: number) => {
        if (!live) return;
        frame = requestAnimationFrame(step);
        if (now - last < FRAME || !visible) { if (!visible) last = now; return; }
        time += Math.min(.1, (now - last) / 1000); last = now;
        while (events.length && events[0].at <= time) events.shift()!.play();
        if (time >= scene.duration) node.dataset.born = 'true';
        paint(time);
      };
      paint(time); frame = requestAnimationFrame(step);
    }, (e: Error) => { if (live) toast.error(e.message); });
    return () => { live = false; cancelAnimationFrame(frame); watch.disconnect(); };
  }, [map, kz, replay]);
  return <><canvas ref={canvas} width={SIZE.width / 4} height={SIZE.height / 4} role="img" aria-label={label} />{!ready && <Loader2 className="ws-wait" aria-hidden="true" />}</>;
}
