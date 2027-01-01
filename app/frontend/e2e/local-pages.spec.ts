import { expect, test, type Page } from '@playwright/test';

/** District pages: a directory topic, outages and «Сортировка сегодня». The API is played here. */
const place = (id: number, name: string, extra = {}) => ({ id, name, category: 'Аптеки', address: 'Караганда, ул. Победы, 61', phone: '+77212470190', phone_link: '+77212470190', hours: 'Ежедневно 09:00–19:00', always_open: false, website: '', on_map: true, checked_at: '2026-10-09', ...extra });
const card = (slug: string, title: string, extra = {}) => ({ slug, title, summary: '', badge: '', category: 'Новости', image_url: '', created_at: '2027-01-01T05:00:00+00:00', ...extra });
const outage = card('svet', 'Отключат свет на Лермонтова', { topic: 'utilities', valid_from: '2027-01-02', addresses: 'Лермонтова, 40–58', when: 'tomorrow' });
const services = [place(3, 'Водоканал: аварийный участок Сортировки', { hours: 'Круглосуточно', always_open: true })];
const TODAY = {
  date: '2027-01-01', public: false, kitchen: '15:00–22:00', outages: [outage], events: [card('koncert', 'Концерт в ДКЖ', { topic: 'events', event_at: '2027-01-01T13:00:00+00:00' })],
  valid: [card('con', 'ЦОНы закрыты до 4 января', { topic: 'useful', valid_from: '2026-12-31', valid_until: '2027-01-04' })], fresh: [card('katok', 'Каток на Сортировке: вход бесплатный', { topic: 'sport' })],
  open_now: [place(2, 'ФармИмпульс', { hours: 'Круглосуточно', always_open: true })], services,
  weather: { temp: -8, feels: -12, words: 'снег', days: [{ date: '2027-01-01', min: -17, max: -6, wind: 11, words: 'облачно' }, { date: '2027-01-02', min: -9, max: 1, wind: 8, words: 'ясно' }] },
};
const ANSWERS: Record<string, unknown> = {
  today: TODAY, outages: { date: '2027-01-01', now: [], past: [card('old', 'Отключали на Мануильского', { topic: 'utilities' })], services },
  topics: { items: [{ slug: 'apteki', name: 'Аптеки' }, { slug: 'zhkh', name: 'Вода, свет, тепло' }] },
  'topics/apteki': { slug: 'apteki', name: 'Аптеки', heading: 'Аптеки на Сортировке', intro: 'Адреса, телефоны и часы работы.', checked_at: '2026-10-09', places: [place(1, 'Авиценна'), ...TODAY.open_now], topics: [{ slug: 'zhkh', name: 'Вода, свет, тепло' }] },
};

async function open(page: Page, path: string, width = 390) {
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(() => { localStorage.setItem('app_lang', 'ru'); sessionStorage.setItem('s24_welcome_done', '1'); });
  await page.route('**/api/**', (route) => {
    const at = new URL(route.request().url()).pathname.split('/api/v1/local/')[1];
    if (at) return ANSWERS[at] ? route.fulfill({ json: ANSWERS[at] }) : route.fulfill({ status: 404, json: { detail: 'Раздел не найден' } });
    return route.fulfill({ json: route.request().url().split('?')[0].endsWith('/modules') ? { directory: true } : { items: [], total: 0 } });
  });
  await page.goto(path);
}
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test('a directory topic calls in one tap and leads to the next topic', async ({ page }) => {
  await open(page, '/directory/apteki');
  await expect(page.getByRole('heading', { name: 'Аптеки на Сортировке' })).toBeVisible();
  await expect(page.getByTestId('local-place')).toHaveCount(2);
  await expect(page.getByRole('link', { name: '+7 (7212) 47-01-90' }).first()).toHaveAttribute('href', 'tel:+77212470190');
  await expect(page).toHaveTitle(/Аптеки на Сортировке, Караганда/);
  await fits(page); await shot(page, 'topic');
  await page.getByRole('link', { name: 'Вода, свет, тепло' }).click();
  await expect(page.getByText('Раздел не найден')).toBeVisible();
});

test('outages: silence is not a promise, the services are at hand', async ({ page }) => {
  await open(page, '/otklyucheniya');
  await expect(page.getByTestId('outages-none')).toContainText('не сообщали');
  await expect(page.getByTestId('local-place')).toHaveCount(1);
  await fits(page); await shot(page, 'outages');
});

for (const width of [320, 390, 1280]) test(`«Сортировка сегодня» at ${width}`, async ({ page }) => {
  await open(page, '/segodnya', width);
  await expect(page.getByTestId('today-weather')).toContainText('−8°');
  await expect(page.getByTestId('outage')).toContainText('Завтра');
  await expect(page.getByText('Доставка еды сегодня: 15:00–22:00')).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /.*/);
  await fits(page); await shot(page, `today-${width}`);
});

test('the directory links to its topics', async ({ page }) => {
  await open(page, '/directory');
  await expect(page.getByTestId('directory-topics').getByRole('link')).toHaveCount(2);
  await shot(page, 'directory');
});
