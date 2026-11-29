import { test, expect, type Page } from '@playwright/test';

const SOURCE = { source_url: 'https://example.org/contact', verified_at: '2026-09-12', is_published: true };
const pharmacy = { id: 1, entry_name: 'Тестовая аптека', category: 'Аптеки', phone: '+7 (7212) 11-22-33', address: 'Тестовая улица, 12', opening_hours: 'Круглосуточно', whatsapp: '+77011112233', latitude: 49.9774, longitude: 73.2137, ...SOURCE };
const cashMachine = { id: 2, entry_name: 'Тестовый банкомат', category: 'Банки и банкоматы', latitude: 49.979, longitude: 73.216, ...SOURCE };
const noPoint = { id: 3, entry_name: 'Служба без точки', category: 'Коммунальные службы', phone: '+7 (7212) 44-55-66', ...SOURCE };
const draft = { ...pharmacy, id: 4, entry_name: 'Скрытый черновик', is_published: false };

async function setup(page: Page, items: unknown[] = [pharmacy, cashMachine, noPoint, draft]) {
  await page.addInitScript(() => localStorage.setItem('app_lang', 'ru'));
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = { items: [], total: 0 };
    if (path.endsWith('/modules')) json = { directory: true, inspectors: true, transport: true };
    if (path.includes('/entities/directory_entries')) json = { items, total: items.length };
    await route.fulfill({ json });
  });
}

test('map lists only published places with a point; a place without a phone still shows', async ({ page }) => {
  await setup(page);
  await page.goto('/map');
  await expect(page.getByRole('heading', { name: 'Карта Сортировки' })).toBeVisible();
  await expect(page.getByTestId('dmap-row')).toHaveCount(2);
  await expect(page.getByText('Служба без точки')).toHaveCount(0);
  await expect(page.getByText('Скрытый черновик')).toHaveCount(0);
  await expect(page.locator('.dmap-pin')).toHaveCount(2);
});

test('tapping a place opens its card with status and one-tap call; the link survives reload', async ({ page }, info) => {
  await setup(page);
  await page.goto('/map');
  await page.getByTestId('dmap-row').filter({ hasText: 'Тестовая аптека' }).click();
  const card = page.getByTestId('dmap-card');
  await expect(card.getByRole('heading', { name: 'Тестовая аптека' })).toBeVisible();
  await expect(card).toContainText('Открыто круглосуточно');
  await expect(card.getByRole('link', { name: 'Позвонить' })).toHaveAttribute('href', 'tel:+77212112233');
  await expect(card.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/77011112233');
  await expect(page).toHaveURL(/id=1/);
  await page.reload();
  await expect(page.getByTestId('dmap-card')).toContainText('Тестовая аптека');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('district-map.png'), fullPage: true });
  await page.getByTestId('dmap-card').getByRole('button', { name: 'Закрыть' }).click();
  await expect(page.getByTestId('dmap-card')).toHaveCount(0);
});

test('search and sections narrow both the list and the pins', async ({ page }) => {
  await setup(page);
  await page.goto('/map');
  await page.getByRole('textbox', { name: 'Поиск по карте' }).fill('банкомат');
  await expect(page.getByTestId('dmap-row')).toHaveCount(1);
  await expect(page.locator('.dmap-pin')).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Поиск по карте' }).fill('шиномонтаж');
  await expect(page.getByText('Ничего не найдено')).toBeVisible();
  await page.getByRole('button', { name: 'Показать все' }).click();
  await page.getByRole('button', { name: 'Здоровье', exact: true }).click();
  await expect(page.getByTestId('dmap-row')).toHaveCount(1);
});

test('directory links to the map only when something is placed on it', async ({ page }) => {
  await setup(page);
  await page.goto('/directory');
  await expect(page.getByTestId('dir-map-link')).toHaveAttribute('href', '/map');
  await setup(page, [noPoint]);
  await page.goto('/directory');
  await expect(page.getByText('Служба без точки')).toBeVisible();
  await expect(page.getByTestId('dir-map-link')).toHaveCount(0);
});

test('empty map explains itself', async ({ page }) => {
  await setup(page, [noPoint]);
  await page.goto('/map');
  await expect(page.getByText('Организации скоро появятся на карте')).toBeVisible();
});

test('«Добавить организацию»: checks the form, sends a draft with the point and thanks the sender', async ({ page }, info) => {
  await setup(page);
  const sent: Record<string, unknown>[] = [];
  await page.route('**/api/v1/entities/directory_entries/suggest', async (route) => { sent.push(route.request().postDataJSON()); await route.fulfill({ status: 201, json: { success: true } }); });
  await page.goto('/map');
  await page.getByRole('link', { name: 'Добавить организацию' }).click();
  await expect(page).toHaveURL(/\/map\/add$/);
  await page.getByRole('button', { name: 'Отправить на проверку' }).click();
  await expect(page.getByRole('alert')).toContainText('Укажите название');
  await page.getByLabel('Название *').fill('Магазин «Берёзка»');
  await page.getByLabel('Раздел *').selectOption('Продукты');
  await page.getByRole('button', { name: 'Отправить на проверку' }).click();
  await expect(page.getByRole('alert')).toContainText('телефон, адрес или поставьте точку');
  await page.getByLabel('Телефон', { exact: true }).fill('102, 103');
  await page.getByRole('button', { name: 'Отправить на проверку' }).click();
  await expect(page.getByRole('alert')).toContainText('один номер');
  expect(sent).toHaveLength(0);
  await page.getByLabel('Телефон', { exact: true }).fill('+7 701 111 22 33');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByTestId('map-point-picker').click();
  await expect(page.getByText('Точка поставлена')).toBeVisible();
  await page.getByRole('checkbox').check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('district-map-add.png'), fullPage: true });
  await page.getByRole('button', { name: 'Отправить на проверку' }).click();
  await expect(page.getByRole('status')).toContainText('Заявка отправлена');
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ entry_name: 'Магазин «Берёзка»', category: 'Продукты', phone: '+7 701 111 22 33', address: null, is_owner: true });
  expect(typeof sent[0].latitude).toBe('number');
  expect(sent[0]).not.toHaveProperty('is_published');
});
