/** When to cook: at once or a free half-hour of the coming days. */
import { useMemo, useState } from 'react';
import { Check, Zap } from 'lucide-react';
import Sheet from './Sheet';
import { useLanguage } from '@/contexts/LanguageContext';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import { dayName, preorderDays, slotText } from '@/lib/damTime';
import type { CheckoutConfiguration } from '@/components/damalem/PreorderFields';

interface Props {
  config: CheckoutConfiguration | null; error: string;
  /** '' means «как можно скорее». */
  value: string; canAsap: boolean; asapText: string;
  notice?: string;
  onPick: (value: string) => void; onClose: () => void;
}

export default function TimeSheet({ config, error, value, canAsap, asapText, notice, onPick, onClose }: Props) {
  const st = useStoreTranslations();
  const kz = useLanguage().lang === 'kz';
  const days = useMemo(() => preorderDays(config), [config]);
  const known = days.some((d) => d.slots.some((s) => s.value === value)) ? value : '';
  const [asap, setAsap] = useState(canAsap && !known);
  const [picked, setPicked] = useState(known);
  const [date, setDate] = useState(known.slice(0, 10));
  const day = days.find((d) => d.date === date) ?? days[0];
  const ready = asap || !!picked;

  return (
    <Sheet title={st('К какому времени приготовить')} note={notice} onClose={onClose} testId="dam-time-sheet"
      footer={<>
        <p className="dm-picked" aria-live="polite">{asap ? st('Как можно скорее') : picked ? slotText(picked, kz) : st('Выберите время')}</p>
        <button type="button" className="dm-cta" disabled={!ready} onClick={() => { onPick(asap ? '' : picked); onClose(); }} data-testid="dam-time-save">{st('Подтвердить время')}</button>
      </>}>
      {canAsap && (
        <button type="button" className="dm-asap" aria-pressed={asap} onClick={() => { setAsap(true); setPicked(''); }}><Zap aria-hidden="true" /><span><b>{st('Как можно скорее')}</b><small>{asapText}</small></span>{asap && <Check aria-hidden="true" />}</button>
      )}
      {!config && <p className="dm-note" role="status">{error || st('Загружаем свободное время…')}</p>}
      {config && !days.length && <p className="dm-note">{st('Сейчас заказ ко времени недоступен')}</p>}
      {day && (
        <>
          <div className="dm-days" role="group" aria-label={st('День')}>
            {days.map((d) => <button key={d.date} type="button" aria-pressed={d.date === day.date} onClick={() => setDate(d.date)}>{dayName(d.date, kz)}</button>)}
          </div>
          <div className="dm-slots" role="group" aria-label={st('Время')}>
            {day.slots.map((s) => {
              const on = !asap && s.value !== null && s.value === picked;
              return <button key={s.label} type="button" disabled={s.value === null} aria-pressed={on} onClick={() => { setPicked(s.value ?? ''); setAsap(false); }}>{on && <Check aria-hidden="true" />}{s.label}</button>;
            })}
          </div>
          <p className="dm-note">{st('Время Караганды. К этому часу заказ будет готов')}</p>
        </>
      )}
    </Sheet>
  );
}
