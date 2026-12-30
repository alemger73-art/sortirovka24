/** Name, one honest line about the kitchen and the «i» with everything else about the place. */
import { Link } from 'react-router-dom';
import { ArrowLeft, Info, Moon } from 'lucide-react';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import { DAM_ALEM_BRAND } from '@/lib/damAlem';

export interface Kitchen { open: boolean; opensAt: string; closesAt: string; preorder: boolean }

export default function StoreHeader({ kitchen, onInfo }: { kitchen: Kitchen; onInfo: () => void }) {
  const st = useStoreTranslations();
  const [tone, text] = kitchen.open ? ['open', st('Открыто до {0}', [kitchen.closesAt])]
    : kitchen.preorder ? ['wait', st('Закрыто · Предзаказ с {0}', [kitchen.opensAt])]
      : ['off', st('Временно не принимаем заказы')];
  return (
    <header className="dm-top">
      <Link to="/" className="dm-icon" aria-label={st('На главную Сортировка24')}><ArrowLeft aria-hidden="true" /></Link>
      <div>
        <h1>{DAM_ALEM_BRAND}</h1>
        <p className={`dm-status is-${tone}`} data-testid="dam-status">{tone === 'wait' ? <Moon aria-hidden="true" /> : <i aria-hidden="true" />}{text}</p>
      </div>
      <button type="button" className="dm-icon" onClick={onInfo} aria-label={st('О заведении: часы, доставка, контакты')}><Info aria-hidden="true" /></button>
    </header>
  );
}
