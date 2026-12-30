import { test, expect, type Page } from '@playwright/test';

// The seasonal «Новогодние сеты» block: first in the menu, each card opens the set where pizzas and sauces are picked.
const pizzas = [{ item_id: 1, quantity: 1, name: 'Маргарита', available: true, surcharge: 0 }, { item_id: 2, quantity: 1, name: 'Пепперони', available: true, surcharge: 0 }];
const sauces = [{ item_id: 4, quantity: 1, name: 'Соус Сырный', available: true, surcharge: 0 }];
const combo = {
  components: [{ item_id: 5, quantity: 5, name: 'Манты жареные - 10 шт', available: true }],
  groups: [1, 2].map(n => ({ id: `pizza${n}`, name: `Пицца ${n}`, min_select: 1, max_select: 1, options: pizzas }))
    .concat([{ id: 'sauce1', name: 'Соус 1', min_select: 1, max_select: 1, options: sauces }]),
};

async function setup(page: Page, featured: boolean) {
  const image = new URL('/food-hero-reference.png', test.info().project.use.baseURL as string).href;
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' || route.request().url().includes('/api/') ? route.continue() : route.abort());
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = { items: [], total: 0 };
    const categories = [{ id: 1, name: 'Пицца', slug: 'pizza', restaurant_id: 1 }, { id: 9, name: 'Новогодние сеты', slug: '', restaurant_id: 1 }];
    const plain = (id: number, name: string, price: number, category_id = 1) => ({ id, restaurant_id: 1, category_id, name, price, image_url: image, available: true, is_active: true, sellable: true, modifiers_enabled: false, modifier_groups: [] });
    const products = [plain(1, 'Маргарита', 2400), plain(2, 'Пепперони', 3200), plain(4, 'Соус Сырный', 300), plain(5, 'Манты жареные - 10 шт', 3200),
      { ...plain(30, 'Сет «Новогодний корпоратив»', 26990, 9), is_combo: true, combo, combo_config: combo, description: '50 жареных мантов, 2 пиццы и соус на выбор' },
      { ...plain(31, 'Сет «Дружный коллектив»', 14990, 9), is_combo: true, combo, combo_config: combo }];
    if (path.endsWith('/modules')) body = { food: true };
    if (path.includes('food_restaurants')) body = { items: [{ id: 1, name: 'DAM ALEM 2.0' }] };
    if (path === '/api/categories') body = { categories };
    if (path === '/api/v1/dam-alem/menu/catalog') body = { business_id: 'dam_alem', restaurant_id: 1, categories, products, groups: [], options: [], links: [] };
    if (path.includes('/entities/food_categories')) body = { items: categories };
    if (path.includes('food_settings')) body = { items: Object.entries({
      loyalty_gifts: '[]', min_order_amount: '0', kitchen_open: '00:00', kitchen_close: '00:00',
      ...(featured ? { featured_sets: JSON.stringify({ category: 'Новогодние сеты', title: 'Новогодние сеты', note: 'Оплатите бонусами до 20% заказа' }) } : {}),
    }).map(([setting_key, setting_value]) => ({ setting_key, setting_value })) };
    if (path === '/api/v1/storage/public/download-url') body = { download_url: image };
    await route.fulfill({ json: body });
  });
}

test('the sets stand in their own section, apart from combos, and open the choice of pizzas and sauces', async ({ page }) => {
  await setup(page, true);
  await page.goto('/food', { waitUntil: 'domcontentloaded' });
  const section = page.getByTestId('dam-corporate');
  await expect(section.getByRole('heading', { name: 'На корпоратив' })).toBeVisible();
  await expect(page.locator('#dam-menu')).not.toContainText('корпоратив');
  await expect(page.locator('#dam-category--1')).toHaveCount(0);
  await page.locator('#dam-market-categories').getByRole('button', { name: 'На корпоратив' }).click();
  const card = page.getByTestId('dam-corporate-set').filter({ hasText: 'Новогодний корпоратив' });
  await expect(card).toContainText('50 жареных мантов, 2 пиццы и соус на выбор');
  await expect(card).toBeInViewport();
  await card.click();
  const steps = page.getByTestId('dam-combo-step');
  await expect(steps.filter({ hasText: 'Пицца' })).toContainText('Выбрано 0 из 2');
  // The only sauce is already chosen.
  await expect(steps.filter({ hasText: 'Соус' })).toContainText('Соус');
});

test('a link to a set opens it straight away', async ({ page }) => {
  await setup(page, true);
  await page.goto('/food#product=31', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('dam-combo-step').first()).toBeVisible();
});

test('without the setting the sets stay among the combos', async ({ page }) => {
  await setup(page, false);
  await page.goto('/food', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('dam-dish').first()).toBeVisible();
  await expect(page.getByTestId('dam-corporate')).toHaveCount(0);
  await expect(page.locator('#dam-category--1')).toContainText('корпоратив');
});

for (const width of [320, 390, 1280]) {
  test(`the section fits ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await setup(page, true);
    await page.goto('/food', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('dam-corporate-set')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (!process.env.SHOTS) return;
    await page.getByTestId('dam-corporate').scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${process.env.SHOTS}/party-${width}.png` });
  });
}
