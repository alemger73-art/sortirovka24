/** «Повторить»: the old order is compared with today's menu before anything gets into the cart. */
import { orderLineQuantity, orderLineTotal, parseOrderItems, saveStoreRepeatOrder, ORDER_SOURCE_PATHS, type CabinetOrderRow, type OrderSource } from '@/lib/orderRoutes';
import { activeGroups, type MenuProduct } from '@/lib/damMenu';
import { isOrderable, type CartItem, type CartItemSelection, type FoodItem } from '@/lib/damTypes';

const KEY = 'damalem_repeat_order';
const DOOR_NOTE = /\s*\((до квартиры|до подъезда)\)\s*$/i;

export interface RepeatPayload { order_items: unknown; delivery_method?: string; delivery_address?: string }
type Repeatable = Pick<CabinetOrderRow, 'type' | 'order_items' | 'delivery_method' | 'delivery_address' | 'customer_address'>;

/** Partner shops have no saved product numbers, so their orders are only opened. */
export const canRepeat = (o: Repeatable) => o.type !== 'park' && o.type in ORDER_SOURCE_PATHS && parseOrderItems(o.order_items).length > 0;

/** «ул. Победы, 5 (до подъезда)» → the address and where the courier brings it. */
export function readDeliveryAddress(raw?: string | null): { address: string; door: 'flat' | 'entrance' | null } {
  const text = String(raw || '').trim();
  const note = DOOR_NOTE.exec(text)?.[1].toLowerCase();
  return { address: text.replace(DOOR_NOTE, ''), door: note ? (note === 'до квартиры' ? 'flat' : 'entrance') : null };
}

/** Remembers the order for the shop's page and returns that page; the shop itself checks it. */
export function prepareRepeat(o: Repeatable): string | null {
  if (!canRepeat(o)) return null;
  if (o.type === 'food') {
    try { sessionStorage.setItem(KEY, JSON.stringify({ order_items: o.order_items, delivery_method: o.delivery_method, delivery_address: o.delivery_address })); } catch { return null; }
    return '/food';
  }
  const source = o.type as OrderSource;
  saveStoreRepeatOrder(source, o.order_items, o.customer_address || o.delivery_address);
  return `${ORDER_SOURCE_PATHS[source]}?tab=cart`;
}

export function takeRepeat(): RepeatPayload | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return raw ? JSON.parse(raw) as RepeatPayload : null;
  } catch { return null; }
}

export type MissReason = 'gone' | 'options' | 'gift';
export interface RepeatReview {
  lines: CartItem[];
  /** Price of one piece then and now. */
  changed: { name: string; was: number; now: number }[];
  missing: { name: string; reason: MissReason }[];
  delivery: { method?: string; address: string; toDoor: boolean };
}

interface Menu {
  items: FoodItem[];
  /** Group of an extra that is still on the menu. */
  groupOf: (optionId: number) => number | undefined;
  productOf: (item: FoodItem) => MenuProduct;
  priceOf: (line: CartItem) => number;
}

type Row = Record<string, unknown>;

/** Extras of a saved line with their quantities: «Сыр ×2» is two entries of one option. */
function readExtras(row: Row): number[] {
  const list = parseOrderItems(row.modifiers).flatMap((m) => Array<number>(Math.max(1, Number(m.quantity) || 1)).fill(Number(m.option_id ?? m.id)));
  if (list.length || !row.selections || typeof row.selections !== 'object') return list;
  return Object.values(row.selections as Record<string, unknown>).flatMap((ids) => (Array.isArray(ids) ? ids.map(Number) : []));
}

function restoreLine(row: Row, item: FoodItem, menu: Menu): CartItem | null {
  const selections: CartItemSelection = {};
  for (const id of readExtras(row)) {
    const group = menu.groupOf(id);
    if (group === undefined) return null;
    (selections[group] ??= []).push(id);
  }
  const choices = parseOrderItems(row.choices).map((c) => ({ group_id: String(c.group_id), item_id: Number(c.item_id) }));
  const product = menu.productOf(item);
  const steps = product.combo?.groups ?? [];
  const known = choices.every((c) => steps.some((g) => String(g.id) === c.group_id && g.options.some((o) => o.item_id === c.item_id)));
  const chosen = steps.every((g) => choices.filter((c) => c.group_id === String(g.id)).length >= g.min_select);
  const required = activeGroups(product).every((g) => (selections[g.id]?.length ?? 0) >= Math.max(g.min_select || 0, g.is_required ? 1 : 0));
  return known && chosen && required ? { item, quantity: orderLineQuantity(row), selections, choices } : null;
}

/** Nothing is replaced silently: what cannot be repeated exactly is listed with the reason. */
export function reviewRepeat(payload: RepeatPayload, menu: Menu): RepeatReview {
  const { address, door } = readDeliveryAddress(payload.delivery_address);
  const review: RepeatReview = { lines: [], changed: [], missing: [], delivery: { method: payload.delivery_method, address, toDoor: door === 'flat' } };
  for (const row of parseOrderItems(payload.order_items)) {
    const name = String(row.name || row.title || '');
    if (row.is_gift) { review.missing.push({ name, reason: 'gift' }); continue; }
    const item = menu.items.find((i) => i.id === Number(row.id));
    if (!item || !isOrderable(item)) { review.missing.push({ name, reason: 'gone' }); continue; }
    const line = restoreLine(row, item, menu);
    if (!line) { review.missing.push({ name: item.name, reason: 'options' }); continue; }
    review.lines.push(line);
    const was = Math.round(orderLineTotal(row) / orderLineQuantity(row));
    const now = Math.round(menu.priceOf(line));
    if (was > 0 && was !== now) review.changed.push({ name: item.name, was, now });
  }
  return review;
}
