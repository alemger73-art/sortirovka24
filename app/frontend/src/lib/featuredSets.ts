/**
 * A seasonal block of sets (e.g. «Новогодние сеты») shown first on the home page and the DAM ALEM menu.
 * Switched on by the food setting `featured_sets`:
 *   {"category": "Новогодние сеты", "title": "Новогодние сеты", "note": "Оплатите бонусами до 20% заказа"}
 * The dishes are the active ones in that menu category; removing the setting hides the block.
 */
/** `image` — a photo without words for the banner of the block; without it the first set's own photo is used. */
export type FeaturedSets = { category: string; title: string; note: string; image?: string };
export type SetCard = { id: number; name: string; price: number; image: string };

export function parseFeaturedSets(raw: string | null | undefined): FeaturedSets | null {
  try {
    const v = JSON.parse(raw || '');
    const category = typeof v?.category === 'string' ? v.category.trim() : '';
    if (!category) return null;
    return { category, title: String(v.title || category).trim(), note: String(v.note || '').trim(), ...(typeof v.image === 'string' && v.image.trim() ? { image: v.image.trim() } : {}) };
  } catch {
    return null;
  }
}

/** The set dishes of the configured category, in menu order. */
export function pickSets<T extends { id: number; category_id?: number | null; sort_order?: number | null }>(
  config: FeaturedSets | null, categories: { id: number; name: string }[], items: T[],
): T[] {
  if (!config) return [];
  const ids = new Set(categories.filter((c) => c.name.trim().toLowerCase() === config.category.toLowerCase()).map((c) => c.id));
  return items.filter((i) => i.category_id != null && ids.has(i.category_id))
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id - b.id);
}
