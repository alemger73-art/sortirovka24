import type { Page } from '@playwright/test';

/** A phone that can (`default`), refused (`denied`) or already lets the site send notifications. No real push service. */
export async function phoneWithPush(page: Page, start: NotificationPermission = 'default') {
  const registered: unknown[] = [];
  await page.addInitScript((initial) => {
    const subscription = { endpoint: 'https://push.example/1', toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'k', auth: 'a' } }) };
    let permission = initial;
    let current: unknown = initial === 'granted' ? subscription : null;
    const registration = { pushManager: { getSubscription: async () => current, subscribe: async () => (current = subscription) } };
    Object.defineProperty(window, 'PushManager', { value: function PushManager() {}, configurable: true });
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve(registration), register: async () => registration, getRegistration: async () => registration, addEventListener() {} }, configurable: true });
    const N = function Notification() {} as unknown as { requestPermission: () => Promise<string> };
    Object.defineProperty(N, 'permission', { get: () => permission });
    N.requestPermission = async () => (permission = 'granted');
    Object.defineProperty(window, 'Notification', { value: N, configurable: true });
  }, start);
  await page.route('**/api/v1/push/web-key', (r) => r.fulfill({ json: { enabled: true, public_key: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U' } }));
  await page.route('**/api/v1/push/register-web', (r) => { registered.push(r.request().postDataJSON()); return r.fulfill({ json: { success: true, registered: true } }); });
  return registered;
}
