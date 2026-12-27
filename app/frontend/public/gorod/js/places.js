// Рабочие места агентов: кафе Дам Алем, павильон S24, съёмка, стойка SRT Digital, баня
import * as THREE from 'three';
import { Kit, paintMat, glossMat, mat, tex, lampMat } from './kit.js';

const glass = new THREE.MeshPhysicalMaterial({ color: '#bcd6e6', roughness: .06, metalness: 0, transparent: true, opacity: .26, side: THREE.DoubleSide, depthWrite: false });
export const signMat = (text, bg, fg, w = 1024, h = 200, glow = .9) => {
  const t = tex(w, h, g => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; let s = h * .66; g.font = `800 ${s}px Manrope,system-ui,sans-serif`; s *= Math.min(1, w * .9 / g.measureText(text).width); g.font = `800 ${s}px Manrope,system-ui,sans-serif`; g.fillText(text, w / 2, h * .53); });
  return mat({ map: t, emissiveMap: t, emissive: '#fff', emissiveIntensity: glow, roughness: .4 });
};
const board = (g, text, bg, fg, w, h, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, .14), [mat({ color: '#2a2d33' }), mat({ color: '#2a2d33' }), mat({ color: '#eef3fb' }), mat({ color: '#2a2d33' }), signMat(text, bg, fg, 1024, Math.round(1024 * h / w)), mat({ color: '#2a2d33' })]); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; g.add(m); return m; };
const laptop = (k, x, y, z) => k.box(.36, .02, .25, '#aab1ba', x, y, z).box(.36, .25, .014, '#aab1ba', x, y + .01, z + .13, { rx: .22 });
const screen = (g, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(.32, .2).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: '#cfe6ff' })); m.position.set(x, y + .135, z + .118); m.rotation.x = .22; g.add(m); };
const warm = (g, x, y, z, power, far = 16) => { const l = new THREE.PointLight('#ffb867', 0, far, 1.6); l.position.set(x, y, z); l.userData.p = power; g.add(l); return l; };

export function cafe(scene) {
  const g = new THREE.Group(), k = new Kit(), s = new Kit(), li = [];
  k.box(9.2, .3, 7.2, '#a9a6a3', 0, 0, 0).box(8, .9, .16, '#8d2a22', 0, .3, 2.92).box(8, .9, .16, '#8d2a22', 0, .3, -2.92).box(.16, .9, 6, '#8d2a22', -3.92, .3, 0).box(.16, 3, 6, '#b3392e', 3.92, .3, 0).box(8, .5, .2, '#b3392e', 0, 3, 2.92).box(8, .5, .2, '#b3392e', 0, 3, -2.92).box(.2, .5, 6, '#b3392e', -3.92, 3, 0);
  for (let i = 0; i < 7; i++) for (const z of [-2.94, 2.94]) k.box(.1, 1.9, .16, '#33201c', -3.9 + i * 1.3, 1.2, z); for (let i = 0; i < 5; i++) k.box(.16, 1.9, .1, '#33201c', -3.94, 1.2, -2.7 + i * 1.35);
  k.box(9, .26, 7, '#5a1f1a', 0, 3.5, 0).box(8.9, .34, 6.9, '#f1f5fb', 0, 3.76, 0).ball(.5, '#f1f5fb', -4.2, 3.95, 3, { s: [1.4, .5, 1.3] }).ball(.5, '#f1f5fb', 3.8, 3.95, -3, { s: [1.8, .5, 1.2] });
  // кухня и зал за стеклом
  k.box(7.6, .06, 5.6, '#7a5a42', 0, .31, 0).box(3.4, 1.05, .7, '#d8d3ca', 1.4, .31, .2).box(3.5, .07, .8, '#4a3529', 1.4, 1.36, .2).box(.9, 1.5, .8, '#b9bfc6', 3.1, .31, -1.9).box(1.2, .95, .8, '#9aa1a8', 1.8, .31, -2).cyl(.18, .16, .22, '#4a4f56', 1.6, 1.26, -2).cyl(.2, .18, .26, '#8c9299', 2.05, 1.26, -2);
  for (const [x, z] of [[-2.4, 1.6], [-2.4, -1.4]]) { k.cyl(.5, .5, .06, '#a97b52', x, 1.05, z).cyl(.05, .05, .75, '#33201c', x, .31, z); for (const d of [-.85, .85]) k.box(.46, .08, .46, '#8d2a22', x + d, .8, z).box(.46, .5, .06, '#8d2a22', x + d, .85, z - .2).cyl(.03, .03, .5, '#33201c', x + d, .31, z); }
  k.cyl(.26, .26, 1.7, '#8c9299', 2, 4, -1.8).add(new THREE.ConeGeometry(.42, .3, 12), '#8c9299', 2, 5.85, -1.8);
  for (let i = 0; i < 10; i++) for (const d of [-1, 1]) k.box(.8, .05, 1.35, i % 2 ? '#f6efe4' : '#c9402f', -3.6 + i * .8, 2.86, d * 3.6, { rx: d * .36 });
  k.box(1.5, .12, 1.1, '#5a4334', -1, .3, -3.5).box(1.1, 2.1, .08, '#33201c', 2.9, .3, -2.98);
  for (let i = 0; i < 12; i++) s.ball(.085, '#fff', -3.85 + i * .7, 2.55, 4.15).ball(.085, '#fff', -3.85 + i * .7, 2.55, -4.15);
  for (const x of [-2.4, .3, 2.6]) s.add(new THREE.SphereGeometry(.16, 12, 8), '#ffd89a', x, 2.6, 0);
  g.add(k.mesh(paintMat), s.mesh(lampMat, false));
  for (const [w, x, z, ry] of [[7.8, 0, 2.95, 0], [7.8, 0, -2.95, 0], [5.8, -3.95, 0, Math.PI / 2]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.85), glass); m.position.set(x, 2.12, z); m.rotation.y = ry; g.add(m); }
  board(g, 'DAM ALEM', '#c8102e', '#ffffff', 6.4, 1.3, 0, 4.7, 3.1); board(g, 'DAM ALEM', '#c8102e', '#ffffff', 6.4, 1.3, 0, 4.7, -3.1, Math.PI);
  li.push(warm(g, 0, 2.6, 0, 26, 14), warm(g, -1, 2.4, -5, 20, 14));
  scene.add(g); return { g, li, stack: [2, 6.1, -1.8] };
}

export function workplace(scene, id) {
  const g = new THREE.Group(), k = new Kit(), gl = new Kit(), li = []; let stack = null;
  const desk = (top, leg, x = 0, z = .55) => { k.box(1.5, .06, .7, top, x, .94, z); for (const a of [-.66, .66]) for (const b of [-.28, .28]) k.box(.06, .94, .06, leg, x + a, 0, z + b); };
  k.cyl(2.3, 2.45, .1, '#dfe5ee', 0, 0, .3, { n: 40 });
  if (id === 'dam') {
    desk('#c49a6c', '#4a3529'); laptop(k, -.2, 1, .5); screen(g, -.2, 1, .5); k.box(.36, .2, .36, '#c8102e', .5, 1, .6).box(.3, .16, .3, '#c8102e', .5, 1.2, .6).box(.37, .03, .37, '#f6efe4', .5, 1.09, .6);
    li.push(warm(g, 0, 3, 1.6, 6, 9));
  }
  if (id === 's24') {
    k.box(5.4, .22, 4, '#8e959e', 0, 0, -1.7).box(5.8, .24, 4.6, '#e8edf4', 0, 3.1, -1.6).box(5.7, .22, 4.5, '#f4f7fc', 0, 3.34, -1.6); for (const x of [-2.6, 2.6]) for (const z of [-3.6, .2]) k.box(.14, 3, .14, '#2d6f86', x, .2, z);
    k.box(5.2, 2.9, .1, '#2d6f86', 0, .2, -3.6).box(1.6, 1, .5, '#dfe6ee', -1.3, .22, -2).box(1.2, .08, 1.2, '#c49a6c', 1.3, .7, -2.2); desk('#e9edf3', '#2d6f86', 0, .75); laptop(k, 0, 1, .7); screen(g, 0, 1, .7);
    for (const [w, x, z, r] of [[3.8, -2.6, -1.7, Math.PI / 2], [3.8, 2.6, -1.7, Math.PI / 2]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 2.8), glass); m.position.set(x, 1.6, z); m.rotation.y = r; g.add(m); }
    board(g, 'СОРТИРОВКА 24', '#12708c', '#ffffff', 5.4, .95, 0, 4.35, .55); gl.box(4.6, .05, .12, '#e9fbff', 0, 3.02, -.4).box(4.6, .05, .12, '#e9fbff', 0, 3.02, -2.4); li.push(warm(g, 0, 2.7, -1, 22, 13)); li[0].color.set('#d8f1ff');
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.7), signMat('Объявления', '#0d5a72', '#dff6ff', 1024, 480, .6)); wall.position.set(0, 1.9, -3.53); g.add(wall);
  }
  if (id === 'edit') {
    desk('#2f343c', '#1e2126', .1, .75); laptop(k, .1, 1, .7); screen(g, .1, 1, .7);
    for (const a of [0, 2.1, 4.2]) k.cap(.022, 1.5, '#23262b', -1.35 + Math.cos(a) * .3, .75, 1 + Math.sin(a) * .3, { rz: Math.cos(a) * .4, rx: -Math.sin(a) * .4 }); k.box(.2, .22, .36, '#23262b', -1.35, 1.5, 1).cyl(.075, .085, .2, '#111317', -1.35, 1.52, 1.27, { rx: Math.PI / 2 }).box(.08, .06, .2, '#c8102e', -1.35, 1.75, .98);
    for (const s of [-1, 1]) { k.cyl(.025, .025, 2.4, '#23262b', s * 2.75, 0, -.4); k.box(.75, .75, .16, '#23262b', s * 2.75, 2.1, -.4, { ry: -s * .5 }); gl.box(.66, .66, .03, '#fff1dc', s * (2.75 - .045), 2.145, -.32, { ry: -s * .5 }); }
    k.box(4.2, .08, .08, '#23262b', 0, 2.95, -1.7).box(.08, 3, .08, '#23262b', -2.1, 0, -1.7).box(.08, 3, .08, '#23262b', 2.1, 0, -1.7); board(g, 'СОРТИРОВКА ОФИЦИАЛ', '#a82255', '#ffffff', 4.1, 1.5, 0, 2.15, -1.68); li.push(warm(g, 0, 2.6, 2.2, 10, 11));
  }
  if (id === 'srt') {
    desk('#d7e2c6', '#33402a', 0, .75); laptop(k, 0, 1, .7); screen(g, 0, 1, .7); k.box(4.4, .16, 2.8, '#eef3e6', 0, 3, -.9).box(4.3, .2, 2.7, '#f4f7fc', 0, 3.16, -.9); for (const x of [-2, 2]) k.box(.12, 3, .12, '#33402a', x, 0, -2.1); k.box(4, 2.9, .1, '#42552f', 0, .1, -2.15);
    board(g, 'SRT DIGITAL', '#24391a', '#c9f77d', 4.2, .85, 0, 3.8, .3); const w = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.7), signMat('Сайты и боты', '#1c2b15', '#dcf7a8', 1024, 540, .7)); w.position.set(0, 1.8, -2.08); g.add(w); gl.box(3.8, .05, .1, '#f4ffe0', 0, 2.95, .2); li.push(warm(g, 0, 2.7, 1.6, 10, 12));
  }
  if (id === 'ban') {
    const L = 6.4, W = 5, z0 = -3.6;
    for (let i = 0; i < 11; i++) { const y = .25 + i * .27; for (const s of [-1, 1]) { k.cap(.15, L, i % 2 ? '#a9703f' : '#b87c49', 0, y, z0 + s * W / 2, { rz: Math.PI / 2 }); k.cap(.15, W, i % 2 ? '#b87c49' : '#a9703f', s * L / 2, y + .13, z0, { rx: Math.PI / 2 }); } }
    k.box(L - .2, 2.9, W - .2, '#5f3f26', 0, .1, z0); const roof = (w, d, y, c, t) => { for (const s of [-1, 1]) k.box(w, t, d, c, 0, y, z0 + s * d * .435, { rx: s * .5 }); }; roof(L + 1.4, 3.5, 3.72, '#6b3a2e', .1); roof(L + 1.2, 3.35, 3.84, '#f1f5fb', .3);
    k.add(new THREE.CylinderGeometry(1.6, 1.6, L, 3, 1), '#8a5a34', 0, 3.55, z0, { rz: Math.PI / 2, s: [1, 1, 1] }); k.parts.pop();
    k.box(.7, 2.4, .7, '#a4553f', 1.9, 3.5, z0 - .5).box(.86, .16, .86, '#f1f5fb', 1.9, 5.9, z0 - .5); stack = [1.9, 6.2, z0 - .5];
    k.box(1, 2, .14, '#5b3a22', -.2, .3, z0 + W / 2 + .14).box(1.9, .3, 1.2, '#8a6443', -.2, 0, z0 + W / 2 + .8); for (const x of [-2.1, 1.9]) { k.box(1.1, 1, .1, '#f3ead8', x, 1.2, z0 + W / 2 + .17); gl.box(.86, .76, .1, '#ffcf85', x, 1.32, z0 + W / 2 + .2); k.box(.05, .76, .12, '#f3ead8', x, 1.32, z0 + W / 2 + .21); }
    for (let i = 0; i < 5; i++) for (let j = 0; j < 7 - i; j++) k.cyl(.13, .13, .7, i % 2 ? '#c89a68' : '#b98553', 4.1 + (j + i * .5) * .27 - .3, i * .23 - .22, z0 + 1.6, { rx: Math.PI / 2, n: 9 });
    board(g, 'БАНЯ', '#5b3a22', '#ffe3b0', 2.4, .7, -.2, 3.05, z0 + W / 2 + .35); desk('#a9703f', '#6b4629', .2, 1.2); laptop(k, .2, 1, 1.15); screen(g, .2, 1, 1.15); k.cyl(.12, .14, .2, '#c98a3a', .75, 1, 1.2).ball(.1, '#c98a3a', .75, 1.24, 1.2); li.push(warm(g, 0, 2.3, 0, 20, 13));
  }
  g.add(k.mesh(paintMat)); if (gl.parts.length) g.add(gl.mesh(lampMat, false)); scene.add(g); return { g, li, stack };
}

// машина доставки с коробом Дам Алем
export function courierCar(base, sign = 'DAM ALEM', color = '#c8102e') {
  const g = new THREE.Group(), m = new THREE.Mesh(base, glossMat.clone()); m.material.color.set(color); m.castShadow = true; g.add(m); m.scale.setScalar(1.25);
  const b = board(g, sign, '#ffffff', color, 1.5, .5, 0, 2.25, 0, Math.PI / 2), c = b.clone(); c.rotation.y = -Math.PI / 2; g.add(c);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(2.4, 11, 20, 1, true).translate(0, -5.5, 0).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffe9bd', transparent: true, opacity: .1, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })); beam.position.set(0, .8, 2.6); g.add(beam);
  return g;
}
