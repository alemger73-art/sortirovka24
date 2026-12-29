import Sheet from './Sheet';
import type { Category } from './CategoryBar';
import { useStoreTranslations } from '@/i18n/storeTranslations';

export default function CategoriesSheet({ items, active, onPick, onClose }: { items: Category[]; active: string; onPick: (id: string) => void; onClose: () => void }) {
  const st = useStoreTranslations();
  return (
    <Sheet title={st('Все категории')} onClose={onClose}>
      <div className="dm-allcats">{items.map((c) => <button key={c.id} type="button" aria-current={c.id === active ? 'true' : undefined} onClick={() => onPick(c.id)}><b>{c.label}</b><small>{c.count}</small></button>)}</div>
    </Sheet>
  );
}
