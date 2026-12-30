/** The launch screen lives in index.html (see /splash): it is painted before this code arrives. */
import type { SeasonalSettings } from '@/lib/seasonal';

declare global { interface Window { __s24Splash?: { ready: () => void; failed: () => void } } }

/** The first page is on the screen: the launch screen fades out by itself. */
export const splashReady = (): void => window.__s24Splash?.ready();

const IMAGE_KEY = 's24_splash_image';
const MAX_BYTES = 700_000;

/** Keeps the owner's own picture on the phone, so the next launch shows it without the network. */
export async function keepSplashImage({ splash_image: url }: SeasonalSettings): Promise<void> {
  try {
    if (!url) { localStorage.removeItem(IMAGE_KEY); return; }
    if (JSON.parse(localStorage.getItem(IMAGE_KEY) || '{}').url === url) return;
    const blob = await (await fetch(url)).blob();
    if (!blob.type.startsWith('image/') || blob.size > MAX_BYTES) return;
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    localStorage.setItem(IMAGE_KEY, JSON.stringify({ url, data }));
  } catch { /* no room or no network: the usual picture stays */ }
}
