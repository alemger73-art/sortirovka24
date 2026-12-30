import { expect, test, type Page } from '@playwright/test';
import { cabinet, foodOrder, NOTICES, ORDERS } from './support/cabinet';
import { damStore, openMenu, add } from './support/dam';

const FOOD = 'food';
const PHOTOS = { 14: `/${FOOD}/dam/183.webp`, 18: `/${FOOD}/dam/187.webp`, 74: `/${FOOD}/dam/74.webp`, 75: `/${FOOD}/dam/75.webp` };
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

/** Evidence for the owner: `SHOTS=dir` saves the screens. */
const shot = async (page: Page, name: string, fullPage = false) => {
  if (!process.env.SHOTS) return;
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
const JPG = { name: 'me.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };

test('personal data: button wakes up on a change, saves once, keeps the text on failure', async ({ page }) => {
  const state = await cabinet(page);
  await page.goto('/cabinet?tab=profile');
  const save = page.getByTestId('profile-save');
  await expect(save).toBeDisabled();
  await expect(page.getByTestId('profile-phone')).toHaveText('+7 700 ••• •• 45');
  await shot(page, 'profile');
  await page.getByTestId('profile-name').fill('');
  await save.click();
  await expect(page.getByText('Укажите имя')).toBeVisible();
  await page.getByTestId('profile-name').fill('Алемгер');
  await page.getByTestId('profile-email').fill('нет');
  await save.click();
  await expect(page.getByText('Проверьте адрес почты')).toBeVisible();
  await page.getByTestId('profile-email').fill('a@b.kz');
  state.fail.add('PUT account/me');
  await save.click();
  await expect(page.getByText('Не удалось сохранить изменения. Попробуйте ещё раз')).toBeVisible();
  await expect(page.getByTestId('profile-name')).toHaveValue('Алемгер');
  state.fail.clear();
  await save.click();
  await expect(page.getByText('Изменения сохранены')).toBeVisible();
  await expect(save).toBeDisabled();
  const sent = state.writes.filter((w) => w.path === 'account/me').at(-1)!.body;
  expect(sent).toEqual({ name: 'Алемгер', email: 'a@b.kz', language: 'ru' });
});

test('unsaved changes are asked about on «назад», on a link and by the phone button', async ({ page }) => {
  await cabinet(page);
  await page.goto('/cabinet');
  await page.goto('/cabinet?tab=profile');
  await page.getByTestId('profile-name').fill('Другой');
  await page.getByTestId('page-back').click();
  const sheet = page.getByTestId('leave-sheet');
  await expect(sheet).toContainText('У вас есть несохранённые изменения');
  await sheet.getByRole('button', { name: 'Продолжить редактирование' }).click();
  await expect(page.getByTestId('profile-name')).toHaveValue('Другой');
  await page.goBack();
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId('profile-name')).toHaveValue('Другой');
  await sheet.getByRole('button', { name: 'Продолжить редактирование' }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Главная' }).last().click();
  await sheet.getByRole('button', { name: 'Выйти без сохранения' }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
});

test('language is part of the form and switches the page after saving', async ({ page }) => {
  await cabinet(page);
  await page.goto('/cabinet?tab=profile');
  await page.getByRole('button', { name: 'Қазақша' }).click();
  await page.getByTestId('profile-save').click();
  await expect(page.getByRole('heading', { name: 'Жеке деректер' })).toBeVisible();
});

test('photo: choose, crop, save; remove is offered only when there is one', async ({ page }) => {
  const state = await cabinet(page);
  await page.goto('/cabinet?tab=profile');
  await page.getByTestId('photo-change').click();
  await expect(page.getByTestId('photo-sheet').getByText('Удалить фотографию')).toHaveCount(0);
  await shot(page, 'photo-sheet');
  await page.getByTestId('photo-gallery').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(page.getByTestId('photo-sheet').getByRole('alert')).toBeVisible();
  await page.getByTestId('photo-gallery').setInputFiles(JPG);
  await expect(page.getByTestId('photo-crop')).toBeVisible();
  await page.getByRole('slider').fill('2');
  await page.getByTestId('photo-save').click();
  await expect(page.getByTestId('photo-crop')).toHaveCount(0);
  // The mocked server gives no upload address: the page says so and keeps the old picture.
  await expect(page.getByText('Не удалось сохранить фото. Попробуйте ещё раз')).toBeVisible();
  expect(state.writes.some((w) => w.path.includes('avatar'))).toBe(true);
});

test('notifications: groups, one counter, read by opening, «Прочитать все» only for this section', async ({ page }) => {
  const work = { id: 20, entity_type: 'partner_shop_order', shop: 'salut', title: 'Новый заказ №12', body: '10 000 ₸ · Доставка', category: 'store', path: '/shop/salut/cabinet?order=12', is_read: false, created_at: '2026-12-30T12:00:00+05:00' };
  const state = await cabinet(page, { shops: ['salut'], notifications: [work, ...NOTICES] });
  await page.goto('/cabinet?tab=notifications');
  await expect(page.getByTestId('unread-count')).toHaveText('3 непрочитанных');
  await expect(page.getByRole('heading', { name: 'Сегодня' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Вчера' })).toBeVisible();
  await expect(page.getByText('Новый заказ №12')).toHaveCount(0);
  await shot(page, 'alerts');
  await page.getByTestId('read-all').click();
  await expect(page.getByTestId('unread-count')).toHaveCount(0);
  expect(state.notices.find((n) => n.id === 20)!.is_read).toBe(false);
  await page.getByRole('button', { name: 'Магазин' }).click();
  await expect(page.getByTestId('unread-count')).toHaveText('1 непрочитанное');
  await expect(page.getByTestId('notification')).toHaveCount(1);
});

test('notification opens its order, is read there and «назад» returns to the list', async ({ page }) => {
  const state = await cabinet(page);
  await page.goto('/cabinet?tab=notifications');
  await page.getByText('Заказ №57 принят').click();
  await expect(page.getByRole('heading', { name: 'Заказ №57' })).toBeVisible();
  expect(state.notices.find((n) => n.id === 9)!.is_read).toBe(true);
  await page.getByTestId('page-back').click();
  await expect(page.getByTestId('unread-count')).toHaveText('2 непрочитанных');
});

test('a guest shop switch is absent, settings are saved on the server and go back on failure', async ({ page }) => {
  const state = await cabinet(page);
  await page.goto('/cabinet?tab=notifications');
  await expect(page.getByRole('button', { name: 'Магазин' })).toHaveCount(0);
  await page.getByTestId('notify-settings').click();
  await expect(page.getByTestId('notify-shop')).toHaveCount(0);
  const news = page.getByTestId('notify-news');
  await expect(news).not.toBeChecked();
  await news.click();
  await expect.poll(() => state.prefs.news).toBe(true);
  await shot(page, 'notify-settings');
  state.fail.add('PUT push/preferences');
  await news.click();
  await expect(page.getByText('Настройка не сохранилась')).toBeVisible();
  await expect(news).toBeChecked();
});

test('notifications load in pages without doubles; a failure keeps the list', async ({ page }) => {
  const many = Array.from({ length: 45 }, (_, i) => ({ id: 100 - i, title: `Сообщение ${100 - i}`, body: '', category: 'news', path: '', is_read: false, created_at: '2026-12-30T10:00:00+05:00' }));
  const state = await cabinet(page, { notifications: many });
  await page.goto('/cabinet?tab=notifications');
  await expect(page.getByTestId('notification')).toHaveCount(20);
  await page.getByRole('button', { name: 'Показать ещё' }).click();
  await expect(page.getByTestId('notification')).toHaveCount(40);
  await page.clock.runFor(31_000);
  await expect(page.getByTestId('notification')).toHaveCount(40);
  state.fail.add('GET account/notifications');
  await page.clock.runFor(31_000);
  await expect(page.getByRole('button', { name: 'Повторить' })).toBeVisible();
  await expect(page.getByTestId('notification')).toHaveCount(40);
});

test('orders: cards, filter, empty states and paging', async ({ page }) => {
  const orders = [...ORDERS, ...Array.from({ length: 12 }, (_, i) => foodOrder(40 - i, 'done', '2026-10-01T12:00:00+05:00', 1000, [{ id: 14, name: 'UFO Бургер говяжий', price: 1000, quantity: 1 }]))];
  const state = await cabinet(page, { orders, photos: PHOTOS });
  await page.goto('/cabinet?tab=orders');
  const cards = page.getByTestId('order-card');
  await expect(cards).toHaveCount(10);
  await expect(cards.first()).toContainText('Доставлен');
  await expect(cards.first()).toContainText('DAM ALEM');
  await expect(cards.first()).toContainText('23 ноября, 18:50');
  await shot(page, 'orders');
  await page.getByTestId('orders-more').click();
  await expect(cards).toHaveCount(15);
  await page.getByRole('button', { name: 'Активные' }).click();
  await expect(page.getByText('Сейчас нет активных заказов')).toBeVisible();
  state.orders.unshift(foodOrder(58, 'preparing', '2026-12-30T14:00:00+05:00', 3200, [{ id: 18, name: 'Пепперони', price: 3200, quantity: 1 }]));
  await page.clock.runFor(11_000);
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Готовится');
  await expect(cards.getByTestId('order-repeat')).toHaveCount(0);
  await cards.getByRole('link', { name: 'Подробнее' }).click();
  await expect(page.locator('[aria-current="step"]')).toHaveText('Готовится');
  await shot(page, 'active-order', true);
  await page.getByTestId('page-back').click();
  await expect(page.getByRole('button', { name: 'Активные' })).toHaveAttribute('aria-pressed', 'true');
});

test('a person without orders is led to the menu', async ({ page }) => {
  await cabinet(page, { orders: [] });
  await page.goto('/cabinet?tab=orders');
  await expect(page.getByText('У вас пока нет заказов')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Перейти в меню' })).toHaveAttribute('href', '/food');
});

test('order: historical prices, sums, receipt without a claim to be fiscal', async ({ page }) => {
  await cabinet(page, { photos: PHOTOS });
  await page.goto('/cabinet/orders/food/57');
  await expect(page.getByRole('heading', { name: 'Доставлен' })).toBeVisible();
  const text = page.locator('main.ac-page');
  for (const part of ['UFO Бургер говяжий', 'Локомотивная, 149', 'До подъезда', 'Наличные', 'Списано бонусов', 'Начислено бонусов']) await expect(text).toContainText(part);
  await expect(text).not.toContainText('(до подъезда)');
  await expect(text).not.toContainText('Комментарий');
  await expect(page.locator('[aria-current="step"]')).toHaveCount(0);
  await shot(page, 'order', true);
  await page.getByTestId('order-receipt').click();
  await expect(page.getByTestId('receipt-sheet')).toContainText('Не является фискальным чеком');
  await shot(page, 'receipt');
  await page.goBack();
  await expect(page.getByTestId('receipt-sheet')).toHaveCount(0);
});

test('cancelled order has no steps; another person’s order is not shown', async ({ page }) => {
  await cabinet(page, { orders: [foodOrder(60, 'cancelled', '2026-12-30T12:00:00+05:00', 2000, [{ id: 14, name: 'UFO Бургер говяжий', price: 2000, quantity: 1 }])] });
  await page.goto('/cabinet/orders/food/60');
  await expect(page.getByRole('heading', { name: 'Отменён' })).toBeVisible();
  await expect(page.locator('.ac-stages')).toHaveCount(0);
  await page.goto('/cabinet/orders/food/999');
  await expect(page.getByText('Заказ не найден')).toBeVisible();
});

test.describe('repeat', () => {
  const save = (page: Page, items: unknown[], extra = {}) => page.addInitScript(([rows, more]) => {
    if (sessionStorage.getItem('repeat_test')) return;
    sessionStorage.setItem('repeat_test', '1');
    sessionStorage.setItem('damalem_repeat_order', JSON.stringify({ order_items: JSON.stringify(rows), delivery_method: 'pickup', ...(more as object) }));
  }, [items, extra] as const);

  test('nothing changed and the cart is empty: straight to the cart, never ordered', async ({ page }) => {
    const store = await damStore(page);
    await save(page, [{ id: 18, name: 'Пепперони', price: 3200, quantity: 2 }]);
    await page.goto('/food');
    await expect(page.getByTestId('dam-order-screen')).toContainText('Пепперони');
    await expect(page).toHaveURL(/tab=cart/);
    await expect(page.getByTestId('repeat-sheet')).toHaveCount(0);
    expect(store.orders).toHaveLength(0);
  });

  test('new prices and missing dishes are named; the full cart is not lost', async ({ page }) => {
    const store = await damStore(page);
    await openMenu(page);
    await add(page, 'UFO Бургер говяжий');
    await page.evaluate(() => sessionStorage.setItem('damalem_repeat_order', JSON.stringify({ delivery_method: 'pickup', order_items: JSON.stringify([
      { id: 18, name: 'Пепперони', price: 2900, quantity: 1 }, { id: 76, name: 'Манты на пару', price: 1800, quantity: 1 }, { id: 777, name: 'Старое блюдо', price: 500, quantity: 1 }]) })));
    await page.goto('/food');
    const sheet = page.getByTestId('repeat-sheet');
    await expect(sheet).toContainText('Стоимость некоторых позиций изменилась');
    await expect(sheet).toContainText('Некоторые позиции сейчас недоступны');
    await expect(sheet).toContainText('Старое блюдо');
    await shot(page, 'repeat');
    await page.getByTestId('repeat-add').click();
    await expect(page.getByTestId('dam-order-screen')).toContainText('UFO Бургер говяжий');
    await expect(page.getByTestId('dam-order-screen')).toContainText('Пепперони');
    expect(store.orders).toHaveLength(0);
  });
});

for (const [width, height] of [[320, 640], [360, 740], [375, 812], [412, 915], [430, 932], [768, 1024], [1280, 800]] as const) {
  test(`fits ${width}×${height} in both languages`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await cabinet(page, { lang: width === 320 || width === 412 ? 'kz' : 'ru', shops: ['salut', 'raketa'], photos: PHOTOS });
    for (const [name, url] of [['profile', '/cabinet?tab=profile'], ['alerts', '/cabinet?tab=notifications'], ['orders', '/cabinet?tab=orders'], ['order', '/cabinet/orders/food/57'], ['settings', '/cabinet?tab=settings'], ['addresses', '/cabinet?tab=addresses']]) {
      await page.goto(url);
      await expect(page.locator('h1').first()).toBeVisible();
      await noSideways(page);
      await shot(page, `${width}-${name}`);
    }
  });
}

test('enlarged text does not break the pages', async ({ page }) => {
  await cabinet(page, { photos: PHOTOS });
  for (const [name, url] of [['profile', '/cabinet?tab=profile'], ['alerts', '/cabinet?tab=notifications'], ['orders', '/cabinet?tab=orders'], ['order', '/cabinet/orders/food/57']]) {
    await page.goto(url);
    await page.addStyleTag({ content: '.dm.ac { zoom: 1.3; }' });
    await expect(page.locator('h1').first()).toBeVisible();
    await shot(page, `big-${name}`);
    await noSideways(page);
  }
});
