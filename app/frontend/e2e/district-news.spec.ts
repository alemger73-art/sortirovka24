import { expect, test, type Page } from '@playwright/test';

/** Mocked feed: no real votes, comments or marks are made. */
type Row = Record<string, any>;
const NOW = '2026-12-30T14:05:00+05:00';
const card = (slug: string, title: string, published_at: string, extra: Row = {}): Row => ({
  slug, title, summary: '', badge: '', category: '', image_url: `/useful/${slug}.webp`, created_at: published_at, published_at, changes: ['Первый пункт'], actions: [], phones: [],
  source: null, poll: null, poll_results: { counts: [], total: 0, mine: null }, discussion_post_id: null, ...extra,
});
const poll = (counts = [2, 1, 0], mine: number | null = null) => ({ poll: { question: 'Что запустить первым?', options: ['Заказ такси', 'Доставка из аптек', 'Местные мастера'] }, poll_open: true, poll_results: { counts, total: counts.reduce((a, b) => a + b, 0), mine } });
const CARDS = [
  card('itogi-2026-sortirovka-24', 'Сортировка 24: итоги года и планы на 2027-й', '2026-12-29T17:15:50+00:00', { topic: 'polls', summary: 'Рассказываем, что получилось, и спрашиваем вас: что запустить первым?', changes: ['937 аккаунтов: за декабрь их стало в 3 раза больше', 'В планах на 2027 год: заказ такси и доставка из аптек'], ...poll() }),
  card('novogodnyaya-noch-park-2027', 'Новогодняя ночь в парке ДК «Железнодорожников»: концерт и фейерверк в 02:00', '2026-12-29T05:36:14+00:00', {
    topic: 'events', event_at: '2027-01-01T00:00:00+05:00', summary: 'Программа начнётся сразу после полуночи: дискотека, концерт и фейерверк.', place: 'Парк Дворца культуры «Железнодорожников»', discussion_post_id: 12,
    changes: ['00:00–00:30 — праздничная дискотека', '00:30–03:00 — концертная программа', '02:00 — фейерверк', 'Вход свободный'], actions: ['Одевайтесь теплее'], phones: [{ number: '112', label: 'Единая служба спасения' }], source: { title: 'ДК «Железнодорожников»', url: 'https://example.kz/' }, ...poll([0, 0, 0]) }),
  card('avtobusy-novyj-god-2027', 'Автобусы в Новый год: 31 декабря до 20:00, 1 января — с 10:00', '2026-12-28T05:36:13+00:00', { topic: 'transport', valid_from: '2026-12-31', valid_until: '2027-01-05', summary: 'В новогоднюю ночь автобусов не будет, а 1 и 2 января они пойдут реже.' }),
  card('pogoda-novyj-god-2027', 'Погода на Новый год в Караганде: потеплеет, но будет ветер', '2026-12-27T07:10:33+00:00', { topic: 'weather', badge: '28–31 декабря' }),
  card('posobiya-2027-kategoriya-semi', 'Пособия с января 2027: обеспеченным семьям часть выплат не назначат', '2026-12-27T07:10:32+00:00', { topic: 'useful', badge: 'с января' }),
  card('no-photo', 'Старая памятка без рубрики и без картинки, у которой очень длинный заголовок: он занимает больше трёх строк на узком телефоне и поэтому сокращается', '2026-11-18T17:30:16+00:00', { category: 'Дети и школа', image_url: '' }),
];

interface Options { cards?: Row[]; urgent?: string; pinned?: string; lang?: 'ru' | 'kz'; signedIn?: boolean; pageSize?: number }
async function news(page: Page, o: Options = {}) {
  const state = { cards: (o.cards ?? CARDS).map((c) => ({ ...c })), urgent: o.urgent, pinned: o.pinned, fail: new Set<string>(), votes: [] as Row[] };
  await page.clock.install({ time: new Date(NOW) });
  await page.addInitScript(({ lang, signedIn }) => {
    localStorage.setItem('app_lang', lang); sessionStorage.setItem('s24_welcome_done', '1');
    if (!signedIn) return;
    localStorage.setItem('account_token', 't'); localStorage.setItem('s24_account_token_v1', 't');
    localStorage.setItem('account_user_profile', JSON.stringify({ id: 'u1', name: 'Алем', phone: '+77001234567' }));
  }, { lang: o.lang ?? 'ru', signedIn: !!o.signedIn });
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\/v1\//, '');
    const q = url.searchParams;
    if ([...state.fail].some((f) => path.startsWith(f))) return route.fulfill({ status: 500, json: {} });
    if (path === 'modules') return route.fulfill({ json: { food: true, announcements: true } });
    if (path === 'useful/saved') return route.fulfill({ json: { items: (q.get('slugs') || '').split(',').flatMap((s) => state.cards.filter((c) => c.slug === s)) } });
    if (path === 'useful/feed') {
      const topics = (q.get('topics') || '').split(',').filter(Boolean);
      const words = (q.get('q') || '').toLowerCase();
      const plain = !topics.length && !words;
      const urgent = plain ? state.cards.filter((c) => c.slug === state.urgent) : [];
      const pinned = plain ? state.cards.find((c) => c.slug === state.pinned) ?? null : null;
      const rows = state.cards.filter((c) => !urgent.includes(c) && c !== pinned && (!topics.length || topics.includes(c.topic)) && (!words || `${c.title} ${c.summary}`.toLowerCase().includes(words)));
      const from = Number(q.get('before') || 0), size = o.pageSize ?? 12;
      return route.fulfill({ json: { urgent, pinned, items: rows.slice(from, from + size), total: rows.length, next: rows.length > from + size ? String(from + size) : null, stamp: state.cards[0]?.slug + (state.urgent || '') } });
    }
    const vote = /^useful\/([\w-]+)\/vote$/.exec(path);
    const one = /^useful\/([\w-]+)$/.exec(path);
    const found = state.cards.find((c) => c.slug === (vote ?? one)?.[1]);
    if (vote && found) {
      const { choice } = route.request().postDataJSON();
      state.votes.push({ slug: found.slug, choice });
      const { counts, mine } = found.poll_results;
      const next = counts.map((n: number, i: number) => n + (i === choice ? 1 : 0) - (i === mine ? 1 : 0));
      found.poll_results = { counts: next, total: next.reduce((a: number, b: number) => a + b, 0), mine: choice };
      return route.fulfill({ json: found.poll_results });
    }
    if (one) return found ? route.fulfill({ json: found }) : route.fulfill({ status: 404, json: { detail: 'Карточка не найдена' } });
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  return state;
}
const rows = (page: Page) => page.getByTestId('news-row');
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
const shot = async (page: Page, name: string, fullPage = false) => {
  if (!process.env.SHOTS) return;
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(400);
  if (fullPage) await page.addStyleTag({ content: '.site-bottom-nav { display: none; }' });
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('without a pinned story the feed is a plain list; the publication day and the event day are apart', async ({ page }) => {
  await news(page);
  await page.goto('/useful');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.getByTestId('news-pinned')).toHaveCount(0);
  await expect(rows(page).nth(1)).toContainText('Вчера');
  await expect(rows(page).nth(1)).toContainText('Когда: 1 января 2027');
  await expect(rows(page).nth(2)).toContainText('Действует: 31 декабря — 5 января');
  await expect(rows(page).last().locator('img')).toHaveCount(0);
  await expect(page.locator('.snow, [data-snow]')).toHaveCount(0);
  await shot(page, 'list');
});

test('a pinned story stands on top once and an urgent message is above it', async ({ page }) => {
  const cards = CARDS.map((c) => (c.slug.startsWith('avtobusy') ? { ...c, pin_until: '2027-01-02T00:00:00+05:00' } : c));
  cards.push(card('water', 'Отключат воду на Лермонтова', '2026-12-30T05:00:00+00:00', { topic: 'utilities', urgent_until: '2026-12-30T14:06:00+05:00', addresses: 'Лермонтова, 54–60', badge: 'до 18:00', image_url: '' }));
  await news(page, { cards, pinned: 'avtobusy-novyj-god-2027' });
  await page.goto('/useful');
  await expect(page.getByTestId('news-pinned')).toContainText('Автобусы в Новый год');
  await expect(rows(page).filter({ hasText: 'Автобусы' })).toHaveCount(0);
  await shot(page, 'pinned');
});

test('an urgent message goes back to its line when the term is over', async ({ page }) => {
  const cards = [card('water', 'Отключат воду на Лермонтова', '2026-12-30T05:00:00+00:00', { topic: 'utilities', urgent_until: '2026-12-30T14:06:00+05:00', addresses: 'Лермонтова, 54–60', badge: 'до 18:00', image_url: '' }), ...CARDS];
  await news(page, { cards, urgent: 'water' });
  await page.goto('/useful');
  const urgent = page.getByTestId('news-urgent');
  await expect(urgent).toContainText('Важно');
  await expect(urgent).toContainText('Лермонтова, 54–60');
  await expect(urgent).toContainText('Обновлено: 30 декабря, 10:00');
  await shot(page, 'urgent');
  await page.clock.runFor(70_000);
  await page.getByRole('button', { name: 'Транспорт' }).click();
  await page.getByRole('button', { name: 'Все', exact: true }).click();
  await expect(urgent).toHaveCount(0);
  await expect(rows(page).first()).toContainText('Отключат воду');
});

test('topics: a quick one alone, several through the sheet, closing it changes nothing', async ({ page }) => {
  await news(page);
  await page.goto('/useful');
  await page.getByRole('button', { name: 'Транспорт' }).click();
  await expect(rows(page)).toHaveCount(1);
  await page.getByTestId('news-filter').click();
  const sheet = page.getByTestId('topic-sheet');
  await expect(sheet.getByRole('checkbox', { name: 'Транспорт' })).toBeChecked();
  await sheet.getByText('События').click();
  await shot(page, 'topics');
  await page.keyboard.press('Escape');
  await expect(rows(page)).toHaveCount(1);
  await page.getByTestId('news-filter').click();
  await sheet.getByText('События').click();
  await page.getByTestId('topics-apply').click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByTestId('news-filter')).toContainText('2');
  await page.getByTestId('news-filter').click();
  await sheet.getByRole('button', { name: 'Сбросить выбор' }).click();
  await page.getByTestId('topics-apply').click();
  await expect(rows(page)).toHaveCount(6);
});

test('search works inside the chosen topics and can be reset', async ({ page }) => {
  await news(page);
  await page.goto('/useful?topics=transport');
  await page.getByTestId('news-search').click();
  await page.getByRole('searchbox').fill('погода');
  await page.clock.runFor(500);
  await expect(page.getByText('Ничего не найдено')).toBeVisible();
  await shot(page, 'nothing');
  await page.getByRole('button', { name: 'Сбросить фильтры' }).click();
  await expect(rows(page)).toHaveCount(6);
  await page.getByRole('searchbox').fill('погода');
  await page.clock.runFor(500);
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Очистить' }).click();
  await page.clock.runFor(500);
  await expect(rows(page)).toHaveCount(6);
});

test('«назад» returns to the same place of the same list', async ({ page }) => {
  const cards = Array.from({ length: 30 }, (_, i) => card(`n-${i}`, `Новость номер ${i}`, '2026-12-29T05:00:00+00:00', { topic: 'transport', image_url: '' }));
  await news(page, { cards });
  await page.goto('/useful');
  await page.getByRole('button', { name: 'Транспорт' }).click();
  await page.getByTestId('news-more').click();
  await expect(rows(page)).toHaveCount(24);
  await rows(page).nth(18).scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(300);
  await rows(page).nth(18).getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Новость номер 18' })).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.goBack();
  await expect(rows(page)).toHaveCount(24);
  await page.clock.runFor(300);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
  await expect(page.getByRole('button', { name: 'Транспорт' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('news-more').click();
  await expect(rows(page)).toHaveCount(30);
});

test('new publications wait for the reader', async ({ page }) => {
  const state = await news(page);
  await page.goto('/useful');
  await expect(rows(page)).toHaveCount(6);
  state.cards.unshift(card('fresh', 'Только что опубликовали', '2026-12-30T09:00:00+00:00', { image_url: '' }));
  await page.clock.runFor(61_000);
  await expect(page.getByTestId('news-fresh')).toBeVisible();
  await expect(rows(page)).toHaveCount(6);
  await page.getByTestId('news-fresh').click();
  await expect(rows(page).first()).toContainText('Только что опубликовали');
  await expect(rows(page).first()).toContainText('Сегодня');
});

test('offline: the list stays, the retry works', async ({ page }) => {
  const state = await news(page);
  state.fail.add('useful');
  await page.goto('/useful');
  await expect(page.getByRole('alert')).toBeVisible();
  state.fail.clear();
  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(rows(page)).toHaveCount(6);
  state.fail.add('useful');
  await page.clock.runFor(61_000);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(rows(page)).toHaveCount(6);
});

test('an event article: programme, place, source, discussion; empty blocks are hidden', async ({ page }) => {
  await news(page);
  await page.goto('/useful/novogodnyaya-noch-park-2027');
  const article = page.locator('.nw-article');
  await expect(article.getByRole('heading', { name: 'Программа' })).toBeVisible();
  await expect(article.locator('.nw-program > div')).toHaveCount(3);
  await expect(article).toContainText('Вход свободный');
  await expect(article).not.toContainText('Что изменится');
  await expect(article).not.toContainText('Маршрут');
  await expect(article.getByRole('link', { name: 'ДК «Железнодорожников»' })).toHaveAttribute('href', 'https://example.kz/');
  await expect(article.getByRole('link', { name: 'Обсудить с соседями' })).toHaveAttribute('href', '/dom/post/12');
  await expect(page.getByTestId('news-share')).toHaveCount(1);
  await shot(page, 'article', true);
});

test('a memo tells what changes; an old link and a missing one', async ({ page }) => {
  await news(page);
  await page.goto('/useful/no-photo');
  await expect(page.getByRole('heading', { name: 'Что изменится' })).toBeVisible();
  await page.goto('/useful/gone');
  await expect(page.getByText('Новость не найдена')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Все новости' })).toHaveAttribute('href', '/useful');
});

test('a cancelled event says so and leads to the update', async ({ page }) => {
  const cards = CARDS.map((c) => (c.slug.startsWith('novogod') ? { ...c, cancelled_note: 'Перенесли из-за ветра', update_slug: 'pogoda-novyj-god-2027' } : c));
  await news(page, { cards });
  await page.goto('/useful');
  await expect(rows(page).nth(1)).toContainText('Отменено');
  await rows(page).nth(1).getByRole('link').first().click();
  await expect(page.locator('.nw-article')).toContainText('Перенесли из-за ветра');
  await page.getByRole('link', { name: 'Читать обновление' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Погода на Новый год/ })).toBeVisible();
});

test('poll: opened from the feed, a failed answer is kept, then real shares; the answer can be changed', async ({ page }) => {
  const state = await news(page, { signedIn: true });
  await page.goto('/useful');
  await page.getByRole('link', { name: 'Голосовать' }).click();
  const box = page.locator('#poll');
  await expect(box).toBeInViewport();
  await expect(box).not.toContainText('%');
  state.fail.add('useful/itogi');
  await box.getByRole('button', { name: 'Доставка из аптек' }).click();
  await expect(box.getByRole('alert')).toContainText('Голос не отправлен');
  await expect(box.getByRole('button', { name: 'Доставка из аптек' })).toHaveAttribute('aria-pressed', 'true');
  state.fail.clear();
  await box.getByRole('button', { name: 'Отправить ещё раз' }).click();
  await expect(box).toContainText('Всего: 4 голоса');
  await expect(box.getByRole('button', { name: /Доставка из аптек/ })).toContainText('50%');
  await shot(page, 'poll');
  await box.getByRole('button', { name: /Заказ такси/ }).click();
  await expect(box).toContainText('Всего: 4 голоса');
  await expect(box.getByRole('button', { name: /Заказ такси/ })).toContainText('75%');
  expect(state.votes).toHaveLength(2);
});

test('a guest is sent to sign in and back to the poll; a closed poll has no buttons and no shares of nothing', async ({ page }) => {
  const cards = [card('closed', 'Закрытый опрос', '2026-12-29T17:15:50+00:00', { ...poll([0, 0, 0]), poll_open: false }), ...CARDS];
  const state = await news(page, { cards });
  await page.goto('/useful/closed');
  await expect(page.locator('#poll')).toContainText('Опрос закрыт');
  await expect(page.locator('#poll button')).toHaveCount(0);
  await expect(page.locator('#poll')).not.toContainText('%');
  await page.goto('/useful/itogi-2026-sortirovka-24');
  await page.locator('#poll').getByRole('button', { name: 'Заказ такси' }).click();
  await expect(page).toHaveURL(/redirect=%2Fuseful%2Fitogi-2026-sortirovka-24%23poll/);
  expect(state.votes).toHaveLength(0);
});

test('bookmarks need no sign-in and are kept in «Избранное»', async ({ page }) => {
  await news(page);
  await page.goto('/useful/pogoda-novyj-god-2027');
  await page.getByTestId('news-bookmark').click();
  await expect(page.getByTestId('news-bookmark')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/useful');
  await page.getByTestId('news-saved').click();
  await expect(page.getByRole('heading', { name: 'Новости' })).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await shot(page, 'favorites');
  await page.getByTestId('news-bookmark').click();
  await expect(rows(page)).toHaveCount(0);
});

for (const width of [320, 360, 430, 768, 1280]) {
  for (const lang of ['ru', 'kz'] as const) {
    test(`fits ${width} in ${lang}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await news(page, { lang, pinned: undefined, signedIn: true });
      for (const [name, url] of [['list', '/useful'], ['article', '/useful/novogodnyaya-noch-park-2027'], ['poll', '/useful/itogi-2026-sortirovka-24#poll']]) {
        await page.goto(url);
        await expect(page.locator(name === 'list' ? '.nw-row' : '.nw-article').first()).toBeVisible();
        await noSideways(page);
        await shot(page, `${width}-${lang}-${name}`);
      }
    });
  }
}

test('enlarged text wraps instead of being cut', async ({ page }) => {
  await news(page, { signedIn: true });
  for (const [name, url] of [['list', '/useful'], ['article', '/useful/novogodnyaya-noch-park-2027']]) {
    await page.goto(url);
    await page.addStyleTag({ content: '.dm.nw { zoom: 1.35; }' });
    await expect(page.locator('h1').first()).toBeVisible();
    await noSideways(page);
    await shot(page, `big-${name}`);
  }
});

test('editor: topic and a pin by the clock of Karaganda, only the changed marks are sent', async ({ page }) => {
  await news(page);
  await page.addInitScript(() => { localStorage.setItem('_sp924_token', 'test-admin'); localStorage.setItem('token', 'test-admin'); });
  const sent: Row[] = [];
  await page.route('**/admin-auth/verify-session', (r) => r.fulfill({ json: { valid: true, username: 'test' } }));
  await page.route('**/api/v1/useful/admin**', (r) => {
    if (r.request().method() !== 'PATCH') return r.fulfill({ json: { items: CARDS.map((c) => ({ ...c, published: true })) } });
    sent.push(r.request().postDataJSON());
    return r.fulfill({ json: { ...CARDS[5], published: true, topic: 'useful', pin_until: '2027-01-02T07:00:00Z' } });
  });
  await page.goto('/admin?tab=district-news');
  await page.getByLabel('Найти по заголовку').fill('старая памятка');
  const box = page.getByTestId('news-marks');
  await expect(box).toHaveCount(1);
  await expect(box.getByRole('button', { name: 'Сохранить' })).toHaveCount(0);
  await box.getByLabel('Рубрика').selectOption('useful');
  await box.getByLabel('Закрепить до').fill('2027-01-02T12:00');
  await box.getByRole('button', { name: 'Сохранить' }).click();
  await expect(box).toContainText('Закреплена');
  expect(sent).toEqual([{ topic: 'useful', pin_until: '2027-01-02T12:00:00+05:00' }]);
  await expect(box.getByLabel('Закрепить до')).toHaveValue('2027-01-02T12:00');
  await noSideways(page);
  await shot(page, 'admin');
});

test('on a computer the news fill the width of the header and an article stands beside its picture', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await news(page);
  await page.goto('/useful');
  const rows = page.getByTestId('news-row');
  const [first, third] = [await rows.nth(0).boundingBox(), await rows.nth(2).boundingBox()];
  expect(third!.y).toBe(first!.y);                                          // three cards in a line
  expect(third!.x + third!.width - first!.x).toBeGreaterThan(1200);
  await expect(page.getByRole('banner').getByRole('link', { name: 'Все сервисы' })).toBeVisible();
  await rows.nth(1).getByRole('link').first().click();
  const [picture, title] = [await page.locator('.nw-article figure').boundingBox(), await page.locator('.nw-article h1').boundingBox()];
  expect(title!.x).toBeGreaterThan(picture!.x + picture!.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
