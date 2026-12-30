// Люди: агенты с суставами и прохожие, которых двигает видеокарта
import * as THREE from 'three';
import { Kit, paintMat, mat, merge } from './kit.js';

const SKIN = '#e3b08f';
const cloth = mat({ vertexColors: true, roughness: .8 });

export function makeAgent(look) {
  const g = new THREE.Group(), part = (kit, x, y, z, parent = g) => { const m = kit.mesh(cloth); m.position.set(x, y, z); parent.add(m); return m; };
  const { coat, trim, pants = '#2b3240', boots = '#33261f', hat = 'beanie', hair = '#3a2a22', woman } = look;
  const hips = new THREE.Group(); hips.position.y = .92; g.add(hips);
  // куртка: силуэт вращения с поясом и воротником
  const body = new Kit().lathe([[0, -.1], [.235, -.1], [.25, -.06], [.222, .1], [woman ? .185 : .205, .2], [.225, .36], [.232, .46], [.19, .56], [.1, .62], [0, .63]], coat, 0, 0, 0, { s: [1, 1, .74] })
    .tor(.236, .022, trim, 0, -.07, 0, { rx: Math.PI / 2, s: [1, 1, .76] }).tor(.2, .016, trim, 0, .19, 0, { rx: Math.PI / 2, s: [1, .8, 1] })
    .box(.018, .62, .02, '#f0f0f0', 0, -.04, .17).tor(.105, .052, look.scarf || trim, 0, .6, .01, { rx: Math.PI / 2 }).box(.1, .24, .03, look.scarf || trim, .06, .33, .165, { rz: .08 })
    .box(.11, .1, .02, trim, -.12, .02, .165).box(.11, .1, .02, trim, .12, .02, .165);
  if (look.apron) body.box(.3, .5, .02, look.apron, 0, -.1, .185).box(.2, .2, .02, look.apron, 0, .36, .172);
  part(body, 0, 0, 0, hips);
  const head = new THREE.Group(); head.position.y = .74; hips.add(head);
  const h = new Kit().cyl(.055, .06, .12, SKIN, 0, -.13, 0).add(new THREE.SphereGeometry(.118, 22, 18), SKIN, 0, .06, 0, { s: [.9, 1.12, .98] })
    .add(new THREE.SphereGeometry(.022, 10, 8), '#d99c7c', 0, .045, .118, { s: [.8, 1.1, 1] }).box(.052, .009, .012, '#a8574b', 0, -.012, .105).cap(.014, .01, SKIN, -.108, .05, 0).cap(.014, .01, SKIN, .108, .05, 0);
  for (const s of [-.042, .042]) h.ball(.0165, '#ffffff', s, .078, .099).ball(.0095, '#2a1d17', s, .078, .1125).box(.042, .008, .012, hair, s, .108, .106, { rz: -s * 2 });
  h.add(new THREE.SphereGeometry(.124, 20, 12, 0, 7, 0, 1.75), hair, 0, .07, -.014, { rx: -.42 });
  if (woman) h.cap(.05, .16, hair, -.09, -.05, -.05).cap(.05, .16, hair, .09, -.05, -.05).cap(.07, .15, hair, 0, -.05, -.08);
  if (hat === 'beanie') h.add(new THREE.SphereGeometry(.133, 20, 12, 0, 7, 0, 1.42), trim, 0, .083, -.008, { rx: -.1 }).tor(.127, .024, look.brim || '#f2efe9', 0, .102, 0, { rx: Math.PI / 2 - .06 }).ball(.038, look.brim || '#f2efe9', 0, .235, -.02);
  if (hat === 'chef') h.cyl(.122, .118, .1, '#ffffff', 0, .1, 0).add(new THREE.SphereGeometry(.15, 18, 12), '#ffffff', 0, .24, 0, { s: [1, .62, 1] });
  if (hat === 'felt') h.add(new THREE.ConeGeometry(.15, .24, 20), '#d9cdb8', 0, .23, 0).cyl(.165, .185, .03, '#c9bba2', 0, .105, 0, { n: 20 });
  if (hat === 'cap') h.add(new THREE.SphereGeometry(.13, 20, 10, 0, 7, 0, 1.45), trim, 0, .085, 0).add(new THREE.CylinderGeometry(.1, .1, .012, 18, 1, false, -1.57, 3.14), trim, 0, .115, .08, { rx: .12 });
  if (look.headset) h.tor(.135, .011, '#23262b', 0, .09, 0).cyl(.034, .034, .03, '#23262b', -.125, .05, 0, { rz: Math.PI / 2 }).cyl(.034, .034, .03, '#23262b', .125, .05, 0, { rz: Math.PI / 2 }).cap(.006, .1, '#23262b', .09, .01, .07, { rx: 1.2 });
  if (look.glasses) for (const s of [-.042, .042]) h.tor(.029, .004, '#23262b', s, .078, .118);
  part(h, 0, 0, 0, head);
  const limb = (x, y, up, low, r, c1, c2, end) => {
    const a = new THREE.Group(); a.position.set(x, y, 0); hips.add(a); part(new Kit().cap(r, up - r, c1, 0, -up / 2, 0), 0, 0, 0, a);
    const b = new THREE.Group(); b.position.y = -up; a.add(b); part(end(new Kit().cap(r * .88, low - r, c2, 0, -low / 2, 0)), 0, 0, 0, b); return [a, b];
  };
  const foot = k => k.side([[-.075, 0], [.17, 0], [.18, .05], [.1, .1], [.065, .16], [-.07, .16]], .12, boots, 0, -.5, 0, .02, { ry: -Math.PI / 2 }).cyl(.076, .07, .12, boots, 0, -.4, 0);
  const hand = k => k.cyl(.052, .056, .05, look.brim || '#f2efe9', 0, -.27, 0).add(new THREE.SphereGeometry(.05, 12, 10), look.gloves || '#2f3540', 0, -.31, .008, { s: [.8, 1.15, 1] }).cap(.016, .03, look.gloves || '#2f3540', .03, -.29, .035);
  const [legL, kneeL] = limb(-.095, -.02, .43, .44, .082, pants, pants, foot), [legR, kneeR] = limb(.095, -.02, .43, .44, .082, pants, pants, foot);
  const [armL, elbL] = limb(-.25, .5, .29, .27, .058, coat, coat, hand), [armR, elbR] = limb(.25, .5, .29, .27, .058, coat, coat, hand);
  const r = { g, hips, head, legL, legR, kneeL, kneeR, armL, armR, elbL, elbR };
  g.traverse(o => { o.frustumCulled = false; }); return r;
}
const ease = (o, k, v, a) => { o.rotation[k] += (v - o.rotation[k]) * a; };
// позы агента
export function pose(r, state, t, dt) {
  const a = 1 - Math.exp(-dt * 11), set = (al, ar, el, er, zl = .09, zr = -.09) => { ease(r.armL, 'x', al, a); ease(r.armR, 'x', ar, a); ease(r.elbL, 'x', el, a); ease(r.elbR, 'x', er, a); ease(r.armL, 'z', -zl, a); ease(r.armR, 'z', -zr, a); };
  const legs = (l, q, kl, kr) => { ease(r.legL, 'x', l, a); ease(r.legR, 'x', q, a); ease(r.kneeL, 'x', kl, a); ease(r.kneeR, 'x', kr, a); };
  let y = .92, headY = Math.sin(t * .7) * .25, headX = 0;
  if (state === 'walk') { const s = Math.sin(t * 8.4); legs(-s * .62, s * .62, Math.max(0, -Math.cos(t * 8.4)) * .9 + .06, Math.max(0, Math.cos(t * 8.4)) * .9 + .06); set(s * .55, -s * .55, -.45, -.45); y += Math.abs(Math.cos(t * 8.4)) * .035 - .02; headY = 0; }
  else {
    legs(0, 0, 0, 0);
    if (state === 'type') { set(-.62 + Math.sin(t * 13) * .03, -.62 + Math.cos(t * 11) * .03, -1.02 + Math.sin(t * 17) * .07, -1.02 + Math.cos(t * 15) * .07, -.12, .12); headX = .28; headY = Math.sin(t * .9) * .1; }
    else if (state === 'phone') { set(-.1, -1.1, -.15, -2.05, .09, .1); headY = -.12; }
    else if (state === 'wave') { set(-.05, -.1, -.1, -.35, .1, 2.55 + Math.sin(t * 7) * .24); headY = 0; }
    else if (state === 'joy') { const j = Math.abs(Math.sin(t * 6)); y += j * .2; set(-.1, -.1, -.3, -.3, 2.5, -2.5 + 5); legs(-.2 * j, .15 * j, .5 * j, .4 * j); }
    else { set(Math.sin(t * 1.3) * .05, -Math.sin(t * 1.3) * .05, -.18, -.18); y += Math.sin(t * 1.6) * .006; }
  }
  r.hips.position.y += (y - r.hips.position.y) * a; ease(r.head, 'y', headY, a * .4); ease(r.head, 'x', headX, a * .5);
}

// толпа: ноги и руки качает шейдер, поэтому сотни прохожих почти ничего не стоят
export function crowd(count, uTime) {
  const tag = (kit, v) => { const g = kit.geo(); g.setAttribute('swing', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2).map((_, i) => v[i % 2]), 2)); return g; };
  const g = merge([
    tag(new Kit().add(new THREE.LatheGeometry([[0, .72], [.23, .72], [.21, 1], [.225, 1.32], [.07, 1.53]].map(p => new THREE.Vector2(...p)), 8), '#ffffff', 0, 0, 0, { s: [1, 1, .74] }).add(new THREE.SphereGeometry(.115, 7, 5), SKIN, 0, 1.63, 0, { s: [.9, 1.1, 1] }).add(new THREE.SphereGeometry(.132, 7, 4, 0, 7, 0, 1.5), '#59616c', 0, 1.65, -.01), [0, 0]),
    ...[[-1, -.095], [1, .095]].map(([s, x]) => tag(new Kit().cyl(.08, .065, .78, '#2c323c', x, .08, 0, { n: 6 }).box(.12, .1, .26, '#2a211c', x, 0, .04), [s, .86])),
    ...[[1, -.26], [-1, .26]].map(([s, x]) => tag(new Kit().cyl(.06, .05, .56, '#ffffff', x, .84, 0, { n: 5 }), [s * .8, 1.38])),
  ]);
  const m = mat({ vertexColors: true, roughness: .85 });
  m.onBeforeCompile = s => {
    s.uniforms.uT = uTime;
    s.vertexShader = 'attribute vec2 swing;uniform float uT;\n' + s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed=position;
      if(swing.x!=0.){float an=sin(uT*7.+float(gl_InstanceID)*1.9)*.5*swing.x;float c=cos(an),n=sin(an);vec2 q=vec2(transformed.y-swing.y,transformed.z);transformed.y=q.x*c-q.y*n+swing.y;transformed.z=q.x*n+q.y*c;}`);
  };
  const im = new THREE.InstancedMesh(g, m, count); im.frustumCulled = false; im.castShadow = false;
  const COAT = ['#2d3a4c', '#7b2f38', '#3f5a48', '#b98a4a', '#4a4f58', '#c9c2b6', '#5b4a72', '#2a6f86', '#a0522d', '#1f2329'];
  for (let i = 0; i < count; i++) im.setColorAt(i, new THREE.Color(COAT[i % 10])); return im;
}
