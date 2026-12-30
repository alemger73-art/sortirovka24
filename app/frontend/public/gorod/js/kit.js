// Инструменты: геометрия, текстуры, материалы
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const merge = list => list.length ? mergeGeometries(list.map(g => g.index ? g.toNonIndexed() : g), false) : null;
// простой матовый материал: в разы дешевле физического, зимой разницы почти не видно
export const mat = ({ roughness, metalness, ...o }) => new THREE.MeshLambertMaterial(o);

export function tex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
export const glow = (w, h, rects) => tex(w, h, g => {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  for (const [x, y, ww, hh] of rects) { g.fillStyle = Math.random() < .5 ? '#ffc878' : '#ffe0ae'; g.fillRect(x, y, ww, hh); }
});
export function geo(pos, uv, idx) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
export function tint(g, hex, shade) {
  const c = new THREE.Color(hex), p = g.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const k = shade ? shade(p.getY(i)) : 1; a.set([c.r * k, c.g * k, c.b * k], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
export const centre = p => p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]);
export function inPoly(x, z, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, zi] = p[i], [xj, zj] = p[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; }
  return c;
}
export function ribbon(pts, w, y, long = 6) {
  const pos = [], idx = [], uv = [], hw = w / 2; let dist = 0;
  pts.forEach((p, i) => {
    const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
    let dx = q[0] - o[0], dz = q[1] - o[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    if (i) dist += Math.hypot(p[0] - o[0], p[1] - o[1]);
    pos.push(p[0] - dz * hw, y, p[1] + dx * hw, p[0] + dz * hw, y, p[1] - dx * hw); uv.push(0, dist / long, 1, dist / long);
    if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  });
  return geo(pos, uv, idx);
}
export function flatCap(p, y) {
  const pos = [], uv = [], idx = [];
  p.forEach(q => { pos.push(q[0], y, q[1]); uv.push(q[0] / 9, q[1] / 9); });
  THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), []).forEach(t => idx.push(t[0], t[2], t[1]));
  const g = geo(pos, uv, idx), n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); return g;
}
// детальные предметы собираются из простых форм в одну сетку
export class Kit {
  constructor() { this.parts = []; }
  add(g, color, x = 0, y = 0, z = 0, { rx = 0, ry = 0, rz = 0, s } = {}) {
    if (s) g.scale(...s); g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz))); g.translate(x, y, z);
    const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
    this.parts.push(tint(n, color)); return this;
  }
  box(w, h, d, c, x, y, z, o) { return this.add(new THREE.BoxGeometry(w, h, d), c, x, y + h / 2, z, o); }
  cyl(a, b, h, c, x, y, z, o = {}) { return this.add(new THREE.CylinderGeometry(a, b, h, o.n || 14), c, x, y + h / 2, z, o); }
  ball(r, c, x, y, z, o) { return this.add(new THREE.SphereGeometry(r, 16, 12), c, x, y, z, o); }
  cap(r, h, c, x, y, z, o) { return this.add(new THREE.CapsuleGeometry(r, h, 5, 12), c, x, y, z, o); }
  lathe(pts, c, x, y, z, o) { return this.add(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), 20), c, x, y, z, o); }
  tor(r, t, c, x, y, z, o) { return this.add(new THREE.TorusGeometry(r, t, 8, 24), c, x, y, z, o); }
  side(points, depth, c, x, y, z, bevel = .06, o) {   // профиль сбоку, вытянутый в толщину
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(p => new THREE.Vector2(...p))), { depth: depth - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
    g.translate(0, 0, -depth / 2 + bevel); return this.add(g, c, x, y, z, o);
  }
  geo() { return merge(this.parts); }
  mesh(material, shadow = true) { const m = new THREE.Mesh(this.geo(), material); m.castShadow = m.receiveShadow = shadow; return m; }
}
export const paintMat = mat({ vertexColors: true, roughness: .72 });
export const glossMat = mat({ vertexColors: true, roughness: .28, metalness: .35 });
export const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true });

// ───── фасады. Каждый рисуется дважды: сама стена и маска горящих окон
const R = rng(77);
const noise = (g, w, h, n, a, size = 3) => { for (let i = 0; i < n; i++) { g.fillStyle = R() < .5 ? `rgba(0,0,0,${R() * a})` : `rgba(255,255,255,${R() * a})`; g.fillRect(R() * w, R() * h, 1 + R() * size, 1 + R() * size); } };
function pane(g, m, x, y, w, h, { lit = .5, frame = '#f3f2ec', bars = 2, sill = true } = {}) {
  g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x - 9, y - 9, w + 18, h + 18);
  g.fillStyle = frame; g.fillRect(x - 6, y - 6, w + 12, h + 12);
  const k = g.createLinearGradient(x, y, x + w * .7, y + h); k.addColorStop(0, '#8fa9bf'); k.addColorStop(.45, '#3b5067'); k.addColorStop(1, '#1b2836'); g.fillStyle = k; g.fillRect(x, y, w, h);
  if (R() < .6) { g.fillStyle = ['rgba(236,230,216,.75)', 'rgba(214,196,170,.7)', 'rgba(190,205,214,.6)'][Math.floor(R() * 3)]; const c = w * (.16 + R() * .2); g.fillRect(x, y, c, h); g.fillRect(x + w - c, y, c, h); }
  if (R() < lit) {
    const v = R(), hue = v < .5 ? ['#ffd08a', '#e2913f'] : v < .92 ? ['#ffe9c4', '#e8b673'] : ['#bcd7ff', '#5f86c9'];
    const l = m.createRadialGradient(x + w / 2, y + h * .3, 4, x + w / 2, y + h / 2, h * .9); l.addColorStop(0, hue[0]); l.addColorStop(1, hue[1]); m.fillStyle = l; m.fillRect(x, y, w, h);
    m.fillStyle = 'rgba(0,0,0,.3)'; const c = w * R() * .3; m.fillRect(x, y, c, h); m.fillRect(x + w - c, y, c, h);
  }
  g.fillStyle = frame; m.fillStyle = '#000';
  for (let i = 1; i < bars; i++) for (const q of [g, m]) q.fillRect(x + w * i / bars - 3, y, 6, h);
  for (const q of [g, m]) q.fillRect(x, y + h * .3, w / bars, 5);
  if (sill) { g.fillStyle = '#eef2f8'; g.fillRect(x - 12, y + h + 5, w + 24, 8); g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(x - 8, y + h + 13, w + 16, 10); }
}
function facade(w, h, draw) {
  const c = document.createElement('canvas'), e = document.createElement('canvas'); c.width = e.width = w; c.height = e.height = h;
  const g = c.getContext('2d'), m = e.getContext('2d'); m.fillStyle = '#000'; m.fillRect(0, 0, w, h); draw(g, m, w, h);
  const T = x => { const t = new THREE.CanvasTexture(x); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return mat({ map: T(c), emissiveMap: T(e), emissive: '#ffffff', emissiveIntensity: 0, vertexColors: true, side: THREE.DoubleSide, roughness: .82 });
}
const bricks = (g, w, h, a, b, bh = 11, bw = 32) => { g.fillStyle = b; g.fillRect(0, 0, w, h); for (let y = 0, r = 0; y < h; y += bh, r++) for (let x = r % 2 ? -bw / 2 : 0; x < w; x += bw) { g.fillStyle = a; g.globalAlpha = .78 + R() * .22; g.fillRect(x + 1, y + 1, bw - 2, bh - 2); } g.globalAlpha = 1; };

export const facades = () => ({
  // [материал, шаг по ширине в метрах, шаг по высоте]
  panel: ['#d3cdc0', '#c6c3c4', '#d8c9b2'].map((wall, v) => [facade(1024, 1280, (g, m, w, h) => {
    g.fillStyle = wall; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, .05, 5);
    for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) {
      const x = i * 256, y = j * 256, log = (i + v) % 4 === 2;
      const s = g.createLinearGradient(0, y + 180, 0, y + 256); s.addColorStop(0, 'rgba(60,50,40,0)'); s.addColorStop(1, 'rgba(60,50,40,.14)'); g.fillStyle = s; g.fillRect(x, y, 256, 256);
      if (log) { g.fillStyle = ['#8a9fb0', '#a98e7c', '#8fa595'][v]; g.fillRect(x + 14, y + 132, 228, 92); g.fillStyle = 'rgba(255,255,255,.15)'; for (let q = 0; q < 12; q++) g.fillRect(x + 14 + q * 19, y + 132, 3, 92); pane(g, m, x + 24, y + 40, 208, 88, { bars: 4, lit: .42, sill: false }); }
      else pane(g, m, x + 62, y + 60, 132, 124, { bars: i % 2 ? 3 : 2, lit: .5 });
      g.fillStyle = 'rgba(40,35,30,.42)'; g.fillRect(x, y, 256, 5); g.fillRect(x, y, 5, 256); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x + 5, y + 5, 251, 3); g.fillRect(x + 5, y + 5, 3, 251);
    }
  }), 12.8, 15]),
  house: [['#e9e2d2', 0, '#3f78ad'], ['#b5674a', 1, '#f1eee6'], ['#a9c3b2', 0, '#f4f2ec'], ['#d9b46d', 2, '#4c7d5e']].map(([wall, kind, trim]) => [facade(512, 384, (g, m, w, h) => {
    if (kind === 1) bricks(g, w, h, wall, '#cfc4b8'); else { g.fillStyle = wall; g.fillRect(0, 0, w, h); if (kind === 2) for (let y = 0; y < h; y += 24) { g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, y, w, 3); g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(0, y + 3, w, 3); } }
    noise(g, w, h, 2500, .05, 4); g.fillStyle = '#6f6b6a'; g.fillRect(0, h - 52, w, 52); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, h - 52, w, 4);
    for (const x of [80, 336]) { g.fillStyle = trim; g.fillRect(x - 26, 84, 148, 190); g.beginPath(); g.moveTo(x - 32, 86); g.lineTo(x + 48, 50); g.lineTo(x + 128, 86); g.fill(); g.fillStyle = 'rgba(0,0,0,.14)'; for (let q = 0; q < 7; q++) { g.fillRect(x - 22, 98 + q * 25, 16, 5); g.fillRect(x + 102, 98 + q * 25, 16, 5); } pane(g, m, x, 100, 96, 150, { lit: .7 }); }
  }), 7, 3.4]),
  mid: [facade(1024, 512, (g, m, w, h) => {
    g.fillStyle = '#e2bf83'; g.fillRect(0, 0, w, h); noise(g, w, h, 4000, .05, 5);
    for (let i = 0; i < 4; i++) { const x = i * 256; g.fillStyle = '#f7f1e3'; g.fillRect(x, 0, 26, h); g.fillRect(x + 62, 88, 158, 270); g.fillRect(x + 52, 74, 178, 18); pane(g, m, x + 78, 108, 126, 226, { bars: 2, lit: .55 }); }
    g.fillStyle = '#f7f1e3'; g.fillRect(0, 0, w, 24); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, 24, w, 6); g.fillStyle = '#8b8078'; g.fillRect(0, h - 40, w, 40);
  })].map(f => [f, 13, 3.6]),
  shop: [['#c9402f', '#efe9df'], ['#2f6f9e', '#e7e9ea'], ['#e0a030', '#efe6d6']].map(([band, wall]) => [facade(1024, 512, (g, m, w, h) => {
    g.fillStyle = wall; g.fillRect(0, 0, w, h); noise(g, w, h, 3000, .04, 4); g.fillStyle = band; g.fillRect(0, 70, w, 84); g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(0, 70, w, 8); g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(0, 154, w, 10);
    for (let i = 0; i < 4; i++) { const x = i * 256; pane(g, m, x + 18, 190, 220, 250, { bars: 2, lit: .8, frame: '#4a4e55', sill: false }); }
    g.fillStyle = '#7c7873'; g.fillRect(0, h - 48, w, 48);
  }), 14, 4.4]),
  shed: ['#9a7b5d', '#8b9096'].map((c, v) => [facade(256, 256, (g, m, w, h) => { g.fillStyle = c; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 16) { g.fillStyle = `rgba(0,0,0,${.1 + R() * .2})`; g.fillRect(x, 0, v ? 6 : 3, h); g.fillStyle = `rgba(255,255,255,${R() * .12})`; g.fillRect(x + 5, 0, 9, h); } noise(g, w, h, 900, .08, 3); }), 3.6, 2.6]),
  industry: [[facade(1024, 512, (g, m, w, h) => { bricks(g, w, h, '#a8715a', '#8d8178', 10, 28); g.fillStyle = '#c9c4bb'; for (let i = 0; i < 4; i++) g.fillRect(i * 256, 0, 34, h); for (let i = 0; i < 4; i++) pane(g, m, i * 256 + 66, 60, 158, 250, { bars: 4, lit: .35, frame: '#65706f' }); noise(g, w, h, 5000, .08, 4); }), 24, 8]],
});

export function snowTex() {
  return tex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#eef2f8'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) { const x = R() * w, y = R() * h, r = 30 + R() * 120; for (const [ox, oy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) { const k = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r), a = R() * .09; k.addColorStop(0, i % 2 ? `rgba(150,170,205,${a})` : `rgba(255,255,255,${a * 2})`); k.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = k; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2); } }
    noise(g, w, h, 9000, .05, 2);
  });
}
// дорога зимой: тёмные колеи, снег по краям и посередине
export const roadTex = lanes => tex(256, 512, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  const fill = (x, ww, c, a) => { for (let i = 0; i < ww; i++) { const e = Math.min(1, Math.min(i, ww - i) / (ww * .3)); g.fillStyle = `rgba(${c},${a * e})`; g.fillRect(x + i, 0, 1, h); } };
  fill(0, w, lanes > 1 ? '104,108,118' : '176,182,194', 1);
  const track = lanes > 1 ? [.17, .37, .63, .83] : [.32, .68];
  for (const t of track) fill(t * w - 22, 44, lanes > 1 ? '52,55,62' : '122,126,136', .85);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(238,242,250,${R() * .34})`; g.beginPath(); g.ellipse(R() < .5 ? R() * 40 : w - R() * 40, R() * h, 3 + R() * 12, 8 + R() * 30, 0, 0, 7); g.fill(); }
  for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(232,237,246,${R() * .2})`; g.fillRect(R() * w, R() * h, 2 + R() * 6, 20 + R() * 60); }
});
export const softTex = tex(128, 128, g => { const k = g.createRadialGradient(64, 64, 0, 64, 64, 63); k.addColorStop(0, 'rgba(255,255,255,1)'); k.addColorStop(.3, 'rgba(255,255,255,.45)'); k.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = k; g.fillRect(0, 0, 128, 128); });
