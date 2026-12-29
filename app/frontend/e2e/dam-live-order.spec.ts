import { test, expect, type Page } from '@playwright/test';
import { add, openCart, openMenu, pickup } from './support/dam';

// The new order screens against the real backend code (disposable database): sums, bonuses, promo rules and what the till receives.
const TILL = { 'X-Api-Key': 'k'.repeat(40) };
type Pulled = { new: { id: number; total: number; discount: number; delivery_fee: number; kind: string; payment_method: string; status: string; lines: { food_item_id: number; qty: number; unit_price: number }[] }[] };

async function signIn(page: Page, client: string | null) {
  await page.addInitScript((token) => {
    localStorage.setItem('app_lang', 'ru');
    sessionStorage.setItem('s24_welcome_done', '1');
    localStorage.setItem('s24_welcome_bonus_dismissed', String(Date.now()));
    if (token) { localStorage.setItem('account_token', token); localStorage.setItem('s24_account_token_v1', token); }
  }, client);
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
}

test('an order from the new screens is accepted by the server and reaches the till with the same sums', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await request.post('/__test__/reset-rate-limits');
  const sessions = await (await request.get('/__test__/sessions')).json();
  const pull = async (after: number): Promise<Pulled> => {
    const r = await request.post('/api/v1/integrations/pos/site-orders/pull', { headers: TILL, data: { after_id: after, open_ids: [] } });
    expect(r.status(), await r.text()).toBe(200);
    return r.json();
  };
  const before = Math.max(0, ...(await pull(0)).new.map((o) => o.id));

  await signIn(page, sessions.client);
  const sent: Record<string, unknown>[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/entities/food_orders')) sent.push(r.postDataJSON()); });
  await openMenu(page);
  await add(page, 'Пепперони');
  await add(page, 'Фри');
  await page.locator('#dam-menu').getByTestId('dam-dish').filter({ hasText: 'Фри' }).getByTestId('dam-cart-qty-plus').click();
  await openCart(page);
  await pickup(page);
  // 3 200 + 2 × 1 500; the server itself allows bonuses up to its own limit.
  await expect(page.getByTestId('dam-order-summary')).toContainText('6 200 ₸');
  await page.getByTestId('dam-cart-checkout').click();
  await page.getByTestId('dam-checkout-submit').dblclick();
  await expect(page.getByTestId('dam-order-done')).toContainText('№', { timeout: 20_000 });

  expect(sent).toHaveLength(1);
  const got = (await pull(before)).new;
  expect(got).toHaveLength(1);
  expect(got[0]).toMatchObject({ kind: 'takeaway', payment_method: 'cash', status: 'new', delivery_fee: 0 });
  expect(got[0].total).toBe(sent[0].total_amount);
  expect(got[0].total + got[0].discount).toBe(6200);
  expect(got[0].discount).toBe(Number(sent[0].bonus_points_to_use ?? 0));
  expect(got[0].lines.map((l) => [l.food_item_id, l.qty, l.unit_price])).toEqual([[4, 1, 3200], [5, 2, 1500]]);

  // The till cooks the order: the customer's screen follows its status.
  const cook = await request.post(`/api/v1/integrations/pos/site-orders/${got[0].id}/status`, { headers: TILL, data: { status: 'cooking' } });
  expect(cook.status(), await cook.text()).toBe(200);
  await expect(page.getByTestId('dam-order-done').locator('[aria-current="step"]')).toHaveText('Готовится', { timeout: 25_000 });
});

test('delivery with a cash change: address, fee and change reach the server and the till', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await request.post('/__test__/reset-rate-limits');
  await signIn(page, (await (await request.get('/__test__/sessions')).json()).client);
  await openMenu(page);
  await add(page, 'Пепперони');
  await openCart(page);
  await page.getByTestId('dam-cart-checkout').click();
  await page.getByTestId('dam-address-street').fill('пер. Урановый');
  await page.getByTestId('dam-address-house').fill('10');
  await page.getByRole('checkbox', { name: 'Частный дом' }).check();
  await page.getByTestId('dam-address-save').click();
  await expect(page.getByTestId('dam-address-sheet')).toHaveCount(0);
  await expect(page.getByTestId('dam-order-summary')).toContainText('500 ₸');
  const bonus = page.getByTestId('dam-bonus-toggle'); // absent once the first order has spent them all
  if (await bonus.count() && await bonus.getAttribute('aria-checked') === 'true') await bonus.click();
  await page.getByTestId('dam-cart-checkout').click();
  await page.getByRole('button', { name: 'Нужна сдача?' }).click();
  await page.getByRole('button', { name: '10 000 ₸' }).click();
  const answer = page.waitForResponse((r) => r.url().endsWith('/entities/food_orders') && r.request().method() === 'POST');
  await page.getByTestId('dam-checkout-submit').click();
  const saved = await (await answer).json();
  const order = saved.data ?? saved;
  expect(order).toMatchObject({ total_amount: 3700, cash_given_amount: 10000, change_amount: 6300, delivery_method: 'delivery' });
  expect(order.delivery_address).toContain('пер. Урановый, 10');
  const pulled: Pulled = await (await request.post('/api/v1/integrations/pos/site-orders/pull', { headers: TILL, data: { after_id: order.id - 1, open_ids: [] } })).json();
  expect(pulled.new.find((o) => o.id === order.id)).toMatchObject({ kind: 'delivery', delivery_fee: 500, total: 3700 });
});
