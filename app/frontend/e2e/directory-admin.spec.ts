import { test, expect, type Page } from '@playwright/test';

const draft = { id: 9, entry_name: 'Магнум (OSM)', category: 'Продукты', latitude: 49.979, longitude: 73.216, source_url: 'https://www.openstreetmap.org/node/1', is_published: false };

async function setup(page: Page) {
  const writes: { method: string; path: string; body: unknown }[] = [];
  await page.addInitScript(() => { localStorage.setItem('_sp924_token', 'test-admin'); localStorage.setItem('token', 'test-admin'); localStorage.setItem('app_lang', 'ru'); });
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.routeWebSocket('**/ws/**', (ws) => ws.close());
  await page.route('**/api/**', async (r) => {
    const path = new URL(r.request().url()).pathname; const method = r.request().method();
    if (!['GET', 'OPTIONS'].includes(method) && !path.includes('verify-session') && !path.includes('/site-analytics/')) writes.push({ method, path, body: r.request().postDataJSON() });
    let json: unknown = { items: [], total: 0 };
    if (path.includes('verify-session')) json = { valid: true, username: 'test' };
    if (path.endsWith('/admin/summary')) json = { total_pending: 0, recent: [] };
    if (path.includes('/modules')) json = {};
    if (path.endsWith('/entities/directory_entries')) json = { items: [draft], total: 1 };
    if (path.endsWith('/directory-reviews/admin')) json = { items: [], pending: 0 };
    if (path.endsWith('/directory-field/nearby')) json = { items: [{ id: 9, entry_name: 'Магнум (OSM)', category: 'Продукты', is_published: false }] };
    if (path.endsWith('/directory-field/places')) json = { id: 10, entry_name: 'Магазин «Берёзка»', is_published: true };
    if (path.endsWith('/directory-extras/9')) json = { features: ['delivery'], promo: { title: 'Скидка 15% по средам', until: null } };
    if (path.endsWith('/directory-photos/admin')) json = { items: [], pending: 0 };
    if (path.includes(`/entities/directory_entries/${draft.id}`)) json = { ...draft, is_published: true };
    await r.fulfill({ status: path.endsWith('/directory-field/places') ? 201 : 200, json });
  });
  return writes;
}

test('«Обход района»: GPS point, warning about a place nearby, the sign added in one tap', async ({ page, context }, info) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 49.97905, longitude: 73.21602, accuracy: 8 });
  const writes = await setup(page);
  await page.goto('/admin?tab=directory');
  await page.getByRole('button', { name: 'Обход района' }).click();
  const round = page.getByRole('dialog', { name: 'Обход района' });
  await expect(round.getByText(/Точка по GPS · точность ±8 м/)).toBeVisible();
  await expect(round.getByText(/Рядом уже есть:.*Магнум \(OSM\) \(черновик\)/)).toBeVisible();
  await round.getByRole('button', { name: 'Добавить на карту' }).click();
  await expect(round.getByRole('alert')).toContainText('Впишите название');
  await round.getByLabel('Название с вывески *').fill('Магазин «Берёзка»');
  await round.getByLabel('Раздел *').selectOption('Продукты');
  await round.getByLabel('Телефон').fill('+7 701 111 22 33');
  await round.getByRole('button', { name: 'Добавить на карту' }).click();
  await expect(round.getByText('Добавлено: 1')).toBeVisible();
  const sent = writes.find((w) => w.path.endsWith('/directory-field/places'))!.body as Record<string, unknown>;
  expect(sent).toMatchObject({ entry_name: 'Магазин «Берёзка»', category: 'Продукты', phone: '+7 701 111 22 33', publish: true, latitude: 49.97905, longitude: 73.21602 });
  await expect(round.getByLabel('Название с вывески *')).toHaveValue('');     // ready for the next sign
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('field-round.png'), fullPage: true });
});

test('a draft is published in one tap, checked today', async ({ page }) => {
  const writes = await setup(page);
  await page.goto('/admin?tab=directory');
  await page.getByRole('button', { name: 'Опубликовать «Магнум (OSM)»' }).click();
  await expect(page.getByText('Опубликовано: Магнум (OSM)')).toBeVisible();
  const update = writes.find((w) => w.path.includes('/entities/directory_entries/9'))!;
  expect(update.body).toMatchObject({ is_published: true, verified_at: new Date().toLocaleDateString('sv-SE') });
});


test('features and a promotion are set for a place in its edit form', async ({ page }) => {
  const writes = await setup(page);
  await page.goto('/admin?tab=directory');
  await page.getByRole('button', { name: /Изменить|Редактировать/ }).first().click();
  const box = page.getByRole('group', { name: 'Отметки и акция на карте' });
  await box.getByLabel('Доставка').check();
  await box.getByLabel('Акция').fill('Скидка 15% по средам');
  await box.getByRole('button', { name: 'Сохранить отметки' }).click();
  await expect(box.getByText('Отметки и акция сохранены')).toBeVisible();
  const put = writes.find((w) => w.path.endsWith('/directory-extras/9'))!;
  expect(put.body).toMatchObject({ features: ['delivery'], promo_title: 'Скидка 15% по средам' });
});

test('«Владельцы бизнеса»: the portal owner calls and confirms', async ({ page }) => {
  const writes = await setup(page);
  await page.route('**/api/v1/directory-owners/admin**', async (route) => {
    if (route.request().method() === 'POST') { writes.push({ method: 'POST', path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() }); return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: { items: writes.some((w) => w.path.includes('/directory-owners/admin/3')) ? [] : [{ id: 3, entry_id: 9, place: 'Магнум (OSM)', name: 'Ерлан', phone: '+77011112233', note: 'Директор', status: 'pending', at: '2026-11-30T05:00:00Z' }], pending: 1 } });
  });
  await page.goto('/admin?tab=directory');
  const box = page.getByRole('region', { name: 'Владельцы бизнеса' });
  await expect(box.getByRole('link', { name: '+77011112233' })).toHaveAttribute('href', 'tel:+77011112233');
  await box.getByRole('button', { name: 'Подтвердить' }).click();
  await expect.poll(() => writes.find((w) => w.path.endsWith('/directory-owners/admin/3/status'))?.body).toEqual({ status: 'approved' });
});
