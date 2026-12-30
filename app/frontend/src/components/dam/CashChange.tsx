import { useStoreTranslations } from '@/i18n/storeTranslations';
import { menuMoney } from '@/lib/damMenu';

/** The next round sums a customer may hand over. */
const roundSums = (total: number) => [...new Set([1000, 2000, 5000, 10000, 20000].map((note) => Math.ceil(total / note) * note))].filter((n) => n > total).sort((a, b) => a - b).slice(0, 3);

export default function CashChange({ total, value, onChange }: { total: number; value: string; onChange: (v: string) => void }) {
  const st = useStoreTranslations();
  const given = Number(value);
  const short = value !== '' && (!Number.isFinite(given) || given < total);
  return (
    <div className="dm-change" data-testid="dam-cash-change">
      <label className="dm-field"><span>{st('С какой суммы подготовить сдачу?')}</span><input type="number" inputMode="numeric" min={total} max={100000000} value={value} placeholder={st('Без сдачи')} aria-invalid={short} onChange={(e) => onChange(e.target.value)} /></label>
      <div>{roundSums(total).map((n) => <button key={n} type="button" aria-pressed={given === n} onClick={() => onChange(String(n))}>{menuMoney(n)}</button>)}</div>
      {value !== '' && <p className={short ? 'dm-note is-red' : 'dm-note'} role={short ? 'alert' : 'status'}>{short ? st('Сумма должна быть не меньше стоимости заказа') : st('Сдача: {0}', [menuMoney(given - total)])}</p>}
    </div>
  );
}
