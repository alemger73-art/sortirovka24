import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Kit, softTex, paintMat, lampMat, merge, rng } from './kit.js';
import { buildWorld, polyline, roadNet } from './world.js';
import { makeAgent, pose, crowd } from './people.js';
import { cafe, workplace, courierCar } from './places.js';
import { AGENTS } from './agents.js';
import { DemoOrders, liveOrders, statusText } from './orders.js';

const $ = id => document.getElementById(id), LIVE = document.documentElement.dataset.mode === 'live';
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, touch = matchMedia('(pointer:coarse)').matches;
// качество графики: чем ниже, тем меньше деталей. Подбирается само, выбор кнопкой запоминается
const QUALITY = [
  { label: 'минимум', dpr: .65, k: .3, crowd: 16, snow: 0, far: 750, fps: 30 },
  { label: 'лёгкая', dpr: 1, k: .5, crowd: 40, snow: 500, far: 1100, fps: 30 },
  { label: 'средняя', dpr: 1.1, k: .75, crowd: 90, snow: 1500, far: 1700, fps: 60, shadow: true },
  { label: 'высокая', dpr: 1.6, k: 1, crowd: 170, snow: 3600, far: 2600, fps: 60, shadow: true, lights: true, post: true },
], store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
const rnd = (a, b) => a + Math.random() * (b - a), byId = Object.fromEntries(AGENTS.map(a => [a.id, a])), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
// вход тот же, что на сайте: берём первый токен, которому сервер открывает раздел
let owner = ''; const token = () => owner, tokens = () => { try { return [...new Set(['_sp924_token', 'token', 'account_token'].map(k => localStorage.getItem(k)).filter(Boolean))]; } catch { return []; } };
const say = t => { $('waitText').textContent = t; };

async function loadScene() {
  let r = null; const inline = document.getElementById('scene');
  // карта может лежать прямо в странице (сжатая) — тогда отдельный файл не нужен
  if (inline) { const bytes = Uint8Array.from(atob(inline.textContent.trim()), c => c.charCodeAt(0)); return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()); }
  if (LIVE) { for (const t of tokens()) { r = await fetch('/api/v1/gorod/scene', { headers: { Authorization: 'Bearer ' + t } }); if (r.ok) { owner = t; break; } } if (!owner) throw new Error('closed'); }
  else { r = await fetch('scene.json'); if (!r.ok) throw new Error('load'); }
  const parts = [], rd = r.body.getReader(); let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; say(`Загружаю карту района, ${(n / 1048576).toFixed(1)} МБ`); }
  return JSON.parse(await new Blob(parts).text());
}

async function start() {
  const D = await loadScene(); say('Строю дома и улицы…'); await new Promise(r => setTimeout(r, 30));
  const canvas = $('view'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, .5, 7000); scene.fog = new THREE.Fog('#fff', 300, 2600);

  const saved0 = parseInt(store('gorod-quality') ?? '-1', 10);

  // ───── небо и время суток
  const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, low: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;uniform vec3 top,mid,low,sunC,sun;float h(vec2 p){return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
      void main(){vec3 v=normalize(d);float y=max(0.,v.y);vec3 c=mix(low,mid,smoothstep(0.,.22,y));c=mix(c,top,smoothstep(.16,.75,y));float s=max(0.,dot(v,normalize(sun)));c+=sunC*(pow(s,9.)*.28+pow(s,220.)*.9);
      vec2 q=v.xz/(y+.12)*1.4;float cl=n(q)*.5+n(q*2.3)*.3+n(q*5.1)*.2;c=mix(c,mix(low,vec3(1.),.35),smoothstep(.52,.86,cl)*smoothstep(.02,.2,y)*.42);gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5200, 40, 24), skyMat); sky.renderOrder = -9; scene.add(sky);
  const hemi = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(); sun.castShadow = true; sun.shadow.mapSize.setScalar(1024); sun.shadow.normalBias = .12; sun.shadow.bias = -.0004; sun.shadow.radius = 3; scene.add(hemi, sun, sun.target);
  const W = buildWorld(scene, D, false, (x, z) => AGENTS.some(a => { const [px, pz] = a.at || a.near, dx = x - px, dz = z - pz, f = dx * Math.sin(a.ry) + dz * Math.cos(a.ry), s = Math.abs(dx * Math.cos(a.ry) - dz * Math.sin(a.ry)); return Math.hypot(dx, dz) < 9 || f > 0 && f < 27 && s < 9; })); let warm = [];
  const TIME = {
    day: { label: 'День', top: '#3f74b8', mid: '#9dbfe0', low: '#e6ebf0', sunC: '#fff1d0', dir: [-.55, .42, .62], sun: ['#ffe6c0', 3.3], hemi: ['#cfe0ff', '#b9bdc8', 2.1], fog: '#d3deea', k: 0, exp: .92 },
    dusk: { label: 'Закат', top: '#2a3c78', mid: '#8a7fb0', low: '#f6b59c', sunC: '#ff9850', dir: [-.7, .2, .55], sun: ['#ffb27e', 2.9], hemi: ['#a9bcf0', '#b9b0c0', 2.2], fog: '#cfb0b8', k: .72, exp: 1.02 },
    night: { label: 'Ночь', top: '#050a1a', mid: '#101d3b', low: '#31456c', sunC: '#9fb8ff', dir: [-.4, .6, .5], sun: ['#9db7ff', .55], hemi: ['#5a78c0', '#343b54', 1.35], fog: '#16213c', k: 1, exp: 1.12 },
  };
  let time = 'dusk';
  // без теней солнце светит «сквозь» дома, поэтому делаем его слабее
  const sunPower = () => { sun.intensity = TIME[time].sun[1] * (sun.castShadow ? 1 : .62); };
  const setTime = key => {
    time = key; const t = TIME[key], u = skyMat.uniforms; for (const n of ['top', 'mid', 'low', 'sunC']) u[n].value.set(t[n]).convertLinearToSRGB().convertSRGBToLinear(); u.sun.value.set(...t.dir);
    sun.color.set(t.sun[0]); sunPower(); hemi.color.set(t.hemi[0]); hemi.groundColor.set(t.hemi[1]); hemi.intensity = t.hemi[2]; scene.fog.color.set(t.fog); renderer.toneMappingExposure = t.exp;
    W.evening(t.k); for (const l of warm) { l.intensity = l.userData.p * (.25 + t.k); l.userData.pool.material.opacity = .16 + t.k * .3; }
    $('time').textContent = t.label; shade = 0;
  };
  let shade = 0;

  // ───── кафе, рабочие места, агенты
  say('Расставляю агентов…'); await new Promise(r => setTimeout(r, 20));
  const K = cafe(scene); K.g.position.set(5, 0, -7); K.g.rotation.y = -.576; warm.push(...K.li); const stacks = [];
  const world = (g, p) => g.localToWorld(new THREE.Vector3(...p)); K.g.updateMatrixWorld(); stacks.push(world(K.g, K.stack));
  const net = roadNet(D);
  for (const a of AGENTS) {
    const [x, z] = a.at || W.free(a.near[0], a.near[1], 5); a.pos = [x, z]; const w = workplace(scene, a.id); w.g.position.set(x, 0, z); w.g.rotation.y = a.ry; w.g.updateMatrixWorld(); warm.push(...w.li); if (w.stack) stacks.push(world(w.g, w.stack));
    const h = world(w.g, [0, .1, a.id === 'ban' ? .55 : .05]); a.home = [h.x, h.z]; a.r = makeAgent(a.look); a.r.g.scale.setScalar(1.12); a.r.g.position.copy(h); a.r.g.rotation.y = a.ry; scene.add(a.r.g);
    const mail = new Kit().box(.34, .24, .03, '#fff8ec', 0, 0, 0).box(.08, .08, .035, '#c8102e', 0, .08, .002).mesh(paintMat); mail.position.set(0, 1.08, .38); mail.visible = false; a.r.g.add(mail); a.mail = mail;
    a.ring = new THREE.Mesh(new THREE.RingGeometry(2.5, 2.66, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: a.color, transparent: true, opacity: .8, depthWrite: false })); a.ring.position.set(x, .14, z); scene.add(a.ring);
    Object.assign(a, { state: 'idle', wait: rnd(1, 4), queue: [], turn: Math.floor(rnd(0, 3)), step: 0, t: 0, done: 0, say: 0, car: null });
  }

  // пятно тёплого света на снегу: заменяет настоящую лампу, когда графика лёгкая
  for (const l of warm) { const w = l.getWorldPosition(new THREE.Vector3()), m = new THREE.Mesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softTex, color: l.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); m.position.set(w.x, .35, w.z); m.renderOrder = 9; scene.add(m); l.userData.pool = m; }

  // ───── жизнь: прохожие, каток, машины, поезда, дым, снег
  const uT = { value: 0 }, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
  const place = (im, i, x, y, z, ry, s = 1) => im.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, ry), ONE.setScalar(s)));
  const folk = crowd(170, uT), skate = crowd(30, uT); scene.add(folk, skate);
  const skaters = Array.from({ length: 30 }, (_, i) => ({ a: i * 1.7, k: .4 + (i * .37 % .55), w: (.1 + (i * .13 % .1)) * (i % 6 ? 1 : -1) }));
  const cars = new THREE.InstancedMesh(W.carGeo, W.carMat, 34); cars.castShadow = true; cars.frustumCulled = false; ['#f2f4f6', '#23272d', '#9aa3ad', '#7f2024', '#27466f', '#d8b04a'].forEach((c, k) => { for (let i = k; i < 34; i += 6) cars.setColorAt(i, new THREE.Color(c)); }); scene.add(cars);
  const headGeo = new THREE.BufferGeometry(), headPos = new Float32Array(34 * 3); headGeo.setAttribute('position', new THREE.BufferAttribute(headPos, 3)); const heads = new THREE.Points(headGeo, new THREE.PointsMaterial({ map: softTex, color: '#fff0cf', size: 3.4, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); heads.frustumCulled = false; scene.add(heads);
  let frames = 0, manual = saved0 >= 0, triedUp = false; const times = [];
  let folkList = [], carList = [], lifeAt = [1e9, 0];
  const seed = (x, z) => {
    lifeAt = [x, z]; const near = r => r.pts.some(p => Math.hypot(p[0] - x, p[1] - z) < 330), walks = [], lanes = [];
    for (const r of D.roads) if (near(r)) { if (r.w >= 4) for (const s of [-1, 1]) walks.push([polyline(r.pts), s * (r.w / 2 + 1.7)]); else for (let k = 0; k < 3; k++) walks.push([polyline(r.pts), 0]); if (r.w >= 7) lanes.push(polyline(r.pts)); }
    folkList = walks.length ? Array.from({ length: 170 }, () => { const [p, o] = walks[Math.floor(Math.random() * walks.length)]; return { p, o, s: Math.random() * p.L, v: rnd(1, 1.6) * (Math.random() < .5 ? -1 : 1) }; }) : [];
    const long = lanes.filter(p => p.L > 80); carList = long.length ? Array.from({ length: 34 }, () => { const p = long[Math.floor(Math.random() * long.length)]; return { p, s: Math.random() * p.L, v: rnd(7, 12) * (Math.random() < .5 ? -1 : 1) }; }) : [];
    tops = W.smokeTops.map(t => [t, Math.hypot(t[0] - x, t[2] - z)]).sort((a, b) => a[1] - b[1]).slice(0, 46).map(t => t[0]);
  };
  const loco = new Kit(); for (const s of [0, 1]) { const f = s ? -1 : 1, z = f * 7.8; loco.side([[-7.2, .95], [7, .95], [7.35, 1.6], [7.1, 2.6], [6.5, 3.9], [-7.2, 3.95]], 3, '#1f6d7d', 0, 0, z, .12, { ry: s ? Math.PI / 2 : -Math.PI / 2 }).box(3.06, .5, 13.6, '#f0c04a', 0, 1.25, z).box(2.5, .85, .1, '#16212b', 0, 2.75, z + f * 6.95, { rx: -f * .2 }).box(2.8, .3, 13.8, '#eef3fb', 0, 3.95, z).box(3.04, .7, 1.6, '#16212b', 0, 2.65, z + f * 4.9).box(.1, 1.5, 1.5, '#9a3d32', 0, 4.3, z - f * 2, { rx: .7 }).box(2, .06, .3, '#4a4f56', 0, 5.6, z - f * 2.4); for (const w of [-4.6, -2.2, 2.2, 4.6]) for (const x of [-.8, .8]) loco.cyl(.6, .6, .16, '#23272d', x, .5, z + w, { rz: Math.PI / 2, n: 16 }); for (const x of [-.95, .95]) loco.ball(.17, '#fff6dc', x, 1.75, z + f * 7.3); loco.ball(.24, '#fff6dc', 0, 3.6, z + f * 6.75); }
  const locoGeo = loco.geo(), railsNear = D.rails.map((r, i) => [polyline(r.pts), i]).filter(([p, i]) => (p.L > 4000 || (i % 5 === 0 && p.L > 900)) && p.pts.some(q => Math.hypot(q[0] - 500, q[1] + 100) < 900)).sort((a, b) => b[0].L - a[0].L).slice(0, 4);
  const kinds = ['gondola', 'tank', 'boxcar', 'hopper'];
  const trains = railsNear.map(([p], i) => {
    const n = 26 + i * 5, color = { gondola: '#7a4332', tank: '#c9ced4', boxcar: '#8a4a33', hopper: '#8f959c' }, g = new THREE.Mesh(locoGeo, W.carMat), sets = kinds.map(k => { const m = new THREE.InstancedMesh(...W.KIND[k], n); m.frustumCulled = false; for (let q = 0; q < n; q++) m.setColorAt(q, new THREE.Color(color[k])); scene.add(m); return m; }); g.castShadow = true; scene.add(g);
    // начинаем так, чтобы состав сразу был у станции
    let best = 0, bd = 1e9; for (let s = 0; s < p.L; s += 40) { const [x, z] = p.at(s), d = Math.hypot(x - 420, z + 60); if (d < bd) { bd = d; best = s; } }
    return { p, g, sets, n, kind: Array.from({ length: n }, (_, q) => (Math.floor(q / 7) + i) % 4), s: best + 250, dir: i % 2 ? -1 : 1, v: 6 + i * 2 };
  });
  let tops = []; const PUFF = 6, smokePos = new Float32Array(46 * PUFF * 3), smokeGeo = new THREE.BufferGeometry(); smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3)); const smoke = new THREE.Points(smokeGeo, new THREE.PointsMaterial({ map: softTex, color: '#e9e6ee', size: 4, transparent: true, opacity: .42, depthWrite: false })); smoke.frustumCulled = false; scene.add(smoke);
  const puffs = stacks.flatMap(s => Array.from({ length: 9 }, (_, i) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: '#f4eef0', transparent: true, depthWrite: false })); scene.add(m); return { m, s, t: i / 9 }; }));
  const nS = calm ? 0 : 3600, snowPos = new Float32Array(nS * 3).map(() => Math.random()), snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT, c: { value: new THREE.Vector3() }, box: { value: 60 }, px: { value: 1 } }, vertexShader: 'uniform float uT,box,px;uniform vec3 c;varying float a;void main(){vec3 p=position*box;p.y-=uT*(1.3+position.x*.9);p.x+=sin(uT*.7+position.z*40.)*.6+uT*.5;p=mod(p-c,box)-box*.5+c;vec4 m=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;float d=-m.z;gl_PointSize=min(9.,(.05+position.y*.05)*px/d);a=smoothstep(1.,5.,d)*(1.-smoothstep(box*.35,box*.5,d));}', fragmentShader: 'varying float a;void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(1.,1.,1.,smoothstep(.5,.1,r)*a*.9);}' });
  const snow = new THREE.Points(snowGeo, snowMat); snow.frustumCulled = false; scene.add(snow);
  const arcs = [], sprite = (c, s, o) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: c, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending })); m.scale.setScalar(s); scene.add(m); return m; };
  const send = (from, to, color) => { const f = new THREE.Vector3(...from), t = new THREE.Vector3(...to), d = f.distanceTo(t); arcs.push({ f, t, d, k: 0, m: Array.from({ length: 14 }, (_, i) => sprite(color, (2.4 + d * .012) * (1 - i * .055), .95 - i * .062)) }); };
  const bursts = [], burst = (x, y, z, color) => { const n = 46, p = new Float32Array(n * 3), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); const m = new THREE.Points(g, new THREE.PointsMaterial({ map: softTex, color, size: 1.8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); m.position.set(x, y, z); m.frustumCulled = false; scene.add(m); bursts.push({ m, t: 0, v: Array.from({ length: n }, () => new THREE.Vector3(rnd(-1, 1), rnd(0, 1.5), rnd(-1, 1)).normalize().multiplyScalar(rnd(5, 10))) }); };

  // ───── интерфейс
  let chosen = null, film = false, follow = null; const log = [];
  for (const a of AGENTS) {
    const t = document.createElement('div'); t.className = 'tag'; t.style.setProperty('--c', a.color); t.innerHTML = '<p></p><button><i></i><span></span></button>'; t.querySelector('span').textContent = a.name; t.querySelector('button').onclick = () => select(a.id); $('tags').append(t); a.tag = t; a.bubble = t.querySelector('p');
    const c = document.createElement('button'); c.style.setProperty('--c', a.color); c.innerHTML = '<b></b><span></span>'; c.firstChild.textContent = a.name; c.lastChild.textContent = a.place; c.setAttribute('aria-pressed', 'false'); c.onclick = () => select(chosen === a.id ? null : a.id); $('dock').append(c); a.chip = c;
  }
  const signs = []; const seenSt = new Set();
  const addSign = (cls, text, x, y, z, far) => { const e = document.createElement('div'); e.className = 'sg ' + cls; e.textContent = text; $('tags').prepend(e); signs.push({ e, p: new THREE.Vector3(x, y, z), far }); return signs[signs.length - 1]; };
  for (const s of D.streets) { const k = s.n + Math.round(s.x / 260) + ':' + Math.round(s.z / 260); if (Math.hypot(s.x, s.z) < 2200 && !seenSt.has(k)) { seenSt.add(k); addSign('st', s.n, s.x, 2, s.z, 420); } }
  for (const o of D.orgs) if (!o.main && o.c !== 'other' && !/DAM ALEM/.test(o.n)) addSign('org', o.n.split(' — ')[0], o.x, (o.b >= 0 ? D.buildings[o.b].h : 4) + 4, o.z, /ДК|вокзал|школа|ЦОН/i.test(o.n) ? 520 : 260);
  addSign('org', 'Вокзал Караганда-Сортировочная', 471, 15, -150, 1300); addSign('org big', 'Сортировочная станция', 640, 12, -40, 2200);
  const note = (name, color, text) => { log.unshift({ name, color, text, at: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) }); log.length = Math.min(40, log.length); if (!$('feed').hidden) drawFeed(); };
  const el = (n, t, c) => { const e = document.createElement(n); if (t != null) e.textContent = t; if (c) e.className = c; return e; };
  const drawFeed = () => $('log').replaceChildren(...log.map(e => { const li = el('li'), b = el('b', e.name + ': '); li.style.setProperty('--c', e.color); li.append(el('time', e.at), b, e.text); return li; }));
  const speak = (a, t, s = 4) => { a.bubble.textContent = t; a.say = s; };
  const active = () => orders.filter(o => !['done', 'cancelled'].includes(o.status));
  const status = a => {
    if (a.id === 'dam') { const n = active(); return n.length ? `В работе заказов: ${n.length}` : 'Ждёт новый заказ'; }
    return a.state === 'idle' ? 'Ждёт задание' : a.state === 'ask' ? a.task.ask : a.state === 'go' ? `Несёт задание, ${byId[a.task.to].name} получит лично` : a.state === 'back' ? 'Возвращается на место' : a.state === 'joy' ? a.task.done : a.task.steps[a.step];
  };
  const refresh = a => {
    const ask = a.state === 'ask'; a.tag.classList.toggle('ask', ask); a.chip.classList.toggle('ask', ask); a.chip.lastChild.textContent = ask ? 'Ждёт вашего ответа' : a.id === 'dam' && active().length ? `Заказов: ${active().length}` : a.place;
    if (chosen !== a.id) return; const dam = a.id === 'dam';
    $('card').style.setProperty('--c', a.color); $('who').textContent = a.name; $('role').textContent = a.role; $('now').textContent = status(a); $('ask').hidden = !ask; $('give').hidden = ask || dam; $('barBox').hidden = ask || dam; $('orders').hidden = !dam;
    $('count').textContent = dam ? (LIVE ? netNote || 'Настоящие заказы, обновляются каждые 12 секунд' : 'Пример заказов. Настоящие появятся после подключения сайта') : `Сделано с открытия: ${a.done}${a.queue.length ? `. В очереди: ${a.queue.length}` : ''}${LIVE ? '. Пока демо' : ''}`;
    if (dam) $('orders').replaceChildren(...orders.slice(0, 6).map(o => { const b = el('button', null, 'or s-' + o.status), l = el('span'), r = el('span', null, 'st'); l.append(el('b', `№${o.id}`), ` ${o.address || 'Самовывоз'}`); r.append(statusText(o)); b.append(l, el('i', `${Math.round(o.total || 0).toLocaleString('ru-RU')} ₸`), r); b.onclick = () => showOrder(o.id); return b; }));
  };
  const showOrder = id => { const o = orders.find(q => q.id === id), c = rides.get(id); if (c && !c.done) { follow = c; Object.assign(aim, { d: 46, p: .42 }); } else if (o?.point) { follow = null; fly([o.point[0], 5, o.point[1]], 70, aim.a, .55); } else select('dam'); };
  const select = id => {
    chosen = id; follow = null; $('card').hidden = !id; AGENTS.forEach(a => a.chip.setAttribute('aria-pressed', String(a.id === id))); if (!id) return home();
    const a = byId[id]; $('give').replaceChildren(...a.tasks.map(t => { const b = el('button', t.title); b.onclick = () => { a.queue.push(t); speak(a, 'Принято!', 2); note(a.name, a.color, `Получено задание: ${t.title}`); if (a.state === 'idle') a.wait = .5; refresh(a); }; return b; }));
    if (innerWidth < 900) toggleFeed(false); refresh(a); const c = a.focus || a.pos; fly([c[0], 2.2, c[1]], a.view[2] * (innerWidth < 700 ? a.focus ? 1.5 : 1.12 : 1), a.ry + a.view[0], a.view[1]); a.chip.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm ? 'auto' : 'smooth' });
  };
  const toggleFeed = on => { $('feed').hidden = !on; $('feedBtn').setAttribute('aria-expanded', String(on)); if (on) drawFeed(); };
  $('close').onclick = () => select(null); $('feedBtn').onclick = () => { const on = $('feed').hidden; if (on && innerWidth < 900 && chosen) select(null); toggleFeed(on); }; if (innerWidth >= 1000) toggleFeed(true);
  const answer = ok => { const a = byId[chosen]; if (a?.state !== 'ask') return; note(a.name, a.color, ok ? 'Вы одобрили' : 'Вы отклонили'); speak(a, ok ? 'Делаю!' : 'Хорошо, отменяю', 3); finish(a, ok); }; $('yes').onclick = () => answer(true); $('no').onclick = () => answer(false);
  const keys = Object.keys(TIME); $('time').onclick = () => setTime(keys[(keys.indexOf(time) + 1) % 3]);

  // ───── заказы Дам Алем: дуга от дома к кафе, кухня, машина по улицам, салют у двери
  let orders = [], netNote = ''; const rides = new Map(), known = new Map(), DAM = byId.dam, C = [5, 5, -7];
  const onOrders = list => {
    const first = !known.size && LIVE; orders = [...list].sort((a, b) => b.id - a.id);
    for (const o of list) {
      const was = known.get(o.id); if (was === o.status) continue; known.set(o.id, o.status); if (first && ['done', 'cancelled'].includes(o.status)) continue;
      const tell = t => { speak(DAM, t, 5); note('Алия', DAM.color, t); }, dst = o.point;
      if (o.status === 'new') { if (dst) send([dst[0], 8, dst[1]], C, '#ff7a5a'); tell(`Новый заказ №${o.id}`); DAM.mood = ['phone', 4]; }
      else if (['confirmed', 'preparing'].includes(o.status)) { tell(`Заказ №${o.id} готовится`); DAM.mood = ['type', 9]; }
      else if (o.status === 'ready') tell(`Заказ №${o.id} готов`);
      else if (o.status === 'in_progress') { tell(`Заказ №${o.id} в пути`); if (dst) rides.set(o.id, ride('dam', [12, -22], dst, `№${o.id} · ${o.address}`)); }
      else if (o.status === 'done') { tell(`Заказ №${o.id}: ${statusText(o).toLowerCase()}`); DAM.done++; DAM.mood = ['joy', 2]; const c = rides.get(o.id); if (c) c.finish = true; else if (dst) burst(dst[0], 14, dst[1], '#ffd27a'); }
      else if (o.status === 'cancelled') tell(`Заказ №${o.id} отменён`);
    }
    refresh(DAM);
  };
  const ride = (kind, from, to, label, back) => {
    const p = polyline(net(from[0], from[1], to[0], to[1])), g = courierCar(W.carGeo, kind === 'dam' ? 'DAM ALEM' : byId[kind].role.split(', ')[1], kind === 'dam' ? '#c8102e' : byId[kind].color); scene.add(g);
    const line = new THREE.Mesh(strip(p, 1.3), new THREE.MeshBasicMaterial({ color: kind === 'dam' ? '#ff5a4a' : byId[kind].color, transparent: true, opacity: .55, depthWrite: false, side: THREE.DoubleSide })); line.renderOrder = 8; line.frustumCulled = false; scene.add(line);
    const r = { p, g, line, s: 0, v: LIVE && kind === 'dam' ? Math.max(3, p.L / 420) : Math.max(18, Math.min(34, p.L / 24)), to, back, y: 0, end: 0, done: false, sg: label ? addSign('ship', label, to[0], 14, to[1], 9000) : null }; all.add(r); return r;
  };
  const strip = (p, w) => { const pos = [], idx = []; for (let s = 0, i = 0; s <= p.L; s += 4, i++) { const [x, z, dx, dz] = p.at(s); pos.push(x - dz * w / 2, .3, z + dx * w / 2, x + dz * w / 2, .3, z - dx * w / 2); if (i) { const k = i * 2 - 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g; };
  const all = new Set(), stepRides = dt => { for (const r of all) {
    if (r.finish) r.v = Math.max(r.v, (r.p.L - r.s) / 1.5 + 5); r.s = Math.min(r.p.L, r.s + r.v * dt); const [x, z] = r.p.at(r.s), [x2, z2] = r.p.at(r.s + 3); if (Math.hypot(x2 - x, z2 - z) > .4) { const y = Math.atan2(x2 - x, z2 - z); r.y += wrap(y - r.y) * (1 - Math.exp(-dt * 8)); } r.g.position.set(x, .08, z); r.g.rotation.y = r.y; r.line.geometry.setDrawRange(Math.floor(r.s / 4) * 6, 1e7);
    if (r.s >= r.p.L && !r.done && (r.back || !LIVE || r.finish)) { r.done = true; if (!r.back) burst(r.to[0], 14, r.to[1], '#ffd27a'); r.back?.(); }
    if (r.done && (r.end += dt) > (r.back ? .1 : 5)) { all.delete(r); scene.remove(r.g, r.line); r.line.geometry.dispose(); if (r.sg) { r.sg.e.remove(); signs.splice(signs.indexOf(r.sg), 1); } if (follow === r) { follow = null; home(); } }
  } };
  const demo = LIVE ? null : new DemoOrders(D, onOrders, p => polyline(net(12, -22, p[0], p[1])).L < 2600); if (LIVE) liveOrders(D, token, onOrders, t => { netNote = t; refresh(DAM); });

  // ───── задания остальных агентов
  const begin = (a, task) => { a.task = task; a.state = 'work'; a.step = 0; a.t = 0; a.len = rnd(3.4, 5); speak(a, task.steps[0]); note(a.name, a.color, task.title); refresh(a); };
  const finish = (a, ok = true) => { a.state = 'joy'; a.t = 0; a.done++; if (ok) { note(a.name, a.color, a.task.done); if (!a.task.ask) speak(a, a.task.done, 3); } refresh(a); };
  const travel = (a, to, then) => {    // близко — пешком, далеко — на машине по улицам
    if (Math.hypot(to[0] - a.r.g.position.x, to[1] - a.r.g.position.z) > 170) { a.r.g.visible = false; a.car = ride(a.id, [a.r.g.position.x, a.r.g.position.z], to, '', () => { a.car = null; a.r.g.visible = true; a.r.g.position.set(to[0], .08, to[1]); then(); }); } else { a.goal = to; a.then = then; }
  };
  const think = (a, dt) => {
    a.t += dt;
    if (a.id === 'dam') { if (a.mood && (a.mood[1] -= dt) < 0) a.mood = null; return; }
    if (a.state === 'idle' && (a.wait -= dt) < 0) { const busy = () => AGENTS.filter(x => x !== a && x.task?.ask && ['work', 'ask'].includes(x.state)).length > 1; let t = a.queue.shift(); if (!t) { t = a.tasks[a.turn++ % a.tasks.length]; if (t.ask && busy()) t = a.tasks.find(q => !q.ask); } begin(a, t); }
    else if (a.state === 'work' && a.t > a.len) {
      a.t = 0; if (++a.step < a.task.steps.length) { speak(a, a.task.steps[a.step]); refresh(a); } else if (a.task.ask) { a.state = 'ask'; speak(a, 'Нужен ваш ответ', 6); note(a.name, a.color, a.task.ask); refresh(a); }
      else if (a.task.to) { const b = byId[a.task.to], side = [b.home[0] + Math.sin(b.ry + 1.2) * 1.9, b.home[1] + Math.cos(b.ry + 1.2) * 1.9]; a.state = 'go'; a.mail.visible = true; speak(a, `${b.name}, это вам!`); refresh(a); travel(a, side, () => { b.queue.push({ title: a.task.give, steps: ['Читает задание', 'Готовит результат'], done: 'Задание коллеги выполнено' }); if (b.state === 'idle') b.wait = .8; speak(b, 'Беру в работу', 3); refresh(b); a.mail.visible = false; a.state = 'back'; refresh(a); travel(a, a.home, () => { a.r.g.position.set(a.home[0], .1, a.home[1]); finish(a); }); }); } else finish(a);
    } else if (a.state === 'joy' && a.t > 2.2) { a.state = 'idle'; a.wait = rnd(2, 6); refresh(a); }
    if (a.goal) { const p = a.r.g.position, dx = a.goal[0] - p.x, dz = a.goal[1] - p.z, d = Math.hypot(dx, dz), s = 3.4 * dt; a.face = Math.atan2(dx, dz); if (d > s) { p.x += dx / d * s; p.z += dz / d * s; p.y = .06; } else { const f = a.then; a.goal = a.then = null; f(); } }
  };
  const act = (a, t, dt) => { const s = a.goal ? 'walk' : a.id === 'dam' ? (a.mood?.[0] || (active().length ? 'type' : 'idle')) : a.state === 'work' ? (a.step % 2 && a.task.steps.length > 2 ? 'phone' : 'type') : a.state === 'ask' ? 'wave' : a.state === 'joy' ? 'joy' : 'idle'; pose(a.r, s, t, dt); a.r.g.rotation.y += wrap((a.goal ? a.face : a.ry) - a.r.g.rotation.y) * (1 - Math.exp(-dt * 7)); a.ring.material.opacity = s === 'idle' ? .25 : .6 + Math.sin(t * 4) * .3; a.ring.material.color.set(s === 'wave' ? '#ff3b2a' : a.color); };

  // ───── камера: палец двигает карту, два пальца крутят и приближают; мышь — левая двигает, правая крутит
  const tall = () => innerWidth / innerHeight < .8, HOME = () => ({ x: 6, y: 4, z: 26, d: tall() ? 245 : 185, a: -.42, p: .42 });
  const cam = { ...HOME(), d: 520, p: .8 }, aim = HOME(); let shift = 0, quiet = 0, warp = 0;
  const fly = ([x, y, z], d, a = aim.a, p = aim.p) => { const far = Math.hypot(x - cam.x, z - cam.z); cam.a = wrap(cam.a - a) + a; Object.assign(aim, { x, y, z, d, a, p }); warp = far > 250 ? Math.min(1, far / 900) : 0; quiet = 0; }, home = () => { const h = HOME(); fly([h.x, h.y, h.z], h.d, h.a, h.p); };
  const limit = () => { aim.p = Math.max(.07, Math.min(1.45, aim.p)); aim.d = Math.max(7, Math.min(1500, aim.d)); aim.x = Math.max(-2400, Math.min(2400, aim.x)); aim.z = Math.max(-2400, Math.min(2400, aim.z)); };
  const fingers = new Map(); let two = null; const pan = (dx, dy) => { const k = cam.d / innerHeight * .7, c = Math.cos(aim.a), s = Math.sin(aim.a), v = dy / Math.max(.35, Math.sin(aim.p)); aim.x -= (dx * c + v * s) * k; aim.z -= (-dx * s + v * c) * k; aim.y += (3 - aim.y) * .05; };
  canvas.addEventListener('pointerdown', e => { if (film) return stopFilm(); canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); two = null; follow = null; warp = 0; });
  canvas.addEventListener('pointermove', e => { const o = fingers.get(e.pointerId); if (!o) return; const dx = e.clientX - o[0], dy = e.clientY - o[1]; fingers.set(e.pointerId, [e.clientX, e.clientY]); quiet = -12;
    if (fingers.size === 1) { if (e.buttons === 2 || e.shiftKey) { aim.a -= dx * .006; aim.p += dy * .005; } else pan(dx, dy); }
    else { const [p, q] = [...fingers.values()], n = { l: Math.hypot(p[0] - q[0], p[1] - q[1]), a: Math.atan2(q[1] - p[1], q[0] - p[0]), y: (p[1] + q[1]) / 2 }; if (two) { aim.d *= two.l / n.l; aim.a += wrap(n.a - two.a); aim.p += (n.y - two.y) * .006; } two = n; } limit(); });
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, e => { fingers.delete(e.pointerId); two = null; }); canvas.addEventListener('contextmenu', e => e.preventDefault()); canvas.addEventListener('wheel', e => { e.preventDefault(); aim.d *= Math.exp(e.deltaY * .0011); quiet = -12; follow = null; limit(); }, { passive: false });
  const SHOTS = () => [[6, 4, 26, 230, -.9, .4], [5, 3, -9, 30, -.6, .2], [-130, 7, 40, 74, 1.1, .2], [byId.edit.pos[0], 2.5, byId.edit.pos[1], 20, -.6, .16], [60, 6, -560, 330, -.4, .42], [byId.srt.pos[0], 2.5, byId.srt.pos[1], 24, -1, .2], [660, 5, -60, 210, -.7, .26], [byId.ban.pos[0], 2.6, byId.ban.pos[1], 24, -.2, .22], [byId.s24.pos[0], 2.4, byId.s24.pos[1], 20, -.7, .18], [40, 4, 20, 620, .3, .6]];
  let shot = 0, shotT = 0; const setShot = i => { const l = SHOTS(), [x, y, z, d, a, p] = l[i % l.length]; Object.assign(aim, { x, y, z, d: tall() ? d * 1.25 : d, a, p }); Object.assign(cam, aim); cam.d *= 1.12; };
  const startFilm = () => { select(null); film = true; shot = shotT = 0; setShot(0); document.body.classList.add('film'); $('bye').hidden = false; $('bye').style.opacity = 1; setTimeout(() => { $('bye').style.opacity = 0; }, 2600); }, stopFilm = () => { film = false; document.body.classList.remove('film'); $('bye').hidden = true; home(); };
  $('fly').onclick = startFilm; $('bye').onclick = stopFilm; addEventListener('keydown', e => { if (e.key === 'Escape') film ? stopFilm() : select(null); });

  // ───── кадр и качество
  const gpu = (() => { const g = renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? String(g.getParameter(e.UNMASKED_RENDERER_WEBGL)) : ''; })(), noGpu = /swiftshader|llvmpipe|software|basic render/i.test(gpu);
  let level = saved0 >= 0 && saved0 < 4 ? saved0 : noGpu ? 0 : 1, composer = null, card = 0;
  const fit = () => {
    const q = QUALITY[level]; renderer.setPixelRatio(Math.min(q.dpr < 1 ? q.dpr : devicePixelRatio || 1, q.dpr)); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = tall() ? 48 : 38; snowMat.uniforms.px.value = innerHeight * renderer.getPixelRatio();
    composer?.dispose(); composer = null;
    if (q.post) { const s = renderer.getDrawingBufferSize(new THREE.Vector2()); composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, samples: 4 })); composer.setPixelRatio(1); composer.setSize(s.x, s.y); composer.addPass(new RenderPass(scene, camera)); composer.addPass(new UnrealBloomPass(new THREE.Vector2(s.x / 2, s.y / 2), .3, .55, .95)); composer.addPass(new OutputPass()); }
    sun.castShadow = !!q.shadow; sunPower(); for (const l of warm) { l.visible = !!q.lights; l.userData.pool.visible = !q.lights; } for (const l of W.lights) l.visible = !!q.lights;
    folk.count = q.crowd; skate.count = Math.min(30, Math.ceil(q.crowd / 3)); snowGeo.setDrawRange(0, Math.min(nS, q.snow)); shade = 0; $('gfx').textContent = 'Графика: ' + q.label;
    if (!chosen && !film && !follow) Object.assign(aim, HOME());
  }; addEventListener('resize', fit); fit();
  const setLevel = n => { level = n; frames = 0; times.length = 0; fit(); };
  $('gfx').onclick = () => { manual = true; setLevel((level + 1) % 4); store('gorod-quality', level); };
  if (noGpu) { $('hint').textContent = 'В браузере выключено аппаратное ускорение, поэтому картинка упрощена. Включите его в настройках браузера, раздел «Система», и перезапустите браузер'; }
  const draw = () => {
    const q = QUALITY[level], far = Math.min(q.far * 1.3, q.far * .55 + cam.d * 1.6); W.cull(camera.position, cam.x, cam.z, far, q.k * Math.max(1, cam.d / 420)); scene.fog.near = far * .3; scene.fog.far = far * 1.25; sky.position.set(camera.position.x, 0, camera.position.z);
    const S = Math.max(26, Math.min(420, cam.d * .95)), T = TIME[time].dir; if (!shade || Math.hypot(cam.x - shade.x, cam.z - shade.z) > S * .16 || Math.abs(S - shade.S) > S * .2) shade = { x: cam.x, z: cam.z, S, age: 0 }; if (q.shadow && shade.age++ % (S < 60 ? 4 : 40) === 0) { Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 10, far: 1600 }); sun.shadow.camera.updateProjectionMatrix(); sun.target.position.set(shade.x, 0, shade.z); sun.position.set(shade.x + T[0] * 700, T[1] * 700, shade.z + T[2] * 700); renderer.shadowMap.needsUpdate = true; }
    composer ? composer.render() : renderer.render(scene, camera);
  };
  let now = 0;
  const step = dt => {
    now += dt; uT.value = now; demo?.step(dt, id => !rides.has(id) || rides.get(id).done || rides.get(id).s >= rides.get(id).p.L); stepRides(dt);
    for (const a of AGENTS) { think(a, dt); act(a, now, dt); if (chosen === a.id && a.task) $('bar').style.width = (a.state === 'work' ? (a.step + Math.min(1, a.t / a.len)) / a.task.steps.length * 100 : a.state === 'idle' ? 0 : 100) + '%'; }
    if (Math.hypot(cam.x - lifeAt[0], cam.z - lifeAt[1]) > 170) seed(cam.x, cam.z);
    folkList.forEach((f, i) => { if (i >= folk.count) return; f.s += f.v * dt; if (f.s < 0 || f.s > f.p.L) { f.v = -f.v; f.s = Math.max(0, Math.min(f.p.L, f.s)); } const [x, z, dx, dz] = f.p.at(f.s), s = Math.sign(f.v); place(folk, i, x - dz * f.o, .06, z + dx * f.o, Math.atan2(dx * s, dz * s)); }); folk.instanceMatrix.needsUpdate = true;
    skaters.forEach((k, i) => { k.a += k.w * dt * 1.6; const A = -.576, u = Math.cos(k.a) * 31 * k.k, w = Math.sin(k.a) * 20 * k.k, du = -Math.sin(k.a) * 31 * k.w, dw = Math.cos(k.a) * 20 * k.w, c = Math.cos(A), n = Math.sin(A); place(skate, i, 27.2 + u * c + w * n, .1, 14.1 - u * n + w * c, Math.atan2(du * c + dw * n, -du * n + dw * c)); }); skate.instanceMatrix.needsUpdate = true;
    carList.forEach((c, i) => { c.s += c.v * dt; if (c.s < 0 || c.s > c.p.L) { c.v = -c.v; c.s = Math.max(0, Math.min(c.p.L, c.s)); } const [x, z, dx, dz] = c.p.at(c.s), s = Math.sign(c.v), X = x - dz * s * 1.9, Z = z + dx * s * 1.9; place(cars, i, X, .06, Z, Math.atan2(dx * s, dz * s)); headPos.set([X + dx * s * 2.5, .8, Z + dz * s * 2.5], i * 3); }); cars.instanceMatrix.needsUpdate = headGeo.attributes.position.needsUpdate = true; cars.visible = heads.visible = !!carList.length; heads.material.opacity = TIME[time].k;
    for (const t of trains) { t.s += t.v * t.dir * dt; const L = t.n * 14.3 + 40; if (t.dir > 0 && t.s > t.p.L + L) t.s = 0; if (t.dir < 0 && t.s < -L) t.s = t.p.L; const put = s => { const [x, z, dx, dz] = t.p.at(s); return [x, s < 0 || s > t.p.L ? -60 : .3, z, Math.atan2(dx * t.dir, dz * t.dir)]; }, [x, y, z, r] = put(t.s); t.g.position.set(x, y, z); t.g.rotation.y = r; const c = [0, 0, 0, 0]; t.kind.forEach((k, i) => { const [X, Y, Z, q] = put(t.s - t.dir * (24 + i * 14.3)); place(t.sets[k], c[k]++, X, Y, Z, q); }); t.sets.forEach((m, k) => { const n = kinds[k]; m.geometry = Math.hypot(x - camera.position.x, z - camera.position.z) < 160 ? W.KIND[n][0] : W.FAR[n]; m.count = c[k]; m.instanceMatrix.needsUpdate = true; }); }
    for (let i = 0; i < 46 * PUFF; i++) { const t = tops[Math.floor(i / PUFF)] || [0, -99, 0], k = (now * .11 + i % PUFF / PUFF + (i * .017)) % 1; smokePos.set([t[0] + k * k * 10, t[1] + k * 9, t[2] - k * k * 4], i * 3); } smokeGeo.attributes.position.needsUpdate = true;
    for (const p of puffs) { p.t = (p.t + dt * .13) % 1; const k = p.t; p.m.position.set(p.s.x + k * k * 6, p.s.y + k * 8, p.s.z - k * k * 2); p.m.scale.setScalar(.6 + k * 4.4); p.m.material.opacity = Math.min(k * 8, 1 - k) * .5; }
    for (let i = arcs.length; i--;) { const r = arcs[i]; r.k += dt / (1.4 + r.d / 700); r.m.forEach((m, q) => { const k = Math.min(1, Math.max(0, r.k - q * .02)); m.position.lerpVectors(r.f, r.t, k); m.position.y += Math.sin(k * Math.PI) * (12 + r.d * .22); m.visible = r.k > q * .02 && k < 1; }); if (r.k > 1.35) { r.m.forEach(m => { scene.remove(m); m.material.dispose(); }); arcs.splice(i, 1); } }
    for (let i = bursts.length; i--;) { const b = bursts[i], a = b.m.geometry.attributes.position; b.t += dt; b.v.forEach((v, q) => a.setXYZ(q, v.x * b.t, v.y * b.t - 3.2 * b.t * b.t, v.z * b.t)); a.needsUpdate = true; b.m.material.opacity = Math.max(0, 1 - b.t / 2.2); if (b.t > 2.2) { scene.remove(b.m); b.m.geometry.dispose(); bursts.splice(i, 1); } }
    if (follow) { const p = follow.g.position; aim.x = p.x; aim.z = p.z; aim.y = 2; aim.a += wrap(follow.y + Math.PI - aim.a) * dt * .5; } else if (chosen && byId[chosen].car) { const p = byId[chosen].car.g.position; aim.x = p.x; aim.z = p.z; aim.d = 48; aim.p = .42; } else if (chosen && byId[chosen].state === 'go' || chosen && byId[chosen].state === 'back') { const p = byId[chosen].r.g.position; aim.x = p.x; aim.z = p.z; } else if (chosen && quiet >= 0) { const a = byId[chosen]; const c = a.focus || a.pos; aim.x = c[0]; aim.z = c[1]; }
    if (film) { shotT += dt; aim.a += dt * .03; aim.d *= 1 - dt * .012; if (shotT > 7.5) { shotT = 0; setShot(++shot); } } else if (!calm && !fingers.size && (quiet += dt) > 0) aim.a += dt * (chosen ? 0 : .012);
    warp *= Math.exp(-dt * 1.5); const k = calm && !film ? 1 : 1 - Math.exp(-dt * (follow ? 3.5 : 2.6)); for (const n in cam) cam[n] += ((n === 'd' ? aim.d * (1 + warp * 9 * (aim.d < 400 ? 1 : .2)) : n === 'p' ? aim.p + warp * .5 : aim[n]) - cam[n]) * k; if (warp < .01) warp = 0;
    camera.position.set(cam.x + Math.sin(cam.a) * Math.cos(cam.p) * cam.d, Math.max(1.2, cam.y + Math.sin(cam.p) * cam.d), cam.z + Math.cos(cam.a) * Math.cos(cam.p) * cam.d); camera.lookAt(cam.x, cam.y, cam.z); snowMat.uniforms.c.value.copy(camera.position);
    const want = film ? 0 : chosen && innerWidth < 900 ? card * .46 : 26; shift += (want - shift) * k; camera.setViewOffset(innerWidth, innerHeight, 0, shift, innerWidth, innerHeight); camera.updateMatrixWorld();
  };
  const v = new THREE.Vector3(), boxes = []; let labelTick = 0;
  const labels = dt => {
    // размеры подписей меряем редко: это заставляет браузер пересчитывать страницу
    if (labelTick++ % 20 === 0) { card = $('bottom').offsetHeight; for (const a of AGENTS) { a.w = a.tag.offsetWidth; a.h = a.tag.offsetHeight; } }
    let talk = 0; boxes.length = 0; const free = (x, y, w, h) => !boxes.some(b => x < b[0] + b[2] && x + w > b[0] && y < b[1] + b[3] && y + h > b[1]);
    for (const a of [...AGENTS].sort((p, q) => (q.id === chosen) - (p.id === chosen) || q.say - p.say)) {
      a.say -= dt; if (a.car) v.copy(a.car.g.position).y += 4; else v.copy(a.r.g.position).y += 2.7; v.project(camera); a.bubble.classList.toggle('on', a.say > 0 && talk < (innerWidth < 700 ? 2 : 4) && (cam.d < 420 || a.id === 'dam') && ++talk > 0);
      const w = a.w, h = a.h, x = Math.max(6, Math.min(innerWidth - w - 6, (v.x + 1) / 2 * innerWidth - w / 2)), y = (1 - v.y) / 2 * innerHeight - h, show = v.z < 1 && (!chosen || a.id === chosen || camera.position.distanceTo(a.r.g.position) < 190) && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1; a.tag.style.visibility = show ? 'visible' : 'hidden'; if (!show) a.bubble.classList.remove('on'); a.tag.style.zIndex = a.id === chosen ? 999 : 100 + Math.round(y / 10); a.tag.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; if (show) boxes.push([x, y, w, h]);
    }
    for (const s of signs) { const d = camera.position.distanceTo(s.p); let on = d < s.far && !(chosen && s.e.classList.contains('st')); if (on) { v.copy(s.p).project(camera); on = v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < .96; } let x, y; if (on) { s.w ||= s.e.offsetWidth || 90; x = (v.x + 1) / 2 * innerWidth - s.w / 2; y = (1 - v.y) / 2 * innerHeight - 12; on = s.e.classList.contains('ship') || free(x, y, s.w, 22); } if (on) { boxes.push([x, y, s.w, 22]); s.e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; } if (s.on !== on) { s.on = on; s.e.style.visibility = on ? 'visible' : 'hidden'; } }
  };

  const hour = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Almaty', hour: '2-digit', hour12: false }).format(new Date()); setTime(hour >= 9 && hour < 16 ? 'day' : hour >= 22 || hour < 7 ? 'night' : 'dusk');
  window.Gorod = { details: W.details, ride: id => rides.get(id), step, labels, draw, select, startFilm, stopFilm, setTime, fly, agents: AGENTS, info: renderer.info, aim, cam, onOrders, get orders() { return orders; }, showOrder, stop: () => renderer.setAnimationLoop(null), level: setLevel, jump: o => { Object.assign(aim, o); Object.assign(cam, aim); quiet = -99; } };
  // следим за скоростью: тормозит — сразу упрощаем, летает — один раз пробуем красивее
  const watch = real => {
    if (++frames < 6 || document.hidden || manual) return; times.push(real); if (times.length < 10) return;
    const mid = [...times].sort((a, b) => a - b)[times.length >> 1], limit = 1 / QUALITY[level].fps;
    if (mid > limit * 1.7 && level > 0) { triedUp = true; setLevel(level - 1); }
    else if (times.length > 200) { times.length = 0; if (mid < limit * 1.12 && !triedUp && level < 3 && level > 0) { triedUp = level === 2; setLevel(level + 1); } }
  };
  let lastDraw = performance.now();
  renderer.setAnimationLoop(t => {
    if (t - lastDraw < 1000 / QUALITY[level].fps - 4) return;
    const real = (t - lastDraw) / 1000; lastDraw = t; step(Math.min(.1, real)); labels(real); draw(); watch(real);
  });
  $('wait').classList.add('off'); setTimeout(() => { $('hint').hidden = true; }, 7000);
}
start().catch(e => { console.error(e); $('spin').hidden = true; say(e.message === 'closed' ? 'Раздел закрыт. Войдите как владелец Сортировки 24 и откройте страницу снова.' : 'Не получилось показать 3D. Откройте страницу в Chrome или Safari.'); });
