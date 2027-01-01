import { test, expect, type Page } from '@playwright/test';

const ad = (id: number, title: string, ann_type: string, price: string) => ({ id, title, ann_type, price, status: 'approved', active: true, created_at: '2026-10-20T10:00:00Z', expires_at: '2099-01-01T00:00:00Z' });
const ads = [ad(8, 'Сено в рулонах', 'sell', '50000'), ad(9, 'Требуется продавец', 'job', '250000'), ad(10, 'Отдам котёнка', 'free', 'Бесплатно')];
const dish = (id: number, name: string, price: number, category_id: number) => ({ id, name, price, category_id, is_active: true, available: true, image_url: 'food/x.webp' });
const seasonal = { enabled: true, starts_at: '2026-11-30', ends_at: '2027-01-14', snow: true, snow_intensity: 2, countdown: true, greeting_ru: 'С Новым 2027 годом!', greeting_kz: 'Жаңа жылмен!', title_ru: '', title_kz: '' };
const partner = { slug: 'roof', name: 'Кровля', category: 'Крыши', cover: '/x.jpg', logo: '/x.jpg', phone: '+77001112233', featured: true, published: true };

const replies: Record<string, unknown> = {
  modules: { announcements: true, food: true, directory: true, business: true },
  seasonal,
  useful: { items: [{ slug: 'a', title: 'Новогодняя ночь в парке', summary: '', image_url: '/a.webp' }, { slug: 'b', title: 'Вторая', summary: '', image_url: '/b.webp' }, { slug: 'c', title: 'Третья', summary: '', image_url: '/c.webp' }] },
  partners: { items: [partner] },
  'entities/announcements': { items: ads, total: 3 },
  'entities/banners': { items: [{ id: 12, banner_type: 'food_delivery', active: true, title: 'Орбита Чикен', button_url: '/food#product=217' }], total: 1 },
  'entities/food_categories': { items: [{ id: 31, slug: 'ufo', name: 'UFO', is_active: true }, { id: 10, slug: 'pizza-30', name: 'Пиццы', is_active: true }], total: 2 },
  'entities/food_items': { items: [dish(187, 'Пепперони', 3200, 10), dish(217, 'Орбита Чикен', 3700, 31), dish(225, 'UFO Дуэт', 7200, 31)], total: 3 },
};
replies.contest = { phase: 'vote', settings: { apply_from: '2026-12-01', apply_to: '2026-12-27', vote_from: '2026-12-28', vote_to: '2026-12-30', vote_close: '21:00' }, entries: [], draw: [], mine: { entries: [], votes: {}, tickets: 0 } };
for (const a of ads) replies[`entities/announcements/${a.id}`] = a;

async function open(page: Page, { path = '/', at = '2026-12-29T22:00:00+05:00', overrides = {}, storage = {} }: { path?: string; at?: string; overrides?: Record<string, unknown>; storage?: Record<string, string> } = {}) {
  await page.clock.install({ time: new Date(at) });
  await page.addInitScript((extra) => {
    localStorage.setItem('app_lang', 'ru'); sessionStorage.setItem('s24_welcome_done', '1');
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, storage as Record<string, string>);
  const table = { ...replies, ...overrides };
  await page.route('**/api/**', (route) => {
    const key = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1\//, '').replace(/\/$/, '');
    return route.fulfill({ json: table[key] ?? { items: [], total: 0 } });
  });
  await page.goto(path);
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const [w, h] of [[320, 640], [360, 740], [390, 844], [430, 932], [1280, 900]] as const) {
  test(`home fits ${w}×${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    await expect(page.locator('.hm-tile')).toHaveCount(6);
    await expect(page.locator('.hm-tile[href="/food"]')).toBeVisible();
    await expect(page.locator('.hm-ad', { hasText: 'Требуется продавец' })).toBeVisible();
    expect(await noSideScroll(page)).toBe(true);
    if (h >= 740) {
      const bottom = await page.locator('.hm-tile').last().evaluate((e) => e.getBoundingClientRect().bottom);
      expect(bottom).toBeLessThan(h - (w < 768 ? 64 : 0)); // both rows are above the bottom bar
    }
  });
}

test('the feed: two dishes of different categories, a working heart, the partner stays an advert', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(page.locator('.hm-dish')).toHaveCount(2);
  await expect(page.locator('.hm-dish').first()).toContainText('Орбита Чикен');
  await expect(page.locator('.hm-dish').nth(1)).toContainText('Пепперони');
  await expect(page.locator('.hm-story')).toHaveCount(2);
  await expect(page.getByTestId('home-ad-post')).toHaveAttribute('href', /\/announcements\/new/);
  await expect(page.locator('.hm-partner')).toContainText('Реклама');
  await expect(page.locator('.hm-call')).toHaveAttribute('href', 'tel:+77001112233');
  await page.locator('.hm-ad button').first().click();
  await page.locator('[data-bottom-nav]').getByText('Избранное').click();
  await expect(page).toHaveURL(/\/favorites$/);
  await expect(page.locator('.hm-ad')).toHaveCount(1);
  await page.locator('.hm-ad button').click();
  await expect(page.getByText('Здесь пока пусто')).toBeVisible();
});

test('countdown reaches midnight and becomes a greeting that stays', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { at: '2026-12-31T23:59:55+05:00' });
  await expect(page.getByRole('timer')).toContainText('00');
  await page.clock.runFor(8000);
  await expect(page.getByText('С Новым 2027 годом!')).toBeVisible();
  await expect(page.getByRole('timer')).toHaveCount(0);
});

test('snow button keeps its choice; outside the season there is no snow and no clock', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const still = page.locator('.hm-still');
  await still.click();
  await expect(still).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(still).toHaveAttribute('aria-pressed', 'true');
  await page.route('**/api/v1/seasonal**', (route) => route.fulfill({ json: { ...seasonal, enabled: false } }));
  await page.reload();
  await expect(page.locator('.hm-hero.is-plain')).toBeVisible();
  await expect(page.locator('.hm-clock, .hm-still')).toHaveCount(0);
});

test('the catalogue: synonyms, planned services without links, «назад» returns to the same results', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(page.getByRole('searchbox')).toHaveCount(0); // the home page has no search by the owner's decision
  await page.locator('.hm-tile').last().click();
  await expect(page.getByRole('heading', { name: 'Все сервисы' })).toBeVisible();
  for (const name of ['Такси', 'Мастера', 'Жильё']) await expect(page.locator('div.hm-row', { hasText: name })).toContainText('Скоро');
  await expect(page.getByRole('link', { name: /Мастера|Жильё/ })).toHaveCount(0);
  const field = page.getByRole('searchbox');
  await field.fill('щщщ');
  await expect(page.locator('.hm-nothing')).toBeVisible();
  await field.fill('пицца');
  await expect(page.locator('.hm-row').first()).toContainText('Еда');
  await field.fill('телефон');
  await page.locator('.hm-row', { hasText: 'Справочник' }).click();
  await expect(page).toHaveURL(/\/directory/);
  await page.goBack();
  await expect(field).toHaveValue('телефон');
});

test('bottom bar: each tab keeps its place, a second press on «Главная» goes up', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(page.locator('.hm-partner')).toBeVisible();
  const nav = page.locator('[data-bottom-nav]');
  await page.evaluate(() => scrollTo(0, 700));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(700);
  await nav.getByText('Избранное').click();
  await expect(page.getByRole('heading', { name: 'Избранное' })).toBeVisible();
  await nav.getByText('Главная').click();
  await page.clock.runFor(1000);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(700);
  await nav.getByText('Главная').click();
  await page.clock.runFor(1500);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test('the map is listed for the admin only until it is announced', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { path: '/services', storage: { _sp924_token: 'admin-test' } });
  await page.getByRole('link', { name: /Карта района \(видно только вам\)/ }).click();
  await expect(page).toHaveURL(/\/map$/);
});

test('the cart badge opens the cart above everything else', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { storage: { damalem_cart_v1: JSON.stringify([{ id: 74, name: 'Манты', price: 1700, quantity: 2 }]) } });
  await page.getByRole('button', { name: 'Корзина: 2' }).click();
  await expect(page.getByText('Мои корзины')).toBeVisible();
  const covers = await page.locator('.hm-still').evaluate((e) => { const r = e.getBoundingClientRect(); return !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
  expect(covers).toBe(true);
});

test('an order on its way is the first thing on the home page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const order = (id: number, status: string, created_at: string) => ({ id: `food_${id}`, type: 'food', status, order_number: id, created_at, delivery_method: 'delivery' });
  await open(page, {
    storage: { account_token: 't' },
    overrides: { 'account/cabinet': { orders: [order(42, 'done', '2026-12-29T16:00:00Z'), order(41, 'preparing', '2026-12-29T16:30:00Z'), order(7, 'new', '2026-12-01T10:00:00Z')] } },
  });
  await expect(page.getByTestId('home-order')).toContainText('Готовится');
  await expect(page.getByTestId('home-order')).toHaveAttribute('href', '/cabinet/orders/food/41');
  await expect(page.locator('[data-bottom-nav] a').nth(1)).toHaveAttribute('href', '/food');
});

test('the profile on a phone: bonuses, masked phone, sections as a list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const profile = { id: 'a', name: 'Алем', phone: '+77001234567', role: 'user', language: 'ru' };
  await open(page, {
    path: '/cabinet',
    storage: { account_token: 't', account_user_profile: JSON.stringify(profile) },
    overrides: { 'account/me': profile, 'account/cabinet': { profile, orders: [], addresses: [] }, 'dam-alem/loyalty/me': { balance: 10151 }, 'account/notifications': { items: [], unread_count: 4 } },
  });
  await expect(page.locator('.ph-bonus')).toContainText(/10\s151 бонус/);
  await expect(page.locator('.ph-person')).toContainText('+7 700 ••• 45 67');
  await expect(page.locator('.ph-row', { hasText: 'Уведомления' })).toContainText('4');
  expect(await noSideScroll(page)).toBe(true);
  await page.locator('.ph-row', { hasText: 'Адреса доставки' }).click();
  await expect(page).toHaveURL(/tab=addresses/);
  await page.getByTestId('page-back').click();
  await expect(page.locator('.ph-bonus')).toBeVisible();
});

test('a set whose pizzas ran out is not offered on the home page; the footer shows the current year', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sets = { items: [dish(234, 'Сет «Дружный коллектив»', 14990, 40), dish(235, 'Сет «Новогодний корпоратив»', 26990, 40)], total: 2 };
  await open(page, { at: '2027-01-01T16:00:00+05:00', overrides: {
    'entities/food_categories': { items: [{ id: 40, slug: 'sets', name: 'Новогодние сеты', is_active: true }], total: 1 },
    'entities/food_items': sets,
    'entities/food_settings': { items: [{ setting_key: 'featured_sets', setting_value: '{"category":"Новогодние сеты"}' }, { setting_key: 'working_hours', setting_value: '12:00 – 22:00' }], total: 2 },
    'dam-alem/menu/catalog': { products: [{ id: 234, sellable: false }, { id: 235, sellable: true }] },
  } });
  await expect(page.locator('.hm-offer')).toContainText('Новогодний корпоратив');
  await expect(page.locator('.hm-offer')).not.toContainText('Дружный коллектив');
  await expect(page.locator('footer').first()).toContainText('© 2027');
});
