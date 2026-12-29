import { expect, type Page } from '@playwright/test';

/** A mocked DAM ALEM storefront: every API request is answered here, so no real order can ever be placed. */
const LOCAL = new Set(['127.0.0.1', 'localhost']);
const choice = (item_id: number, name: string) => ({ item_id, quantity: 1, name, available: true, surcharge: 0 });
const pizzas = [choice(18, 'Пепперони'), choice(19, 'Маргарита')];

const PRODUCTS = [
  { id: 14, category_id: 7, name: 'UFO Бургер говяжий', price: 2000, is_popular: true },
  { id: 15, category_id: 7, name: 'UFO Бургер куриный', price: 1600 },
  { id: 18, category_id: 8, name: 'Пепперони', price: 3200, weight: '30 см', is_popular: true },
  { id: 19, category_id: 8, name: 'Маргарита', price: 3000, weight: '30 см' },
  { id: 74, category_id: 9, name: 'Манты жареные - 5 шт', price: 1700, weight: '5 шт' },
  { id: 75, category_id: 9, name: 'Манты жареные - 10 шт', price: 3200, weight: '10 шт' },
  { id: 76, category_id: 9, name: 'Манты на пару', price: 1800, sellable: false, available: false },
  { id: 90, category_id: 10, name: 'Сет для компании', price: 14990, combo: {
    components: [{ item_id: 75, quantity: 2, name: 'Манты жареные - 10 шт', available: true }],
    groups: [1, 2, 3].map((n) => ({ id: `p${n}`, name: `Пицца ${n}`, min_select: 1, max_select: 1, options: pizzas })),
  } },
].map((p) => ({ restaurant_id: 1, available: true, is_active: true, sellable: true, modifiers_enabled: false, modifier_groups: [], ...p }));

const CATEGORIES = [{ id: 7, name: 'UFO Бургеры', slug: 'ufo' }, { id: 8, name: 'Пиццы', slug: 'pizza-30' }, { id: 9, name: 'Вторые блюда', slug: 'vtorye' }, { id: 10, name: 'Новогодние сеты', slug: 'sety' }];

export interface DamOptions {
  signedIn?: boolean;
  /** Karaganda time the customer sees. */
  now?: string;
  lang?: 'ru' | 'kz';
  settings?: Record<string, string>;
  banners?: Record<string, unknown>[];
  addresses?: Record<string, unknown>[];
}

export const NIGHT = '2026-12-30T00:17:00+05:00';
export const DAY = '2026-12-30T14:05:00+05:00';

export async function damStore(page: Page, o: DamOptions = {}) {
  const { signedIn = true, now = DAY, lang = 'ru', settings = {}, banners = [], addresses = [] } = o;
  const state = {
    orders: [] as Record<string, unknown>[], quotes: [] as string[], events: [] as string[],
    status: 'new', orderDelay: 0, orderError: '', stopped: new Set<number>(), taken: new Set<string>(), balance: 1000,
  };
  await page.clock.install({ time: new Date(now) });
  await page.addInitScript(([signed, language]) => {
    localStorage.setItem('app_lang', String(language));
    sessionStorage.setItem('s24_welcome_done', '1');
    localStorage.setItem('s24_welcome_bonus_dismissed', String(Date.now()));
    if (!signed) return;
    localStorage.setItem('account_token', 'test-account-token');
    localStorage.setItem('s24_account_token_v1', 'test-account-token');
    localStorage.setItem('account_user_profile', JSON.stringify({ id: 'u1', name: 'Айгерим', phone: '+77012345678', password: '' }));
  }, [signedIn, lang] as const);
  await page.route('**/*', (route) => (LOCAL.has(new URL(route.request().url()).hostname) ? route.continue() : route.abort()));
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    let json: unknown = { items: [], total: 0 };
    if (path.endsWith('/modules')) json = { food: true, account: true };
    if (path.endsWith('/account/me')) json = signedIn ? { id: 'u1', name: 'Айгерим', phone: '+77012345678' } : {};
    if (path.endsWith('/account/addresses')) json = { items: addresses, total: addresses.length };
    if (path.endsWith('/account/bonus-rules')) json = { enabled: true, tenge_rate: 1, max_order_percent: 20, registration: { points: 300 }, earn: { percent: 2, welcome_points: 300 } };
    if (path.endsWith('/dam-alem/loyalty/me')) json = { balance: state.balance, rules: {} };
    if (path.includes('food_restaurants')) json = { items: [{ id: 1, name: 'DAM ALEM 2.0', min_order: 0 }] };
    if (path.endsWith('/menu/popular')) json = { item_ids: [15] };
    if (path.endsWith('/menu/catalog')) json = {
      business_id: 'dam_alem', restaurant_id: 1, groups: [], options: [], links: [], categories: CATEGORIES,
      products: PRODUCTS.map((p) => (state.stopped.has(p.id) ? { ...p, available: false, sellable: false } : p)),
    };
    if (path.includes('/entities/banners')) json = { items: banners, total: banners.length };
    if (path.includes('food_settings')) json = { items: Object.entries({
      whatsapp_number: '+77470304096', min_order_amount: '2000', delivery_price: '600', free_delivery_from: '0', apartment_delivery_price: '300', service_fee_rate: '0',
      delivery_zones: JSON.stringify([{ id: 'sort', name: 'Сортировка', price: 600, radius_km: 5 }]), delivery_time: '35-45', working_hours: '11:00 – 22:00',
      kitchen_open: '11:00', kitchen_close: '22:00', loyalty_gifts: '[]', promo_codes: '[]', portion_groups: 'Жареные манты: 74, 75', ...settings,
    }).map(([setting_key, setting_value]) => ({ setting_key, setting_value })) };
    if (path.endsWith('/dam-alem/checkout-config')) json = {
      timezone: 'Asia/Almaty', working_hours: '11:00–22:00',
      policy: { enabled: true, min_minutes: 60, advance_days: 2, step_minutes: 30, closed_dates: [], prepare_minutes: 30 },
      days: ['2026-12-30', '2026-12-31'].map((date) => ({ date, slots: ['17:00', '17:30', '18:00'].filter((t) => !state.taken.has(`${date} ${t}`)).map((label) => ({ label, value: `${date}T${label}:00+05:00` })) })),
      pickup: { display_name: 'DAM ALEM', address: 'Парк Железнодорожников', instructions: 'Бывший фонтан', photo: '', latitude: null, longitude: null },
    };
    // The geocoder answers with another house of the same street; «Абая» is outside the zone.
    if (path.endsWith('/food/delivery-quote')) {
      const asked = decodeURIComponent(`${req.url()} ${req.postData() ?? ''}`);
      state.quotes.push(asked);
      if (/Абая/.test(asked)) return route.fulfill({ json: { available: false, delivery_fee: 0, message: 'Этот адрес вне зоны доставки' } });
      json = { available: true, zone_id: 'sort', zone_name: 'Сортировка', delivery_fee: 600, lat: 49.86, lng: 73.05, display_address: 'Локомотивная улица 41, Караганда' };
    }
    if (path.endsWith('/food/validate-promo')) {
      const body = req.postDataJSON();
      if (body.code !== 'DAMALEM10') return route.fulfill({ status: 400, json: { detail: 'Промокод недействителен' } });
      json = { valid: true, code: 'DAMALEM10', type: 'percent', label: '−10% на заказ', discount: Math.floor(body.cart_subtotal / 10), free_delivery: false };
    }
    if (path.endsWith('/entities/food_orders') && req.method() === 'POST') {
      state.orders.push(req.postDataJSON());
      if (state.orderDelay) await new Promise((r) => setTimeout(r, state.orderDelay));
      if (state.orderError) return route.fulfill({ status: 400, json: { detail: state.orderError } });
      json = { id: 1047, total_amount: req.postDataJSON().total_amount };
    }
    if (path.endsWith('/account/orders/food/1047')) json = { id: 1047, status: state.status, delivery_method: 'pickup' };
    await route.fulfill({ json });
  });
  return state;
}

export async function openMenu(page: Page, url = '/food') {
  await page.goto(url);
  await expect(page.getByTestId('dam-dish').first()).toBeVisible({ timeout: 30_000 });
}
export const dish = (page: Page, name: string) => page.locator('#dam-menu').getByTestId('dam-dish').filter({ hasText: name }).first();
export const add = (page: Page, name: string) => dish(page, name).getByRole('button', { name: `Добавить: ${name}`, exact: true }).click();
export const openCart = (page: Page) => page.getByTestId('dam-cart-bar').click();
export const pickup = (page: Page) => page.getByRole('group', { name: 'Способ получения' }).getByRole('button', { name: 'Самовывоз' }).click();
