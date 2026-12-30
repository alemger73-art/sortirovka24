import { expect, test, type Page } from '@playwright/test';
import { phoneWithPush } from './support/push';

/** A resident names the street under the news of a cut-off. The API is played here. */
const CARD = { slug: 'svet', title: 'Сегодня отключат свет', summary: 'Работы на линии с 10 до 17 часов.', badge: '', category: '', image_url: '', created_at: '2026-12-30T04:00:00+00:00',
  topic: 'utilities', addresses: 'Лермонтова 38–64', changes: ['С 10:00 до 17:00'], actions: [], phones: [], source: null, poll: null, poll_results: { counts: [], total: 0, mine: null }, discussion_post_id: null };

async function open(page: Page, { signedIn = true, topic = 'utilities' } = {}) {
  const state = { street: null as string | null };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((token) => { localStorage.setItem('app_lang', 'ru'); sessionStorage.setItem('s24_welcome_done', '1'); if (token) localStorage.setItem('account_token', token); }, signedIn ? 't' : '');
  await page.route('**/api/**', (r) => {
    const path = new URL(r.request().url()).pathname, method = r.request().method();
    if (path.endsWith('/useful/svet')) return r.fulfill({ json: { ...CARD, topic } });
    if (path.endsWith('/neighbors/streets')) return r.fulfill({ json: { streets: ['Лермонтова', 'Жекибаева'] } });
    if (path.endsWith('/street-alerts/me')) {
      if (method === 'PUT') { const s = r.request().postDataJSON().street; if (s === '??') return r.fulfill({ status: 422, json: { detail: 'Выберите улицу из списка' } }); state.street = 'Лермонтова'; }
      if (method === 'DELETE') state.street = null;
      return r.fulfill({ json: { street: state.street, suggested: state.street || 'Жекибаева' } });
    }
    if (path.endsWith('/account/me')) return r.fulfill(signedIn ? { json: { id: 'u1', name: 'Алия', phone: '+77001112233', role: 'user' } } : { status: 401, json: {} });
    if (path.endsWith('/modules')) return r.fulfill({ json: {} });
    return r.fulfill({ json: { items: [], total: 0 } });
  });
  await phoneWithPush(page);
  await page.goto('/useful/svet');
  return state;
}

test('chooses the street, turns notifications on and can stop the warnings', async ({ page }) => {
  const state = await open(page);
  const card = page.getByTestId('street-alert');
  await expect(card.getByLabel('Ваша улица')).toHaveValue('Жекибаева');      // known from «Мой дом»
  await card.getByLabel('Ваша улица').fill('??');
  await card.getByRole('button', { name: 'Предупреждать меня' }).click();
  await expect(card.getByRole('alert')).toHaveText('Выберите улицу из списка');
  if (process.env.SHOTS) { await card.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/street1.png` }); }
  await card.getByLabel('Ваша улица').fill('лермонтова');
  await card.getByRole('button', { name: 'Предупреждать меня' }).click();
  await expect(card.getByRole('heading', { name: 'Следим за улицей Лермонтова' })).toBeVisible();
  if (process.env.SHOTS) { await card.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/street2.png` }); }
  await card.getByRole('button', { name: 'Включить уведомления' }).click();
  await expect(card.getByTestId('push-moment-done')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await card.getByRole('button', { name: 'Не предупреждать' }).click();
  await expect(card.getByRole('button', { name: 'Предупреждать меня' })).toBeVisible();
  expect(state.street).toBeNull();
});

test('a guest is asked to sign in; other news have no such card', async ({ page }) => {
  await open(page, { signedIn: false });
  await page.getByRole('button', { name: 'Войти и выбрать улицу' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.unrouteAll();
  await open(page, { topic: 'weather' });
  await expect(page.getByRole('heading', { name: CARD.title })).toBeVisible();
  await expect(page.getByTestId('street-alert')).toHaveCount(0);
});
