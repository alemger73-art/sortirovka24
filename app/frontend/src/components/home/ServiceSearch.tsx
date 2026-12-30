/** «Найти сервис»: the search field of the catalogue; the list under it is filtered by the page itself. */
import { Search, X } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

export default function ServiceSearch({ value, onChange }: { value: string; onChange: (query: string) => void }) {
  const kz = useLanguage().lang === 'kz';
  const label = kz ? 'Қызметті табу' : 'Найти сервис';
  return (
    <form role="search" className="hm-search" onSubmit={(e) => e.preventDefault()}>
      <div className="hm-field">
        <Search aria-hidden="true" />
        <input type="search" enterKeyHint="search" autoComplete="off" value={value} placeholder={label} aria-label={label}
          onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onChange(''); }} />
        {value && <button type="button" className="hm-clear" onClick={() => onChange('')} aria-label={kz ? 'Тазалау' : 'Очистить'}><X aria-hidden="true" /></button>}
      </div>
    </form>
  );
}
