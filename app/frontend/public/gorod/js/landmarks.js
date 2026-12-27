// ДК Железнодорожников и парк с катком: сделаны по фото и видео с места
import * as THREE from 'three';
export function landmarks(ctx) {
const { scene, D, tex, glow, lam, add, geo, tint, merge, wallGeo, flatCap, glowing, lights, BIRCH } = ctx;
const night = false, m4 = new THREE.Matrix4(); let lampMat;
const T = {
  dk: tex(256, 640, (g, w, h) => {   // ДК Железнодорожников from the photo: turquoise walls, white trim, cream podium with arched vents
    g.fillStyle = '#36c3bc'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e9d9a6'; g.fillRect(0, h - 100, w, 100);                              // podium
    g.fillStyle = '#1f8f8a'; g.beginPath(); g.arc(128, h - 30, 40, Math.PI, 0); g.fill(); g.fillRect(88, h - 30, 80, 30);
    g.fillStyle = '#ffffff'; g.fillRect(0, h - 112, w, 14);                                  // balustrade rail
    for (let x = 6; x < w; x += 18) g.fillRect(x, h - 112, 8, -26);
    g.fillRect(0, h - 140, w, 6);
    g.fillRect(0, 0, w, 34); g.fillRect(0, 280, w, 14);                                       // cornice, band between floors
    g.fillRect(0, 0, 16, h - 112); g.fillRect(w - 16, 0, 16, h - 112);                       // pilasters
    const frame = (x, y, ww, hh, arch) => { g.fillStyle = '#ffffff'; g.fillRect(x - 10, y - 10, ww + 20, hh + 20); if (arch) { g.beginPath(); g.arc(x + ww / 2, y, ww / 2 + 10, Math.PI, 0); g.fill(); }
      const gr = g.createLinearGradient(x, y, x, y + hh); gr.addColorStop(0, '#6f8fa6'); gr.addColorStop(1, '#30495c'); g.fillStyle = gr; g.fillRect(x, y, ww, hh); if (arch) { g.beginPath(); g.arc(x + ww / 2, y, ww / 2, Math.PI, 0); g.fill(); }
      g.fillStyle = '#ffffff'; g.fillRect(x + ww / 2 - 2, y, 4, hh); g.fillRect(x, y + hh * .4, ww, 4); };
    frame(88, 110, 80, 130, true); frame(88, 340, 80, 140, false);
  }),
};
const G = { dk: glow(256, 640, [[88, 70, 80, 170], [88, 340, 80, 140]]) };
function dkDetail() {
  const P = { 8: [-163.6, 62.2], 9: [-144.4, 77.9], 10: [-134.6, 65.9], 13: [-130.1, 48.6], 14: [-118.4, 34.4], 17: [-103.5, 28.4], 18: [-95.0, 17.9], 19: [-114.9, 1.5] };
  const V = (a) => new THREE.Vector2(a[0], a[1]);
  const f = V(P[14]).sub(V(P[13])).normalize(), n = new THREE.Vector2(-f.y, f.x).multiplyScalar(-1);   // along the facade, and out of it (to the park)
  if (n.dot(new THREE.Vector2(.77, .64)) < 0) n.negate();
  const M = V(P[13]).add(V(P[14])).multiplyScalar(.5);
  const at = (u, v) => M.clone().add(f.clone().multiplyScalar(u)).add(n.clone().multiplyScalar(v));
  const yaw = Math.atan2(n.x, n.y);                                       // object +z looks out of the facade
  const W = lam({ color: '#ffffff' }), TQ = lam({ color: '#36c3bc' }), CREAM = lam({ color: '#e9d9a6' }), GOLD = new THREE.MeshPhongMaterial({ color: '#d9a92b', shininess: 80, specular: '#fff2b0' });
  const box = (u, v, y, w, d, h, mat, cast = true) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); const c = at(u, v); m.position.set(c.x, y + h / 2, c.y); m.rotation.y = yaw; m.castShadow = cast; m.receiveShadow = true; scene.add(m); return m; };
  const cyl = (u, v, y, r, h, mat) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, h, 12), mat); const c = at(u, v); m.position.set(c.x, y + h / 2, c.y); m.castShadow = true; scene.add(m); return m; };
  const posts = (u0, v0, u1, v1, y, step = .45) => { const L = Math.hypot(u1 - u0, v1 - v0), k = Math.max(1, Math.round(L / step)); for (let i = 0; i <= k; i++) cyl(u0 + (u1 - u0) * i / k, v0 + (v1 - v0) * i / k, y, .09, .75, W); box((u0 + u1) / 2, (v0 + v1) / 2, y + .75, Math.abs(u1 - u0) + .25, Math.abs(v1 - v0) + .25, .14, W, false); };

  { const sq = new THREE.Mesh(new THREE.CircleGeometry(1, 48).scale(34, 30, 1).rotateX(-Math.PI / 2), lam({ color: '#d3d8dd', side: THREE.DoubleSide })); const c = at(0, 24); sq.position.set(c.x, .035, c.y); sq.rotation.y = yaw; sq.receiveShadow = true; scene.add(sq); }
  // the wings stand two metres above the main block, with a white cornice and a balustrade on top
  const wing = (a, b, depthPt, label) => {
    const A = V(P[a]), B = V(P[b]), D = V(P[depthPt]), back = D.clone().sub(A);
    const q = [A, B, B.clone().add(back), D].map(v => [v.x, v.y]);
    const ring = THREE.ShapeUtils.isClockWise(q.map(v => new THREE.Vector2(v[0], v[1]))) ? q : q.slice().reverse();
    const bw = { p: ring, k: 'dk', h: 15.5 };
    add(wallGeo(bw), lam({ map: T.dk, emissiveMap: G.dk, emissive: new THREE.Color('#fff'), emissiveIntensity: night ? 1 : 0 }), { cast: true, pick: true }).material && glowing.push(scene.children[scene.children.length - 1].material);
    add(flatCap(ring, 15.5), lam({ color: '#dfe3e6' }), { cast: true, pick: true });
    add(wallGeo({ p: ring, k: 'shed', h: .9 }).translate(0, 15.5, 0), W, { cast: true });
    // white frame, tall window and the gold medallion on the front of the wing
    const mid = A.clone().add(B).multiplyScalar(.5), u = mid.clone().sub(M).dot(f), v = mid.clone().sub(M).dot(n) + .12;
    box(u, v, 4.5, 4.2, .3, 10, W); box(u, v + .1, 5.2, 2.6, .3, 5.2, lam({ color: '#c79a3a' }));
    const med = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, .25, 28).rotateX(Math.PI / 2), GOLD); const c = at(u, v + .35); med.position.set(c.x, 12.4, c.y); med.rotation.y = yaw; scene.add(med);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.15, .16, 8, 28), W); rim.position.copy(med.position); rim.rotation.y = yaw; scene.add(rim);
  };
  wing(9, 10, 8, 'sw'); wing(17, 18, 19, 'ne');

  // central loggia: five arches upstairs, six columns downstairs, white entablature and attic balustrade
  const L = 18.4;
  box(0, .2, 2.3, L, .4, 1, W, false);                                    // floor slab line
  for (let i = 0; i < 6; i++) cyl(-L / 2 + 1.2 + i * (L - 2.4) / 5, .9, 2.3, .38, 4.4, W);
  box(0, .9, 6.7, L, 1.2, .7, W);                                          // beam over the columns
  for (let i = 0; i < 6; i++) box(-L / 2 + 1.2 + i * (L - 2.4) / 5, .35, 7.4, 1.1, .5, 4.2, W);   // pilasters between the arches
  const archTex = tex(512, 256, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#ffffff'; for (let i = 0; i < 5; i++) { const x = 18 + i * 99, ww = 80; g.fillRect(x - 10, 0, ww + 20, h); }
    g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 5; i++) { const x = 18 + i * 99, ww = 80; g.beginPath(); g.moveTo(x, h); g.lineTo(x, 70); g.arc(x + ww / 2, 70, ww / 2, Math.PI, 0); g.lineTo(x + ww, h); g.fill(); } });
  const arches = new THREE.Mesh(new THREE.PlaneGeometry(L - 1.2, 4.2), new THREE.MeshLambertMaterial({ map: archTex, transparent: true, alphaTest: .5, side: THREE.DoubleSide }));
  { const c = at(0, .62); arches.position.set(c.x, 9.5, c.y); arches.rotation.y = yaw; scene.add(arches); }
  box(0, -.4, 7.4, L - 1.5, .3, 4.2, lam({ color: '#25343f' }), false);  // dark loggia behind the arches
  box(0, .7, 11.6, L + .6, 1.4, 1, W);                                      // entablature
  posts(-L / 2, 1.2, L / 2, 1.2, 12.6, .5);                                 // attic balustrade

  // podium terrace with arched vents and a balustrade, wide stair and two pedestals with obelisks
  const ventTex = tex(512, 128, (g, w, h) => { g.fillStyle = '#e9d9a6'; g.fillRect(0, 0, w, h); g.fillStyle = '#2ba39d'; for (let x = 20; x < w; x += 64) { g.beginPath(); g.moveTo(x, h - 20); g.lineTo(x, 70); g.arc(x + 20, 70, 20, Math.PI, 0); g.lineTo(x + 40, h - 20); g.fill(); } g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, 10); });
  ventTex.repeat.set(6, 1);
  const terr = new THREE.Mesh(new THREE.BoxGeometry(44, 2.3, 7), [CREAM, CREAM, lam({ color: '#d8dde2' }), CREAM, lam({ map: ventTex }), CREAM]);
  { const c = at(0, 1.4); terr.position.set(c.x, 1.15, c.y); terr.rotation.y = yaw; terr.castShadow = terr.receiveShadow = true; scene.add(terr); }
  posts(-22, 4.9, -7.2, 4.9, 2.3); posts(7.2, 4.9, 22, 4.9, 2.3);
  for (let i = 0; i < 9; i++) box(0, 5 + i * .7, 0, 14, .7, 2.3 - i * .255, i % 2 ? lam({ color: '#c9ced3' }) : lam({ color: '#d5d9dd' }), false);
  for (const s of [-8.2, 8.2]) { box(s, 4.3, 2.3, 1.4, 1.4, 1.2, TQ); box(s, 4.3, 3.5, 1.6, 1.6, .2, W); const ob = new THREE.Mesh(new THREE.ConeGeometry(.45, 2.6, 4), TQ); const c = at(s, 4.3); ob.position.set(c.x, 5, c.y); ob.rotation.y = yaw + Math.PI / 4; ob.castShadow = true; scene.add(ob); }
}

function signTex(text, bg, fg, w = 512, h = 128) { return tex(w, h, g => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `800 ${h * .55}px Manrope, system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4); }); }
function park() {
  // the rink is the old fountain plaza: a tripod of white lattice trusses with a ring on top, garlands from the ring to poles on the fence
  const ANG = -33 * Math.PI / 180, C = new THREE.Vector3(27.2, 0, 14.1), RX = 34, RZ = 24, CAFE = [5, -7], SCREEN = [16, -14];
  const rot = (x, z) => [C.x + x * Math.cos(ANG) + z * Math.sin(ANG), C.z - x * Math.sin(ANG) + z * Math.cos(ANG)];   // plaza frame → world
  const ice = new THREE.Mesh(new THREE.CircleGeometry(1, 64).scale(RX, RZ, 1).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ color: '#dfeef8', shininess: 70, specular: '#ffffff', side: THREE.DoubleSide }));
  ice.position.set(C.x, .1, C.z); ice.rotation.y = ANG; ice.receiveShadow = true; scene.add(ice);
  // lattice fence round the ice
  const fenceTex = tex(256, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = '#2b3036'; g.lineWidth = 5; g.strokeRect(2, 2, w - 4, h - 4); g.lineWidth = 3; for (let x = -h; x < w + h; x += 22) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h, h); g.stroke(); g.beginPath(); g.moveTo(x + h, 0); g.lineTo(x, h); g.stroke(); } });
  const fpos = [], fuv = [], fidx = [], N = 96; let u = 0;
  for (let i = 0; i <= N; i++) { const t = i / N * Math.PI * 2, [x, z] = rot(Math.cos(t) * (RX + .3), Math.sin(t) * (RZ + .3)); if (i) { const [px, pz] = rot(Math.cos((i - 1) / N * Math.PI * 2) * (RX + .3), Math.sin((i - 1) / N * Math.PI * 2) * (RZ + .3)); u += Math.hypot(x - px, z - pz) / 4.5; } fpos.push(x, 0, z, x, 1.2, z); fuv.push(u, 0, u, 1); if (i) { const k = (i - 1) * 2; fidx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
  add(geo(fpos, fuv, fidx), lam({ map: fenceTex, transparent: true, alphaTest: .4, side: THREE.DoubleSide }), { cast: true });
  // trusses
  const parts = [], up = new THREE.Vector3(0, 1, 0);
  const bar = (a, b, r = .07) => { const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), 5); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.clone().normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); parts.push(g); };
  const truss = (a, b, w) => {   // square lattice beam from a to b
    const d = b.clone().sub(a), n = Math.max(2, Math.round(d.length() / 1.1)), s1 = new THREE.Vector3().crossVectors(d, Math.abs(d.y) / d.length() > .9 ? new THREE.Vector3(1, 0, 0) : up).normalize().multiplyScalar(w / 2), s2 = new THREE.Vector3().crossVectors(d, s1).normalize().multiplyScalar(w / 2);
    const corner = [s1.clone().add(s2), s1.clone().sub(s2), s1.clone().negate().sub(s2), s1.clone().negate().add(s2)];
    for (const c of corner) bar(a.clone().add(c), b.clone().add(c), .09);
    for (let i = 0; i < n; i++) { const p = a.clone().lerp(b, i / n), q = a.clone().lerp(b, (i + 1) / n); for (let k = 0; k < 4; k++) bar(p.clone().add(corner[k]), q.clone().add(corner[(k + 1) % 4]), .05); }
  };
  const top = C.clone().setY(13), feet = [198, 4, 87].map(a => { const r = a * Math.PI / 180; return new THREE.Vector3(C.x + Math.cos(r) * 18, 1.3, C.z + Math.sin(r) * 18); });
  for (const f of feet) { const dir = f.clone().sub(top).setY(0).normalize(); truss(f, top.clone().add(dir.multiplyScalar(3.4)), 1.1); }
  truss(C.clone().setY(0), C.clone().setY(11), .8);
  const ringG = new THREE.TorusGeometry(3.6, .12, 6, 40).rotateX(Math.PI / 2); parts.push(ringG.clone().translate(C.x, 13, C.z), ringG.clone().scale(.8, 1, .8).translate(C.x, 11.2, C.z));
  for (let i = 0; i < 12; i++) { const t = i / 12 * Math.PI * 2; bar(new THREE.Vector3(C.x + Math.cos(t) * 3.6, 13, C.z + Math.sin(t) * 3.6), new THREE.Vector3(C.x + Math.cos(t) * 2.9, 11.2, C.z + Math.sin(t) * 2.9), .05); }
  add(merge(parts.map(g => g.toNonIndexed())), lam({ color: '#f4f6f8' }), { cast: true });
  // white blocks with benches under the legs, a green ring round the tower
  for (const f of feet) {
    const blk = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.3, 2.6), lam({ color: '#f1f3f5' })); blk.position.set(f.x, .65, f.z); blk.castShadow = blk.receiveShadow = true; scene.add(blk);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(3.4, .12, 3.4), lam({ color: '#5b4636' })); bench.position.set(f.x, .5, f.z); scene.add(bench);
  }
  const ringBed = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, .5, 32, 1, true), lam({ color: '#2f5a3a', side: THREE.DoubleSide })); ringBed.position.set(C.x + 4, .25, C.z - 1); scene.add(ringBed);
  // poles on the fence and garlands from the ring down to them
  const bulbPts = [], poleG = [];
  for (let i = 0; i < 16; i++) {
    const t = i / 16 * Math.PI * 2, [px, pz] = rot(Math.cos(t) * (RX + 1), Math.sin(t) * (RZ + 1));
    poleG.push(new THREE.CylinderGeometry(.08, .1, 6, 6).translate(px, 3, pz));
    const a = new THREE.Vector3(C.x + Math.cos(Math.atan2(pz - C.z, px - C.x)) * 3.6, 13, C.z + Math.sin(Math.atan2(pz - C.z, px - C.x)) * 3.6), b = new THREE.Vector3(px, 5.8, pz);
    for (let k = 1; k < 22; k++) { const f = k / 22, p = a.clone().lerp(b, f); p.y -= Math.sin(f * Math.PI) * 1.6; bulbPts.push(p); }
  }
  for (let i = 0; i < 40; i++) { const t = i / 40 * Math.PI * 2; bulbPts.push(new THREE.Vector3(C.x + Math.cos(t) * 3.6, 13.15, C.z + Math.sin(t) * 3.6)); }
  for (const f of feet) for (let k = 1; k < 16; k++) bulbPts.push(f.clone().lerp(top, k / 16).add(new THREE.Vector3(0, .5, 0)));
  add(merge(poleG), lam({ color: '#f4f6f8' }));
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.16, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffd9a0' }), bulbPts.length);
  bulbPts.forEach((p, i) => { m4.makeTranslation(p.x, p.y, p.z); bulbs.setMatrixAt(i, m4); }); scene.add(bulbs);
  const glowLight = new THREE.PointLight('#ffcf8a', 0, 90, 1.4); glowLight.position.set(C.x, 10, C.z); scene.add(glowLight); lights.push(glowLight);
  // two white domed tents and two tinsel trees beside the rink, as in the video
  for (const [x, z] of [[0, 54], [13, 60]]) {
    const tent = new THREE.Mesh(new THREE.SphereGeometry(6, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, .75, 1), lam({ color: '#f7f9fb', transparent: true, opacity: .92 })); tent.position.set(x, 0, z); tent.castShadow = tent.receiveShadow = true; scene.add(tent);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(6, .08, 4, 30, Math.PI), lam({ color: '#c9ced3' })); arch.position.set(x, 0, z); scene.add(arch);
  }
  // the city New Year tree on the round bed in front of the ДК, and the shell stage beside it (from the drone video)
  const TREE = [-37, 73], STAGE = [-22, 57];
  const big = new THREE.Group();
  const crown = new THREE.Mesh(new THREE.ConeGeometry(5.5, 18, 16), lam({ color: '#2c5f48', flatShading: true })); crown.position.y = 9.5; crown.castShadow = true; big.add(crown);
  const gold = [], blue = [];
  for (let i = 0; i < 320; i++) { const f = i / 320, y = 1 + f * 17, r = (1 - (y - .5) / 18.5) * 5.5 + .08, a = i * .42; gold.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); }
  for (let i = 0; i < 22; i++) { const y = 2.5 + (i % 7) * 2.1, r = (1 - (y - .5) / 18.5) * 5.5 + .15, a = i * 2.39; blue.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); }
  const dot = (pts, geo, color) => { const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color }), pts.length); const m = new THREE.Matrix4(); pts.forEach((p, i) => { m.makeTranslation(p.x, p.y, p.z); im.setMatrixAt(i, m); }); big.add(im); };
  dot(gold, new THREE.SphereGeometry(.13, 5, 3), '#ffcf6a'); dot(blue, new THREE.IcosahedronGeometry(.55, 0), '#3d6bff');
  const topStar = new THREE.Mesh(new THREE.OctahedronGeometry(1.1), new THREE.MeshBasicMaterial({ color: '#ffd34d' })); topStar.position.y = 19.2; big.add(topStar);
  const fenceRing = new THREE.Mesh(new THREE.TorusGeometry(7, .1, 6, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffc94d' })); fenceRing.position.y = 1.1; big.add(fenceRing);
  for (let i = 0; i < 36; i++) { const t = i / 36 * Math.PI * 2, post = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, 1.1, 4), new THREE.MeshBasicMaterial({ color: '#ffc94d' })); post.position.set(Math.cos(t) * 7, .55, Math.sin(t) * 7); big.add(post); }
  big.position.set(TREE[0], 0, TREE[1]); scene.add(big);
  const treeLight = new THREE.PointLight('#ffcf8a', 0, 45, 1.4); treeLight.position.set(TREE[0], 6, TREE[1]); scene.add(treeLight); lights.push(treeLight);
  const stage = new THREE.Group(), face = Math.atan2(TREE[0] - STAGE[0], TREE[1] - STAGE[1]);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(14, 1, 9), lam({ color: '#cfd4d9' })); floor.position.set(0, .5, 0); floor.castShadow = floor.receiveShadow = true; stage.add(floor);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(7.5, 28, 14, Math.PI / 2, Math.PI, 0, Math.PI / 2), lam({ color: '#e6eaee', side: THREE.DoubleSide })); shell.position.set(0, 1, -1); shell.castShadow = true; stage.add(shell);
  for (let k = 1; k < 7; k++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(7.55, .12, 4, 20, Math.PI / 2), lam({ color: '#9aa4ae' })); rib.rotation.set(0, Math.PI / 2 + k / 7 * Math.PI, 0); rib.rotation.order = 'YXZ'; rib.rotateZ(0); rib.position.set(0, 1, -1); stage.add(rib); }
  stage.position.set(STAGE[0], 0, STAGE[1]); stage.rotation.y = face; scene.add(stage);
  ctx.cafe(CAFE, ANG);
  const lamps = [], pt = []; let seed = 11; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const r of D.roads) {
    if (r.w > 2.5) continue;
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1], b = r.pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
      for (let s = 3; s < len; s += 7) {
        const x = a[0] + (b[0] - a[0]) * s / len, z = a[1] + (b[1] - a[1]) * s / len;
        if (Math.hypot(x, z) > 320 || ctx.keep(x, z) || Math.hypot(x - 27.2, z - 14.1) < 37 || Math.hypot(x - 6.5, z - 57) < 14 || Math.hypot(x - 5, z + 7) < 9 || Math.hypot(x + 37, z - 73) < 11 || Math.hypot(x + 22, z - 57) < 10 || Math.hypot(x + 105, z - 57) < 34) continue;
        if (Math.round(s / 7) % 3 === 0) lamps.push([x + nx * 1.6, z + nz * 1.6]);
        const sd = rand() < .5 ? -1 : 1, o = 3 + rand() * 4; pt.push([x + nx * sd * o, z + nz * sd * o, rand()]);
      }
    }
  }
  const q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const lm = new THREE.InstancedMesh(merge([tint(new THREE.CylinderGeometry(.07, .09, 4.2, 6).translate(0, 2.1, 0), '#2f3439'), tint(new THREE.SphereGeometry(.32, 8, 6).translate(0, 4.3, 0), '#fff4c2')].map(g => g.toNonIndexed())), lam({ vertexColors: true, emissive: '#2a2410' }), lamps.length); lampMat = lm.material;
  lamps.forEach((l, i) => { m4.compose(v.set(l[0], 0, l[1]), q, sc.set(1, 1, 1)); lm.setMatrixAt(i, m4); }); scene.add(lm);
  const tm = new THREE.InstancedMesh(BIRCH, lam({ vertexColors: true, flatShading: true }), pt.length); tm.castShadow = true;
  pt.forEach((t, i) => { const k = .75 + t[2] * .45; m4.compose(v.set(t[0], 0, t[1]), q, sc.set(k, k, k)); tm.setMatrixAt(i, m4); }); scene.add(tm);
}


// основной корпус ДК
for (const b of D.buildings.filter(q => q.k === 'dk')) {
  const wall = lam({ map: T.dk, emissiveMap: G.dk, emissive: '#ffffff', emissiveIntensity: 0, side: THREE.DoubleSide }); glowing.push(wall);
  add(wallGeo(b), wall, { cast: true }); add(flatCap(b.p, b.h - .4), lam({ color: '#eef3fb', side: THREE.DoubleSide }), { cast: true });
}
park(); dkDetail();
return { lampMat };
}
