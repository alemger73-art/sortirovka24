// Сортировка: дома, улицы, станция. Всё по настоящей карте (scene.json)
import * as THREE from 'three';
import { rng, merge, mat, tex, glow, geo, tint, centre, inPoly, ribbon, flatCap, Kit, paintMat, glossMat, facades, snowTex, roadTex, softTex } from './kit.js';
import { landmarks } from './landmarks.js';

const CELL = 600, SPOT = 220, NEAR = 1500;   // участок для домов и участок для мелочей
const ROOFS = ['#7d3a30', '#3f6582', '#456b57', '#6b6f76', '#8a5236', '#50606e'];

export function buildWorld(scene, D, LOW, keep) {
  const F = facades(), R = rng(31), chunks = new Map(), spots = new Map(), glowing = [], lights = [], smokeTops = [], lampSpots = [];
  const chunk = (x, z) => {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL), k = i + ':' + j;
    if (!chunks.has(k)) { const g = new THREE.Group(); scene.add(g); chunks.set(k, { g, x: (i + .5) * CELL, z: (j + .5) * CELL, walls: new Map(), roof: [], snow: [], ao: [] }); }
    return chunks.get(k);
  };
  const addMesh = (group, g, m, cast = false) => { if (!g) return null; const q = new THREE.Mesh(g, m); q.castShadow = cast; q.receiveShadow = true; group.add(q); return q; };
  const spot = (x, z) => { const i = Math.floor(x / SPOT), j = Math.floor(z / SPOT), k = i + ':' + j; if (!spots.has(k)) spots.set(k, { x: (i + .5) * SPOT, z: (j + .5) * SPOT, inst: new Map() }); return spots.get(k); };
  const put = (key, x, z, y = 0, ry = 0, s = 1, color) => { const I = spot(x, z).inst; if (!I.has(key)) I.set(key, []); I.get(key).push([x, y, z, ry, s, color]); };

  // ───── быстрый поиск домов и дорог рядом
  const hashB = new Map(), hashR = new Map(), H = 12, key = (x, z) => Math.floor(x / H) + ':' + Math.floor(z / H);
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  D.buildings.forEach((b, i) => {
    const xs = b.p.map(p => p[0]), zs = b.p.map(p => p[1]);
    for (let x = Math.floor((Math.min(...xs) - 2) / H); x <= Math.floor((Math.max(...xs) + 2) / H); x++) for (let z = Math.floor((Math.min(...zs) - 2) / H); z <= Math.floor((Math.max(...zs) + 2) / H); z++) push(hashB, x + ':' + z, i);
  });
  const lines = [...D.roads.map(r => [r.pts, r.w]), ...D.rails.map(r => [r.pts, 5])];
  lines.forEach(([pts, w], id) => { for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6); if (Math.min(Math.hypot(...a), Math.hypot(...b)) > 3200) continue; for (let k = 0; k <= n; k++) push(hashR, key(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n), [id, a, b, w]); } });
  const inside = (x, z, r = .4) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dz]) => (hashB.get(key(x + dx, z + dz)) || []).some(i => inPoly(x + dx, z + dz, D.buildings[i].p)));
  const roadGap = (x, z, skip = -1) => {
    let best = 99; const i = Math.floor(x / H), j = Math.floor(z / H);
    for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const [id, a, b, w] of hashR.get((i + u) + ':' + (j + v)) || []) {
      if (id === skip) continue; const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) - w / 2);
    }
    return best;
  };
  const free = (x, z, r) => { for (let q = 0; q < 70; q += 2) for (let a = 0; a < 16; a++) { const px = x + Math.cos(a / 8 * Math.PI) * q, pz = z + Math.sin(a / 8 * Math.PI) * q; if (!inside(px, pz, r) && !inside(px, pz, r * .6) && roadGap(px, pz) > r * .7) return [px, pz]; } return [x, z]; };

  // ───── земля
  const snowMap = snowTex(); snowMap.repeat.set(420, 420);
  const snowMat = mat({ map: snowMap });
  addMesh(scene, new THREE.PlaneGeometry(18000, 18000).rotateX(-Math.PI / 2), snowMat);
  const AREA = { paved: '#c3c8d2', pitch: '#dde4ec', water: '#a9c3d6', school: '#e2e0dc', yard: '#d5d6d9' }, zones = {};
  for (const a of D.areas) { const p = a.p.slice(0, -1); if (p.length > 2 && AREA[a.k]) (zones[a.k] ||= []).push(flatCap(p, .03)); }
  for (const k in zones) addMesh(scene, merge(zones[k]), mat({ color: AREA[k], side: THREE.DoubleSide, roughness: k === 'water' ? .3 : .95 }));
  const decal = (o, n) => mat({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n, ...o });
  const small = [], big = [], walk = [];
  for (const r of D.roads) (r.w < 4 ? walk : r.w >= 7 ? big : small).push(ribbon(r.pts, r.w + (r.w < 4 ? .8 : 2), .05 + (r.w >= 7 ? .03 : 0), 9));
  const order = (m, n) => { if (m) m.renderOrder = n; };
  order(addMesh(scene, merge(walk), decal({ map: roadTex(1), roughness: .95, color: '#ffffff', opacity: .55 }), false), 1); order(addMesh(scene, merge(small), decal({ map: roadTex(1), roughness: .9 }), false), 2); order(addMesh(scene, merge(big), decal({ map: roadTex(2), roughness: .62 }), false), 3);
  const zebra = [];
  for (const c of D.crossings || []) for (let k = -3; k <= 3; k++) zebra.push(new THREE.PlaneGeometry(3.6, .5).rotateX(-Math.PI / 2).translate(0, .12, k * 1.05).rotateY(-c.a).translate(c.x, 0, c.z));
  order(addMesh(scene, merge(zebra), decal({ color: '#eef1f6' }, 4), false), 4);

  // ───── дома
  const wallRing = (b, rep, h, u0, v0, tone) => {
    const pos = [], uv = [], col = [], idx = [], c = new THREE.Color(tone); let u = u0;
    b.p.forEach((a, i) => {
      const q = b.p[(i + 1) % b.p.length], len = Math.hypot(q[0] - a[0], q[1] - a[1]), u2 = u + Math.max(1, Math.round(len / rep[0] * 4)) / 4, k = pos.length / 3;
      for (const [y, s] of [[0, .5], [Math.min(1, h * .3), .92], [h, 1]]) { pos.push(a[0], y, a[1], q[0], y, q[1]); uv.push(u, v0 + y / rep[1], u2, v0 + y / rep[1]); for (let n = 0; n < 2; n++) col.push(c.r * s, c.g * s, c.b * s); }
      for (const o of [0, 2]) idx.push(k + o, k + o + 1, k + o + 3, k + o, k + o + 3, k + o + 2); u = u2;
    });
    const g = geo(pos, uv, idx); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g;
  };
  const wallGeo = (b, h = b.h) => tint(wallRing({ p: b.p }, b.k === 'dk' ? [5, 13] : [4, 3], h, 0, 0, '#fff'), '#fff');
  const quad = (a, b, c, d) => { const L = a.distanceTo(b) / 2, S = b.distanceTo(c) / 2; return geo([...a, ...b, ...c, ...d], [0, 0, L, 0, L, S, 0, S], [0, 2, 1, 0, 3, 2]); };
  const V = (p, y) => new THREE.Vector3(p[0], y, p[1]), white = g => tint(g, '#ffffff');
  const gable = (b, c, tone, wallTone) => {
    let q = b.q; if (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) < Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1])) q = [q[1], q[2], q[3], q[0]];
    const m = centre(q), len = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) || 1, wid = Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]) || 1, rise = Math.min(3.2, Math.max(1.3, wid * .36));
    const ax = [(q[1][0] - q[0][0]) / len, (q[1][1] - q[0][1]) / len], bx = [(q[2][0] - q[1][0]) / wid, (q[2][1] - q[1][1]) / wid];
    const at = (u, w, y) => new THREE.Vector3(m[0] + ax[0] * u + bx[0] * w, y, m[1] + ax[1] * u + bx[1] * w);
    const side = (eave, end, lift, y0) => { const L = len / 2 + end, W = wid / 2 + eave, drop = rise * eave / (wid / 2); return [-1, 1].map(s => s < 0 ? quad(at(-L, -W, y0 - drop + lift), at(L, -W, y0 - drop + lift), at(L, 0, y0 + rise + lift), at(-L, 0, y0 + rise + lift)) : quad(at(L, W, y0 - drop + lift), at(-L, W, y0 - drop + lift), at(-L, 0, y0 + rise + lift), at(L, 0, y0 + rise + lift))); };
    c.roof.push(...side(.55, .45, .06, b.h).map(g => tint(g, tone)));
    // снежная шапка: отступает от края, у неё есть толщина
    c.snow.push(...side(.2 - b.v * .5, .3, .3, b.h).map(white));
    const W = wid / 2 + .2 - b.v * .5, L = len / 2 + .3, e = rise * (.2 - b.v * .5) / (wid / 2), y = b.h - e;
    for (const s of [-1, 1]) c.snow.push(white(quad(at(-s * L, s * W, y + .04), at(s * L, s * W, y + .04), at(s * L, s * W, y + .3), at(-s * L, s * W, y + .3))));
    const ends = [];
    for (const s of [-1, 1]) { const [A, B, C] = [at(s * len / 2, -wid / 2, b.h), at(s * len / 2, wid / 2, b.h), at(s * len / 2, 0, b.h + rise)]; ends.push(tint(geo([...A, ...B, ...C], [0, 0, 1, 0, .5, 1], [0, 1, 2]), wallTone)); }
    c.roof.push(...ends);
    if (b.k === 'house' && b.v < .75) { const p = at(len * .2, wid * .14, b.h + rise * .9); c.roof.push(tint(new THREE.BoxGeometry(.62, 1.7, .62).translate(p.x, p.y, p.z), '#a3604a')); c.snow.push(white(new THREE.BoxGeometry(.8, .16, .8).translate(p.x, p.y + .93, p.z))); smokeTops.push([p.x, p.y + 1.1, p.z]); }
  };
  const ring = (p, out) => { const m = centre(p); return p.map(q => { const d = Math.hypot(q[0] - m[0], q[1] - m[1]) || 1; return [q[0] + (q[0] - m[0]) / d * out, q[1] + (q[1] - m[1]) / d * out]; }); };
  D.buildings.forEach(b => {
    const [x, z] = centre(b.p), c = chunk(x, z), far = Math.hypot(x, z), kind = b.k === 'apart' ? 'panel' : b.k === 'public' ? 'mid' : b.k;
    if (kind === 'dk') return;      // ДК собран отдельно
    const set = F[kind] || F.house, n = Math.floor(b.v * 9973) % set.length, [m, w, h] = set[n], tone = ['#ffffff', '#f2ece4', '#e8eef2', '#fff4e4'][Math.floor(b.v * 41) % 4];
    if (!c.walls.has(m)) c.walls.set(m, []);
    const parapet = b.r === 'flat' ? .7 : 0;
    c.walls.get(m).push(wallRing(b, [w, kind === 'panel' ? b.h : h], b.h + parapet, Math.floor(b.v * 8) / 4, 0, tone));
    if (b.r === 'gable') gable(b, c, ROOFS[Math.floor(b.v * 97) % 6], kind === 'house' ? ['#d8d0bf', '#9c5a42', '#97ad9f', '#c4a262'][n] : '#cfc6b6');
    else c.snow.push(white(flatCap(b.p, b.h + .15)), white(flatCap(ring(b.p, .12), b.h + parapet + .02).translate(0, -.72 * (parapet ? 1 : 0), 0)));
    if (far < 2600) { const o = ring(b.p, 1.9), pos = [], col = [], idx = []; b.p.forEach((p, i) => { pos.push(p[0], .1, p[1], o[i][0], .1, o[i][1]); col.push(.08, .1, .2, .5, .08, .1, .2, 0); const j = (i + 1) % b.p.length; idx.push(i * 2, i * 2 + 1, j * 2, i * 2 + 1, j * 2 + 1, j * 2); }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); c.ao.push(g.toNonIndexed()); }
    if (b.k !== 'apart' || far > NEAR + 500) return;
    // пятиэтажка: балконы, подъезды с козырьками, выходы на крышу, антенны
    const e = b.p.map((p, i) => [p, b.p[(i + 1) % b.p.length]]).map(([p, q]) => [p, q, Math.hypot(q[0] - p[0], q[1] - p[1])]).sort((p, q) => q[2] - p[2]).slice(0, 2);
    e.forEach(([p, q, len], sd) => {
      if (len < 18) return;
      const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len; let nx = dz, nz = -dx; if (inPoly((p[0] + q[0]) / 2 + nx, (p[1] + q[1]) / 2 + nz, b.p)) { nx = -nx; nz = -nz; } const ry = Math.atan2(nx, nz);
      for (let s = 5; s < len - 4; s += 6.4) for (let f = 1; f < 5; f++) if ((Math.round(s / 6.4) + sd) % 2) put('balcony' + Math.floor(R() * 3), p[0] + dx * s + nx * .55, p[1] + dz * s + nz * .55, f * 3 + .15, ry);
      if (!sd) for (let s = 8; s < len - 4; s += 15) put('porch', p[0] + dx * s + nx, p[1] + dz * s + nz, 0, ry);
      for (let s = 9; s < len; s += 15) if (sd) { const X = p[0] + dx * s - nx * 5, Z = p[1] + dz * s - nz * 5; if (inside(X, Z)) put(R() < .5 ? 'vent' : 'antenna', X, Z, b.h, ry); }
    });
  });

  const wood = new Kit().box(2.3, 1.5, .06, '#8a6b50', 0, .1, 0).box(2.34, .08, .12, '#6e5440', 0, 1.2, .02).box(2.36, .16, .22, '#f4f7fc', 0, 1.6, 0).box(.14, 1.75, .14, '#5d4838', -1.15, 0, 0);
  const metal = new Kit(); metal.box(2.36, 1.62, .05, '#ffffff', 0, .08, 0).box(2.36, .14, .2, '#f4f7fc', 0, 1.7, 0).box(.12, 1.8, .12, '#8d9298', -1.17, 0, 0); for (let i = 0; i < 9; i++) metal.box(.07, 1.6, .05, '#d5d8dc', -1.05 + i * .26, .09, .04);
  const balcony = c => { const k = new Kit().box(3, .16, 1.1, '#d5d2cb', 0, 0, 0).box(3, 1, .07, c, 0, .16, .52).box(.07, 1, 1.05, c, -1.47, .16, 0).box(.07, 1, 1.05, c, 1.47, .16, 0).box(3.06, .1, .2, '#f4f7fc', 0, 1.16, .5); for (let i = 0; i < 8; i++) k.box(.05, 1, .03, '#ffffff', -1.3 + i * .37, .16, .57); return k; };
  const car = () => { const k = new Kit();
    k.side([[-2.15, .32], [2.1, .32], [2.18, .62], [1.95, .84], [1.1, .95], [-1.75, .98], [-2.18, .86]], 1.76, '#ffffff', 0, 0, 0, .09, { ry: -Math.PI / 2 });
    k.side([[-1.72, .95], [1, .93], [.42, 1.43], [-1.12, 1.46]], 1.5, '#1b2530', 0, 0, 0, .1, { ry: -Math.PI / 2 }).side([[-1.16, 1.44], [.44, 1.41], [.36, 1.5], [-1.06, 1.54]], 1.36, '#f1f5fb', 0, 0, 0, .04, { ry: -Math.PI / 2 });
    for (const x of [-.8, .8]) for (const z of [-1.32, 1.36]) k.cyl(.34, .34, .24, '#16181c', x, .22, z, { rz: Math.PI / 2, n: 18 }).cyl(.2, .2, .26, '#b9bec6', x, .21, z, { rz: Math.PI / 2, n: 10 });
    for (const x of [-.62, .62]) k.box(.42, .14, .06, '#fff3d0', x, .66, 2.2).box(.4, .13, .06, '#d3222a', x, .72, -2.22);
    return k.box(.5, .12, .04, '#e9ecef', 0, .42, 2.24).box(.06, .1, .16, '#16181c', 0, .5, 2.2); };
  const pine = new Kit().cyl(.16, .28, 1.6, '#5b4536', 0, 0, 0, { n: 7 });
  for (let i = 0; i < 6; i++) { const r = 2.3 - i * .34; pine.add(new THREE.ConeGeometry(r, 2, 11), i % 2 ? '#2f5145' : '#28473d', 0, 1.9 + i * 1.12, 0, { ry: i }).add(new THREE.ConeGeometry(r * .82, 1.05, 11), '#eef3fb', 0, 2.42 + i * 1.12, 0, { ry: i }); }
  const lamp = new Kit().cyl(.07, .13, 7.6, '#5a626c', 0, 0, 0, { n: 8 }).cyl(.05, .06, 1.9, '#5a626c', .8, 6.72, 0, { rz: -1.3, n: 7 }).box(.7, .12, .28, '#5a626c', 1.8, 7.82, 0).box(.72, .05, .3, '#f4f7fc', 1.8, 7.94, 0);
  // вагоны станции
  const bogies = k => { for (const z of [-4.4, 4.4]) { k.box(2, .5, 2.8, '#24282e', 0, .55, z); for (const w of [-.95, .95]) for (const x of [-.8, .8]) k.cyl(.47, .47, .16, '#2f343b', x, .4, z + w, { rz: Math.PI / 2, n: 14 }); } return k.box(2.6, .35, 13, '#2d3239', 0, 1, 0).box(.4, .4, .9, '#24282e', 0, 1, 6.8).box(.4, .4, .9, '#24282e', 0, 1, -6.8); };
  const gondola = bogies(new Kit()).box(3.05, 2.1, 12.8, '#ffffff', 0, 1.35, 0).box(2.8, .35, 12.4, '#2a2b2e', 0, 3.3, 0); for (let i = 0; i < 8; i++) gondola.box(3.2, 2.1, .16, '#d8d8d8', 0, 1.35, -5.9 + i * 1.69); gondola.add(new THREE.SphereGeometry(1, 14, 8), '#eef3fb', 0, 3.5, 2.8, { s: [1.3, .42, 2.9] }).add(new THREE.SphereGeometry(1, 14, 8), '#e4eaf3', 0, 3.5, -3, { s: [1.3, .4, 2.8] });
  const tank = bogies(new Kit()).cyl(1.42, 1.42, 11, '#ffffff', 0, -2.9, 0, { rx: Math.PI / 2, n: 24 }); tank.parts.pop(); tank.add(new THREE.CapsuleGeometry(1.42, 9.4, 6, 24), '#ffffff', 0, 2.75, 0, { rx: Math.PI / 2 }).cyl(.55, .55, .5, '#c9ccd1', 0, 4.05, 0).box(1.2, .1, 6, '#eef3fb', 0, 4.12, 3.2).tor(1.44, .05, '#4a4f56', 0, 2.75, 3).tor(1.44, .05, '#4a4f56', 0, 2.75, -3).box(.5, 2.6, .06, '#4a4f56', 1.35, 1.4, 0);
  const boxcar = bogies(new Kit()).box(2.95, 2.75, 12.8, '#ffffff', 0, 1.35, 0).add(new THREE.CylinderGeometry(1.48, 1.48, 12.9, 20, 1, false, 0, Math.PI), '#eef3fb', 0, 4.1, 0, { rx: -Math.PI / 2, rz: Math.PI / 2, s: [.32, 1, 1] }); boxcar.parts.pop(); boxcar.box(3.05, .3, 12.9, '#eef3fb', 0, 4.1, 0).box(2.2, .22, 12.9, '#f4f7fc', 0, 4.4, 0).box(3.08, 2.4, 2.3, '#d9d9d9', 0, 1.5, 0); for (let i = 0; i < 6; i++) boxcar.box(3.06, 2.7, .1, '#dcdcdc', 0, 1.36, (i < 3 ? -6 : 1.9) + (i % 3) * 2);
  const hopper = bogies(new Kit()).side([[-6, 4], [6, 4], [6, 2.6], [2.4, 1.3], [-2.4, 1.3], [-6, 2.6]], 3, '#ffffff', 0, 0, 0, .04, { ry: -Math.PI / 2 }); for (let i = 0; i < 9; i++) hopper.box(3.1, 1.4, .1, '#dadada', 0, 2.6, -5.6 + i * 1.4); hopper.box(2.6, .3, 11.8, '#eef3fb', 0, 3.98, 0);
  const mast = new Kit().box(.3, 8.6, .3, '#8a9099', 3, 0, 0).box(3.6, .12, .12, '#8a9099', 1.4, 7.5, 0).box(.1, .7, .1, '#a9573f', -.1, 6.7, 0).cyl(.04, .04, 3.8, '#8a9099', 1.4, 6, 0, { rz: 1.2, n: 5 });
  const birch = birchKit(false);
  const glossy = glossMat.clone(); glossy.color.set('#ffffff');
  const KIND = {
    balcony0: [balcony('#b7a48b').geo(), paintMat], balcony1: [balcony('#8fa6b8').geo(), paintMat], balcony2: [balcony('#c3bfb8').geo(), paintMat],
    porch: [new Kit().box(3, .22, 2.2, '#b9b5ae', 0, 2.7, .1).box(3.1, .2, 2.3, '#f4f7fc', 0, 2.92, .1).box(.16, 2.7, .16, '#8f8b85', -1.3, 0, 1).box(.16, 2.7, .16, '#8f8b85', 1.3, 0, 1).box(1.4, 2.3, .12, '#5a4a42', 0, .2, -.92).box(2.4, .25, 1.8, '#b9b5ae', 0, 0, .2).geo(), paintMat],
    vent: [new Kit().box(1.3, 1.5, 1, '#b5a596', 0, 0, 0).box(1.5, .2, 1.2, '#f4f7fc', 0, 1.5, 0).geo(), paintMat],
    antenna: [new Kit().cyl(.03, .04, 3, '#70757c', 0, 0, 0, { n: 5 }).box(1.4, .04, .04, '#70757c', 0, 2.8, 0).box(1, .04, .04, '#70757c', 0, 2.5, 0).geo(), paintMat],
    fence0: [wood.geo(), paintMat], fence1: [metal.geo(), paintMat], car: [car().geo(), glossy], pine: [pine.geo(), paintMat], birch: [birch, paintMat], lamp: [lamp.geo(), paintMat],
    gondola: [gondola.geo(), paintMat], tank: [tank.geo(), glossy], boxcar: [boxcar.geo(), paintMat], hopper: [hopper.geo(), paintMat], mast: [mast.geo(), paintMat],
    bank: [new THREE.IcosahedronGeometry(1, 1).scale(1.1, .42, 3.2), mat({ color: '#eef3fb', roughness: .95 })],
  };

  // упрощённые копии для дальнего плана
  const wagonLow = body => { const k = new Kit().box(2.6, .9, 13, '#2d3239', 0, .4, 0); body(k); return k.geo(); };
  const FAR = {
    gondola: wagonLow(k => k.box(3.1, 2.1, 12.8, '#ffffff', 0, 1.35, 0).box(2.7, .4, 11, '#dfe5ee', 0, 3.4, 0)), boxcar: wagonLow(k => k.box(3, 2.8, 12.8, '#ffffff', 0, 1.35, 0).box(2.8, .4, 12.9, '#eef3fb', 0, 4.1, 0)),
    hopper: wagonLow(k => k.box(3, 2.6, 12, '#ffffff', 0, 1.4, 0).box(2.6, .3, 11.8, '#eef3fb', 0, 4, 0)), tank: wagonLow(k => k.add(new THREE.CylinderGeometry(1.42, 1.42, 12, 9), '#ffffff', 0, 2.75, 0, { rx: Math.PI / 2 })),
    car: new Kit().box(1.75, .65, 4.3, '#ffffff', 0, .32, 0).box(1.5, .5, 2.4, '#1b2530', 0, .95, -.3).box(1.4, .1, 2, '#f1f5fb', 0, 1.45, -.3).geo(),
    pine: (() => { const k = new Kit(); for (let i = 0; i < 3; i++) k.add(new THREE.ConeGeometry(2.3 - i * .65, 3.2, 7), i % 2 ? '#3d5e52' : '#28473d', 0, 2.4 + i * 2.1, 0).add(new THREE.ConeGeometry(1.7 - i * .5, 1.5, 7), '#eef3fb', 0, 3.3 + i * 2.1, 0); return k.geo(); })(),
    birch: birchKit(true), bank: new THREE.IcosahedronGeometry(1, 0).scale(1.1, .42, 3.2),
  };

  // ───── улицы: фонари, заборы, деревья, сугробы, машины
  const FENCE = ['#ffffff', '#6f93ad', '#7f9f86', '#a86f5a', '#c9b08a'], CARS = ['#f2f4f6', '#23272d', '#9aa3ad', '#7f2024', '#27466f', '#c9ced4', '#3c5444', '#d9d2c4'];
  const parkClear = (x, z) => !keep(x, z) && Math.hypot(x - 20, z - 26) > 62 && Math.hypot(x + 105, z - 57) > 46;
  D.roads.forEach((r, id) => {
    if (r.w < 4) return; let left = 0;
    for (let i = 1; i < r.pts.length; i++) {
      const [a, b] = [r.pts[i - 1], r.pts[i]], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < .5) continue;
      const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len; if (Math.hypot(a[0], a[1]) > NEAR + 200) continue;
      for (const s of [-1, 1]) {
        const at = (t, o) => [a[0] + dx * t - dz * o * s, a[1] + dz * t + dx * o * s], face = Math.atan2(dz * s, -dx * s);
        if (r.w >= 7 && s > 0) for (let t = 16 - left % 34; t < len; t += 34) if (t > 0) { const [x, z] = at(t, r.w / 2 + 1.6); if (roadGap(x, z, id) > .6 && !inside(x, z)) { put('lamp', x, z, 0, Math.atan2(-dx, -dz) + (s > 0 ? 0 : Math.PI)); lampSpots.push([x + dz * 1.8, 7.7, z - dx * 1.8]); } }
        if (r.w < 8) for (let t = 1.2; t < len; t += 2.36) { const [x, z] = at(t, r.w / 2 + 3.4); if (roadGap(x, z, id) < 2.2 || inside(x, z, 1)) continue; const [hx, hz] = at(t, r.w / 2 + 14), near = hashB.get(key(hx, hz)) || []; if (near.some(q => ['house', 'shed'].includes(D.buildings[q].k))) { const side = Math.floor((Math.floor(t / 23) + id) % 2); put('fence' + side, x, z, 0, Math.atan2(-dz, dx), 1, side ? FENCE[(id + Math.floor(t / 23)) % 5] : null); } }
        for (let t = 3 + R() * 8; t < len; t += 9 + R() * 12) { const [x, z] = at(t, r.w / 2 + 2.3 + R() * 1.2); if (!keep(x, z) && roadGap(x, z, id) > 2 && !inside(x, z, 2) && parkClear(x, z)) put(R() < .24 ? 'pine' : 'birch', x, z, 0, R() * 6, .7 + R() * .6); }
        if (Math.hypot(a[0], a[1]) < 750) for (let t = 2; t < len; t += 5.2) { const [x, z] = at(t, r.w / 2 + 1); if (roadGap(x, z, id) > 1 && !inside(x, z, 1.4)) put('bank', x, z, 0, Math.atan2(dx, dz), .55 + R() * .6); }
        if (r.w < 9 && Math.hypot(a[0], a[1]) < 1200) for (let t = 8 + R() * 30; t < len; t += 26 + R() * 60) { const [x, z] = at(t, r.w / 2 + .2); if (roadGap(x, z, id) > 2.6 && !inside(x, z, 2) && parkClear(x, z)) put('car', x, z, 0, Math.atan2(dx, dz) + (R() < .5 ? Math.PI : 0), 1, CARS[Math.floor(R() * 8)]); }
      }
      left += len;
    }
  });

  // ───── станция: пути, вагоны, контактная сеть
  const bed = [], steel = [], wire = [], WAG = { gondola: ['#7a4332', '#5f3a30', '#4f6a55', '#7d6a58'], tank: ['#c9ced4', '#3a3f46', '#a8652f', '#dfe3e8'], boxcar: ['#8a4a33', '#75402f', '#5c6f7c'], hopper: ['#8f959c', '#b9a06a', '#6e7d6b'] };
  const sleeperTex = tex(256, 256, (g, w, h) => { g.fillStyle = '#b9bcc4'; g.fillRect(0, 0, w, h); for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(${R() < .5 ? '95,88,84' : '240,244,250'},${R() * .5})`; g.fillRect(R() * w, R() * h, 4, 4); } g.fillStyle = '#5d544e'; for (let y = 6; y < h; y += 32) g.fillRect(44, y, 168, 14); });
  const offset = (pts, o) => pts.map((p, i) => { const q = pts[Math.min(i + 1, pts.length - 1)], s = pts[Math.max(i - 1, 0)], dx = q[0] - s[0], dz = q[1] - s[1], l = Math.hypot(dx, dz) || 1; return [p[0] - dz / l * o, p[1] + dx / l * o]; });
  D.rails.forEach((r, id) => {
    bed.push(ribbon(r.pts, 4.4, .12, 5)); for (const s of [-.76, .76]) { steel.push(ribbon(offset(r.pts, s), .14, .34)); }
    const P = polyline(r.pts); if (P.L < 160) return;
    const near = r.pts.some(p => Math.hypot(...p) < 1900); if (!near) return;
    const main = P.L > 2600;
    if (main) for (let s = 20; s < P.L; s += 55) { const [x, z, dx, dz] = P.at(s); if (Math.hypot(x, z) < 2300) { put('mast', x, z, 0, Math.atan2(dx, dz)); } }
    if (main) wire.push(ribbon(r.pts, .06, 6.7), ribbon(r.pts, .05, 7.6));
    if (P.L > 4000 || id % 5 === 0) return;     // эти пути свободны для движения
    for (let s = 40 + R() * 120; s < P.L - 40;) {
      const kind = ['gondola', 'tank', 'boxcar', 'gondola', 'hopper'][Math.floor(R() * 5)], n = 4 + Math.floor(R() * 14);
      for (let i = 0; i < n && s < P.L - 40; i++, s += 14.3) { const [x, z, dx, dz] = P.at(s); if (Math.hypot(x, z) < 1700) put(kind, x, z, .3, Math.atan2(dx, dz), 1, WAG[kind][Math.floor(R() * WAG[kind].length)]); }
      s += 40 + R() * 190;
    }
  });
  order(addMesh(scene, merge(bed), decal({ map: sleeperTex }, 5), false), 5); addMesh(scene, merge(steel), mat({ color: '#8d929a', metalness: .85, roughness: .3, side: THREE.DoubleSide })); addMesh(scene, merge(wire), new THREE.MeshBasicMaterial({ color: '#4d545d', side: THREE.DoubleSide }));

  // ───── собрать участки
  const roofMat = mat({ vertexColors: true, roughness: .5, metalness: .25, side: THREE.DoubleSide }), capMat = mat({ map: snowMap.clone(), vertexColors: true, roughness: .95, side: THREE.DoubleSide }), aoMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, side: THREE.DoubleSide });
  capMat.map.repeat.set(.4, .4);
  for (const set of Object.values(F)) for (const [m] of set) glowing.push(m);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), C3 = new THREE.Color(), details = [];
  const RANGE = { gondola: 1150, tank: 1150, boxcar: 1150, hopper: 1150, mast: 700, pine: 620, birch: 430, lamp: 520, car: 330, bank: 200, antenna: 260, vent: 420, porch: 330, fence0: 400, fence1: 400 };
  const spotMeshes = c => {
    for (const [k, list] of c.inst) {
    const [g, m] = KIND[k], im = new THREE.InstancedMesh(g, m, list.length); im.castShadow = !['bank', 'antenna'].includes(k); im.receiveShadow = true; im.userData.cast = im.castShadow;
    list.forEach(([x, y, z, ry, s, color], i) => { im.setMatrixAt(i, M.compose(P3.set(x, y, z), Q.setFromAxisAngle(UP, ry), S3.setScalar(s))); im.setColorAt(i, C3.set(color || '#ffffff')); });
    im.computeBoundingSphere(); scene.add(im); details.push([im, c.x, c.z, RANGE[k] || 480, k, g, FAR[k]]);
  }
  };
  for (const c of chunks.values()) {
    for (const [m, list] of c.walls) addMesh(c.g, merge(list), m, true);
    addMesh(c.g, merge(c.roof), roofMat, true); addMesh(c.g, merge(c.snow), capMat, true); order(addMesh(c.g, merge(c.ao), aoMat), 6);
    c.walls = c.roof = c.snow = c.ao = null;
  }
  for (const c of spots.values()) spotMeshes(c);
  const ctx = { scene, D, tex, glow, lam: mat, geo, merge, tint, flatCap: (p, y) => flatCap(p, y), wallGeo, glowing, lights, BIRCH: birch, add: (g, m, o = {}) => addMesh(scene, g, m, o.cast), cafe: () => {}, keep };
  const marks = landmarks(ctx);

  // свет фонарей — одним облаком точек
  const lampGeo = new THREE.BufferGeometry(); lampGeo.setAttribute('position', new THREE.Float32BufferAttribute(lampSpots.flat(), 3));
  const lampGlow = new THREE.Points(lampGeo, new THREE.PointsMaterial({ map: softTex, color: '#ffc37a', size: 7, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); lampGlow.frustumCulled = false; scene.add(lampGlow);
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(24, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softTex, color: '#ffa850', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -8 }), lampSpots.length);
  lampSpots.forEach((p, i) => pools.setMatrixAt(i, M.makeTranslation(p[0], .2, p[2]))); pools.frustumCulled = false; pools.renderOrder = 7; scene.add(pools);

  return {
    F, chunks, details, smokeTops, glowing, lights, inside, roadGap, free, KIND, FAR, carGeo: KIND.car[0], carMat: glossy, lampMat: marks.lampMat,
    // дальние участки прячем, средние показываем упрощёнными
    cull(eye, x, z, far, k) {
      for (const c of chunks.values()) c.g.visible = Math.hypot(c.x - x, c.z - z) < far + 430;
      for (const [m, cx, cz, r, , near, low] of details) {
        const d = Math.hypot(cx - eye.x, eye.y, cz - eye.z); m.visible = d < r * k + 150; if (!m.visible) continue;
        if (low) m.geometry = d < 190 * k ? near : low; m.castShadow = d < 420 && m.userData.cast;
      }
    },
    evening(k) { for (const m of glowing) m.emissiveIntensity = k * 1.25; lampGlow.material.opacity = k * .95; pools.material.opacity = k * .4; for (const l of lights) l.intensity = k * 260; marks.lampMat.emissive.set(k > .3 ? '#ffc878' : '#2a2410'); },
  };
}

// голое зимнее дерево в инее
function birchKit(simple) {
  const R = rng(5), k = new Kit(), up = new THREE.Vector3(0, 1, 0);
  const limb = (a, d, len, r, n) => {
    const b = a.clone().addScaledVector(d, len), g = new THREE.CylinderGeometry(r * .5, r, len, n < 1 ? 8 : n < 2 ? 5 : 3, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d));
    k.add(g, ['#d9d3cb', '#8f8379', '#a9a3a3', '#dfe6f0'][n], (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); if (n > (simple ? 1 : 2)) return;
    for (let i = 0, m = simple ? 4 : n ? 3 : 5; i < m; i++) { const t = (i + R() * .5) / m * Math.PI * 2, w = .5 + R() * .75; limb(a.clone().lerp(b, n ? .55 + R() * .45 : .36 + i * .12), new THREE.Vector3(Math.cos(t) * w, 1, Math.sin(t) * w).addScaledVector(d, .6).normalize(), len * (.5 + R() * .14), r * .55, n + 1); }
  };
  limb(new THREE.Vector3(), up.clone(), 4.6, .125, 0); return k.geo();
}
export function polyline(pts) {
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum[cum.length - 1];
  return { L, pts, at(s) { s = Math.max(0, Math.min(L, s)); let lo = 1, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; cum[m] < s ? lo = m + 1 : hi = m; } const a = pts[lo - 1], b = pts[lo], l = cum[lo] - cum[lo - 1] || 1, t = (s - cum[lo - 1]) / l; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / l, (b[1] - a[1]) / l]; } };
}
// дорожная сеть: кратчайший путь по настоящим улицам
export function roadNet(D) {
  const nodes = [], ids = new Map(), adj = [], node = p => { const k = Math.round(p[0]) + ':' + Math.round(p[1]); if (!ids.has(k)) { ids.set(k, nodes.length); nodes.push(p); adj.push([]); } return ids.get(k); };
  const link = (a, b) => { if (a === b) return; const l = Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]); adj[a].push([b, l]); adj[b].push([a, l]); };
  const ends = [];
  for (const r of D.roads) if (r.w >= 4) { r.pts.forEach((p, i) => { if (i) link(node(r.pts[i - 1]), node(p)); }); ends.push(node(r.pts[0]), node(r.pts[r.pts.length - 1])); }
  // на карте перекрёстки не всегда имеют общую точку: связываем пересечения и примыкания
  const segs = [], cells = new Map(), G = 40, cut = (a, b) => { const [p, q] = [nodes[a], nodes[b]], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / G) + 1, set = new Set(); for (let k = 0; k <= n; k++) set.add(Math.floor((p[0] + (q[0] - p[0]) * k / n) / G) + ':' + Math.floor((p[1] + (q[1] - p[1]) * k / n) / G)); return set; };
  adj.forEach((l, a) => l.forEach(([b]) => { if (a < b) { segs.push([a, b]); for (const c of cut(a, b)) { if (!cells.has(c)) cells.set(c, []); cells.get(c).push(segs.length - 1); } } }));
  const join = (s, x, z) => { const n = node([x, z]); link(n, segs[s][0]); link(n, segs[s][1]); return n; };
  for (const l of [...cells.values()]) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const [a, b] = segs[l[i]], [c, d] = segs[l[j]]; if (a === c || a === d || b === c || b === d) continue; const [p, q, r, t] = [nodes[a], nodes[b], nodes[c], nodes[d]], ux = q[0] - p[0], uz = q[1] - p[1], vx = t[0] - r[0], vz = t[1] - r[1], k = ux * vz - uz * vx; if (Math.abs(k) < 1e-6) continue;
    const m = ((r[0] - p[0]) * vz - (r[1] - p[1]) * vx) / k, n = ((r[0] - p[0]) * uz - (r[1] - p[1]) * ux) / k; if (m >= 0 && m <= 1 && n >= 0 && n <= 1) { const x = p[0] + ux * m, z = p[1] + uz * m; join(l[i], x, z); join(l[j], x, z); }
  }
  for (const e of new Set(ends)) { const [x, z] = nodes[e], I = Math.floor(x / G), J = Math.floor(z / G); let bd = 22, hit = null; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const s of cells.get((I + i) + ':' + (J + j)) || []) { const [a, b] = segs[s]; if (a === e || b === e) continue; const p = nodes[a], q = nodes[b], dx = q[0] - p[0], dz = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(p[0] + dx * t - x, p[1] + dz * t - z); if (d < bd) { bd = d; hit = [s, p[0] + dx * t, p[1] + dz * t]; } } if (hit) link(e, join(...hit)); }
  const comp = new Int32Array(nodes.length).fill(-1); let top = 0, size = 0;
  nodes.forEach((_, i) => { if (comp[i] >= 0) return; const st = [i]; comp[i] = i; let n = 0; while (st.length) { const u = st.pop(); n++; for (const [v] of adj[u]) if (comp[v] < 0) { comp[v] = i; st.push(v); } } if (n > size) { size = n; top = i; } });
  const near = (x, z) => { let b = 0, bd = 1e9; nodes.forEach((p, i) => { if (comp[i] !== top) return; const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd) { bd = d; b = i; } }); return b; };
  return (x0, z0, x1, z1) => {
    const s = near(x0, z0), t = near(x1, z1), dist = new Map([[s, 0]]), prev = new Map(), heap = [[0, s]], done = new Set();
    while (heap.length) {
      const [, u] = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= heap[i][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } }
      if (u === t) break; if (done.has(u)) continue; done.add(u);
      for (const [v, l] of adj[u]) { const d = dist.get(u) + l; if (d < (dist.get(v) ?? 1e9)) { dist.set(v, d); prev.set(v, u); let i = heap.push([d + Math.hypot(nodes[v][0] - nodes[t][0], nodes[v][1] - nodes[t][1]), v]) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } } }
    }
    const path = []; for (let n = t; n !== undefined; n = prev.get(n)) path.unshift(nodes[n]);
    return [[x0, z0], ...path, [x1, z1]];
  };
}
