import { expect, test, type Page } from '@playwright/test';

/** «Карта желаний»: pick → one big picture → sign in to keep it → mark what came true. The API is played here. */
type Wish = { id?: string; kind: string; text: string; done_at?: string | null };
type Map = { name: string; theme: string; wishes: Wish[] };
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

async function wishes(page: Page, { signedIn = false, open = true, map = null as Map | null, width = 390 } = {}) {
  const state = { map, requests: [] as string[] };
  await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
  await page.addInitScript(([token]) => {
    localStorage.setItem('app_lang', 'ru'); sessionStorage.setItem('s24_welcome_done', '1');
    if (token) localStorage.setItem('account_token', token);
  }, [signedIn ? 'resident-test' : ''] as const);
  await page.route('**/api/**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const at = url.pathname.split('/api/v1/wishes')[1];
    if (at !== undefined) {
      state.requests.push(`${req.method()} ${at}${url.search}`);
      if (req.method() === 'PUT') { const body = req.postDataJSON() as Map; state.map = { ...body, wishes: body.wishes.map((w, i) => ({ ...w, id: `0000000${i}` })) }; return route.fulfill({ json: state.map }); }
      if (req.method() === 'POST') { state.map!.wishes.find((w) => at.endsWith(w.id!))!.done_at = req.postDataJSON().done ? '2027-05-01' : null; return route.fulfill({ json: structuredClone(state.map) }); }
      if (req.method() === 'DELETE') { state.map = null; return route.fulfill({ json: { ok: true } }); }
      return route.fulfill({ json: { open, map: signedIn ? state.map : null } });
    }
    if (url.pathname.endsWith('/account/me')) return signedIn ? route.fulfill({ json: { id: 'alice', name: 'Алия', phone: '+77001112233', role: 'user' } }) : route.fulfill({ status: 401, json: { detail: 'no' } });
    if (url.pathname.endsWith('/modules')) return route.fulfill({ json: {} });
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  return state;
}
const ready = (page: Page) => expect(page.locator('.ws-picture canvas')).toHaveAttribute('data-ready', 'true');

test('a guest picks wishes, gets the big map, downloads it and is offered to keep it', async ({ page }) => {
  const state = await wishes(page);
  await page.goto('/zhelaniya');
  await expect(page.getByRole('button', { name: 'Выберите желания' })).toBeDisabled();
  await page.waitForTimeout(300); await shot(page, 'w-pick');
  for (const name of ['Свой дом', 'Новая машина', 'Счастливая семья', 'Отдых на море', 'Крепкое здоровье']) await page.locator('.ws-kinds').getByRole('button', { name }).click();
  await page.getByRole('textbox', { name: 'Отдых на море' }).fill('Всей семьёй на Каспий');
  await page.getByRole('button', { name: /^Убрать: Крепкое/ }).click();
  await page.getByLabel(/Ваше имя/).fill('Алия');
  await page.getByRole('button', { name: 'Ночной район' }).click();
  await shot(page, 'w-words');
  await page.getByRole('button', { name: 'Собрать карту: 4' }).click();
  await ready(page);
  await expect(page.getByRole('img', { name: /Свой дом, Новая машина, Счастливая семья, Всей семьёй на Каспий/ })).toBeVisible();
  await page.waitForTimeout(2200); await shot(page, 'w-map');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Скачать' }).click()]);
  expect(file.suggestedFilename()).toBe('karta-zhelaniy-2027.jpg');
  if (process.env.SHOTS) await file.saveAs(`${process.env.SHOTS}/w-file.jpg`);
  expect(state.requests.every((r) => r.startsWith('GET'))).toBe(true);              // nothing leaves the phone of a guest
  await page.reload(); await ready(page);                                          // the draft waits on the phone
  await page.getByRole('button', { name: 'Войти и сохранить' }).click();
  await expect(page.getByText('Сохраним вашу карту')).toBeVisible();
});

test('after signing in the draft goes to the account; a wish is marked and the map edited', async ({ page }) => {
  const state = await wishes(page, { signedIn: true });
  await page.addInitScript(() => { if (!sessionStorage.getItem('once')) { sessionStorage.setItem('once', '1'); localStorage.setItem('s24_wish_map', JSON.stringify({ name: '', theme: 'snow', wishes: [{ kind: 'car', text: 'Новая машина' }, { kind: 'pet', text: 'Щенок' }] })); } });
  await page.goto('/zhelaniya'); await ready(page);
  expect(state.map!.wishes.map((w) => w.text)).toEqual(['Новая машина', 'Щенок']);
  expect(await page.evaluate(() => localStorage.getItem('s24_wish_map'))).toBeNull();
  await page.getByRole('button', { name: 'Щенок' }).click();
  await expect(page.getByRole('button', { name: 'Щенок' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(2000); await shot(page, 'w-done');
  await page.getByRole('button', { name: 'Изменить' }).click();
  await page.locator('.ws-kinds').getByRole('button', { name: 'Путешествие' }).click();
  await page.getByRole('button', { name: 'Собрать карту: 3' }).click(); await ready(page);
  expect(state.map!.wishes[1]).toMatchObject({ id: '00000001', text: 'Щенок' });
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Удалить карту' }).click();
  await expect(page.getByRole('button', { name: 'Выберите желания' })).toBeVisible();
});

test('closed: residents see «скоро» and no link in the cabinet; the preview key reaches the server', async ({ page }) => {
  const state = await wishes(page, { open: false, signedIn: true });
  await page.goto('/zhelaniya?preview=abc');
  await expect(page.getByText('Карта желаний скоро откроется.')).toBeVisible();
  expect(state.requests).toContain('GET ?preview=abc');
  await page.goto('/cabinet');
  await expect(page.getByRole('heading', { name: 'Личный кабинет' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Карта желаний 2027' })).toHaveCount(0);
});

test('opened: the cabinet leads to the map', async ({ page }) => {
  await wishes(page, { signedIn: true });
  await page.goto('/cabinet');
  const link = page.getByRole('link', { name: 'Карта желаний 2027' });
  await link.waitFor(); await page.waitForTimeout(300); await shot(page, 'w-cabinet');
  await link.click(); await expect(page).toHaveURL(/\/zhelaniya$/);
});

test('every number of wishes makes a whole picture, on a wide screen too', async ({ page }) => {
  test.skip(!process.env.SHOTS);
  const kinds = ['home', 'sea', 'family', 'car', 'health', 'work', 'baby', 'study', 'own'];
  const texts = ['Построить свой дом на Сортировке', 'Море', 'Счастливая семья и здоровые родители', 'Новая машина', 'Крепкое здоровье', 'Любимая работа', 'Малыш', 'Поступить в университет', 'Моя мечта'];
  for (const n of [1, 3, 5, 9]) {
    const context = await page.context().browser()!.newContext(); const p = await context.newPage();
    await wishes(p, { signedIn: true, width: 1200, map: { name: 'Семья Ивановых', theme: ['rails', 'city', 'snow'][n % 3], wishes: kinds.slice(0, n).map((kind, i) => ({ id: `0000000${i}`, kind, text: texts[i], done_at: i === 1 ? 'x' : null })) } });
    await p.goto('http://127.0.0.1:3180/zhelaniya'); await ready(p); await p.waitForTimeout(2300); if (n === 5) await shot(p, 'w-wide');
    const url = await p.locator('.ws-picture canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL('image/jpeg', .8));
    (await import('fs')).writeFileSync(`${process.env.SHOTS}/w-n${n}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
    await context.close();
  }
});
