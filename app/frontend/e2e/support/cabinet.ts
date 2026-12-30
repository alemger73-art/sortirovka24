import type { Page } from '@playwright/test';

/** A mocked account: nothing here reaches a real server, order or person. */
const LOCAL = new Set(['127.0.0.1', 'localhost']);
export const NOW = '2026-12-30T14:05:00+05:00';

type Row = Record<string, any>;
export interface CabinetOptions { lang?: 'ru' | 'kz'; shops?: string[]; orders?: Row[]; notifications?: Row[]; profile?: Row; photos?: Record<string, string> }

const line = (id: number, name: string, price: number, quantity = 1, extra: Row = {}) => ({ id, name, price, quantity, modTotal: 0, modifiers: [], choices: [], ...extra });
export const foodOrder = (number: number, status: string, created_at: string, amount: number, items: Row[], extra: Row = {}): Row => ({
  id: `food_${number}`, type: 'food', order_number: number, food_order_id: number, restaurant_name: 'Всё самое вкусное', status, amount, created_at,
  delivery_method: 'delivery', delivery_address: 'Локомотивная, 149 (до подъезда)', payment_method: 'cash', order_items: JSON.stringify(items), ...extra,
});
export const ORDERS = [
  foodOrder(57, 'done', '2026-11-23T18:50:00+05:00', 7130, [line(14, 'UFO Бургер говяжий', 1900, 2), line(18, 'Пепперони', 3200, 1)], { receipt: { subtotal: 7000, service_fee: 0, delivery_fee: 600, discount: 470 }, bonus_used: 470, bonus_earned: 142 }),
  foodOrder(52, 'done', '2026-11-12T13:16:00+05:00', 10400, [line(74, 'Манты жареные - 5 шт', 1700, 2)]),
  foodOrder(48, 'done', '2026-11-05T13:39:00+05:00', 9300, [line(75, 'Манты жареные - 10 шт', 3200, 2)]),
];
const at = (id: number, created_at: string, title: string, body: string, extra: Row = {}): Row => ({ id, created_at, title, body, category: 'food', path: '/cabinet/orders/food/57', is_read: false, ...extra });
export const NOTICES = [
  at(9, '2026-12-30T10:42:00+05:00', 'Заказ №57 принят', 'Уже начинаем готовить'),
  at(8, '2026-12-30T09:15:00+05:00', '+150 бонусов', 'Начислено за заказ №52', { category: 'bonus', path: '/cabinet?tab=bonuses' }),
  at(7, '2026-12-29T18:20:00+05:00', 'Заказ №52 доставлен', 'Спасибо, что выбрали DAM ALEM', { is_read: true }),
  at(6, '2026-12-29T14:05:00+05:00', 'Объявление скоро истечёт', 'Осталось 2 дня', { category: 'announcements', path: '/cabinet?tab=announcements', title: 'Срок объявления истекает' }),
];

export async function cabinet(page: Page, o: CabinetOptions = {}) {
  const { lang = 'ru', shops = [], photos = {} } = o;
  const state = {
    profile: { id: 'u1', name: 'Алем', phone: '+77001234545', phone_verified: true, email: '', avatar: '', language: lang, role: 'user', has_password: false, ...o.profile } as Row,
    orders: (o.orders ?? ORDERS).map((r) => ({ ...r })), notices: (o.notifications ?? NOTICES).map((n) => ({ ...n })),
    writes: [] as { method: string; path: string; body: any; query: string }[], fail: new Set<string>(), delay: 0,
    prefs: { orders: true, delivery: true, bonuses: true, news: false, marketing: false, announcements: true, shop: true, master: true, taxi: true } as Row,
  };
  await page.clock.install({ time: new Date(NOW) });
  await page.addInitScript((language) => {
    localStorage.setItem('app_lang', language);
    sessionStorage.setItem('s24_welcome_done', '1');
    localStorage.setItem('s24_welcome_bonus_dismissed', String(Date.now()));
    localStorage.setItem('s24_push_prompt_dismissed_at', String(Date.now()));
    if (sessionStorage.getItem('signed_out')) return;
    localStorage.setItem('account_token', 'test-account-token');
    localStorage.setItem('s24_account_token_v1', 'test-account-token');
    localStorage.setItem('account_user_profile', JSON.stringify({ id: 'u1', name: 'Алем', phone: '+77001234545', password: '' }));
  }, lang);
  await page.route('**/*', (route) => (LOCAL.has(new URL(route.request().url()).hostname) ? route.continue() : route.abort()));
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/api\/v1\//, '');
    const q = url.searchParams;
    const method = req.method();
    const body = method === 'GET' ? null : (() => { try { return req.postDataJSON(); } catch { return null; } })();
    if (method !== 'GET') state.writes.push({ method, path, body, query: url.search });
    if (state.delay && path.startsWith('account')) await new Promise((r) => setTimeout(r, state.delay));
    if ([...state.fail].some((f) => `${method} ${path}`.startsWith(f))) return route.fulfill({ status: 500, json: { detail: 'Сервис временно недоступен' } });
    const isShop = (n: Row) => n.entity_type === 'partner_shop_order';
    const ofScope = (scope: string | null, shop: string | null) => state.notices.filter((n) => (!scope || (scope === 'shop') === isShop(n)) && (!shop || n.shop === shop));
    const unread = (rows: Row[]) => rows.filter((n) => !n.is_read).length;
    let json: unknown = { items: [], total: 0 };
    if (path.endsWith('modules')) json = { food: true, account: true, announcements: true, business: true };
    if (path === 'account/me') { if (method === 'PUT') Object.assign(state.profile, body); json = state.profile; }
    if (path === 'account/cabinet') json = { profile: state.profile, addresses: [], orders: state.orders };
    if (path === 'account/orders') {
      const done = ['done', 'cancelled'];
      const rows = state.orders.filter((r) => q.get('state') === 'active' ? !done.includes(r.status) : q.get('state') === 'finished' ? done.includes(r.status) : true);
      const from = Number(q.get('offset') || 0);
      json = { items: rows.slice(from, from + Number(q.get('limit') || 10)).map((r) => ({ ...r, item_images: photos })), total: rows.length, active: state.orders.filter((r) => !done.includes(r.status)).length };
    }
    const detail = /^account\/orders\/(\w+)\/(\d+)$/.exec(path);
    if (detail) {
      const found = state.orders.find((r) => r.type === detail[1] && r.order_number === Number(detail[2]));
      if (!found) return route.fulfill({ status: 404, json: { detail: 'Order not found' } });
      json = { ...found, item_images: photos };
    }
    if (path === 'account/notifications') {
      const rows = ofScope(q.get('scope'), q.get('shop')).filter((n) => !q.get('before') || n.id < Number(q.get('before')));
      const size = Number(q.get('limit') || 50);
      json = { unread_count: unread(state.notices), unread: { personal: unread(ofScope('personal', null)), shop: unread(ofScope('shop', q.get('shop'))) }, has_more: rows.length > size, items: rows.slice(0, size) };
    }
    if (path === 'account/notifications/read-all') { ofScope(q.get('scope') ?? body?.scope, q.get('shop') ?? body?.shop ?? null).filter((n) => n.id <= Number(q.get('up_to') ?? body?.up_to ?? 1e9)).forEach((n) => { n.is_read = true; }); json = { success: true }; }
    const one = /^account\/notifications\/(\d+)\/read$/.exec(path);
    if (one) { state.notices.filter((n) => n.id === Number(one[1])).forEach((n) => { n.is_read = true; }); json = { success: true }; }
    if (path === 'push/preferences') { if (method === 'PUT') state.prefs = body; json = state.prefs; }
    if (path.endsWith('/mine')) json = { items: shops.map((slug) => ({ slug, name: slug, logo: '' })) };
    if (path.endsWith('dam-alem/loyalty/me')) json = { balance: 1000, rules: {}, phone_verification_required_for_business: false };
    await route.fulfill({ json });
  });
  return state;
}
