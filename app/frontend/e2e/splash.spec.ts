import { test, expect, type Page } from '@playwright/test';

// The launch screen from index.html: shown once per launch, never in the way, and never stuck without a button.
async function setup(page: Page, { installed = true, storage = {} as Record<string, string> } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(([app, items]) => {
    for (const [k, v] of Object.entries(items as Record<string, string>)) localStorage.setItem(k, v);
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => (/standalone/.test(q) ? { matches: app, media: q, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList : real(q));
  }, [installed, storage] as const);
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.route('**/api/**', (r) => r.fulfill({ json: new URL(r.request().url()).pathname.endsWith('/modules') ? { food: true, directory: true } : { items: [], total: 0 } }));
}
const splash = (page: Page) => page.locator('#splash');

test('a cold launch shows the station and the name, then leaves for the page of the link', async ({ page }) => {
  await setup(page);
  await page.goto('/services', { waitUntil: 'commit' });
  await expect(splash(page).locator('.sp-logo')).toBeVisible();
  await expect(splash(page).locator('.sp-ru')).toBeVisible();
  await expect(splash(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Все сервисы' })).toBeVisible();
  await expect(page.locator('html')).not.toHaveClass(/sp-on/);
});

test('inside one visit it does not come back: neither a new section nor a reload', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await expect(splash(page)).toHaveCount(0, { timeout: 15_000 });
  await page.locator('.hm-tile').last().click();
  await expect(splash(page)).toHaveCount(0);
  await page.reload({ waitUntil: 'commit' });
  await expect(page.locator('.sp:not(.is-plain)')).toHaveCount(0);
  await expect(splash(page)).toHaveCount(0, { timeout: 15_000 });
});

test('Kazakh, own words and the switch in the admin panel come from the saved copy', async ({ page }) => {
  await setup(page, { storage: { app_lang: 'kz', s24_seasonal: JSON.stringify({ splash_theme: 'newyear', splash_slogan_kz: 'Жаңа жылмен!' }) } });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(splash(page).locator('.sp-slogan')).toHaveText('Жаңа жылмен!');
});

test('switched off: only the dark cover', async ({ page }) => {
  await setup(page, { storage: { s24_seasonal: JSON.stringify({ splash_enabled: false }) } });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('.sp:not(.is-plain)')).toHaveCount(0);
  await expect(splash(page)).toHaveCount(0, { timeout: 15_000 });
});

test('the app did not load: words and «Повторить», not an endless picture', async ({ page }) => {
  test.setTimeout(60_000);
  await setup(page);
  await page.route('**/src/main.tsx*', (r) => r.abort());
  await page.goto('/', { waitUntil: 'commit' });
  await expect(splash(page).getByRole('button', { name: 'Повторить' })).toBeVisible({ timeout: 20_000 });
});

test('reduced motion: everything is in place at once and nothing moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setup(page);
  await page.goto('/', { waitUntil: 'commit' });
  await expect(splash(page)).toHaveClass(/is-still/);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => (a as CSSAnimation).animationName?.startsWith('sp-')).length)).toBe(0);
});
