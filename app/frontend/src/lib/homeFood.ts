/** Home page: two dishes, one special offer and the kitchen's real state — from the same menu and settings as /food. */
import { client, withRetry } from '@/lib/api';
import { publicMenu } from '@/lib/damMenu';
import { fetchWithCache } from '@/lib/cache';
import { parseFeaturedSets, pickSets } from '@/lib/featuredSets';
import { isKitchenOpen } from '@/lib/foodWorkingHours';
import { getAPIBaseURL } from '@/lib/config';

export interface HomeDish { id: number; name: string; portion: string; price: number; image: string }
export interface HomeOffer { title: string; price: number | null; image: string; to: string; button: string }
export interface HomeMenu { dishes: HomeDish[]; offer: HomeOffer | null; settings: Record<string, string> }
export interface KitchenStatus { open: boolean; opensAt: string; closesAt: string; preorder: boolean }

const TTL = 5 * 60 * 1000;
const HIT_CATEGORIES = ['vtorye-blyuda', 'ufo', 'pizza-30', 'zakuski'];
const rowsOf = (r: any): any[] => { const items = r?.data?.items ?? r?.items; return Array.isArray(items) ? items : []; };
const cached = (key: string, load: () => Promise<any>) => fetchWithCache(key, () => withRetry(load), TTL);

/** «Манты жареные - 5 шт» with the portion «5 шт» reads as «Манты жареные», the portion has its own line. */
const nameOf = (i: any) => {
  const [name, portion] = [String(i.name).trim(), String(i.weight || '').trim()];
  return portion && name.endsWith(portion) ? name.slice(0, -portion.length).replace(/[\s,–—-]+$/, '') || name : name;
};
const dish = (i: any): HomeDish => ({ id: i.id, name: nameOf(i), portion: String(i.weight || '').trim(), price: Number(i.price), image: i.image_url });

/** «Сет «Дружный коллектив»» → «Дружный коллектив». */
const offerOfSet = (i: any): HomeOffer => ({ title: nameOf(i).replace(/^Сет\s+/, '').replace(/[«»]/g, ''), price: Number(i.price), image: i.image_url, to: `/food#product=${i.id}`, button: '' });
/** An offer the owner set up in the admin panel (banner type «promo»). */
const offerOfBanner = (b: any): HomeOffer => ({ title: String(b.title || ''), price: null, image: b.image_url, to: String(b.button_url || b.link_url || '').trim(), button: String(b.button_text || '') });

/** «/food#product=217» → 217. */
const productOf = (banner: any) => Number(/product=(\d+)/.exec(String(banner.button_url || banner.link_url || ''))?.[1]) || 0;

/** Combos and sets whose parts have run out: the dish itself is on sale, but it cannot be ordered. */
const loadUnsellable = () => fetchWithCache('index_food_unsellable', async () =>
  (await publicMenu()).products.filter((p) => p.sellable === false).map((p) => p.id), TTL).catch(() => [] as number[]);

export async function loadHomeMenu(): Promise<HomeMenu> {
  const [categories, items, settings, banners, unsellable] = await Promise.all([
    cached('index_food_cats', () => client.entities.food_categories.query({ query: { is_active: true }, sort: 'sort_order', limit: 100 })).then(rowsOf),
    cached('index_food_items', () => client.entities.food_items.query({ query: { is_active: true }, sort: 'sort_order', limit: 300 })).then(rowsOf),
    cached('index_food_settings', () => client.entities.food_settings.query({ limit: 100 })).then(rowsOf).catch(() => []),
    cached('index_banners', () => client.entities.banners.query({ query: { active: true }, sort: '-created_at', limit: 50 })).then(rowsOf).catch(() => []),
    loadUnsellable(),
  ]);
  const onSale = items.filter((i) => i.is_active !== false && i.available !== false && i.image_url && Number(i.price) > 0 && !unsellable.includes(i.id));
  const live = categories.filter((c) => c.is_active !== false);
  const featured = pickSets(parseFeaturedSets(settings.find((s) => s.setting_key === 'featured_sets')?.setting_value), live, onSale);
  const special = new Set(featured.map((i) => i.id));

  // The owner's food banner comes first, then a hit of another category, so the pair is never two alike.
  const advertised = banners.filter((b) => b.banner_type === 'food_delivery').map(productOf).map((id) => onSale.find((i) => i.id === id));
  const hits = HIT_CATEGORIES.map((slug) => live.find((c) => c.slug === slug)?.id).map((id) => onSale.find((i) => id && i.category_id === id));
  const promo = banners.find((b) => b.banner_type === 'promo' && b.title && /^(https?:\/\/|\/(?!\/))/.test(String(b.button_url || b.link_url || '').trim()));
  const dishes = [...advertised, ...hits, ...onSale].filter((i) => i && !special.has(i.id));
  return {
    dishes: dishes.filter((i, n) => dishes.findIndex((d) => d.category_id === i.category_id) === n).slice(0, 4).map(dish),
    offer: featured[0] ? offerOfSet(featured[0]) : promo ? offerOfBanner(promo) : null,
    settings: Object.fromEntries(settings.map((s) => [s.setting_key, String(s.setting_value ?? '')])),
  };
}

/** The kitchen works by Karaganda time wherever the phone is. */
export function kitchenStatus(settings: Record<string, string>, now = new Date()): KitchenStatus | null {
  if (!settings.working_hours && !settings.kitchen_open) return null;
  const local = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Almaty' }));
  const { open, opensAt, closesAt } = isKitchenOpen(settings, local);
  return { open, opensAt, closesAt, preorder: settings.preorders_enabled === '1' };
}

/** The largest share of an order that bonuses may cover, or null when bonuses are off. */
export async function loadBonusShare(): Promise<number | null> {
  const rules = await fetchWithCache('index_bonus_rules', async () => {
    const r = await fetch(`${getAPIBaseURL().replace(/\/$/, '')}/api/v1/account/bonus-rules`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }, TTL) as { enabled?: boolean; max_order_percent?: number };
  return rules?.enabled && Number(rules.max_order_percent) > 0 ? Number(rules.max_order_percent) : null;
}

export const money = (v: number) => `${Math.round(v).toLocaleString('ru-RU').replace(/,/g, ' ')} ₸`;
