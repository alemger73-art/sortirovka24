/**
 * One dish sold in several portions («Манты жареные», 5 or 10 pieces) is shown as one card.
 * The owner links the portions in the food setting `portion_groups`: «Жареные манты: 74, 75; Coca-Cola: 233, 210».
 * Products keep their own ids, prices and stock; dishes are never joined by a similar name.
 */
import { isOrderable, type FoodItem } from '@/lib/damTypes';

export interface PortionGroup { name: string; ids: number[] }
/** What one card shows: a single product or all portions of a dish, cheapest first. */
export interface Dish { key: string; name: string; portions: FoodItem[] }

export function parsePortionGroups(raw: string | undefined): PortionGroup[] {
  return (raw || '').split(/[;\n]/).flatMap((line) => {
    const colon = line.lastIndexOf(':');
    const name = line.slice(0, colon).trim();
    const ids = line.slice(colon + 1).split(',').map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
    return colon > 0 && name && ids.length > 1 ? [{ name, ids: [...new Set(ids)] }] : [];
  });
}

/** Cards in menu order; a group takes the place of its first portion. */
export function toDishes(items: FoodItem[], groups: PortionGroup[], nameOf: (i: FoodItem) => string): Dish[] {
  const used = new Set<PortionGroup>();
  return items.flatMap((item) => {
    const group = groups.find((g) => g.ids.includes(item.id));
    const portions = group ? items.filter((i) => group.ids.includes(i.id)).sort((a, b) => a.price - b.price) : [item];
    if (!group || portions.length < 2) return [{ key: String(item.id), name: nameOf(item), portions: [item] }];
    if (used.has(group)) return [];
    used.add(group);
    return [{ key: `g${group.ids[0]}`, name: group.name, portions }];
  });
}

export const dishAvailable = (d: Dish) => d.portions.some(isOrderable);
