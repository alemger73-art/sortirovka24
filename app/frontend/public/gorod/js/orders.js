// Заказы Дам Алем. На сайте — настоящие, с сервера; в демо — придуманные, но в том же виде.
import { centre } from './kit.js';

export const STATUS = { new: 'Новый', confirmed: 'Принят', preparing: 'Готовится', ready: 'Готов', in_progress: 'В пути', done: 'Доставлен', cancelled: 'Отменён' };
export const statusText = o => o.status === 'done' && o.method === 'pickup' ? 'Выдан' : STATUS[o.status] || o.status;

const LAT = 49.968906, LON = 73.215674, KX = 111320 * Math.cos(LAT * Math.PI / 180);
const point = o => o.lat && o.lng ? [(o.lng - LON) * KX, (LAT - o.lat) * 111320] : null;
// без точки на карте ищем дом по адресу: «ул. Дружбы, 121» → «дружбы121»
const plain = a => { const m = /([а-яёәғқңөұүһі.\s-]+?)[\s,]*(\d+[а-яё]?(?:\/\d+[а-яё]?)?)/i.exec((a || '').replace(/(^|[\s,])(г|город|караганда|ул|улица|пер|переулок|пр|проспект|д|дом)(?=[\s.,])\.?/gi, ' ')); return m ? (m[1].trim().split(/\s+/).pop() + m[2]).toLowerCase().replace(/ё/g, 'е') : ''; };

export function liveOrders(D, token, onList, onState) {
  const homes = new Map(D.buildings.filter(b => b.a).map(b => [plain(b.a), b.p])), find = o => { const p = o.method === 'delivery' && homes.get(plain(o.address)); return p ? centre(p) : null; };
  const pull = async () => {
    try {
      const r = await fetch('/api/v1/gorod/orders', { headers: { Authorization: 'Bearer ' + token() } });
      if (!r.ok) throw new Error(r.status);
      onList((await r.json()).orders.map(o => ({ ...o, point: point(o) || find(o) }))); onState('');
    } catch { onState('Нет связи с сервером, показаны последние данные'); }
  };
  pull(); setInterval(() => document.hidden || pull(), 12000);
}

export class DemoOrders {
  constructor(D, onList, reach) {
    this.reach = reach;
    this.homes = D.buildings.filter(b => /\d/.test(b.a || '') && ['apart', 'house', 'mid'].includes(b.k) && !/Уранов|Победы, 132/.test(b.a)).map(b => ({ a: b.a, p: centre(b.p) })).filter(h => Math.hypot(...h.p) < 1250);
    this.list = []; this.id = 100; this.wait = 1.5; this.onList = onList;
  }
  add() {
    let h; do h = this.homes[Math.floor(Math.random() * this.homes.length)]; while (!this.reach(h.p)); const pickup = Math.random() < .2, count = 1 + Math.floor(Math.random() * 4);
    this.list.unshift({ id: ++this.id, status: 'new', method: pickup ? 'pickup' : 'delivery', total: count * 1900 + Math.floor(Math.random() * 9) * 100, count, address: pickup ? '' : h.a, point: pickup ? null : h.p, t: 0 });
    this.list.length = Math.min(this.list.length, 14);
  }
  step(dt, arrived) {
    let changed = false;
    if ((this.wait -= dt) < 0 && this.list.filter(o => o.status !== 'done').length < 4) { this.add(); this.wait = 13 + Math.random() * 12; changed = true; }
    for (const o of this.list) {
      o.t += dt; const go = (s, sec) => { if (o.t > sec) { o.status = s; o.t = 0; changed = true; } };
      if (o.status === 'new') go('preparing', 6); else if (o.status === 'preparing') go('ready', 13); else if (o.status === 'ready') go(o.method === 'pickup' ? 'done' : 'in_progress', 4); else if (o.status === 'in_progress' && arrived(o.id)) { o.status = 'done'; o.t = 0; changed = true; }
    }
    if (changed) this.onList(this.list.map(o => ({ ...o })));
  }
}
