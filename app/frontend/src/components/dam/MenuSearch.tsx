import { Search, X } from 'lucide-react';
import { useStoreTranslations } from '@/i18n/storeTranslations';

export default function MenuSearch({ value, onChange }: { value: string; onChange: (query: string) => void }) {
  const st = useStoreTranslations();
  return (
    <form role="search" className="dm-search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
      <Search aria-hidden="true" />
      <input type="search" enterKeyHint="search" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} placeholder={st('Найти блюдо')} aria-label={st('Найти блюдо')} />
      {value && <button type="button" onClick={() => onChange('')} aria-label={st('Очистить поиск')}><X aria-hidden="true" /></button>}
    </form>
  );
}
