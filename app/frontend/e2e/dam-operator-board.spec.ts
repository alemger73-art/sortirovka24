import { test, expect } from '@playwright/test';

// DAM ALEM operator: the board with one next step per order. Everything talks to a mocked API only.
test.use({ viewport: { width: 360, height: 780 } });

const THEME = process.env.DAM_THEME === 'dark' ? 'dark' : 'light';
const LOCAL = new Set(['127.0.0.1', 'localhost']);

test('operator board: Принять → Готово → Доставлен, no courier, no payment step', async ({ page }) => {
  const order = {
    id: 1047, version: 1, status: 'new', created_at: new Date().toISOString(), customer_name: 'Айгерим', customer_phone: '+77012345678',
    delivery_method: 'delivery', delivery_address: 'ул. Защитная, 12, кв. 4', total_amount: 6900, payment_method: 'cash', payment_status: 'pending',
    order_items: JSON.stringify([{ name: 'Пепперони', quantity: 1, price: 3200 }, { name: 'UFO Бургер куриный', quantity: 2, price: 1600 }]),
    comment: '', operator_note: null, cancellation_reason: null, bonus_discount_amount: 300, operator_runs_delivery: true,
    couriers_enabled: false, payment_steps: false, workflow_state: 'READY_FOR_OPERATOR',
  };
  const patches: Record<string, unknown>[] = [];
  const courierCalls: string[] = [];
  await page.addInitScript(theme => {
    localStorage.setItem('app_lang', 'ru');
    localStorage.setItem('sortirovka-theme', theme);
    sessionStorage.setItem('dam_workstation_session', 'operator');
    sessionStorage.setItem('s24_welcome_done', '1');
    localStorage.setItem('dam_alem_order_alert_sound', 'off');
  }, THEME);
  await page.route('**/*', route => LOCAL.has(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    let json: unknown = { items: [], total: 0 };
    if (path.endsWith('/modules')) json = { food: true, dam_alem: true };
    if (path.endsWith('/shifts/me')) json = { staff: { id: 1, name: 'Айжан', role: 'operator', pin_set: true }, shift: { id: 9, staff_name: 'Айжан', role: 'operator', active: true, opened_at: new Date().toISOString() } };
    if (path.endsWith('/business/me')) json = { role: 'operator', name: 'Айжан', couriers_enabled: false };
    if (path.endsWith('/couriers')) courierCalls.push(path);  // couriers are off: the cabinet must not ask for them
    // Shift summary and money screens are not part of this test: they show their own load error.
    if (path.endsWith('/business/today') || path.endsWith('/cashbox/dashboard')) return route.fulfill({ status: 503, json: { detail: 'Нет данных' } });
    if (path.endsWith('/operations/orders')) json = { items: [order], total: 1 };
    if (path.endsWith('/operations/orders/1047')) {
      if (req.method() === 'PATCH') {
        const body = req.postDataJSON();
        patches.push(body);
        Object.assign(order, { status: body.status, version: order.version + 1 });
      }
      json = { order, events: [], delivery: null };
    }
    await route.fulfill({ json });
  });
  await page.goto('/partner/dam-alem/operator');
  const board = page.getByTestId('dam-operator-board');
  await expect(board.getByRole('heading', { name: 'Новые заказы' })).toBeVisible({ timeout: 30_000 });
  const item = page.getByTestId('dam-board-order-1047');
  await expect(item).toContainText('Айгерим');
  await expect(item).toContainText('2 × UFO Бургер куриный');
  await expect(item).toContainText('ул. Защитная, 12, кв. 4');
  await expect(item.getByRole('link', { name: 'Позвонить клиенту' })).toHaveAttribute('href', 'tel:+77012345678');
  // Shift and money are in «Учёт», not on the main screen.
  await expect(page.getByRole('button', { name: 'Учёт' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Закрыть смену/ })).toBeHidden();
  await expect(item).toContainText('Наличными · 6 900 ₸ · при получении');

  const next = item.getByTestId('dam-board-next');
  await expect(next).toHaveText('Принять');
  await next.click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ expected_version: 1, status: 'preparing' });
  await expect(item).toContainText('Готовится');
  await expect(next).toHaveText('Готово');
  await next.click();
  await expect.poll(() => patches.length).toBe(2);
  expect(patches[1]).toEqual({ expected_version: 2, status: 'in_progress' });
  await expect(item).toContainText('В пути');
  await expect(next).toHaveText('Доставлен');
  expect(courierCalls).toEqual([]);
  await expect(item).not.toContainText('курьер');
  await next.click();
  await expect.poll(() => patches.length).toBe(3);
  // The money is taken with «Доставлен» on the server: no separate payment step.
  expect(patches[2]).toEqual({ expected_version: 3, status: 'done' });

  await page.getByRole('button', { name: 'Учёт' }).click();
  const accounting = page.getByRole('navigation', { name: 'Учёт' });
  await expect(accounting.getByRole('button', { name: 'Общая касса' })).toBeVisible();
  await expect(accounting.getByRole('button', { name: 'Доставки' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Закрыть смену/ })).toBeVisible();
  expect(courierCalls).toEqual([]);
});

test('full order card: one next-step button, payment on delivery, no invoice or courier blocks', async ({ page }) => {
  const order = {
    id: 1048, version: 2, status: 'preparing', created_at: new Date().toISOString(), customer_name: 'Ерлан', customer_phone: '+77054121890',
    delivery_method: 'delivery', delivery_address: 'ул. Защитная, 12', total_amount: 5300, payment_method: 'kaspi_transfer', payment_status: 'pending',
    order_items: JSON.stringify([{ name: 'Пепперони', quantity: 1, price: 3200 }, { name: 'Картофель фри', quantity: 1, price: 1500 }]),
    pricing_snapshot: JSON.stringify({ breakdown: { subtotal: 4700, delivery_fee: 600, service_fee: 0 } }),
    comment: '', operator_note: null, cancellation_reason: null, operator_runs_delivery: true, couriers_enabled: false, payment_steps: false,
    workflow_state: 'COOKING', manual_payment_confirmation: true, order_source: 'app',
  };
  const patches: Record<string, unknown>[] = [];
  const courierCalls: string[] = [];
  await page.addInitScript(theme => {
    localStorage.setItem('app_lang', 'ru');
    localStorage.setItem('sortirovka-theme', theme);
    sessionStorage.setItem('dam_workstation_session', 'operator');
    sessionStorage.setItem('s24_welcome_done', '1');
    localStorage.setItem('dam_alem_order_alert_sound', 'off');
  }, THEME);
  await page.route('**/*', route => LOCAL.has(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    let json: unknown = { items: [], total: 0 };
    if (path.endsWith('/modules')) json = { food: true, dam_alem: true };
    if (path.endsWith('/shifts/me')) json = { staff: { id: 1, name: 'Айжан', role: 'operator', pin_set: true }, shift: { id: 9, staff_name: 'Айжан', role: 'operator', active: true, opened_at: new Date().toISOString() } };
    if (path.endsWith('/business/me')) json = { role: 'operator', name: 'Айжан', couriers_enabled: false };
    if (path.endsWith('/couriers')) courierCalls.push(path);  // couriers are off: the cabinet must not ask for them
    if (path.endsWith('/business/today') || path.endsWith('/cashbox/dashboard')) return route.fulfill({ status: 503, json: { detail: 'Нет данных' } });
    if (path.endsWith('/operations/order-counts')) json = { all: 1, new: 0, working: 1, preparing: 1 };
    if (path.endsWith('/operations/orders')) json = { items: [order], total: 1 };
    if (path.endsWith('/operations/orders/1048')) {
      if (req.method() === 'PATCH') {
        const body = req.postDataJSON();
        patches.push(body);
        Object.assign(order, { status: body.status, version: order.version + 1 });
      }
      json = { order, events: [], delivery: null };
    }
    await route.fulfill({ json });
  });
  await page.goto('/partner/dam-alem/operator?section=orders&order=1048');
  const payment = page.getByRole('region', { name: 'Оплата заказа' });
  await expect(payment).toContainText('Оплата · При получении', { timeout: 30_000 });
  await expect(payment).toContainText('Kaspi переводом');
  await expect(page.getByText(/Выставьте счёт|Счёт выставлен|Выберите курьера/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Подтвердить получение оплаты|Оплата получена|Деньги пришли/ })).toHaveCount(0);
  const next = page.getByTestId('order-next-step');
  await expect(next).toHaveText('Готово');
  await next.click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ expected_version: 2, status: 'in_progress' });
  await expect(next).toHaveText('Доставлен');
  expect(courierCalls).toEqual([]);
});
