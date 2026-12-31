/** Draws the big map of wishes, 1080×1920: a phone screen, a story, a print. */
import { KINDS, themeImage, wishIcon, type Wish, type WishMap } from './wishes';

export const PICTURE = { width: 1080, height: 1920 };
/** Tiles in each row, by the number of wishes. */
const ROWS = [[], [1], [1, 1], [1, 2], [2, 2], [2, 1, 2], [2, 2, 2], [2, 3, 2], [3, 2, 3], [3, 3, 3]];
const AREA = { x: 50, y: 430, w: 980, bottom: 1580, gap: 22 };
const FONT = 'WishMap';
const images = new Map<string, Promise<HTMLImageElement>>();
let fonts: Promise<unknown> | undefined;

const image = (src: string) => {
  const cached = images.get(src);
  if (cached) return cached;
  const loading = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { images.delete(src); reject(new Error('Картинка не загрузилась, проверьте интернет')); };
    img.src = src;
  });
  images.set(src, loading);
  return loading;
};
const loadFonts = () => (fonts ??= Promise.all([
  ['cyr', 'U+0301,U+0400-045F,U+0490-0491,U+0492-04FF,U+2116'], ['lat', 'U+0000-02FF,U+2000-206F,U+20B8'],
].map(async ([name, unicodeRange]) => {
  const face = new FontFace(FONT, `url(/wishes/font-${name}.woff2)`, { weight: '100 900', unicodeRange });
  document.fonts.add(await face.load());
})).catch(() => { fonts = undefined; /* the phone's own font will do */ }));

type Box = { x: number; y: number; w: number; h: number };
export function layout(count: number): Box[] {
  const rows = ROWS[count] ?? [];
  const full = AREA.bottom - AREA.y;
  const height = Math.min((full - AREA.gap * (rows.length - 1)) / rows.length, count === 1 ? 620 : 480);
  const top = AREA.y + (full - height * rows.length - AREA.gap * (rows.length - 1)) / 2;
  return rows.flatMap((n, row) => {
    const w = (AREA.w - AREA.gap * (n - 1)) / n;
    return Array.from({ length: n }, (_, i) => ({ x: AREA.x + i * (w + AREA.gap), y: top + row * (height + AREA.gap), w, h: height }));
  });
}

/** The largest size at which the words fit into the box in at most three lines. */
function fit(c: CanvasRenderingContext2D, text: string, width: number, height: number, largest: number) {
  for (let size = largest; ; size -= 2) {
    c.font = `800 ${size}px ${FONT}, system-ui, sans-serif`;
    const lines: string[] = [];
    for (const word of text.split(' ')) {
      const longer = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && c.measureText(longer).width <= width) lines[lines.length - 1] = longer; else lines.push(word);
    }
    if (size <= 20 || (lines.length <= 3 && lines.length * size * 1.16 <= height && lines.every((line) => c.measureText(line).width <= width))) return { size, lines };
  }
}

const pop = (t: number) => { const k = Math.min(Math.max(t, 0), 1) - 1; return 1 + 2.4 * k ** 3 + 1.4 * k ** 2; };

function tile(c: CanvasRenderingContext2D, wish: Wish, box: Box, icon: HTMLImageElement, scale: number, doneLabel: string) {
  if (scale <= 0) return;
  const { w, h } = box;
  const [, , light, dark] = KINDS[wish.kind] ?? KINDS.own;
  c.save();
  c.translate(box.x + w / 2, box.y + h / 2);
  c.scale(scale, scale);
  c.translate(-w / 2, -h / 2);
  c.shadowColor = 'rgba(0,6,30,.5)'; c.shadowBlur = 36; c.shadowOffsetY = 14;
  const fill = c.createLinearGradient(0, 0, w * .35, h);
  fill.addColorStop(0, light); fill.addColorStop(1, dark);
  c.fillStyle = fill;
  c.beginPath(); c.roundRect(0, 0, w, h, 40); c.fill();
  c.shadowColor = 'transparent';
  c.save(); c.clip();
  const shine = c.createRadialGradient(w * .5, h * .3, 0, w * .5, h * .3, Math.max(w, h) * .6);
  shine.addColorStop(0, 'rgba(255,255,255,.3)'); shine.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = shine; c.fillRect(0, 0, w, h);
  c.restore();
  const wide = w > h * 1.6;
  const pad = Math.min(w, h) * .09;
  const side = wide ? h - pad * 2 : Math.min(h * .56, w * .72);
  c.drawImage(icon, wide ? pad * 1.6 : (w - side) / 2, wide ? pad : pad * .8, side, side);
  const words = wide ? { x: pad * 2.6 + side, y: pad, w: w - side - pad * 4.4, h: h - pad * 2 } : { x: pad, y: pad * .8 + side, w: w - pad * 2, h: h - side - pad * 1.6 };
  const { size, lines } = fit(c, wish.text, words.w, words.h, wide ? 76 : 58);
  c.fillStyle = '#fff'; c.textAlign = wide ? 'left' : 'center'; c.textBaseline = 'middle';
  lines.forEach((line, i) => c.fillText(line, words.x + (wide ? 0 : words.w / 2), words.y + words.h / 2 + (i - (lines.length - 1) / 2) * size * 1.16));
  if (wish.done_at) {
    c.font = `800 30px ${FONT}, system-ui, sans-serif`;
    const label = `✓ ${doneLabel}`;
    const width = c.measureText(label).width + 44;
    c.fillStyle = '#ffd76a'; c.beginPath(); c.roundRect(w - width - 18, 18, width, 54, 27); c.fill();
    c.fillStyle = '#4a2f00'; c.textAlign = 'center'; c.fillText(label, w - width / 2 - 18, 46);
  }
  c.restore();
}

/** Loads everything first; the returned function draws any moment of the appearance, `seconds` from its start. */
export async function preparePicture(canvas: HTMLCanvasElement, map: WishMap, kz: boolean) {
  const [background, logo, icons] = await Promise.all([image(themeImage(map.theme)), image('/wishes/logo.webp'), Promise.all(map.wishes.map((w) => image(wishIcon(w.kind)))), loadFonts()]);
  const c = canvas.getContext('2d')!;
  canvas.width = PICTURE.width; canvas.height = PICTURE.height;
  const boxes = layout(map.wishes.length);
  const { width: W, height: H } = PICTURE;
  const duration = .5 + map.wishes.length * .11 + .5;
  const draw = (seconds = duration) => {
    c.drawImage(background, 0, 0, W, H);
    c.globalAlpha = Math.min(1, seconds / .4);
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.fillStyle = '#ffd98a'; c.font = `900 168px ${FONT}, system-ui, sans-serif`; c.fillText('2027', W / 2, 232);
    c.fillStyle = '#fff'; c.font = `800 60px ${FONT}, system-ui, sans-serif`;
    const title = kz ? 'Менің тілек картам' : 'Моя карта желаний';
    c.fillText(title, W / 2, map.name ? 312 : 334);
    if (map.name) { c.fillStyle = '#cfe0ff'; c.font = `700 44px ${FONT}, system-ui, sans-serif`; c.fillText(map.name, W / 2, 376); }
    c.globalAlpha = 1;
    map.wishes.forEach((wish, i) => tile(c, wish, boxes[i], icons[i], pop((seconds - .35 - i * .11) / .5), kz ? 'Орындалды' : 'Сбылось'));
    const y = 1745;
    const shade = c.createLinearGradient(0, y - 190, 0, H);
    shade.addColorStop(0, 'rgba(3,9,32,0)'); shade.addColorStop(.6, 'rgba(3,9,32,.72)');
    c.fillStyle = shade; c.fillRect(0, y - 190, W, H);
    c.drawImage(logo, W / 2 - 250, y - 44, 88, 88);
    c.fillStyle = '#fff'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.font = `800 46px ${FONT}, system-ui, sans-serif`; c.fillText('sortirovka24.kz', W / 2 - 138, y + 2);
  };
  return { draw, duration };
}
