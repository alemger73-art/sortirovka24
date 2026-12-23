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

test('the sets come first in the menu and each opens the choice of pizzas and sauces', async ({ page }) => {
  await setup(page, true);
  await page.goto('/food', { waitUntil: 'domcontentloaded' });
  const block = page.getByRole('region', { name: 'Новогодние сеты' });
  await expect(block).toBeVisible();
  await expect(block.getByText('Оплатите бонусами до 20% заказа')).toBeVisible();
  await expect(block.getByRole('button')).toHaveCount(2);
  await expect(block.getByText('«Новогодний корпоратив»')).toBeVisible();
  await expect(block.getByText('26 990 ₸')).toBeVisible();
  const hits = page.locator('#alem-hits');
  if (await hits.count()) expect((await block.boundingBox())!.y).toBeLessThan((await hits.boundingBox())!.y);
  await block.screenshot({ path: `test-results/featured-block-${test.info().project.name}.png` });
  await block.getByRole('button').first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Пицца 1').first()).toBeVisible();
  await expect(dialog.getByText('Пицца 2').first()).toBeVisible();
  await expect(dialog.getByText('Соус 1').first()).toBeVisible();
  await page.screenshot({ path: `test-results/featured-sets-${test.info().project.name}.png` });
});

test('a link to a set opens it straight away', async ({ page }) => {
  await setup(page, true);
  await page.goto('/food#product=31', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('dialog').getByText('Пицца 1').first()).toBeVisible();
});

test('without the setting there is no seasonal block', async ({ page }) => {
  await setup(page, false);
  await page.goto('/food', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.dam-market-brand strong')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Новогодние сеты' })).toHaveCount(0);
});
