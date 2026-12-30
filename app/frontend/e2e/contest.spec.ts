import { test, expect, type Page } from '@playwright/test';
import { phoneWithPush } from './support/push';

/** «Новогодняя Сортировка»: a resident applies with a photo, the entry waits for the owner; later residents vote. The API is played here. */
const SETTINGS = {
  apply_from: '2026-12-01', apply_to: '2026-12-20', vote_from: '2026-12-21', vote_to: '2026-12-27',
  prizes_ru: '1, 2 и 3 место — подарок и грамота.', prizes_kz: '1, 2 және 3 орын — сыйлық.',
  draw_ru: 'Разыграем подарки среди голосовавших.', draw_kz: 'Сыйлықтар ойнатамыз.', sponsors_ru: '', sponsors_kz: '',
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

async function contest(page: Page, phase: 'apply' | 'vote' | 'results', signedIn: boolean, published = false) {
  const sent: { submit?: Record<string, unknown>; votes: number[] } = { votes: [] };
  const own: Record<string, unknown>[] = [];
  await page.addInitScript(([token]) => {
    localStorage.setItem('app_lang', 'ru'); sessionStorage.setItem('s24_welcome_done', '1');
    if (token) localStorage.setItem('account_token', token);
  }, [signedIn ? 'resident-test' : ''] as const);
  await page.route('**/api/**', async (route) => {
    const req = route.request(); const path = new URL(req.url()).pathname;
    if (path.endsWith('/contest/photos') && req.method() === 'POST') return route.fulfill({ status: 201, json: { key: 'a1b2c3d4e5f60718' } });
    if (/\/contest\/photos\/a1b2c3d4e5f6071\d\.jpg$/.test(path)) return route.fulfill({ body: PNG, contentType: 'image/png' });
    if (path.endsWith('/contest/entries') && req.method() === 'POST') {
      sent.submit = req.postDataJSON();
      const entry = { id: 7, ...sent.submit, status: 'pending', reason: '', place: null };
      own.push(entry);
      return route.fulfill({ status: 201, json: entry });
    }
    if (path.endsWith('/contest/vote')) { sent.votes.push(req.postDataJSON().entry_id); return route.fulfill({ json: { ok: true } }); }
    if (path.endsWith('/contest')) {
      const entries = phase === 'vote' || published
        ? [{ id: 3, nomination: 'yard', title: 'Двор на Жекибаева', street: 'Жекибаева 129', about: '', photos: ['a1b2c3d4e5f60718', 'a1b2c3d4e5f60719'],
            place: phase === 'vote' ? 1 : null, votes: phase === 'vote' ? 12 : null, mine: false }]
        : [];
      return route.fulfill({ json: { phase, settings: SETTINGS, entries, signed_in: signedIn, mine: { entries: own, votes: sent.votes.length ? { yard: 3 } : {}, tickets: sent.votes.length ? 1 : 0 }, draw: [] } });
    }
    if (path.endsWith('/account/me')) return signedIn ? route.fulfill({ json: { id: 'alice', name: 'Алия', phone: '+77001112233', role: 'user' } }) : route.fulfill({ status: 401, json: { detail: 'no' } });
    if (path.endsWith('/modules')) return route.fulfill({ json: {} });
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  return sent;
}

test('a resident applies: photo, title, street, consent — the entry waits for the check', async ({ page }) => {
  const sent = await contest(page, 'apply', true);
  await page.goto('/konkurs');
  await expect(page.getByRole('heading', { name: /Новогодняя/ })).toBeVisible();
  await page.getByRole('link', { name: 'Участвовать' }).click();
  await page.getByRole('radio', { name: /Снеговик/ }).click();
  await page.getByLabel('Название').fill('Снеговик-машинист');
  await page.getByLabel('Улица').fill('Локомотивная 133');
  const send = page.getByRole('button', { name: 'Отправить заявку' });
  await expect(send).toBeDisabled();                                       // no photo, no consent yet
  await page.locator('#apply input[type=file]').setInputFiles({ name: 'snow.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('.kn-thumb img')).toHaveCount(1);
  await page.locator('#kn-agree').check();
  await send.click();
  await expect(page.getByText('Заявка отправлена. Мы проверим её и опубликуем.')).toBeVisible();
  expect(sent.submit).toMatchObject({ nomination: 'snowman', title: 'Снеговик-машинист', street: 'Локомотивная 133', photos: ['a1b2c3d4e5f60718'] });
  await expect(page.getByText('На проверке').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);   // no sideways scroll on a phone
});

test('a stranger who taps «Отправить» is asked to sign in first', async ({ page }) => {
  await contest(page, 'apply', false);
  await page.goto('/konkurs');
  await page.getByRole('link', { name: 'Участвовать' }).click();
  await page.locator('.kn-add').click();
  await page.locator('#apply input[type=file]').setInputFiles({ name: 'snow.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByText('Войдите, чтобы участвовать')).toBeVisible();
});

test('during voting a signed-in resident votes for an entry', async ({ page }) => {
  const sent = await contest(page, 'vote', true);
  await page.goto('/konkurs');
  await expect(page.getByText('Двор на Жекибаева')).toBeVisible();
  await page.getByRole('button', { name: /Голосовать|Проголосовать/ }).first().click();
  await expect.poll(() => sent.votes).toEqual([3]);
});

test('today\'s vote can be moved to another entry of the same nomination', async ({ page }) => {
  const sent = await contest(page, 'vote', true);
  const entry = (id: number, nomination: string, title: string) => ({ id, nomination, title, street: 'Дружбы', about: '', photos: ['a1b2c3d4e5f60718'], place: id, votes: 5, mine: false });
  await page.route('**/api/v1/contest', (route) => route.fulfill({ json: { phase: 'vote', settings: SETTINGS, signed_in: true, draw: [], mine: { entries: [], votes: { house: 1 }, tickets: 1 },
    entries: [entry(1, 'house', 'Дом сказка'), entry(2, 'house', 'Сказочный дворик'), entry(3, 'yard', 'Подъезд')] } }));
  await page.goto('/konkurs');
  await expect(page.locator('#kn-e-1').getByRole('button', { name: 'Голос на сегодня' })).toBeDisabled();
  await expect(page.locator('#kn-e-2')).toContainText('Сегодня ваш голос в номинации «Дом» сейчас за: Дом сказка.');
  await expect(page.locator('#kn-e-3').getByRole('button', { name: 'Голосовать' })).toBeEnabled();
  await page.locator('#kn-e-2').getByRole('button', { name: 'Перенести голос сюда' }).click();
  await expect(page.getByText('Голос перенесён: Сказочный дворик')).toBeVisible();
  expect(sent.votes).toEqual([2]);
});

test('while applications are open, published entries are already on the page with the voting date', async ({ page }) => {
  await contest(page, 'apply', false, true);
  await page.goto('/konkurs');
  await page.getByRole('link', { name: 'Смотреть участников (1)' }).click();
  await expect(page.getByRole('heading', { name: 'Участники конкурса — 1' })).toBeVisible();
  await expect(page.getByText('Голосование откроется 21 декабря')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Все 1' })).toHaveAttribute('aria-selected', 'true');
  const card = page.locator('.kn-card', { hasText: 'Двор на Жекибаева' });
  await expect(card).toBeVisible();
  await expect(card.getByText('Голосование с 21 декабря')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Голосовать' })).toHaveCount(0);   // not before the voting days
});

test('a tapped photo opens the whole entry; «Back» and the cross close it', async ({ page }) => {
  const sent = await contest(page, 'vote', true);
  await page.goto('/konkurs');
  const card = page.locator('.kn-card', { hasText: 'Двор на Жекибаева' });
  await expect(card.getByText('1 место')).toBeVisible();
  await card.getByRole('button', { name: 'Открыть фото 1: Двор на Жекибаева' }).click();
  const view = page.getByRole('dialog', { name: 'Двор на Жекибаева' });
  await expect(view.getByText('1 / 2')).toBeVisible();
  await view.getByRole('button', { name: 'Следующее фото' }).click();
  await expect(view.getByText('2 / 2')).toBeVisible();
  await page.goBack();
  await expect(view).toBeHidden();
  await expect(page).toHaveURL(/\/konkurs$/);
  await card.getByRole('button', { name: 'Двор на Жекибаева', exact: true }).click();
  await view.getByRole('button', { name: 'Голосовать' }).click();
  await expect.poll(() => sent.votes).toEqual([3]);
  await page.getByTestId('vote-thanks').locator('.pm-later').click();      // the offer to send the results
  await expect(view.getByRole('button', { name: 'Голос на сегодня' })).toBeVisible();
  await view.getByRole('button', { name: 'Закрыть' }).click();
  await expect(view).toBeHidden();
});

test('a shared link opens the entry; a stranger who votes is asked to sign in', async ({ page }) => {
  await contest(page, 'vote', false);
  await page.goto('/konkurs?e=3');
  const view = page.getByRole('dialog', { name: 'Двор на Жекибаева' });
  await view.getByRole('button', { name: 'Голосовать' }).click();
  await expect(page.getByText('Войдите, чтобы проголосовать')).toBeVisible();
  await page.reload();
  await view.getByRole('button', { name: 'Закрыть' }).click();
  await expect(page).toHaveURL(/\/konkurs$/);
});

const vote = (page: Page) => page.getByRole('button', { name: 'Голосовать' }).first().click();
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

test('after a vote the resident is offered the results: one tap turns notifications on, the offer goes away', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await contest(page, 'vote', true);
  const registered = await phoneWithPush(page);
  await page.goto('/konkurs');
  await expect(page.getByTestId('push-moment')).toHaveCount(0);            // nobody is asked before the vote
  await vote(page);
  const sheet = page.getByTestId('vote-thanks');
  await expect(sheet).toContainText('Сообщить, кто победил?');
  await page.waitForTimeout(400); await shot(page, 'vote-ask');
  await sheet.getByRole('button', { name: 'Включить уведомления' }).click();
  await expect(sheet.getByTestId('push-moment-done')).toHaveText('Готово! Итоги придут на этот телефон.');
  await shot(page, 'vote-done');
  expect(registered).toHaveLength(1);
  expect(registered[0]).toMatchObject({ preferences: { news: false, marketing: false } });
  await sheet.getByRole('button', { name: 'Закрыть' }).first().click();
  await expect(page.getByTestId('push-moment')).toHaveCount(0);
});

test('the question comes once a day; closed, it stays as a card on the page; an entry on the full screen does not hide it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await contest(page, 'vote', true);
  await phoneWithPush(page);
  await page.goto('/konkurs?e=3');
  await page.locator('.kn-view').getByRole('button', { name: 'Голосовать' }).click();
  await page.getByTestId('vote-thanks').locator('.pm-later').click();      // reachable above the open entry
  await expect(page.getByTestId('vote-thanks')).toHaveCount(0);
  await page.goto('/konkurs');
  await expect(page.getByTestId('push-moment')).toBeVisible();
  await expect(page.getByTestId('vote-thanks')).toHaveCount(0);
});

test('notifications already on: a vote brings no question', async ({ page }) => {
  await contest(page, 'vote', true);
  await phoneWithPush(page, 'granted');
  await page.goto('/konkurs');
  await vote(page);
  await expect(page.getByText('Спасибо, голос принят!')).toBeVisible();
  await expect(page.getByTestId('vote-thanks')).toHaveCount(0);
});

test('inside Instagram on Android the way out to Chrome is offered instead of a dead button', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A546E; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 Instagram 350.0.0.0 Android' });
  const page = await context.newPage();
  await contest(page, 'vote', true);
  await page.addInitScript(() => { delete (window as { PushManager?: unknown }).PushManager; });
  await page.goto('http://127.0.0.1:3180/konkurs');
  await vote(page);
  await expect(page.getByTestId('vote-thanks').getByRole('button', { name: 'Открыть в Chrome' })).toBeVisible();
  await page.waitForTimeout(400); await shot(page, 'vote-insta');
  await context.close();
});

async function kitchen(page: Page, hours: string) {
  await page.route('**/api/**/modules', (r) => r.fulfill({ json: { food: true } }));
  const list = (items: unknown[]) => ({ json: { items, total: items.length } });
  await page.route('**/entities/food_categories**', (r) => r.fulfill(list([{ id: 1, slug: 'pizza-30', is_active: true }, { id: 2, slug: 'zakuski', is_active: true }])));
  await page.route('**/entities/food_items**', (r) => r.fulfill(list([
    { id: 11, category_id: 1, name: 'Пицца Пепперони', price: 2900, image_url: '/food/dam/183.webp', is_active: true, available: true },
    { id: 12, category_id: 2, name: 'Картофель фри', price: 900, image_url: '/food/dam/209.webp', is_active: true, available: true }])));
  await page.route('**/entities/food_settings**', (r) => r.fulfill(list([{ id: 1, setting_key: 'working_hours', setting_value: hours }])));
}

test('after a vote the menu by the rink is offered, also to those with notifications on; a dish opens the food page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-30T18:00:00+05:00'));
  await contest(page, 'vote', true);
  await kitchen(page, '10:00 - 22:00');
  await phoneWithPush(page, 'granted');
  await page.goto('/konkurs');
  await expect(page.getByTestId('after-vote-food')).toHaveCount(0);        // the vote comes first
  await vote(page);
  const food = page.getByTestId('vote-thanks').getByTestId('after-vote-food');
  await expect(food).toContainText('Каток открыт до 22:00');
  await expect(food.getByRole('listitem')).toHaveCount(2);
  await page.waitForTimeout(400); await shot(page, 'vote-food');
  await page.getByTestId('vote-thanks').locator('.pm-later').click();
  await expect(page.getByTestId('vote-thanks')).toHaveCount(0);
  await expect(page.getByTestId('after-vote-food')).toBeVisible();         // stays on the page
  await page.getByTestId('after-vote-food').getByRole('link', { name: 'Открыть меню' }).click();
  await expect(page).toHaveURL(/\/food$/);
});

test('both offers fit the window of a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.clock.setFixedTime(new Date('2026-12-30T18:00:00+05:00'));
  await contest(page, 'vote', true); await kitchen(page, '10:00 - 22:00'); await phoneWithPush(page);
  await page.goto('/konkurs'); await vote(page);
  const sheet = page.getByTestId('vote-thanks');
  await expect(sheet).toContainText('Сообщить, кто победил?');
  await page.waitForTimeout(400); await shot(page, 'vote-both');
  await sheet.locator('.pm-later').click();
  await expect(sheet).toHaveCount(0);
});

test('the kitchen is closed: no food after a vote', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-30T09:00:00+05:00'));
  await contest(page, 'vote', true); await kitchen(page, '10:00 - 22:00'); await phoneWithPush(page, 'granted');
  await page.goto('/konkurs'); await vote(page);
  await expect(page.getByText('Спасибо, голос принят!')).toBeVisible();
  await expect(page.getByTestId('after-vote-food')).toHaveCount(0);
});

test('a letter of thanks opens by its link: picture, PDF to save, other letters of the same person', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await contest(page, 'vote', false);
  const [a, b] = ['a1b2c3d4e5f60711', 'a1b2c3d4e5f60712'];
  await page.route(`**/contest/letters/${a}`, (r) => r.fulfill({ json: { letters: [{ key: a, title: 'Дом сказка', nomination: 'house', code: 'c0de' }, { key: b, title: 'Снеговичок', nomination: 'snowman', code: 'c0df' }] } }));
  await page.route('**/contest/letters/*.jpg', (r) => r.fulfill(process.env.LETTER ? { path: process.env.LETTER } : { body: PNG, contentType: 'image/png' }));
  await page.goto(`/letter/${a}`);
  await expect(page.getByRole('heading', { name: 'Ваши благодарственные письма' })).toBeVisible();
  const save = page.getByRole('link', { name: 'Скачать PDF' });
  await expect(save).toHaveCount(2);
  await expect(save.first()).toHaveAttribute('href', new RegExp(`/contest/letters/${a}\\.pdf\\?code=c0de&download=1$`));
  await expect(page.getByRole('link', { name: 'Открыть PDF' }).first()).toHaveAttribute('href', new RegExp(`${a}\\.pdf\\?code=c0de$`));
  await page.waitForTimeout(400); await shot(page, 'letter');
});

test('everyone sees a letter, but only the participant is offered the PDF', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await contest(page, 'vote', false);
  await page.route('**/contest/letters/*', (r) => r.fulfill({ json: { letters: [{ key: 'a1b2c3d4e5f60711', title: 'Дом сказка', nomination: 'house' }] } }));
  await page.route('**/contest/letters/*.jpg', (r) => r.fulfill(process.env.LETTER ? { path: process.env.LETTER } : { body: PNG, contentType: 'image/png' }));
  await page.goto('/letter/a1b2c3d4e5f60711');
  await expect(page.getByRole('img', { name: /Дом сказка/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /PDF/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Поделиться' })).toBeVisible();
  await page.waitForTimeout(400); await shot(page, 'letter-guest');
  await page.getByRole('button', { name: 'Это моя работа' }).click();
  await expect(page.getByText('Войдите, чтобы скачать письмо')).toBeVisible();
});

test('after the contest its page leads to the letters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await contest(page, 'results', false, true);
  await page.goto('/konkurs');
  await page.waitForTimeout(400); await shot(page, 'results');
  await page.getByRole('link', { name: 'Дипломы и благодарственные письма' }).click();
  await expect(page).toHaveURL(/\/spasibo$/);
});

test('an unknown letter link says so', async ({ page }) => {
  await contest(page, 'vote', false);
  await page.route('**/contest/letters/*', (r) => r.fulfill({ status: 404, json: { detail: 'Письмо не найдено' } }));
  await page.goto('/letter/0000000000000000');
  await expect(page.getByRole('alert')).toHaveText('Письмо не найдено');
});

test('the gallery of letters: winners first, tabs, a letter opens; before the letters are given out it says when', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await contest(page, 'vote', false);
  const letters = [{ key: 'a1b2c3d4e5f60711', title: 'Дом на Кошкарбаева', nomination: 'yard', place: 1 }, { key: 'a1b2c3d4e5f60712', title: 'Дом сказка', nomination: 'house', place: 2 },
    { key: 'a1b2c3d4e5f60713', title: 'Сказочный дворик', nomination: 'house', place: 3 }, { key: 'a1b2c3d4e5f60714', title: 'Кот Тимоша', nomination: 'pet', place: null }];
  let ready = false;
  await page.route(/\/contest\/letters$/, (r) => r.fulfill({ json: { letters: ready ? letters : [] } }));
  await page.route('**/contest/letters/*.jpg*', (r) => { const i = letters.findIndex((l) => r.request().url().includes(l.key)); return r.fulfill(process.env.LETTERS ? { path: `${process.env.LETTERS}/${[49, 19, 42, 29][i]}.jpg` } : { body: PNG, contentType: 'image/png' }); });
  await page.goto('/spasibo');
  await expect(page.getByText('Письма появятся здесь после подведения итогов конкурса.')).toBeVisible();
  ready = true;
  await page.reload();
  await expect(page.locator('.lg-grid li')).toHaveCount(4);
  await expect(page.locator('.lg-grid li').first()).toContainText('1 место');
  await page.waitForTimeout(600); await shot(page, 'gallery');
  await page.getByRole('button', { name: 'Дома 2' }).click();
  await expect(page.locator('.lg-grid li')).toHaveCount(2);
  await page.locator('.lg-grid a').first().click();
  await expect(page).toHaveURL(/\/letter\/a1b2c3d4e5f60712$/);
});
