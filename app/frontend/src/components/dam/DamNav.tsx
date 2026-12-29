import { Heart, ShoppingCart, UserRound, Utensils, type LucideIcon } from 'lucide-react';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import type { DamTab } from '@/lib/damTypes';

const TABS: { id: DamTab; label: string; icon: LucideIcon }[] = [
  { id: 'menu', label: 'Меню', icon: Utensils }, { id: 'cart', label: 'Корзина', icon: ShoppingCart },
  { id: 'favorites', label: 'Избранное', icon: Heart }, { id: 'profile', label: 'Профиль', icon: UserRound },
];

export default function DamNav({ active, cartCount, onPick }: { active: DamTab; cartCount: number; onPick: (tab: DamTab) => void }) {
  const st = useStoreTranslations();
  return (
    <nav className="dm-nav" data-bottom-nav aria-label={st('Разделы {0}', ['DAM ALEM 2.0'])}>
      {TABS.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" aria-current={id === active ? 'page' : undefined} onClick={() => onPick(id)} data-testid={id === 'cart' ? 'dam-cart-open' : undefined}>
          <span><Icon aria-hidden="true" />{id === 'cart' && cartCount > 0 && <i key={cartCount}>{cartCount}</i>}</span>{st(label)}
        </button>
      ))}
    </nav>
  );
}
