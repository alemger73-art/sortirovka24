import { Minus, Plus } from 'lucide-react';
import { useStoreTranslations } from '@/i18n/storeTranslations';

interface Props { value: number; name: string; onChange: (delta: 1 | -1) => void; min?: number; max?: number; size?: 'small' | 'large' }

/** [−] 1 [+]; `min` keeps the last portion on the dish screen, in the cart zero removes the line. */
export default function Stepper({ value, name, onChange, min = 0, max = 99, size = 'small' }: Props) {
  const st = useStoreTranslations();
  return (
    <span className={`dm-stepper is-${size}`}>
      <button type="button" disabled={value <= min} onClick={() => onChange(-1)} aria-label={st('Убрать одну порцию: {0}', [name])} data-testid="dam-cart-qty-minus"><Minus aria-hidden="true" /></button>
      <b key={value} aria-live="polite" data-testid="dam-cart-qty-value">{value}</b>
      <button type="button" disabled={value >= max} onClick={() => onChange(1)} aria-label={st('Добавить ещё порцию: {0}', [name])} data-testid="dam-cart-qty-plus"><Plus aria-hidden="true" /></button>
    </span>
  );
}
