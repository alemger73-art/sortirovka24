/**
 * The magic map of wishes, 1080×1920. Three worlds — a starry sky, a tree of lights, the railway of Sortirovka going up
 * into the sky; `seed` makes every map different. Each wish flies up as a spark, bursts and becomes a glowing glass ball.
 * Everything heavy (balls, words, glows) is drawn once, so a phone plays the scene smoothly.
 */
import { iconImage } from './wishIcons';
import { TREE_LIGHTS } from './wishTreeLights';
import type { WishMap } from './wishes';

export const SIZE = { width: 1080, height: 1920 };
export const WORLDS = ['sky', 'tree', 'rails'] as const;
export type World = (typeof WORLDS)[number];
const { width: W, height: H } = SIZE;
const FONT = 'WishMap';
const BACKGROUND: Record<World, string> = { sky: 'city', tree: 'world/tree-dark', rails: 'rails' };
const TINTS = ['255,190,92', '120,200,255', '255,132,150', '150,235,180', '200,160,255', '255,220,150', '110,225,225', '255,165,100', '170,185,255'];
/** Balls in each row, by their number. */
const SKY_ROWS = [[], [1], [1, 1], [1, 2], [2, 2], [2, 1, 2], [2, 2, 2], [2, 3, 2], [3, 2, 3], [3, 3, 3]];
const TREE_ROWS = [[], [1], [1, 1], [1, 2], [1, 1, 2], [1, 2, 2], [1, 2, 3], [1, 2, 2, 2], [1, 2, 2, 3], [1, 2, 3, 3]];
/** The rendered tree on its picture: the tip, the lowest branches and half its width there. */
const TREE = { top: 478, bottom: 1770, half: 380 };
/** The track: its lower end, how far it rises, and the widths of the rendered pieces in gauges. */
const TRACK_FOOT = 1700; const RISE = 1260; const TRACK_TILE = 2.36; const CAR = 2;
const FIRST: Record<World, number> = { sky: 1.1, tree: 2.2, rails: 1.5 };
const FLIGHT = .95;

type Ctx = CanvasRenderingContext2D;
interface Place { x: number; y: number; d: number; /** Width and height left for the words. */ label: number; room: number }
interface Item extends Place { ball: HTMLCanvasElement; words: HTMLCanvasElement; tint: string; at: number; phase: number; /** When it was marked «сбылось» before the eyes. */ cheer: number }
export interface Scene { draw: (c: Ctx, time: number) => void; cheer: (i: number, time: number) => void; /** When each wish takes off. */ flights: number[]; /** When each wish becomes a ball. */ bursts: number[]; duration: number }

export function splitTheme(theme: string): { world: World; seed: number } {
  const [world, seed] = theme.split(':');
  return { world: WORLDS.find((w) => w === world) ?? 'sky', seed: Number(seed) || 1 };
}
export const randomSeed = () => 1 + Math.floor(Math.random() * 99_999);

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (x: number) => { const k = clamp(x); return k * k * (3 - 2 * k); };
const easeOut = (x: number) => 1 - (1 - clamp(x)) ** 3;
const pop = (x: number) => { const k = clamp(x) - 1; return 1 + 2.7 * k ** 3 + 1.7 * k ** 2; };
function random(seed: number) {
  let s = seed;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ---------- pictures and letters ---------- */
const images = new Map<string, Promise<HTMLImageElement>>();
function image(src: string) {
  let loading = images.get(src);
  if (!loading) {
    loading = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { images.delete(src); reject(new Error('Картинка не загрузилась, проверьте интернет')); };
      img.src = src;
    });
    if (!src.startsWith('data:')) images.set(src, loading);
  }
  return loading;
}
let fonts: Promise<unknown> | undefined;
const loadFonts = () => (fonts ??= Promise.all([
  ['cyr', 'U+0301,U+0400-04FF,U+2116'], ['lat', 'U+0000-02FF,U+2000-206F,U+20B8'],
].map(async ([name, unicodeRange]) => {
  document.fonts.add(await new FontFace(FONT, `url(/wishes/font-${name}.woff2)`, { weight: '100 900', unicodeRange }).load());
})).catch(() => { fonts = undefined; /* the phone's own letters will do */ }));

function sheet(w: number, h: number, paint: (c: Ctx) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w); canvas.height = Math.ceil(h);
  paint(canvas.getContext('2d')!);
  return canvas;
}
const glows = new Map<string, HTMLCanvasElement>();
function glow(rgb: string) {
  let sprite = glows.get(rgb);
  if (!sprite) {
    sprite = sheet(64, 64, (c) => {
      const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.14, `rgba(${rgb},.95)`); g.addColorStop(.42, `rgba(${rgb},.26)`); g.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    });
    glows.set(rgb, sprite);
  }
  return sprite;
}
const spark = (c: Ctx, rgb: string, x: number, y: number, size: number, alpha: number) => { if (alpha <= .01) return; c.globalAlpha = Math.min(1, alpha); c.drawImage(glow(rgb), x - size / 2, y - size / 2, size, size); };
const letters = (c: Ctx, weight: number, size: number) => { c.font = `${weight} ${size}px ${FONT}, system-ui, sans-serif`; };

interface Props { shine: HTMLImageElement; cap: HTMLImageElement }
/** A glass ball with a picture or the owner's photo inside; the canvas is twice the ball. On the tree it hangs by a gold cap. */
function glassBall(d: number, icon: HTMLImageElement, photo: HTMLImageElement | null, tint: string, done: boolean, props: Props, hung: boolean) {
  return sheet(d * 2, d * 2, (c) => {
    const r = d / 2;
    c.translate(d, d);
    c.globalAlpha = hung ? .5 : 1; c.drawImage(glow(tint), -d, -d, d * 2, d * 2); c.globalAlpha = 1;
    if (hung) {
      const cap = d * .3;
      c.strokeStyle = 'rgba(255,214,130,.9)'; c.lineWidth = Math.max(1.5, d * .012); c.beginPath(); c.moveTo(0, -r - cap * .7); c.lineTo(0, -r - cap * 1.25); c.stroke();
      c.drawImage(props.cap, -cap / 2, -r - cap * .86, cap, cap);
      c.shadowColor = 'rgba(0,4,14,.75)'; c.shadowBlur = d * .16; c.shadowOffsetY = d * .06;
    }
    c.fillStyle = '#0a1854'; c.beginPath(); c.arc(0, 0, r * .99, 0, 7); c.fill();
    c.shadowColor = 'transparent';
    c.save();
    c.beginPath(); c.arc(0, 0, r, 0, 7); c.clip();
    if (photo) {
      c.imageSmoothingQuality = 'high'; c.drawImage(photo, -r, -r, d, d);
      const edge = c.createRadialGradient(-r * .1, -r * .12, r * .62, 0, 0, r);
      edge.addColorStop(0, 'rgba(6,10,40,0)'); edge.addColorStop(.7, 'rgba(6,10,40,.28)'); edge.addColorStop(1, `rgba(${tint},.85)`);
      c.fillStyle = edge; c.fillRect(-r, -r, d, d);
    } else {
      const body = c.createRadialGradient(0, r * .25, r * .1, 0, 0, r);
      body.addColorStop(0, `rgba(${tint},.85)`); body.addColorStop(.62, `rgba(${tint},.3)`); body.addColorStop(.88, `rgba(${tint},.45)`); body.addColorStop(1, `rgba(${tint},.95)`);
      c.fillStyle = body; c.fillRect(-r, -r, d, d);
      const side = d * .62;
      c.shadowColor = 'rgba(0,5,30,.55)'; c.shadowBlur = d * .07; c.shadowOffsetY = d * .03;
      c.drawImage(icon, -side / 2, -side / 2 + d * .03, side, side);
      c.shadowColor = 'transparent';
    }
    c.globalCompositeOperation = 'screen'; c.globalAlpha = photo ? .7 : .55; c.drawImage(props.shine, -r * 1.04, -r * 1.04, d * 1.04, d * 1.04);
    c.restore();
    c.lineWidth = d * (done ? .03 : .012); c.strokeStyle = done ? '#ffd76a' : 'rgba(255,255,255,.6)';
    c.beginPath(); c.arc(0, 0, r - c.lineWidth / 2, 0, 7); c.stroke();
    if (!done) return;
    const b = d * .15;
    c.fillStyle = '#ffd04d'; c.beginPath(); c.arc(r * .72, -r * .68, b, 0, 7); c.fill();
    c.strokeStyle = '#4a2f00'; c.lineWidth = b * .3; c.lineCap = c.lineJoin = 'round';
    c.beginPath(); c.moveTo(r * .72 - b * .45, -r * .68 + b * .02); c.lineTo(r * .72 - b * .1, -r * .68 + b * .38); c.lineTo(r * .72 + b * .5, -r * .68 - b * .36); c.stroke();
  });
}

/** The words of a wish: up to three lines, as large as the place allows, on a soft shade. */
function wishWords(text: string, width: number, room: number, largest: number) {
  const measure = document.createElement('canvas').getContext('2d')!;
  let size = largest; let lines: string[] = [];
  for (; ; size -= 2) {
    letters(measure, 800, size);
    lines = [];
    for (const word of text.split(' ')) {
      const longer = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && measure.measureText(longer).width <= width) lines[lines.length - 1] = longer; else lines.push(word);
    }
    if (size <= 22 || (lines.length <= (size > 32 ? 2 : 3) && lines.length * size * 1.14 <= room && lines.every((line) => measure.measureText(line).width <= width))) break;
  }
  const step = size * 1.14;
  return sheet(width + 60, lines.length * step + 60, (c) => {
    const wide = Math.max(...lines.map((line) => measure.measureText(line).width));
    c.save(); c.shadowColor = 'rgba(2,8,36,.6)'; c.shadowBlur = 34; c.shadowOffsetX = 5000; c.fillRect(width / 2 + 40 - wide / 2 - 5000, 38, wide - 20, lines.length * step - 16); c.restore();   // only the shadow is seen
    letters(c, 800, size); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.shadowColor = 'rgba(2,8,36,.95)';
    for (const blur of [26, 14, 5]) { c.shadowBlur = blur; lines.forEach((line, i) => c.fillText(line, width / 2 + 30, 30 + (i + .5) * step)); }
  });
}

/* ---------- where the balls are ---------- */
function rowPlaces(rows: number[], r: () => number, top: number, bottom: number, widthAt: (k: number) => number, largest: number, shift: number): Place[] {
  const step = (bottom - top) / rows.length;
  return rows.flatMap((n, row) => {
    const width = widthAt((row + .5) / rows.length);
    const cell = width / n;
    const d = Math.min(largest, step * .6, cell * .74);
    return Array.from({ length: n }, (_, i) => ({
      x: W / 2 + (i - (n - 1) / 2) * cell + (r() - .5) * shift * (cell - d) * .5,
      y: top + step * (row + .36) + (n > 1 ? (i % 2 ? 1 : -1) * step * .055 : 0) + (r() - .5) * shift * step * .08, d, label: Math.min(cell - 26, 460), room: step * .92 - d,
    }));
  });
}
interface Track { x: (u: number) => number; y: (u: number) => number; w: (u: number) => number }
function railTrack(r: () => number): Track {
  const side = r() < .5 ? 1 : -1; const bends = 1.25 + r() * .5;
  return { x: (u) => W / 2 + side * Math.sin(u * Math.PI * bends) * mix(150, 95, u), y: (u) => TRACK_FOOT - RISE * u, w: (u) => mix(150, 40, Math.max(0, u) ** .8) };
}
function railPlaces(n: number, track: Track, r: () => number): Place[] {
  const first = r() < .5 ? 1 : -1;
  const d = [0, 340, 320, 290, 260, 230, 210, 185, 165, 152][n];
  const step = n > 1 ? 2 * .82 * 1260 / (n - 1) : 600;
  return Array.from({ length: n }, (_, i) => {
    const u = n === 1 ? .55 : mix(.1, .92, i / (n - 1));
    const side = i % 2 ? -first : first;
    const x = Math.min(W - d * .5 - 60, Math.max(d * .5 + 60, track.x(u) + side * (track.w(u) * .8 + d * .5 + 50)));
    const y = Math.min(1625 - d / 2, Math.max(track.y(u) - d * .16, 440 + d / 2));
    const beside = Math.max(0, (TRACK_FOOT - y - d * .75) / RISE);                           // the words stay clear of the rails
    const free = 2 * (Math.abs(x - track.x(beside)) - track.w(beside) * .8 - 12);
    return { x, y, d, label: Math.min(400, 2 * Math.min(x, W - x) - 30, Math.max(free, 230)), room: Math.min(170, step - d - 34) };
  });
}

/* ---------- the worlds ---------- */
type Paint = (c: Ctx, t: number, grown: (i: number) => number) => void;

function skyWorld(places: Place[], r: () => number): Paint {
  const colours = [['90,255,190', '110,150,255'], ['255,120,220', '120,140,255'], ['100,230,255', '190,120,255'], ['255,200,120', '255,110,170']][Math.floor(r() * 4)];
  const strips = colours.map((rgb) => sheet(64, 420, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 420); g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(.74, `rgba(${rgb},.3)`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(0, 0, 64, 420);
    const soft = c.createLinearGradient(0, 0, 64, 0); for (let i = 0; i <= 8; i++) soft.addColorStop(i / 8, `rgba(0,0,0,${Math.sin(i / 8 * Math.PI) ** 2})`); c.globalCompositeOperation = 'destination-in'; c.fillStyle = soft; c.fillRect(0, 0, 64, 420);
  }));
  const phase = r() * 6; const tilt = (r() - .5) * 300;
  const stars = Array.from({ length: 150 }, () => ({ x: r() * W, y: r() * 1250, s: 5 + r() * r() * 26, p: r() * 6.3, v: .6 + r() * 2 }));
  const order = places.map((_, i) => i).sort((a, b) => places[a].y - places[b].y || places[a].x - places[b].x);
  const comets = r() * 5;
  return (c, t, grown) => {
    c.globalCompositeOperation = 'lighter';
    strips.forEach((strip, k) => {
      for (let x = -60; x < W + 60; x += 30) {
        const wave = Math.sin(x * .0052 + t * .22 + phase + k * 1.9) * 95 + Math.sin(x * .0131 - t * .31 + k) * 34;
        c.globalAlpha = smooth(t / 1.5) * (.42 + .4 * Math.sin(x * .017 + t * .7 + k * 2));
        if (c.globalAlpha > .02) c.drawImage(strip, x - 60, 300 + k * 270 + wave + tilt * (x / W - .5), 120, 500);
      }
    });
    for (const s of stars) spark(c, '220,232,255', s.x, s.y, s.s, smooth(t) * (.35 + .65 * Math.abs(Math.sin(t * s.v + s.p))));
    const k = ((t + comets) % 5.2) / .9;
    if (k < 1 && t > 1) for (let i = 0; i < 26; i++) { const q = k - i * .012; spark(c, '200,225,255', mix(980, 240, q), mix(300, 640, q), 30 - i, Math.sin(clamp(k) * Math.PI) * (1 - i / 26)); }
    // golden threads between the wishes, a small star running along each
    for (let i = 1; i < order.length; i++) {
      const a = places[order[i - 1]]; const b = places[order[i]]; const on = Math.min(grown(order[i - 1]), grown(order[i]));
      if (on <= 0) continue;
      const far = Math.hypot(b.x - a.x, b.y - a.y); const from = (a.d * .52) / far; const to = 1 - (b.d * .52) / far;
      if (to <= from) continue;
      for (let q = from; q < mix(from, to, on); q += 15 / far) spark(c, '255,214,130', mix(a.x, b.x, q), mix(a.y, b.y, q), 13, .75);
      const run = mix(from, to, (t * .35 + i * .3) % 1); spark(c, '255,240,200', mix(a.x, b.x, run), mix(a.y, b.y, run), 40, on);
    }
  };
}

const LIT = 2.3;                                                             // the lights run up the tree
function treeWorld(r: () => number, lit: HTMLImageElement, star: HTMLImageElement): Paint {
  const colours = [['255,190,90'], ['255,190,90', '255,90,80', '90,170,255', '110,235,140'], ['255,225,170', '150,215,255'], ['255,190,90', '255,120,190', '190,140,255']][Math.floor(r() * 4)];
  const lights = TREE_LIGHTS.map(([x, y], i) => ({ x, y, rgb: colours[i % colours.length], p: r() * 6.3, v: 1.2 + r() * 2.6, s: 26 + r() * 24 }));
  const veil = sheet(W / 2, H / 2, () => {}); const v = veil.getContext('2d')!;
  const turn = r() < .5 ? 1 : -1;
  return (c, t) => {
    const front = mix(H * .88, TREE.top - 120, smooth(t / LIT));             // everything below this line is lit
    if (t >= LIT + .2) c.drawImage(lit, 0, 0, W, H);
    else {
      v.globalCompositeOperation = 'source-over'; v.clearRect(0, 0, W / 2, H / 2); v.drawImage(lit, 0, 0, W / 2, H / 2);
      const g = v.createLinearGradient(0, front / 2 - 60, 0, front / 2 + 60); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000');
      v.globalCompositeOperation = 'destination-in'; v.fillStyle = g; v.fillRect(0, 0, W / 2, H / 2);
      c.drawImage(veil, 0, 0, W, H);
    }
    c.globalCompositeOperation = 'lighter';
    for (const l of lights) { if (l.y < front) continue; const beat = Math.sin(t * l.v + l.p); spark(c, l.rgb, l.x, l.y, l.s * (.8 + .35 * beat), .34 + .5 * Math.max(0, beat) ** 2 + 1.4 * Math.max(0, 1 - (l.y - front) / 170)); }
    // a ribbon of magic dust winds round the tree: with the first lights, then from time to time
    const k = t < LIT + .6 ? t / (LIT + .3) : ((t - LIT) % 9) / 3.2;
    if (k < 1.25) for (let i = 0; i < 70; i++) {
      const u = k - i * .0042; if (u <= 0 || u >= 1) continue;
      const a = turn * u * 26; const depth = Math.sin(a); if (depth < -.25) continue;
      const y = mix(TREE.bottom, TREE.top, u); const wide = TREE.half * (1 - u) + 26;
      spark(c, i % 4 ? '255,226,150' : '190,225,255', W / 2 + Math.cos(a) * wide + Math.sin(i * 7.3) * i * .2, y + depth * 34 + Math.cos(i * 5.1) * i * .22, mix(60, 12, i / 70), (1 - i / 70) * smooth((depth + .25) / .4));
    }
    const on = pop((t - LIT) / .6); if (t < LIT || on <= 0) return;
    const size = 144 * on * (1 + .025 * Math.sin(t * 2.4));
    spark(c, '255,205,110', W / 2, TREE.top - 8, size * 3.6, .75);
    c.globalAlpha = .5; c.strokeStyle = 'rgba(255,232,170,.8)'; c.lineCap = 'round';
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4 + t * .12; const long = size * (.8 + .22 * Math.sin(t * 1.7 + i * 2)); c.lineWidth = 2.2; c.beginPath(); c.moveTo(W / 2 - Math.cos(a) * long, TREE.top - 8 - Math.sin(a) * long); c.lineTo(W / 2 + Math.cos(a) * long, TREE.top - 8 + Math.sin(a) * long); c.stroke(); }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.drawImage(star, W / 2 - size / 2, TREE.top - 8 - size / 2, size, size);
  };
}

/** A snowy track climbs into the sky, and a train of light comes down it with the wishes. */
function railWorld(places: Place[], track: Track, r: () => number, still: number, [tile, loco, wagon]: HTMLImageElement[]): Paint {
  const dust = Array.from({ length: 130 }, () => ({ u: r(), x: r() - .5, s: 6 + r() * 20, p: r() * 6.3 }));
  const slope = (u: number) => Math.atan2(track.x(u + .01) - track.x(u - .01), track.y(u - .01) - track.y(u + .01));
  const place = (c: Ctx, img: HTMLImageElement, u: number, gauge: number, foot: number) => {   // `gauge` — the width of the picture in track widths
    const w = track.w(u) * gauge; const h = w * img.naturalHeight / img.naturalWidth;
    c.save(); c.translate(track.x(u), track.y(u)); c.rotate(slope(u)); c.drawImage(img, -w / 2, -h * foot, w, h); c.restore();
  };
  const road = sheet(W, H, (c) => {
    const spots: number[] = [];
    for (let u = -.16; u < 1;) { spots.push(u); u += (track.w(u) * TRACK_TILE * tile.naturalHeight / tile.naturalWidth) * .97 / RISE; }
    c.shadowColor = 'rgba(255,176,70,.55)'; c.shadowBlur = 34;
    for (const u of spots.reverse()) { c.globalAlpha = 1 - smooth((u - .8) / .2); place(c, tile, u, TRACK_TILE, .5); }
  });
  return (c, t, grown) => {
    const laid = easeOut((t - .2) / 2);                                      // the track runs up into the sky
    const edge = Math.max(0, Math.round(track.y(laid)) - 20);
    c.drawImage(road, 0, edge, W, H - edge, 0, edge, W, H - edge);
    c.globalCompositeOperation = 'lighter';
    if (laid < .99) spark(c, '255,226,150', track.x(laid), track.y(laid), 260, .9);
    for (const d of dust) if (d.u < laid) spark(c, '255,222,150', track.x(d.u) + d.x * track.w(d.u) * 2.8, track.y(d.u) - 20 * Math.sin(t + d.p), d.s, .25 + .5 * Math.abs(Math.sin(t * 1.4 + d.p)));
    places.forEach((p, i) => {                                               // a lit path from the track to each station
      const on = grown(i); if (on <= 0) return;
      const u = clamp((TRACK_FOOT - p.y - p.d * .16) / RISE); const x = track.x(u); const side = Math.sign(p.x - x);
      const from = x + side * track.w(u) * .85; const to = p.x - side * p.d * .5;
      for (let q = 0; q < on; q += .12) spark(c, '255,214,130', mix(from, to, q), track.y(u), 18, .8);
    });
    const head = ((.3 + (still - t) * .095 + 40 * 1.9 + .5) % 1.9) - .5;     // in the saved picture the train is always on its way
    c.globalCompositeOperation = 'source-over';
    let u = head; const cars: [HTMLImageElement, number][] = [];
    for (let n = 0; n < 4 && u < 1.05; n++) { cars.push([n ? wagon : loco, u]); u += track.w(clamp(u)) * 1.72 / RISE; }
    for (const [img, at] of cars.reverse()) { if (at < -.35 || at > laid) continue; c.globalAlpha = 1 - smooth((at - .78) / .2); place(c, img, at, CAR, .955); }
    if (head < -.35 || head > laid) return;
    c.globalCompositeOperation = 'lighter';
    const w = track.w(head) * CAR; const a = slope(head); const bright = 1 - smooth((head - .85) / .15);
    for (const [x, y, s] of [[-.155, -.36, .5], [.155, -.36, .5], [0, -.78, .62]]) spark(c, '255,226,160', track.x(head) + w * (x * Math.cos(a) - y * Math.sin(a)), track.y(head) + w * (x * Math.sin(a) + y * Math.cos(a)), w * s * (1 + .05 * Math.sin(t * 9)), .85 * bright);
    spark(c, '255,205,120', track.x(head), track.y(head) + w * .1, w * 2.1, .4 * bright);
  };
}

/* ---------- the scene ---------- */
export async function prepareScene(map: WishMap, kz: boolean): Promise<Scene> {
  const { world, seed } = splitTheme(map.theme);
  const pieces = { sky: [], tree: ['tree-lit', 'star'], rails: ['track', 'loco', 'wagon'] }[world];
  const [background, logo, shine, cap, icons, photos, parts] = await Promise.all([
    image(`/wishes/${BACKGROUND[world]}.webp`), image('/wishes/logo.webp'), image('/wishes/world/shine.webp'), image('/wishes/world/cap.webp'),
    Promise.all(map.wishes.map((w) => image(iconImage(w.icon)))), Promise.all(map.wishes.map((w) => (w.photo ? image(w.photo) : null))),
    Promise.all(pieces.map((name) => image(`/wishes/world/${name}.webp`))), loadFonts()]);
  const hung = world === 'tree';
  const r = random(seed); const n = map.wishes.length;
  const track = railTrack(r);
  const places = world === 'rails' ? railPlaces(n, track, r)
    : world === 'tree' ? rowPlaces(TREE_ROWS[n], r, 590, 1720, (k) => mix(380, 960, Math.min(1, k * 1.15)), 300, .5)
    : rowPlaces(SKY_ROWS[n], r, 440, 1640, () => 1010, 340, 1);
  const gap = Math.min(.62, 4 / n); const duration = FIRST[world] + (n - 1) * gap + FLIGHT + 1.4;
  const paint = world === 'rails' ? railWorld(places, track, r, duration + 1, parts) : world === 'tree' ? treeWorld(r, parts[0], parts[1]) : skyWorld(places, r); const tint = Math.floor(r() * TINTS.length);
  const items: Item[] = places.map((p, i) => {
    const colour = TINTS[(tint + i * 2) % TINTS.length];
    return { ...p, tint: colour, at: FIRST[world] + i * gap + FLIGHT, cheer: -9, phase: r() * 6.3, ball: glassBall(p.d, icons[i], photos[i], colour, !!map.wishes[i].done_at, { shine, cap }, hung), words: wishWords(map.wishes[i].text, p.label, p.room, Math.min(56, Math.max(34, p.d * .22))) };
  });
  const snow = Array.from({ length: 90 }, () => ({ x: r(), y: r(), z: .3 + r() * .7, p: r() * 6.3 }));
  const title = sheet(W, 420, (c) => {
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    const gold = c.createLinearGradient(0, 90, 0, 240); gold.addColorStop(0, '#fff1c4'); gold.addColorStop(.55, '#ffcf6b'); gold.addColorStop(1, '#e79a2e');
    letters(c, 900, 176); c.fillStyle = gold; c.shadowColor = 'rgba(255,180,70,.6)'; c.shadowBlur = 44; c.fillText('2027', W / 2, 236);
    c.shadowColor = 'rgba(2,8,36,.9)'; c.shadowBlur = 20; c.fillStyle = '#fff'; letters(c, 800, 58); c.fillText(kz ? 'Менің тілек картам' : 'Моя карта желаний', W / 2, 316);
    if (map.name) { letters(c, 700, 44); c.fillStyle = '#ffe3a6'; c.fillText(map.name, W / 2, 378); }
  });
  const footer = sheet(W, 330, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 330); g.addColorStop(0, 'rgba(3,9,34,0)'); g.addColorStop(.62, 'rgba(3,9,34,.8)'); c.fillStyle = g; c.fillRect(0, 0, W, 330);
    c.drawImage(logo, W / 2 - 236, 176, 78, 78); letters(c, 800, 43); c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.fillText('sortirovka24.kz', W / 2 - 138, 217);
  });
  const veil = sheet(W / 4, H / 4, (c) => { const g = c.createLinearGradient(0, 0, 0, H / 4); g.addColorStop(0, 'rgba(6,14,58,.25)'); g.addColorStop(.45, 'rgba(8,18,70,.5)'); g.addColorStop(1, 'rgba(6,14,52,.34)'); c.fillStyle = g; c.fillRect(0, 0, W / 4, H / 4); });

  const flight = (c: Ctx, item: Item, t: number) => {
    const k = (t - item.at + FLIGHT) / FLIGHT; if (k <= 0 || k > 1.25) return;
    const bend = Math.sin(item.phase) * 330;
    for (let i = 0; i < 30; i++) {
      const q = easeOut(k) - i * .016; if (q <= 0 || q > 1) continue;
      spark(c, item.tint, mix(W / 2, item.x, q) + Math.sin(q * Math.PI) * bend + Math.sin(q * 16) * 13 * (1 - q), mix(H + 40, item.y, q), mix(86, 22, i / 30), (1 - i / 30) * (1 - smooth((k - 1) / .25)));
    }
  };
  const burst = (c: Ctx, item: Item, t: number, i: number) => {
    const k = t - Math.max(item.at, item.cheer); if (k <= 0 || k > 1.3) return;
    spark(c, item.tint, item.x, item.y, item.d * 4.2, Math.exp(-k * 5));
    c.globalAlpha = Math.max(0, .8 - k * 1.3); c.strokeStyle = `rgb(${item.tint})`; c.lineWidth = 7 * (1 - k / 1.3); c.beginPath(); c.arc(item.x, item.y, item.d * (.5 + easeOut(k) * .75), 0, 7); c.stroke();
    const g = random(i * 77 + 5);
    for (let q = 0; q < 34; q++) { const a = g() * 6.283; const far = item.d * (.5 + (.35 + g()) * easeOut(k / 1.1)); spark(c, q % 3 ? item.tint : '255,245,215', item.x + Math.cos(a) * far, item.y + Math.sin(a) * far + 90 * k * k, 26 * (1 - k / 1.3) * (.6 + g()), 1 - k / 1.3); }
  };

  const draw = (c: Ctx, t: number) => {
    const grown = (i: number) => smooth((t - items[i].at) / .8);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.drawImage(background, 0, 0, W, H); if (!hung) c.drawImage(veil, 0, 0, W, H);
    c.save(); paint(c, t, grown); c.restore();
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.drawImage(footer, 0, H - 330);
    c.fillStyle = '#fff';
    for (const s of snow) { c.globalAlpha = .2 + .6 * s.z; c.beginPath(); c.arc(((s.x + Math.sin(t * .5 + s.p) * .02 + 1) % 1) * W, ((s.y + t * .03 * (.6 + s.z)) % 1) * H, 1 + s.z * s.z * 4, 0, 7); c.fill(); }
    c.globalAlpha = smooth(t / .8); c.drawImage(title, 0, 0);
    items.forEach((item) => {
      const size = pop((t - item.at) / .55); if (t <= item.at || size <= 0) return;
      const y = hung ? item.y : item.y + Math.sin(t * 1.1 + item.phase) * 7; const side = item.d * 2 * size;
      c.save(); c.globalAlpha = 1; c.translate(item.x, y - item.d * (hung ? .8 : 0));          // on the tree the ball swings on its thread
      if (hung) c.rotate(.035 * Math.sin(t * 1.3 + item.phase) + .16 * Math.sin((t - item.at) * 7) * Math.exp(-(t - item.at) * 1.7));
      c.drawImage(item.ball, -side / 2, item.d * (hung ? .8 : 0) - side / 2, side, side); c.restore();
    });
    items.forEach((item) => {
      c.globalAlpha = smooth((t - item.at - .25) / .5); if (c.globalAlpha > 0) c.drawImage(item.words, item.x - item.words.width / 2, item.y + (hung ? 0 : Math.sin(t * 1.1 + item.phase) * 7) + item.d * .5 - 18);
    });
    c.globalCompositeOperation = 'lighter';
    items.forEach((item, i) => { flight(c, item, t); burst(c, item, t, i); });
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  };
  return { draw, cheer: (i, time) => { items[i].cheer = time; }, flights: items.map((i) => i.at - FLIGHT), bursts: items.map((i) => i.at), duration };
}
