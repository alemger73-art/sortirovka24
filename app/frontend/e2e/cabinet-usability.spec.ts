import { MODULE_KEYS } from '../src/config/modules';
import { test, expect, type Page } from '@playwright/test';
import { parseOrderItems, orderLineTotal } from '../src/lib/orderRoutes';

const profile = { id: 'mine', name: 'Тестовый пользователь', phone: '+77011234567', email: 'test@example.com', language: 'ru', avatar: '', role: 'user', has_password: true, bonus_balance: 450 };
const order = { id: 'food_42', type: 'food', order_number: 42, restaurant_name: 'DAM ALEM 2.0', status: 'done', amount: 5600, order_items: JSON.stringify([{ name: 'Пицца', price: 2500, modTotal: 300, quantity: 2 }]), created_at: '2026-09-11T12:00:00Z' };
async function setup(page: Page) {
  const state = { profile: { ...profile }, addresses: [] as Array<Record<string, any>>, writes: [] as Array<{ path: string; body: any }>, failCabinet: 0, failNotifications: false, notifications: [{ id: 1, title: 'Заказ доставлен', category: 'food', is_read: false, body: 'Спасибо за заказ', path: '' }] };
  await page.addInitScript(p => {
    localStorage.setItem('account_token', 'cabinet-test-token');
    localStorage.setItem('account_user_profile', JSON.stringify(p));
  }, profile);
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' || route.request().url().includes('/api/') ? route.continue() : route.abort());
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const method = req.method();
    let body: any = { items: [], total: 0 };
    if (path.endsWith('/modules')) body = Object.fromEntries(MODULE_KEYS.map(key => [key, true]));
    if (path.endsWith('/account/cabinet')) {
      if (state.failCabinet) return route.fulfill({ status: state.failCabinet, json: { detail: state.failCabinet === 401 ? 'Сессия истекла' : 'Сервер временно недоступен' } });
      body = { profile: state.profile, addresses: state.addresses, orders: [order], bonuses: [{ id: 1, points: 450, reason: 'Начисление', created_at: order.created_at }], complaints: [], announcements: [], real_estate: [], master_requests: [], become_master_requests: [] };
    }
    // Bonus totals now come from the selected business ledger, never profile.bonus_balance.
    const loyalty = {balance:450,debt:0,enrolled:true,referral_code:'random-code',expires:[],history:[{id:1,kind:'EARN',amount:450,reason:'Начисление',created_at:order.created_at}],rules:{cashback_rate:3,max_spend_percent:20,regular_days:60,welcome_days:14,welcome_amount:300,referral_enabled:false}};
    if(path.endsWith('/dam-alem/loyalty/me')) body=loyalty;
    if(path.endsWith('/crm/me/businesses')) body=[{business_id:'dam_alem',name:'DÄM ALEM 2.0',loyalty}];
    if(path.endsWith('/crm/me/businesses/dam_alem')) body={id:'mine',business_id:'dam_alem',name:profile.name,phone:profile.phone,loyalty,orders_count:1,paid_total:5600,average_check:5600,addresses:[],upcoming:[],recent:[],marketing_opt_in:false};
    if (path.endsWith('/account/me')) {
      if (method === 'PUT') { const patch = req.postDataJSON(); state.writes.push({ path, body: patch }); Object.assign(state.profile, patch); }
      body = state.profile;
    }
    if (path.endsWith('/account/me/addresses/geocode')) body = { found: true, lat: 49.8, lng: 73.1, display_address: 'Первый адрес' };
    else if (path.includes('/account/me/addresses')) {
      const parts = path.split('/');
      const id = Number(parts.at(-1) === 'default' ? parts.at(-2) : parts.at(-1));
      if (method === 'GET') body = state.addresses;
      if (method === 'POST' && path.endsWith('/addresses')) {
        const entry = { ...req.postDataJSON(), id: state.addresses.length + 1 };
        if (entry.is_default) state.addresses.forEach(a => a.is_default = false);
        state.addresses.push(entry); body = entry; state.writes.push({ path, body: entry });
      }
      if (method === 'PUT') { const entry = state.addresses.find(a => a.id === id)!; Object.assign(entry, req.postDataJSON()); body = entry; }
      if (method === 'DELETE') { state.addresses = state.addresses.filter(a => a.id !== id); body = { success: true }; }
      if (path.endsWith('/default')) { state.addresses.forEach(a => a.is_default = a.id === id); body = state.addresses.find(a => a.id === id); }
    }
    if (path.endsWith('/account/notifications')) {
      if (state.failNotifications) return route.fulfill({ status: 500, json: { detail: 'Уведомления недоступны' } });
      body = { unread_count: state.notifications.filter(n => !n.is_read).length, items: state.notifications };
    }
    if (path.includes('/account/notifications/') && method === 'POST') { state.writes.push({ path, body: {} }); state.notifications.forEach(n => n.is_read = true); body = { success: true }; }
    if (path.endsWith('/account/orders/food/42')) body = { ...order, store_label: 'DAM ALEM 2.0', delivery_method: 'pickup' };
    if (path.endsWith('/taxi/rides/my')) body = [];
    if (path.endsWith('/taxi/settings')) body = { enabled: true };
    if (path.endsWith('/courier/access')) body = { can_access_cabinet: false, status: 'none' };
    if (path.endsWith('/driver/application')) body = { is_driver: false, status: 'none' };
    if (path.endsWith('/change-password')) { state.writes.push({ path, body: req.postDataJSON() }); body = { success: true }; }
    await route.fulfill({ json: body });
  });
  return state;
}

test('all resident tabs fit, preserve URL and navigate back', async ({ page }, info) => {
  await setup(page);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/cabinet');
  const nav = page.getByRole('navigation', { name: 'Разделы личного кабинета' });
  const back = page.getByTestId('cabinet-back');
  const wide = (page.viewportSize()?.width || 0) >= 1024;
  // Wide screens open on order history with a sidebar; phones and tablets open a hub of section tiles.
  if (wide) await expect(nav.locator('button[aria-current=page]')).toContainText('История заказов');
  else { await expect(nav).toBeVisible(); await expect(page.locator('#cabinet-panel')).toBeHidden(); }
  await page.goto('/cabinet?tab=profile');
  await expect(page.getByLabel('Имя', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Личные данные', exact: true })).toHaveCount(1);
  // The name card is on every tab of a wide screen and on the hub of a phone.
  if (!wide) await back.click();
  await expect(page.getByRole('heading', { name: profile.name, exact: true })).toHaveCount(1);
  if (!wide) await page.goBack();
  await page.screenshot({ path: info.outputPath('cabinet-profile.png'), fullPage: true });
  const choose = async (label: string) => {
    if (!wide) { await back.click(); await expect(page.locator('#cabinet-panel')).toBeHidden(); }
    await (label === 'Бонусы' ? page : nav).getByRole('button', { name: label }).first().click();
  };
  const tabs: Record<string, string> = { 'Работа и роли': 'work', 'Адреса доставки': 'addresses', 'Бонусы': 'bonuses', 'Уведомления': 'notifications', 'История заказов': 'orders', 'Заявки мастерам': 'masterRequests', 'Поездки такси': 'taxi', 'История жалоб': 'complaints', 'Мои объявления': 'announcements', 'Моя недвижимость': 'realEstate', 'Настройки': 'settings' };
  for (const [label, tab] of Object.entries(tabs)) {
    await choose(label);
    await expect(page).toHaveURL(new RegExp(`tab=${tab}`));
    if (wide) await expect(nav.locator('button[aria-current=page]')).toContainText(label);
    else await expect(back).toBeVisible();
    await expect(page.locator('#cabinet-panel')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.reload();
  await expect(page).toHaveURL(/tab=settings/);
  await expect(page.locator('#cabinet-panel')).toBeVisible();
  await choose('Профиль');
  await expect(page).toHaveURL(/tab=profile/);
  await page.goBack();
  if (!wide) await page.goBack();
  await expect(page).toHaveURL(/tab=settings/);
  expect(errors).toEqual([]);
});

test('profile clears email, validates fields, preserves successful save', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/cabinet?tab=profile');
  await page.getByLabel('Имя', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(page.getByRole('alert')).toContainText('Укажите имя');
  expect(state.writes).toHaveLength(0);
  await page.getByLabel('Имя', { exact: true }).fill('Новое имя');
  await page.getByLabel('Электронная почта', { exact: true }).fill('');
  // A saved profile must not depend on a second successful cabinet GET.
  state.failCabinet = 500;
  await page.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(page.getByRole('status')).toContainText('Профиль сохранён');
  expect(state.profile.email).toBe('');
  await expect(page.getByLabel('Имя', { exact: true })).toHaveValue('Новое имя');
});

test('load errors never invent zero balances and retry restores history', async ({ page }) => {
  const state = await setup(page); state.failCabinet = 500;
  await page.goto('/cabinet?tab=bonuses');
  await expect(page.getByRole('heading', { name: 'Не удалось загрузить личный кабинет' })).toBeVisible();
  await expect(page.locator('.cabinet-page')).toHaveCount(0);
  state.failCabinet = 0;
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await expect(page.locator('#cabinet-panel')).toContainText('450');
  state.failCabinet = 401;
  await page.reload();
  await expect(page).toHaveURL(/\/account/);
  expect(await page.evaluate(() => localStorage.getItem('account_token'))).toBeNull();
});

test('address changes ignore stale map response and CRUD stays in sync', async ({ page }) => {
  const state = await setup(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => release = resolve);
  await page.route('**/account/me/addresses/geocode', async route => { await gate; await route.fulfill({ json: { found: true, lat: 49.8, lng: 73.1, display_address: 'Старый адрес' } }); });
  await page.goto('/cabinet?tab=addresses');
  await page.getByRole('button', { name: 'Добавить адрес', exact: true }).click();
  const address = page.getByLabel('Адрес: улица, дом, квартира', { exact: true });
  await address.fill('Первый адрес, 1');
  try {
    await page.getByRole('button', { name: 'На карте', exact: true }).click();
    await address.fill('Новый адрес, 2');
  } finally { release(); }
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
  await expect(page.getByText('Старый адрес', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.locator('#cabinet-panel')).toContainText('Новый адрес, 2');
  expect(state.addresses[0]).toMatchObject({ address: 'Новый адрес, 2', lat: null, lng: null });
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  await address.fill('Изменённый адрес, 3');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.locator('#cabinet-panel')).toContainText('Изменённый адрес, 3');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(page.getByText('Изменённый адрес, 3', { exact: true })).toHaveCount(0);
  expect(state.addresses).toHaveLength(0);
});

test('notification failures offer retry and reading is not duplicated', async ({ page }) => {
  const state = await setup(page); state.failNotifications = true;
  await page.goto('/cabinet?tab=notifications');
  await expect(page.getByRole('alert')).toContainText('Уведомления недоступны');
  state.failNotifications = false;
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await page.getByRole('button', { name: /Заказ доставлен/ }).dblclick();
  await expect.poll(() => state.writes.filter(w => w.path.endsWith('/read')).length).toBe(1);
  await expect(page.getByRole('button', { name: 'Прочитать все' })).toHaveCount(0);
});

test('legacy PIN no longer blocks profile or orders and migration preserves account data', async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => {
    localStorage.setItem('cabinet_security_v1', JSON.stringify({ lockEnabled:true,pinEnabled:true,pinHash:'unknown',pinSalt:'old',biometricEnabled:true }));
    localStorage.setItem('cabinet_notify_prefs_v1', JSON.stringify({ orders:false,bonuses:false }));
    localStorage.setItem('saved_cart_test', 'keep');
  });
  await page.goto('/cabinet?tab=settings');
  await page.getByText('Настроить категории уведомлений', {exact:true}).click();
  await expect(page.getByRole('switch', {name:'Заказы (еда, магазины)',exact:true})).not.toBeChecked();
  await expect(page.getByPlaceholder('Придумайте PIN')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('cabinet_security_v1'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('account_token'))).toBe('cabinet-test-token');
  expect(await page.evaluate(() => localStorage.getItem('saved_cart_test'))).toBe('keep');
  await page.goto('/cabinet/orders/food/42');
  await expect(page.getByRole('heading', { name:'DAM ALEM 2.0' })).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('textbox', {name:'PIN-код'})).toHaveCount(0);
});

test('removing the local PIN does not bypass account login',async({page})=>{
  await page.goto('/cabinet');await expect(page).toHaveURL(/\/account/);
});

test('password validation prevents invalid requests and clears successful form', async ({ page }) => {
  const state = await setup(page);
  state.profile.role = 'admin'; // passwords are kept only for staff accounts
  await page.goto('/cabinet?tab=settings');
  await page.getByText('Настроить категории уведомлений', {exact:true}).click();
  await page.getByPlaceholder('Текущий пароль').fill('OldPassword1');
  await page.getByPlaceholder('Новый пароль (мин. 8 символов)').fill('NewPassword1');
  await page.getByPlaceholder('Повторите новый пароль').fill('different');
  await page.getByRole('button', { name: 'Смена пароля', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(state.writes).toHaveLength(0);
  await page.getByPlaceholder('Повторите новый пароль').fill('NewPassword1');
  await page.getByRole('button', { name: 'Смена пароля', exact: true }).click();
  await expect(page.getByRole('status')).toBeVisible();
  expect(state.writes.filter(w => w.path.endsWith('/change-password'))).toHaveLength(1);
  await expect(page.getByPlaceholder('Текущий пароль')).toHaveValue('');
});

test('malformed order payloads do not crash history and totals include extras', () => {
  expect(parseOrderItems('[null,1,"text",{"name":"Пицца"}]')).toEqual([{ name: 'Пицца' }]);
  expect(parseOrderItems('broken')).toEqual([]);
  expect(orderLineTotal({ price: 2500, modTotal: 300, quantity: 2 })).toBe(5600);
  expect(orderLineTotal({ price: 2500, total: 1000, quantity: 2 })).toBe(1000);
});

test('avatar upload preserves unsaved text and removal updates the header', async ({ page }) => {
  const state = await setup(page);
  const image = 'http://127.0.0.1:3174/food-hero-reference.png';
  let release!: () => void;
  const gate = new Promise<void>(resolve => release = resolve);
  await page.route('**/account/me/avatar-upload-url', route => route.fulfill({ json: { upload_url: 'http://127.0.0.1:3174/api/avatar-test' } }));
  await page.route('**/api/avatar-test', async route => { await gate; await route.fulfill({ json: { image_url: image } }); });
  await page.goto('/cabinet?tab=profile');
  try {
    await page.locator('input[type=file]').setInputFiles('public/food-hero-reference.png');
    await expect(page.getByRole('button', { name: 'Сохранить изменения' })).toBeDisabled();
    await page.getByLabel('Имя', { exact: true }).fill('Имя в процессе редактирования');
  } finally { release(); }
  await expect(page.getByRole('button', { name: 'Сохранить изменения' })).toBeEnabled();
  await expect(page.getByLabel('Имя', { exact: true })).toHaveValue('Имя в процессе редактирования');
  expect(state.writes.at(-1)?.body).toEqual({ avatar: image });
  await page.getByRole('button', { name: 'Удалить фото', exact: true }).click();
  await expect(page.locator('.cabinet-page img')).toHaveCount(0);
  expect(state.profile.avatar).toBe('');
});

test('device preference save errors are visible and logout clears session', async ({ page }) => {
  await setup(page);
  await page.goto('/cabinet?tab=settings');
  await page.getByText('Настроить категории уведомлений', {exact:true}).click();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'cabinet_notify_prefs_v1') throw new DOMException('full', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.getByRole('switch',{name:'Заказы (еда, магазины)',exact:true}).click();
  await expect(page.getByRole('alert').first()).toContainText('Не удалось сохранить');
  await page.getByRole('button', { name: 'Выйти из аккаунта', exact: true }).click();
  await expect(page).toHaveURL(/\/account/);
  expect(await page.evaluate(() => localStorage.getItem('account_token') || localStorage.getItem('s24_account_token_v1') || sessionStorage.getItem('s24_account_token_v1'))).toBeNull();
});

test('narrow native screen fits profile and settings with enlarged text', async ({ page }, info) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/cabinet?tab=profile');
  await page.getByLabel('Имя', { exact: true }).fill('Очень длинное имя пользователя без потери информации');
  await page.evaluate(() => { document.documentElement.classList.add('native-app'); document.documentElement.style.fontSize = '18px'; (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await page.locator('.site-header > div').boundingBox())!.y).toBeGreaterThanOrEqual(32);
  await page.getByTestId('cabinet-back').click();
  await page.getByRole('navigation', {name:'Разделы личного кабинета'}).getByRole('button',{name:'Настройки',exact:true}).click();
  await page.getByText('Настроить категории уведомлений', {exact:true}).click();
  await expect(page.getByRole('switch',{name:'Заказы (еда, магазины)',exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('cabinet-native-320.png'), fullPage: true });
});

test('own listings handle failed writes and can be hidden and deleted', async ({ page }) => {
  await setup(page);
  for (const [tab, field, routeName] of [['announcements', 'announcements', 'announcements'], ['realEstate', 'real_estate', 'real-estate']]) {
    const entry = { id: 1, title: 'Тестовая публикация', status: 'approved', ann_type: 'sell', active: true };
    let present = true, fail = true, writes = 0;
    await page.route('**/account/cabinet', route => route.fulfill({ json: { profile, orders: [], [field]: present ? [entry] : [] } }));
    await page.route(`**/account/me/${routeName}/1**`, route => {
      writes++;
      if (fail) { fail = false; return route.fulfill({ status: 500, json: { detail: 'Ошибка сохранения' } }); }
      if (route.request().method() === 'DELETE') present = false;
      else entry.status = 'draft';
      return route.fulfill({ json: { success: true } });
    });
    await page.goto(`/cabinet?tab=${tab}`);
    // Ads keep rare actions under «Ещё»; real estate shows them as buttons.
    const ads = tab === 'announcements';
    const unpublish = ads ? 'Снять с публикации' : 'Снять';
    const action = async (name: string) => {
      if (ads) await page.getByTestId('my-ad').locator('summary').click();
      page.once('dialog', dialog => dialog.accept());
      await page.getByRole('button', { name, exact: true }).click();
    };
    await action(unpublish);
    await expect(page.getByRole('alert')).toContainText('Ошибка сохранения');
    expect(writes).toBe(1);
    await action(unpublish);
    await expect(page.getByRole('button', { name: unpublish, exact: true })).toHaveCount(0);
    await action('Удалить');
    await expect(page.getByText('Тестовая публикация', { exact: true })).toHaveCount(0);
    expect(writes).toBe(3);
  }
});

for (const failCleanup of [false,true]) test(`Android Preferences migration keeps access (cleanup failure: ${failCleanup})`,async({page})=>{
  await setup(page);
  await page.addInitScript(fail=>{
    const w=window as any;
    sessionStorage.setItem('s24_welcome_done','1');
    const values:Record<string,string>={cabinet_security_v1:JSON.stringify({pinEnabled:true,lockEnabled:true,pinHash:'unknown'}),cabinet_notify_prefs_v1:JSON.stringify({orders:false}),unrelated:'keep'};
    w.nativePrefs=values;w.removedPrefs=[];
    w.androidBridge={};
    w.Capacitor={PluginHeaders:[{name:'Preferences',methods:['get','set','remove'].map(name=>({name,rtype:'promise'}))}],nativePromise:async(plugin:string,method:string,args:any)=>{
      if(plugin!=='Preferences')throw new Error('Unavailable plugin');
      if(method==='get')return {value:values[args.key]??null};
      if(method==='set'){values[args.key]=args.value;return {};}
      if(method==='remove'){w.removedPrefs.push(args.key);if(fail)throw new Error('Storage unavailable');delete values[args.key];return {};}
    }};
  },failCleanup);
  await page.goto('/cabinet?tab=settings');
  await page.getByText('Настроить категории уведомлений', {exact:true}).click();
  await expect(page.getByRole('switch',{name:'Заказы (еда, магазины)',exact:true})).not.toBeChecked();
  await expect.poll(()=>page.evaluate(()=>(window as any).removedPrefs)).toEqual(['cabinet_security_v1']);
  expect(await page.evaluate(()=>(window as any).nativePrefs.unrelated)).toBe('keep');
  if(!failCleanup)expect(await page.evaluate(()=>(window as any).nativePrefs.cabinet_security_v1)).toBeUndefined();
  await expect(page.getByRole('textbox',{name:'PIN-код'})).toHaveCount(0);
  expect(await page.evaluate(()=>localStorage.getItem('account_token'))).toBe('cabinet-test-token');
});


test('disabled services stay hidden even with old history and approved roles', async ({page}) => {
 await setup(page);
 const flags=Object.fromEntries(MODULE_KEYS.map(key=>[key,false]));
 flags.food=true;
 await page.route('**/api/v1/modules',r=>r.fulfill({json:flags}));
 await page.route('**/taxi/settings',r=>r.fulfill({json:{enabled:false}}));
 await page.route('**/account/cabinet',r=>r.fulfill({json:{profile,orders:[order,{id:'gastronom_1',type:'gastronom',details:'Старый Гастроном',amount:100,status:'done'}],addresses:[],bonuses:[],complaints:[],announcements:[],real_estate:[],master_requests:[{id:1,status:'new'}],become_master_requests:[{id:1,status:'pending'}]}}));
 await page.goto('/cabinet?tab=orders');
 await expect(page.getByText('Старый Гастроном')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Поездки такси',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Заявки мастерам',exact:true})).toHaveCount(0);
 await page.goto('/cabinet?tab=settings');
  await page.getByText('Настроить категории уведомлений', {exact:true}).click();
 await expect(page.getByRole('switch',{name:/Такси/})).toHaveCount(0);
 flags.masters=true;
 await page.evaluate(()=>window.dispatchEvent(new Event('s24-modules-updated')));
 if (await page.getByTestId('cabinet-back').isVisible()) await page.getByTestId('cabinet-back').click();
 await expect(page.locator('nav[aria-label="Разделы личного кабинета"] button').filter({hasText:'Заявки мастерам'})).toHaveCount(1, {timeout:20000});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('legacy courier URL opens independent PIN access, not the customer session', async ({page}) => {
 await setup(page);
 let applicationReads=0;
 await page.route('**/courier/application',r=>{applicationReads++;return r.fulfill({json:{status:'approved',is_courier:true,can_access_cabinet:true}});});
 await page.goto('/delivery/courier');
 await expect(page).toHaveURL(/\/food\/courier/);
 await expect(page.getByRole('heading',{name:'Кабинет курьера',exact:true})).toBeVisible();
 await expect(page.getByLabel('PIN курьера')).toBeVisible();
 await expect(page.getByRole('button',{name:'Войти и начать смену'})).toBeDisabled();
 await page.reload();
 await expect(page.getByLabel('PIN курьера')).toBeVisible();
 expect(applicationReads).toBe(0);
});

test('my ad shows real statistics with a chart and a tip', async ({ page }, info) => {
  await setup(page);
  const ad = { id: 5, title: 'Продам диван', status: 'approved', active: true, ann_type: 'sell', price: '30000', expires_at: '2099-01-01T00:00:00Z', stats: { views: 40, people: 31, saves: 4, contacts: 3, impressions: 520 } };
  await page.route('**/account/cabinet', route => route.fulfill({ json: { profile, orders: [], announcements: [ad] } }));
  const days = Array.from({ length: 14 }, (_, i) => ({ day: new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10), views: i, contacts: i % 4 === 0 ? 1 : 0, impressions: i * 10 }));
  await page.route('**/account/me/announcements/5/stats', route => route.fulfill({ json: { id: 5, totals: { impression: 520, view: 40, phone: 2, whatsapp: 1, share: 1, people: 31, contacted: 3, saves: 4 }, days } }));
  await page.goto('/cabinet?tab=announcements');
  const toggle = page.getByTestId('ad-stats-toggle');
  await expect(toggle).toContainText('31');
  await expect(toggle).toContainText('4');
  await toggle.click();
  const panel = page.getByTestId('ad-stats');
  await expect(panel).toContainText('Показы в ленте');
  await expect(panel).toContainText('520');
  await expect(panel).toContainText('Связались');
  await expect(panel).toContainText('Из каждых 100 открывших связываются 10');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByTestId('my-ad').screenshot({ path: info.outputPath('ad-stats.png') });
});
