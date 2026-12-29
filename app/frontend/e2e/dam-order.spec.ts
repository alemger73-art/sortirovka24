import { test, expect } from '@playwright/test';
import { saveFoodCheckoutReturn, takeFoodCheckoutReturn, type FoodCheckoutReturn } from '../src/lib/foodCheckoutReturn';
import { add, damStore, dish, NIGHT, openCart, openMenu, pickup } from './support/dam';

// The whole DAM ALEM order against a mocked API: menu, dish, set, cart, address, time, checkout, status.
test.use({ viewport: { width: 390, height: 844 } });

const summary = (page: import('@playwright/test').Page) => page.getByTestId('dam-order-summary');

test('menu: status, hits, portions on one card, «+» without a dialog, basket bar', async ({ page }) => {
  await damStore(page);
  await openMenu(page);
  await expect(page.getByTestId('dam-status')).toHaveText('Открыто до 22:00');
  await expect(page.locator('.dm-section').first().getByRole('heading', { name: 'Хиты' })).toBeVisible();
  // «5 шт» and «10 шт» are one card with the lowest price; a dish out of stock stays visible and cannot be added.
  const manty = dish(page, 'Жареные манты');
  await expect(manty).toContainText('от 1 700 ₸');
  await expect(page.locator('#dam-menu').getByText('Манты жареные - 10 шт')).toHaveCount(0);
  await expect(dish(page, 'Манты на пару')).toContainText('Временно нет');
  await expect(dish(page, 'Манты на пару').getByTestId('dam-dish-add')).toHaveCount(0);

  await add(page, 'Пепперони');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await dish(page, 'Пепперони').getByTestId('dam-cart-qty-plus').click();
  await expect(page.getByTestId('dam-cart-bar')).toContainText('Корзина · 2');
  await expect(page.getByTestId('dam-cart-bar')).toContainText('6 400 ₸');
  for (const id of ['dam-cart-qty-plus', 'dam-cart-qty-minus']) expect((await dish(page, 'Пепперони').getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(48);
});

test('portion of a dish: the choice changes the price, the cart shows the name with the portion and lets change it', async ({ page }) => {
  await damStore(page);
  await openMenu(page);
  await dish(page, 'Жареные манты').getByRole('button', { name: 'Выбрать: Жареные манты' }).click();
  const screen = page.getByTestId('dam-dish-screen');
  await expect(page.getByTestId('dam-product-add')).toHaveText('В корзину · 1 700 ₸');
  await screen.getByRole('radio', { name: /10 шт/ }).check({ force: true });
  await expect(page.getByTestId('dam-product-add')).toHaveText('В корзину · 3 200 ₸');
  await page.getByTestId('dam-product-add').click();
  await expect(screen).toHaveCount(0);
  await openCart(page);
  await expect(page.getByTestId('dam-cart-line')).toContainText('Жареные манты');
  await expect(page.getByTestId('dam-cart-line')).toContainText('10 шт');
  await page.getByRole('button', { name: 'Изменить' }).click();
  await screen.getByRole('radio', { name: /^5 шт/ }).check({ force: true });
  await page.getByTestId('dam-product-add').click();
  await expect(page.getByTestId('dam-cart-line')).toHaveCount(1);
  await expect(page.getByTestId('dam-cart-line')).toContainText('1 700 ₸');
});

test('set: «Выбрано 2 из 3», nothing can be added until the set is full', async ({ page }) => {
  await damStore(page);
  await openMenu(page, '/food#product=90');
  const screen = page.getByTestId('dam-dish-screen');
  const step = page.getByTestId('dam-combo-step');
  await expect(step).toHaveCount(1);
  await expect(step).toContainText('Выбрано 0 из 3');
  await page.getByTestId('dam-product-add').click();
  await expect(screen).toContainText('Пицца: выберите ещё 3');
  const row = (name: string) => step.locator('.dm-option').filter({ hasText: name });
  await row('Пепперони').click();
  await row('Пепперони').getByTestId('dam-cart-qty-plus').click();
  await expect(step).toContainText('Выбрано 2 из 3');
  await row('Маргарита').click();
  await expect(step).toContainText('Выбрано 3 из 3');
  await page.getByTestId('dam-product-add').click();
  await expect(screen).toHaveCount(0);
  await openCart(page);
  await expect(page.getByTestId('dam-cart-line')).toContainText('Пепперони ×2');
  await expect(page.getByTestId('dam-cart-line')).toContainText('Маргарита');
});

test('search forgives typing mistakes and other names of a dish', async ({ page }) => {
  await damStore(page);
  await openMenu(page);
  const box = page.getByRole('searchbox', { name: 'Найти блюдо' });
  for (const [typed, found] of [['пеперони', 'Пепперони'], ['бургир', 'UFO Бургер говяжий'], ['манти', 'Жареные манты']]) {
    await box.fill(typed);
    await expect(page.getByTestId('dam-dish').filter({ hasText: found }).first()).toBeVisible();
  }
  await box.fill('суши');
  await expect(page.getByText('Такого блюда пока нет')).toBeVisible();
  await page.getByRole('button', { name: 'Показать всё меню' }).click();
  await expect(dish(page, 'Пепперони')).toBeVisible();
});

test('cart: minimum order, bonuses on and off, removal with «Вернуть», empty cart', async ({ page }) => {
  await damStore(page);
  await openMenu(page);
  await add(page, 'UFO Бургер куриный');
  await openCart(page);
  await pickup(page);
  await expect(page.getByTestId('dam-cart-checkout')).toHaveText('Добавьте ещё на 400 ₸');
  await page.getByTestId('dam-cart-qty-plus').click();
  await expect(page.getByTestId('dam-cart-checkout')).toHaveText('К оформлению · 2 560 ₸');
  const bonus = page.getByTestId('dam-bonus-toggle');
  await expect(bonus).toHaveAttribute('aria-checked', 'true');
  await expect(summary(page)).toContainText('−640 ₸');
  await bonus.click();
  await expect(summary(page)).not.toContainText('Бонусы');
  await expect(summary(page)).toContainText('3 200 ₸');

  await page.getByRole('button', { name: 'Удалить: UFO Бургер куриный' }).click();
  await expect(page.getByTestId('dam-cart-empty')).toBeVisible();
  await page.getByRole('button', { name: 'Вернуть' }).click();
  await expect(page.getByTestId('dam-cart-line')).toContainText('UFO Бургер куриный');
  await expect(page.getByTestId('dam-cart-qty-value')).toHaveText('2');
});

test('delivery: the total says «Без доставки» until the address is known; outside the zone the customer may pick up', async ({ page }) => {
  const shop = await damStore(page);
  await openMenu(page);
  await add(page, 'Пепперони');
  await openCart(page);
  await expect(summary(page)).toContainText('Без доставки');
  await expect(page.getByTestId('dam-cart-checkout')).toHaveText('Указать адрес');
  await page.getByTestId('dam-cart-checkout').click();
  const sheet = page.getByTestId('dam-address-sheet');
  await page.getByTestId('dam-address-save').click();
  await expect(page.getByTestId('dam-address-problem')).toContainText('Укажите улицу и номер дома');
  await page.getByTestId('dam-address-street').fill('Абая');
  await page.getByTestId('dam-address-house').fill('1');
  await page.getByTestId('dam-address-save').click();
  await expect(page.getByTestId('dam-address-problem')).toContainText('вне зоны доставки');
  await expect(sheet.getByRole('button', { name: 'Заберу сам' })).toBeVisible();

  await page.getByTestId('dam-address-street').fill('Локомотивная');
  await page.getByTestId('dam-address-house').fill('149');
  await sheet.getByLabel('Квартира').fill('18');
  await sheet.getByRole('checkbox', { name: /Поднять до квартиры/ }).check();
  await sheet.getByLabel('Комментарий курьеру').fill('Код 12');
  await page.getByTestId('dam-address-save').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId('dam-row-place')).toContainText('Локомотивная, 149');
  // 3 200 + 600 + 300 for the flat − 640 bonuses.
  await expect(page.getByTestId('dam-cart-checkout')).toHaveText('К оформлению · 3 460 ₸');
  await page.getByTestId('dam-cart-checkout').click();
  await page.getByTestId('dam-checkout-submit').click();
  await expect.poll(() => shop.orders.length).toBe(1);
  const order = shop.orders[0];
  // The order keeps the house the customer typed, not the one the geocoder found.
  expect(String(order.delivery_address)).toContain('Локомотивная, 149');
  expect(String(order.delivery_address)).toContain('кв. 18');
  expect(String(order.delivery_address)).not.toContain('41');
  expect(String(order.comment)).toContain('Курьеру: Код 12');
  expect(order).toMatchObject({ delivery_method: 'delivery', delivery_fee: 600, deliver_to_apartment: true, apartment_delivery_fee: 300, bonus_points_to_use: 640, total_amount: 3460 });
});

test('closed kitchen: only a preorder, a slot taken meanwhile is asked again', async ({ page }) => {
  const shop = await damStore(page, { now: NIGHT });
  await openMenu(page);
  await expect(page.getByTestId('dam-status')).toHaveText('Закрыто · Предзаказ с 11:00');
  await add(page, 'Пепперони');
  await openCart(page);
  await pickup(page);
  await expect(page.getByTestId('dam-cart-checkout')).toHaveText('Выбрать время');
  await page.getByTestId('dam-cart-checkout').click();
  const sheet = page.getByTestId('dam-time-sheet');
  await expect(sheet.getByText('Как можно скорее')).toHaveCount(0);
  await sheet.getByRole('button', { name: '17:30' }).click();
  await expect(sheet).toContainText('30 декабря в 17:30');
  await page.getByTestId('dam-time-save').click();
  await page.getByTestId('dam-cart-checkout').click();
  await expect(page.getByTestId('dam-checkout-submit')).toHaveText('Оформить предзаказ · 2 560 ₸');

  shop.taken.add('2026-12-30 17:30');
  await page.getByTestId('dam-checkout-submit').click();
  await expect(sheet).toContainText('Это время уже занято');
  expect(shop.orders).toHaveLength(0);
  await sheet.getByRole('button', { name: '18:00' }).click();
  await page.getByTestId('dam-time-save').click();
  await page.getByTestId('dam-checkout-submit').click();
  await expect.poll(() => shop.orders.length).toBe(1);
  expect(new Date(String(shop.orders[0].scheduled_for)).toISOString()).toBe('2026-12-30T13:00:00.000Z');
});

test('checkout: contacts from the account, promo, Kaspi, one order for a double tap, live status', async ({ page }) => {
  const shop = await damStore(page);
  shop.orderDelay = 700;
  await openMenu(page);
  await add(page, 'Пепперони');
  await add(page, 'UFO Бургер говяжий');
  await openCart(page);
  await pickup(page);
  await page.getByTestId('dam-cart-checkout').click();
  await expect(page.getByTestId('dam-contact-card')).toContainText('Айгерим');
  await expect(page.getByTestId('dam-contact-card')).toContainText('+7 701 ••• •• 78');
  await page.getByTestId('dam-promo-toggle').click();
  const promo = page.getByRole('textbox', { name: 'Промокод' });
  await promo.fill('НЕТ');
  await page.getByRole('button', { name: 'Применить' }).click();
  await expect(page.getByText('Промокод недействителен').first()).toBeVisible();
  await expect(summary(page)).not.toContainText('Промокод');
  await promo.fill('damalem10');
  await page.getByRole('button', { name: 'Применить' }).click();
  await expect(summary(page)).toContainText('−520 ₸');
  await page.getByRole('group', { name: 'Оплата' }).getByRole('button', { name: 'Kaspi переводом' }).click();
  const wa = decodeURIComponent((await page.getByTestId('dam-whatsapp-order').getAttribute('href'))!).replace(/\u00a0/g, ' ');
  expect(wa).toContain('https://wa.me/77470304096?text=');
  expect(wa).toContain('Пепперони');
  await page.getByTestId('dam-checkout-submit').dblclick();
  const done = page.getByTestId('dam-order-done');
  await expect(done).toContainText('№ 1047');
  expect(shop.orders).toHaveLength(1);
  expect(shop.orders[0]).toMatchObject({ customer_name: 'Айгерим', customer_phone: '+77012345678', delivery_method: 'pickup', payment_method: 'kaspi_transfer', promo_code: 'DAMALEM10', legal_accepted: true });
  expect(String(shop.orders[0].request_key)).toMatch(/[0-9a-f-]{20,}/);
  await expect(done.locator('[aria-current="step"]')).toHaveText('Заказ получен');
  shop.status = 'ready';
  await expect(done.locator('[aria-current="step"]')).toHaveText('Готов к выдаче', { timeout: 20_000 });
});

test('a refused order keeps the cart and its key, so the second try cannot make a copy', async ({ page }) => {
  const shop = await damStore(page);
  await openMenu(page);
  await add(page, 'Пепперони');
  await openCart(page);
  await pickup(page);
  await page.getByTestId('dam-cart-checkout').click();
  shop.orderError = 'Сервер занят, попробуйте ещё раз';
  await page.getByTestId('dam-checkout-submit').click();
  await expect(page.getByText('Сервер занят, попробуйте ещё раз').first()).toBeVisible();
  await expect(page.getByTestId('dam-checkout-submit')).toBeEnabled();
  shop.orderError = '';
  await page.getByTestId('dam-checkout-submit').click();
  await expect(page.getByTestId('dam-order-done')).toBeVisible();
  expect(shop.orders).toHaveLength(2);
  expect(shop.orders[1].request_key).toBe(shop.orders[0].request_key);
});

test('guest: orders without signing in; signing in returns to the same cart', async ({ page }) => {
  const shop = await damStore(page, { signedIn: false });
  await openMenu(page);
  await add(page, 'Пепперони');
  await openCart(page);
  await expect(page.getByTestId('dam-bonus-toggle')).toHaveCount(0);
  await expect(page.getByTestId('dam-guest-banner')).toContainText('спишем 300 бонусов');
  await pickup(page);
  await expect(page.getByTestId('dam-cart-checkout')).toHaveText('Указать контакты');
  await page.getByTestId('dam-cart-checkout').click();
  await page.getByTestId('dam-contact-save').click();
  await expect(page.getByTestId('dam-contact-sheet')).toContainText('Укажите имя');
  await page.getByLabel('Имя').fill('Ерлан');
  await page.getByLabel('Телефон').fill('+77054121890');
  await page.getByTestId('dam-contact-save').click();
  await page.getByTestId('dam-cart-checkout').click();
  await expect(page.getByTestId('dam-contact-card')).toContainText('Ерлан');
  await page.getByTestId('dam-checkout-submit').click();
  await expect.poll(() => shop.orders.length).toBe(1);
  expect(shop.orders[0]).toMatchObject({ customer_name: 'Ерлан', customer_phone: '+77054121890', payment_method: 'cash' });
  expect(shop.orders[0].bonus_points_to_use).toBeUndefined();

  await openMenu(page);
  await add(page, 'Пепперони');
  await openCart(page);
  await page.getByTestId('dam-guest-login').click();
  await expect(page).toHaveURL(/\/login\?redirect=/);
  expect(decodeURIComponent(new URL(page.url()).searchParams.get('redirect')!)).toMatch(/^\/food\?.*tab=cart.*checkout=resume/);
});

test('«назад» closes the open sheet first, the cart survives a reload', async ({ page }) => {
  await damStore(page);
  await openMenu(page);
  await add(page, 'Пепперони');
  await openCart(page);
  await page.getByTestId('dam-row-time').click();
  await expect(page.getByTestId('dam-time-sheet')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('dam-time-sheet')).toHaveCount(0);
  await expect(page.getByTestId('dam-order-screen')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('dam-cart-line')).toContainText('Пепперони', { timeout: 20_000 });
  await page.goto('/food?tab=checkout');
  await expect(page.getByTestId('dam-checkout')).toContainText('Пепперони', { timeout: 20_000 });
  await page.getByTestId('dam-row-time').click();
  await expect(page.getByTestId('dam-time-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('dam-time-sheet')).toHaveCount(0);
});

test('a dish stopped by the kitchen leaves the cart with an explanation', async ({ page }) => {
  const shop = await damStore(page);
  await openMenu(page);
  await add(page, 'Пепперони');
  await add(page, 'UFO Бургер говяжий');
  await openCart(page);
  shop.stopped.add(18);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('alert')).toContainText('Пепперони', { timeout: 40_000 });
  await expect(page.getByTestId('dam-cart-line')).toHaveCount(1);
});

test('gift: the first one is chosen, «Сменить» takes the other', async ({ page }) => {
  const shop = await damStore(page, { settings: { loyalty_enabled: '1', loyalty_gifts: JSON.stringify([
    { id: 'fries', title: 'Картофель фри', min_amount: 3000, is_active: true, sort_order: 1 }, { id: 'lemonade', title: 'Лимонад', min_amount: 3000, is_active: true, sort_order: 2 },
  ]) } });
  await openMenu(page);
  await add(page, 'Пепперони');
  await openCart(page);
  await pickup(page);
  await expect(page.getByTestId('dam-gift')).toContainText('Ваш подарок: Картофель фри');
  await page.getByTestId('dam-gift').click();
  await expect(page.getByTestId('dam-gift')).toContainText('Лимонад');
  await page.getByTestId('dam-cart-checkout').click();
  await page.getByTestId('dam-checkout-submit').click();
  await expect.poll(() => shop.orders.length).toBe(1);
  expect(shop.orders[0]).toMatchObject({ selected_gift_id: 'lemonade' });
});

for (const [width, height] of [[320, 640], [360, 740], [390, 844], [430, 932], [820, 1180], [1280, 900]]) {
  test(`fits ${width}×${height}, also with enlarged text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await damStore(page, { lang: width === 360 ? 'kz' : 'ru' });
    await openMenu(page);
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const enlarge = (px: string) => page.evaluate((v) => { document.documentElement.style.fontSize = v; }, px);
    await page.getByTestId('dam-dish-add').first().click();
    for (const url of ['/food', '/food?tab=cart', '/food?tab=cart&sheet=address', '/food?tab=cart&sheet=time', '/food?tab=checkout']) {
      await page.goto(url);
      await expect(page.getByTestId('dam-page')).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(500);
      await fits();
      await enlarge('20px');
      await fits();
    }
    expect(errors).toEqual([]);
  });
}

test('corrupted storage preserves valid lines', async () => {
  const { loadFoodCart } = await import('../src/lib/foodCartStorage');
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => JSON.stringify([null, { itemId: 1, quantity: -3 }, { itemId: 1, quantity: 1.5 }, { itemId: 1, quantity: 2, selections: { 1: [2, 2, 'bad', -1] } }, { itemId: 2, quantity: 1 }]),
  } });
  try {
    const cart = loadFoodCart([{ id: 1, name: 'Test', price: 100, category_id: 1 }, { id: 2, name: 'Unavailable', price: 100, category_id: 1, available: false }]);
    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(2);
    expect(cart[0].selections).toEqual({1:[2,2]}); // Preserve modifier quantity while dropping invalid IDs.
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('form return storage consumes once and rejects expired or corrupted state', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const now = Date.now;
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  } });
  const form: FoodCheckoutReturn = { step: 3, deliveryMethod: 'pickup', customerName: 'Синтетический клиент',
    customerPhone: '+77000000000', deliveryAddress: '', apartment: '', deliverToApartment: false,
    comment: 'Тест', preorder: false, schedule: '', cashGiven: '10000', payment: 'cash', selectedGiftId: null };
  try {
    saveFoodCheckoutReturn(form);
    expect(takeFoodCheckoutReturn()).toMatchObject(form);
    expect(takeFoodCheckoutReturn()).toBeNull();
    Date.now = () => now() - 31 * 60 * 1000;
    saveFoodCheckoutReturn(form);
    Date.now = now;
    expect(takeFoodCheckoutReturn()).toBeNull();
    saveFoodCheckoutReturn(form);
    for (const key of data.keys()) data.set(key, '{broken');
    expect(takeFoodCheckoutReturn()).toBeNull();
    expect(data.size).toBe(0);
  } finally {
    Date.now = now;
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});
