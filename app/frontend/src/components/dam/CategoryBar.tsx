/** Categories under the search: stay at the top while the menu scrolls, the current one is always in view. */
import { useEffect, useRef } from 'react';
import { LayoutGrid } from 'lucide-react';
import { useStoreTranslations } from '@/i18n/storeTranslations';

export interface Category { id: string; label: string; count: number }

export default function CategoryBar({ items, active, onPick, onAll }: { items: Category[]; active: string; onPick: (id: string) => void; onAll: () => void }) {
  const st = useStoreTranslations();
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = track.current;
    const chip = box?.querySelector<HTMLElement>('[aria-current]');
    // Only the bar itself moves: scrollIntoView would also pull the page.
    if (box && chip) box.scrollTo({ left: chip.offsetLeft - (box.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' });
  }, [active]);
  return (
    <nav className="dm-cats" id="dam-market-categories" aria-label={st('Категории меню')}>
      <div ref={track} className="dm-cats-track">
        {items.map((c) => <button key={c.id} type="button" aria-current={c.id === active ? 'true' : undefined} onClick={() => onPick(c.id)}><span>{c.label}</span></button>)}
      </div>
      <button type="button" className="dm-cats-all" onClick={onAll} aria-label={st('Все категории')}><LayoutGrid aria-hidden="true" /></button>
    </nav>
  );
}
