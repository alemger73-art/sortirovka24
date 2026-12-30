import type { MenuProduct, MenuSelection } from '@/lib/damMenu';

export interface FoodCategory {
  id: number; name: string; icon: string; sort_order: number; is_active: boolean;
  slug?: string; image?: string; restaurant_id?: number | null; category_type?: string | null;
}

export interface FoodItem extends Omit<MenuProduct, 'category_id'> {
  category_id: number; description: string; image_url: string; is_active: boolean; is_recommended: boolean;
  weight: string; sort_order: number; category_slug?: string; restaurant_id?: number | null; created_at?: string;
}

export interface CartItemSelection { [groupId: number]: number[] }
export interface CartItem { item: FoodItem; quantity: number; selections: CartItemSelection; choices?: MenuSelection['choices'] }

export type DamTab = 'menu' | 'cart' | 'checkout' | 'favorites' | 'profile';
export type ReceiveMethod = 'delivery' | 'pickup';
export type PaymentMethod = 'cash' | 'kaspi_transfer';

/** A dish that cannot be ordered now is still shown, but never gets into the cart. */
export const isOrderable = (i: Pick<FoodItem, 'is_active' | 'available' | 'sellable'>) => i.is_active !== false && i.available !== false && i.sellable !== false;
