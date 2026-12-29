import { useStoreTranslations } from '@/i18n/storeTranslations';
import { unitForm } from '@/lib/countdown';

const NOUN = 'бонус|бонуса|бонусов';
export const bonusWord = (n: number) => unitForm(NOUN, Math.floor(Math.abs(n)));

/** Spend bonuses on this order: the amount follows the cart, the server checks it again. */
export default function BonusSwitch({ points, percent, balance, on, onToggle }: { points: number; percent: number; balance: number; on: boolean; onToggle: (on: boolean) => void }) {
  const st = useStoreTranslations();
  const amount = Math.floor(points);
  return (
    <button type="button" role="switch" aria-checked={on} className="dm-spend" onClick={() => onToggle(!on)} data-testid="dam-bonus-toggle">
      <span className="dm-coin" aria-hidden="true" />
      <span><b>{st('Списать {0} {1}', [amount.toLocaleString('ru-RU'), bonusWord(amount)])}</b><small>{st('До {0}% блюд · на счету {1}', [percent, Math.floor(balance).toLocaleString('ru-RU')])}</small></span>
      <i aria-hidden="true" />
    </button>
  );
}
