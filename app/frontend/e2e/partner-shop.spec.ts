import { test, expect, type Page } from '@playwright/test';

const shop = {
  slug: 'magazin-cvetok', name: 'Magazin.cvetok', headline: 'Комнатные цветы с доставкой', logo: '', accent: '#2f5a34', hours: 'Ежедневно 10:00–19:00',
  delivery: [{ name: 'Сортировка', price: 'бесплатно' }, { name: 'Город', price: 'inDrive за счёт покупателя' }],
  categories: ['Цветущие', 'Кактусы'], delivery_note: 'Оплата магазину при получении.',
  products: [
    { sku: '10001', category: 'Цветущие', name: 'Орхидея фаленопсис', height_cm: 37, pot_cm: 8, price: 4900, image: null },
    { sku: '40001', category: 'Кактусы', name: 'Кактус', height_cm: 7, pot_cm: 5, price: 1800, image: null },
  ],
};

async function setup(page: Page) {
  const orders: unknown[] = [];
  await page.addInitScript(() => localStorage.setItem('app_lang', 'ru'));
  await page.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort());
  await page.route('**/api/**', async r => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/shops/magazin-cvetok/orders')) {
      const body = r.request().postDataJSON();
      orders.push(body);
      return r.fulfill({ status: 201, json: { id: 57, total: 4900 * 2 + 1800, notified: 1 } });
    }
    if (path.endsWith('/shops/magazin-cvetok')) return r.fulfill({ json: shop });
    if (path.endsWith('/modules')) return r.fulfill({ json: { business: true } });
    return r.fulfill({ json: { items: [], total: 0 } });
  });
  return orders;
}

test('a resident filters the catalog, fills the cart and sends the order to the shop', async ({ page }) => {
  const orders = await setup(page);
  await page.goto('/shop/magazin-cvetok');
  await expect(page.getByRole('heading', { name: 'Magazin.cvetok' })).toBeVisible();
  await expect(page.getByText('высота 37 см · горшок ⌀8 см')).toBeVisible();

  await page.getByRole('button', { name: 'Кактусы', exact: true }).click();
  await expect(page.getByText('Орхидея фаленопсис')).toHaveCount(0);
  await page.getByRole('button', { name: 'В корзину' }).click();
  await page.getByRole('button', { name: 'Все', exact: true }).click();
  await page.getByRole('article').filter({ hasText: 'Орхидея' }).getByRole('button', { name: 'В корзину' }).click();
  await page.getByRole('button', { name: 'Добавить ещё Орхидея фаленопсис' }).click();
  await expect(page.getByRole('button', { name: /Корзина · 3/ })).toContainText('11 600');

  await page.getByRole('button', { name: /Корзина · 3/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Оформление заказа' });
  await dialog.getByLabel('Имя').fill('Айгерим');
  await dialog.getByLabel('Телефон').fill('+7 707 000 00 00');
  await dialog.getByLabel('Район доставки').selectOption('Сортировка');
  await expect(dialog.getByText('Доставка: бесплатно')).toBeVisible();
  await dialog.getByLabel('Адрес').fill('Ерубаева 12, кв 40');
  await dialog.getByRole('button', { name: /Отправить заказ/ }).click();

  await expect(dialog.getByText('Заказ №57 на 11 600 ₸ передан в Magazin.cvetok')).toBeVisible();
  expect(orders).toEqual([{ name: 'Айгерим', phone: '+7 707 000 00 00', address: 'Ерубаева 12, кв 40', zone: 'Сортировка', wanted: '', comment: '', adult: false,
    items: expect.arrayContaining([{ sku: '40001', qty: 1 }, { sku: '10001', qty: 2 }]) }]);
  await expect(page.getByRole('button', { name: /Корзина ·/ })).toHaveCount(0);
});

test('a product card opens with its photo, care hints and description', async ({ page }) => {
  shop.products[0] = { ...shop.products[0], description: 'Цветёт несколько месяцев подряд.', light: 'diffused', water: 'moderate', easy: false } as typeof shop.products[0];
  await setup(page);
  await page.goto('/shop/magazin-cvetok');
  await page.getByRole('button', { name: 'Подробнее: Орхидея фаленопсис' }).click();
  const sheet = page.getByRole('dialog', { name: 'Орхидея фаленопсис' });
  await expect(sheet.getByText('Светло, без прямого солнца')).toBeVisible();
  await expect(sheet.getByText('Цветёт несколько месяцев подряд.')).toBeVisible();
  await sheet.getByRole('button', { name: 'В корзину · 4 900 ₸' }).click();
  await sheet.getByRole('button', { name: 'Перейти в корзину' }).click();
  await expect(page.getByRole('dialog', { name: 'Оформление заказа' })).toContainText('Орхидея фаленопсис');
});

type Call = { path: string; body: unknown; auth: string | null };
const cabinetOrder = { id: 7, items: [{ sku: '10001', name: 'Орхидея фаленопсис', price: 4900, qty: 1 }], total: 4900, name: 'Айгерим',
    phone: '+77070000000', address: 'Ерубаева 12', zone: 'Сортировка', wanted: '', comment: 'на подарок', status: 'new', accepted_by: '', created_at: '2026-11-03T08:00:00+00:00' };

/** The shop cabinet API; every request is recorded in `calls`. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

async function cabinetApi(page: Page, calls: Call[]) {
  const order = cabinetOrder;
  await page.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort());
  await page.route('**/api/**', async r => {
    const path = new URL(r.request().url()).pathname;
    calls.push({ path, body: r.request().postDataJSON(), auth: r.request().headers().authorization || null });
    if (path.endsWith('/shops/mine')) return r.fulfill({ json: { items: [{ slug: 'magazin-cvetok', name: 'Magazin.cvetok', logo: '' }] } });
    if (path.endsWith('/cabinet/account-login')) return r.fulfill({ json: { token: 'acc-tok', name: 'Magazin.cvetok' } });
    if (path.endsWith('/cabinet/login')) return r.fulfill({ json: { token: 'tok', name: 'Magazin.cvetok' } });
    if (path.endsWith('/cabinet/orders/7/status')) return r.fulfill({ json: { ...order, status: 'accepted', accepted_by: 'Айгуль' } });
    if (path.endsWith('/cabinet/products/10001')) return r.fulfill({ json: { ...shop.products[0], price: 5200, active: true } });
    if (path.endsWith('/cabinet/photos')) return r.fulfill({ status: 201, json: { url: '/api/v1/shops/photos/0123456789abcdef.jpg' } });
    if (path.endsWith('/shops/photos/0123456789abcdef.jpg')) return r.fulfill({ body: PNG, contentType: 'image/png' });
    if (path.endsWith('/cabinet/products') && r.request().method() === 'POST')
      return r.fulfill({ status: 201, json: { sku: 'p1a2b3c4', ...r.request().postDataJSON(), active: true } });
    if (path.endsWith('/shops/magazin-cvetok/cabinet')) return r.fulfill({ json: {
      slug: 'magazin-cvetok', name: 'Magazin.cvetok', enabled: true, accent: '#2f5a34', logo: '', hours: '', headline: '',
      statuses: { new: 'Новый', accepted: 'Принят', done: 'Выполнен', cancelled: 'Отменён' },
      stats: { new: 1, month_orders: 1, month_total: 4900 }, orders: [order],
      products: shop.products.map(p => ({ ...p, active: true })), telegram: [{ name: 'Айгуль', linked_at: '2026-11-03T07:00:00+00:00' }] } });
    if (path.endsWith('/modules')) return r.fulfill({ json: { business: true } });
    return r.fulfill({ json: { items: [], total: 0 } });
  });
}

test('the partner signs in from the Telegram link, takes an order and changes a price', async ({ page }) => {
  const calls: Call[] = [];
  await cabinetApi(page, calls);
  await page.goto('/shop/magazin-cvetok/cabinet#code=one-time-code-123');
  await expect(page.getByRole('heading', { name: 'Magazin.cvetok' })).toBeVisible();
  expect(page.url()).not.toContain('code=');
  expect(calls.find(c => c.path.endsWith('/login'))?.body).toEqual({ code: 'one-time-code-123' });
  await expect(page.getByText('+77070000000')).toBeVisible();
  await page.getByRole('button', { name: 'Принять' }).click();
  await expect(page.getByText('Принят · Айгуль')).toBeVisible();
  expect(calls.find(c => c.path.endsWith('/status'))).toMatchObject({ body: { status: 'accepted' }, auth: 'Shop tok' });

  await page.getByRole('button', { name: 'Товары' }).click();
  const price = page.getByLabel('Цена Орхидея фаленопсис');
  await price.fill('5200');
  await price.blur();
  await expect(page.getByText('Сохранено')).toBeVisible();
  expect(calls.find(c => c.path.endsWith('/products/10001'))?.body).toEqual({ price: 5200 });
});

test('a signed-in resident finds name, phone and home address already filled in', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('account_token', 'resident-token');
    localStorage.setItem('account_user_profile', JSON.stringify({ id: 5, name: 'Алем', phone: '+77001234567' }));
    localStorage.setItem('s24_shop_cart_magazin-cvetok', JSON.stringify({ '40001': 1 }));
  });
  await setup(page);
  await page.route('**/api/v1/account/me', r => r.fulfill({ json: { id: 5, name: 'Алем', phone: '+77001234567', email: '' } }));
  await page.route('**/api/v1/account/me/addresses', r => r.fulfill({ json: [
    { id: 1, address: 'Ермекова 3, кв 7', is_default: false }, { id: 2, address: 'Ерубаева 12, кв 40', is_default: true }] }));
  await page.goto('/shop/magazin-cvetok');
  await page.getByRole('button', { name: /Корзина · 1/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Оформление заказа' });
  await expect(dialog.getByLabel('Имя')).toHaveValue('Алем');
  await expect(dialog.getByLabel('Телефон')).toHaveValue('+77001234567');
  await expect(dialog.getByLabel('Адрес')).toHaveValue('Ерубаева 12, кв 40');
});

test('the owner signed in to the app by the shop number opens «Мой магазин» without the bot', async ({ page }) => {
  const calls: Call[] = [];
  await page.addInitScript(() => {
    localStorage.setItem('account_token', 'owner-token');
    localStorage.setItem('account_user_profile', JSON.stringify({ id: 9, name: 'Альбина', phone: '+77711800297' }));
  });
  await cabinetApi(page, calls);
  await page.goto('/more');
  await page.getByRole('link', { name: /Мой магазин/ }).click();
  await expect(page.getByRole('heading', { name: 'Magazin.cvetok' })).toBeVisible();
  expect(calls.find(c => c.path.endsWith('/account-login'))?.auth).toBe('Bearer owner-token');
  expect(calls.find(c => c.path.endsWith('/shops/magazin-cvetok/cabinet'))?.auth).toBe('Shop acc-tok');
});

test('a guest on the cabinet page is offered to sign in by the shop number', async ({ page }) => {
  await cabinetApi(page, []);
  await page.goto('/shop/magazin-cvetok/cabinet');
  await expect(page.getByRole('link', { name: 'Войти по номеру магазина' })).toHaveAttribute('href', '/account?redirect=%2Fshop%2Fmagazin-cvetok%2Fcabinet');
  await expect(page.getByText('«🛠 Кабинет магазина»')).toBeVisible();
});


test('the partner adds a new product with a photo from the cabinet', async ({ page }) => {
  const calls: Call[] = [];
  await cabinetApi(page, calls);
  await page.goto('/shop/magazin-cvetok/cabinet#code=one-time-code-123');
  await page.getByRole('button', { name: 'Товары' }).click();
  await page.getByRole('button', { name: 'Добавить товар' }).click();
  const form = page.getByRole('dialog', { name: 'Новый товар' });
  await expect(form.getByRole('button', { name: 'Добавить на витрину' })).toBeDisabled();
  await form.getByLabel('Фото товара').setInputFiles({ name: 'salut.png', mimeType: 'image/png', buffer: PNG });
  await expect(form.locator('img')).toHaveAttribute('src', '/api/v1/shops/photos/0123456789abcdef.jpg');
  await form.getByLabel('Название').fill('Салют «Звездопад», 36 залпов');
  await form.getByLabel('Раздел').fill('Салюты');
  await form.getByLabel('Цена, ₸').fill('15900');
  await form.getByLabel('Описание').fill('Высота 30 м, 40 секунд');
  await form.getByRole('button', { name: 'Добавить на витрину' }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByText('Салют «Звездопад», 36 залпов', { exact: true })).toBeVisible();
  expect(calls.find(c => c.path.endsWith('/cabinet/products'))?.body).toEqual({
    name: 'Салют «Звездопад», 36 залпов', category: 'Салюты', price: 15900, description: 'Высота 30 м, 40 секунд',
    image: '/api/v1/shops/photos/0123456789abcdef.jpg' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('an adults-only shop asks «мне есть 18 лет» before the order goes', async ({ page }) => {
  const orders: unknown[] = [];
  await page.addInitScript(() => localStorage.setItem('app_lang', 'ru'));
  await page.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort());
  await page.route('**/api/**', async r => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/shops/raketa/orders')) { orders.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: { id: 3, total: 4900, notified: 1 } }); }
    if (path.endsWith('/shops/raketa')) return r.fulfill({ json: { ...shop, slug: 'raketa', name: 'Ракета', adult_only: true,
      notice: 'Пиротехнику продаём только взрослым. Запускайте не ближе 50 м от домов.' } });
    if (path.endsWith('/modules')) return r.fulfill({ json: { business: true } });
    return r.fulfill({ json: { items: [], total: 0 } });
  });
  await page.goto('/shop/raketa');
  await page.getByRole('article').filter({ hasText: 'Орхидея' }).getByRole('button', { name: 'В корзину' }).click();
  await page.getByRole('button', { name: /Корзина · 1/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Оформление заказа' });
  await expect(dialog.getByText('Запускайте не ближе 50 м от домов.')).toBeVisible();
  await dialog.getByLabel('Имя').fill('Ерлан');
  await dialog.getByLabel('Телефон').fill('+7 707 000 00 00');
  await dialog.getByLabel('Район доставки').selectOption('Сортировка');
  await dialog.getByLabel('Адрес').fill('Уранова 10');
  const send = dialog.getByRole('button', { name: /Отправить заказ/ });
  await expect(send).toBeDisabled();
  await dialog.getByLabel('Мне есть 18 лет. При получении покажу документ.').check();
  await send.click();
  await expect.poll(() => orders.length).toBe(1);
  expect(orders[0]).toMatchObject({ adult: true });
});

test('a showcase with a banner shows it, the short facts and whole poster pictures', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app_lang', 'ru'));
  await page.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort());
  await page.route('**/api/**', async r => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/shops/raketa')) return r.fulfill({ json: { ...shop, slug: 'raketa', name: 'Ракета', adult_only: true, hours: 'Круглосуточно',
      banner: '/partners/raketa/logo.webp', image_fit: 'contain', headline: 'Салюты к Новому году',
      delivery: [{ name: 'Сортировка', price: 'бесплатно' }, { name: 'Самовывоз: ул. Мануильского', price: 'бесплатно' }],
      products: [{ ...shop.products[0], image: '/partners/raketa/logo.webp' }] } });
    if (path.endsWith('/modules')) return r.fulfill({ json: { business: true } });
    return r.fulfill({ json: { items: [], total: 0 } });
  });
  await page.goto('/shop/raketa');
  await expect(page.getByRole('img', { name: 'Салюты к Новому году' })).toBeVisible();
  const facts = page.getByRole('list', { name: 'Коротко о магазине' });
  for (const fact of ['Бесплатно: Сортировка', 'Круглосуточно', 'Самовывоз: ул. Мануильского', 'Оплата при получении', '18+'])
    await expect(facts.getByText(fact)).toBeVisible();
  await expect(page.getByRole('img', { name: 'Орхидея фаленопсис' })).toHaveClass(/object-contain/);
});

test('delivery is switched off: only the points of the shop, no address, nothing promises to bring', async ({ page }) => {
  const orders: Record<string, unknown>[] = [];
  await page.addInitScript(() => localStorage.setItem('app_lang', 'ru'));
  await page.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort());
  await page.route('**/api/**', async r => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/shops/raketa/orders')) { orders.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: { id: 58, total: 1800, notified: 1 } }); }
    if (path.endsWith('/shops/raketa')) return r.fulfill({ json: { ...shop, slug: 'raketa', name: 'Ракета', delivery: [{ name: 'Самовывоз: ул. Мануильского', price: 'бесплатно' }, { name: 'Самовывоз: ул. Затаевича', price: 'бесплатно' }] } });
    if (path.endsWith('/modules')) return r.fulfill({ json: { business: true } });
    return r.fulfill({ json: { items: [], total: 0 } });
  });
  await page.goto('/shop/raketa');
  await expect(page.getByText('Только самовывоз')).toBeVisible();
  await expect(page.getByText(/привезёт|Доставка до двери|Район доставки/)).toHaveCount(0);
  await page.getByRole('article').filter({ hasText: 'Кактус' }).getByRole('button', { name: 'В корзину' }).click();
  await page.getByRole('button', { name: /Корзина · 1/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Оформление заказа' });
  await dialog.getByLabel('Имя').fill('Айгерим'); await dialog.getByLabel('Телефон').fill('+7 707 000 00 00');
  await expect(dialog.getByLabel('Адрес')).toHaveCount(0);
  await dialog.getByLabel('Где заберёте').selectOption('Самовывоз: ул. Затаевича');
  await dialog.getByRole('button', { name: /Отправить заказ/ }).click();
  await expect.poll(() => orders.length).toBe(1);
  expect(orders[0]).toMatchObject({ zone: 'Самовывоз: ул. Затаевича', address: 'Самовывоз: ул. Затаевича' });
});

test('orders are paused: the reason on top, goods to look at, nothing to buy with', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app_lang', 'ru'));
  await page.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort());
  await page.route('**/api/**', r => r.fulfill({ json: new URL(r.request().url()).pathname.endsWith('/shops/raketa') ? { ...shop, slug: 'raketa', orders_paused: 'Заказы на сайте сейчас не принимаем.' } : { business: true, items: [], total: 0 } }));
  await page.goto('/shop/raketa');
  await expect(page.getByText('Заказы на сайте сейчас не принимаем.')).toBeVisible();
  await expect(page.getByRole('button', { name: /корзин/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Подробнее: Кактус' }).click();
  await expect(page.getByRole('button', { name: /корзин/i })).toHaveCount(0);
});
