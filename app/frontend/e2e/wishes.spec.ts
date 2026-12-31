import { expect, test, type Page } from '@playwright/test';

/** «Карта желаний»: write → the wishes become one magic picture → sign in to keep it → mark what came true. The API is played here. */
type Wish = { id?: string; icon: string; text: string; photo?: string | null; done_at?: string | null };
type Map = { name: string; theme: string; wishes: Wish[] };
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

async function wishes(page: Page, { signedIn = false, open = true, map = null as Map | null, width = 390 } = {}) {
  const state = { map, requests: [] as string[], sent: [] as Map[] };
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
      if (req.method() === 'PUT') { const body = req.postDataJSON() as Map; state.sent.push(body); const old = state.map; state.map = { ...body, wishes: body.wishes.map((w, i) => ({ ...w, photo: w.photo === 'keep' ? old!.wishes[i].photo : w.photo, id: `0000000${i}` })) }; return route.fulfill({ json: state.map }); }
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
const born = (page: Page) => expect(page.locator('.ws-picture canvas')).toHaveAttribute('data-born', 'true', { timeout: 30_000 });

test('a guest writes wishes, sees the map born, downloads it and is offered to keep it', async ({ page }) => {
  const state = await wishes(page);
  await page.goto('/zhelaniya');
  await expect(page.getByRole('button', { name: 'Загадать' })).toBeDisabled();
  await page.waitForTimeout(300); await shot(page, 'w-start');
  const line = page.getByLabel('Чего вы хотите в 2027 году?');
  await line.fill('Построить дом для мамы'); await line.press('Enter');
  await expect(page.locator('.ws-words img').first()).toHaveAttribute('src', '/wishes/i/house.webp');
  await page.getByRole('button', { name: 'Здоровья близким' }).click();
  await page.getByRole('button', { name: 'Щенок' }).click();
  await page.getByRole('textbox', { name: 'Желание 3' }).fill('Котёнка дочке');
  await expect(page.locator('.ws-pic img').nth(2)).toHaveAttribute('src', '/wishes/i/cat.webp');      // the picture follows the words
  await page.getByRole('button', { name: 'Сменить картинку: Здоровья близким' }).click();
  await page.getByRole('group', { name: 'Картинки' }).getByRole('button', { name: 'sun', exact: true }).click();
  await page.getByLabel(/Имя на карте/).fill('Алия');
  await line.fill('Всей семьёй на Каспий'); await shot(page, 'w-words');                              // not added yet, but counted
  await page.getByRole('button', { name: 'Загадать' }).click();
  await expect(page.getByRole('img', { name: /Построить дом для мамы, Здоровья близким, Котёнка дочке, Всей семьёй на Каспий/ })).toBeVisible();
  await page.waitForTimeout(2500); await shot(page, 'w-birth');
  await born(page); await shot(page, 'w-map');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Картинка' }).click()]);
  expect(file.suggestedFilename()).toBe('karta-zhelaniy-2027.jpg');
  await page.getByRole('button', { name: 'Дорога мечты' }).click();
  await expect(page.getByRole('button', { name: 'Дорога мечты' })).toHaveAttribute('aria-pressed', 'true');
  const theme = () => page.evaluate(() => JSON.parse(localStorage.getItem('s24_wish_map')!).theme as string);
  const before = await theme(); expect(before).toMatch(/^rails:\d+$/);
  await page.getByRole('button', { name: 'Другая карта' }).click();
  await expect.poll(theme).not.toBe(before);
  expect(state.requests.every((r) => r.startsWith('GET'))).toBe(true);                               // nothing leaves the phone of a guest
  await page.reload(); await page.getByRole('button', { name: 'Войти и сохранить' }).click();         // the draft waits on the phone
  await expect(page.getByText('Сохраним вашу карту')).toBeVisible();
});

test('after signing in the draft goes to the account; a wish is marked and the map edited', async ({ page }) => {
  const state = await wishes(page, { signedIn: true });
  await page.addInitScript(() => { if (!sessionStorage.getItem('once')) { sessionStorage.setItem('once', '1'); localStorage.setItem('s24_wish_map', JSON.stringify({ name: '', theme: 'tree:7', wishes: [{ icon: 'car', text: 'Новая машина' }, { icon: 'dog', text: 'Щенок' }] })); } });
  await page.goto('/zhelaniya'); await born(page);
  expect(state.map!.wishes.map((w) => w.text)).toEqual(['Новая машина', 'Щенок']);
  expect(await page.evaluate(() => localStorage.getItem('s24_wish_map'))).toBeNull();
  await page.getByRole('button', { name: 'Щенок' }).click();
  await expect(page.getByRole('button', { name: 'Щенок' })).toHaveAttribute('aria-pressed', 'true');
  await born(page); await shot(page, 'w-done');
  await page.getByRole('button', { name: 'Фото и желания' }).click();
  await page.getByRole('button', { name: 'Свой дом' }).click();
  await page.getByRole('button', { name: 'Загадать' }).click();
  await expect(page.getByRole('img', { name: /Новая машина, Щенок, Свой дом/ })).toBeVisible();
  expect(state.map).toMatchObject({ theme: 'tree:7', wishes: [{}, { id: '00000001', text: 'Щенок' }, { icon: 'house' }] });
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Удалить карту' }).click();
  await expect(page.getByRole('button', { name: 'Загадать' })).toBeVisible();
});

test('own photo: placed in the ball, sent once, not shown to strangers', async ({ page }) => {
  const state = await wishes(page, { signedIn: true });
  await page.goto('/zhelaniya');
  await page.getByRole('button', { name: 'Счастливая семья' }).click();
  await page.getByRole('button', { name: /Добавить фото\s*: Счастливая семья/ }).click();
  await page.getByTestId('wish-photo').setInputFiles('public/seasonal/spasibo-cover.jpg');
  const dialog = page.getByRole('dialog', { name: 'Поместите фото в шар' });
  await dialog.getByRole('slider', { name: 'Ближе' }).fill('2');
  const ball = (await dialog.getByRole('img').boundingBox())!;
  await page.mouse.move(ball.x + 150, ball.y + 150); await page.mouse.down(); await page.mouse.move(ball.x + 60, ball.y + 130, { steps: 4 }); await page.mouse.up();
  await page.waitForTimeout(200); await shot(page, 'w-photo');
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(page.locator('.ws-pic img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await page.getByRole('button', { name: 'Добавить желание с фото' }).click();                       // or the photo first, the words after
  await page.getByTestId('wish-photo').setInputFiles('public/wishes/cover.jpg');
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(page.getByRole('textbox', { name: 'Желание 2' })).toBeFocused();
  await page.waitForTimeout(500); await shot(page, 'w-photo-list');
  await page.getByRole('button', { name: 'Загадать' }).click();
  await expect(page.getByText('Подпишите желание на фото')).toBeVisible();
  await page.getByRole('textbox', { name: 'Желание 2' }).fill('Наша мечта');
  await page.getByRole('button', { name: 'Загадать' }).click(); await born(page); await shot(page, 'w-photo-map');
  const photo = state.map!.wishes[0].photo!;
  expect(photo.length).toBeLessThan(110_000);
  await page.getByRole('button', { name: 'Другая карта' }).click();                                  // a new look does not send the photo again
  await expect.poll(() => state.sent.length).toBe(2);
  expect(state.sent.map((m) => m.wishes[0].photo)).toEqual([photo, 'keep']);
});

test('nothing covers «Загадать»: no offer of notifications or of the app on this page', async ({ page }) => {
  await page.clock.install(); await wishes(page, { signedIn: true });
  await page.goto('/zhelaniya'); await page.getByRole('button', { name: 'Свой дом' }).click();
  await page.clock.runFor(15_000);
  await expect(page.getByTestId('push-offer')).toHaveCount(0);
  await page.getByRole('button', { name: 'Загадать' }).click({ trial: true });
});

test('sounds: silent without a tap, «Оживить» plays music, flight, bells and the finale', async ({ page }) => {
  const heard: string[] = []; page.on('request', (r) => { const name = r.url().match(/sound\/(\w+)\.mp3/)?.[1]; if (name) heard.push(name); });
  await page.addInitScript(() => { const starts: number[] = []; Object.assign(window, { starts }); const start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) { starts.push(Math.round(this.buffer!.duration)); return start.apply(this, a); }; });
  await wishes(page, { signedIn: true, map: { name: '', theme: 'tree:7', wishes: [{ id: '00000000', icon: 'car', text: 'Новая машина' }, { id: '00000001', icon: 'dog', text: 'Щенок' }] } });
  await page.goto('/zhelaniya'); await born(page);
  expect(heard).toEqual([]);
  await page.getByRole('button', { name: 'Оживить' }).click();
  await expect(page.locator('.ws-picture canvas')).toHaveAttribute('data-born', 'false');
  await born(page);
  expect(heard.sort()).toEqual(['ding', 'finale', 'fly', 'tree']);
  expect(await page.evaluate(() => (window as unknown as { starts: number[] }).starts.length)).toBeGreaterThanOrEqual(6);   // music, two flights, two bells, the finale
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

test('opened: the home page and the cabinet lead to the map', async ({ page }) => {
  await wishes(page, { signedIn: true });
  await page.goto('/'); const row = page.getByRole('link', { name: /Карта желаний 2027/ });
  await row.scrollIntoViewIfNeeded(); await page.waitForTimeout(600); await shot(page, 'w-home');
  await row.click(); await expect(page).toHaveURL(/\/zhelaniya$/);
  await page.goto('/cabinet');
  const link = page.getByRole('link', { name: 'Карта желаний 2027' });
  await link.waitFor(); await page.waitForTimeout(300); await shot(page, 'w-cabinet');
  await link.click(); await expect(page).toHaveURL(/\/zhelaniya$/);
});

test('pictures of every world, for the eye', async ({ page }) => {
  test.skip(!process.env.WORLDS);
  test.setTimeout(240_000);
  await wishes(page); await page.goto('/zhelaniya');
  const all = [['house', 'Построить свой дом на Сортировке'], ['sea', 'Поехать на море'], ['family', 'Счастливая семья и здоровые родители'], ['car', 'Новая машина'], ['health', 'Крепкое здоровье'], ['work', 'Любимая работа'], ['baby', 'Малыш'], ['grad', 'Дочке поступить в университет'], ['peace', 'Мир']];
  const fs = await import('fs');
  for (const spec of process.env.WORLDS!.split(' ')) {
    const [world, seed, n, at] = spec.split(':');
    const url = await page.evaluate(async ([theme, wanted, time]) => {
      const { prepareScene } = await import('/src/lib/wishWorld.ts' as string);
      const scene = await prepareScene({ name: 'Семья Ивановых', theme, wishes: (wanted as string[][]).map(([icon, text], i) => ({ icon, text, done_at: i === 1 ? 'x' : null })) }, false);
      const canvas = Object.assign(document.createElement('canvas'), { width: 1080, height: 1920 });
      const c = canvas.getContext('2d')!; const from = performance.now();
      for (let i = 0; i < 20; i++) scene.draw(c, (time as number) || scene.duration + 1);
      return [canvas.toDataURL('image/jpeg', .85), (performance.now() - from) / 20];
    }, [`${world}:${seed}`, all.slice(0, Number(n)), Number(at || 0)] as const);
    console.log(spec, 'ms per frame', Math.round(url[1] as number));
    fs.writeFileSync(`${process.env.SHOTS}/m-${spec.replace(/:/g, '-')}.jpg`, Buffer.from((url[0] as string).split(',')[1], 'base64'));
  }
});
