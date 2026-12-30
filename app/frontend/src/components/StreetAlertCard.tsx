/** «Отключат свет или воду на вашей улице»: one field and one button; then the step that lets this phone receive it. */
import { FormEvent, useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import PushMoment from '@/components/PushMoment';
import { useSay } from '@/hooks/useSay';
import { getAccountToken } from '@/lib/accountApi';
import { openAuthPrompt } from '@/lib/localAuth';
import { streetAlerts } from '@/lib/streetAlerts';
import '@/styles/push-moment.css';

export default function StreetAlertCard() {
  const say = useSay();
  const signedIn = !!getAccountToken();
  const [street, setStreet] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [streets, setStreets] = useState<string[]>([]);
  const [ready, setReady] = useState(!signedIn);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!signedIn) return;
    streetAlerts.mine().then((r) => { setStreet(r.street ?? null); setValue(r.suggested ?? ''); setReady(true); }).catch(() => {}); // no answer — no card
    streetAlerts.streets().then(setStreets).catch(() => {});
  }, [signedIn]);
  if (!ready) return null;

  const run = async (step: () => Promise<{ street: string | null }>) => {
    setBusy(true); setError('');
    try { setStreet((await step()).street); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!signedIn) { openAuthPrompt(); return; }
    if (value.trim().length < 2) { setError(say('Напишите улицу', 'Көшені жазыңыз')); return; }
    void run(() => streetAlerts.choose(value.trim()));
  };
  return (
    <form className="pm-street" onSubmit={submit} data-testid="street-alert" noValidate>
      <h2><Zap aria-hidden="true" />{street ? say(`Следим за улицей ${street}`, `${street} көшесін бақылап отырмыз`) : say('Предупредить, если отключат у вас?', 'Сізде өшірілсе, ескертейік пе?')}</h2>
      <p>{street
        ? say('Напишем, когда в новостях появится отключение света или воды на вашей улице.', 'Көшеңізде жарық не су өшірілетіні жаңалыққа шыққанда хабарлаймыз.')
        : say('Назовите улицу. Напишем, когда в новостях появится отключение света или воды на ней.', 'Көшеңізді айтыңыз. Онда жарық не су өшірілетіні жаңалыққа шыққанда хабарлаймыз.')}</p>
      {!street && signedIn && <label>{say('Ваша улица', 'Сіздің көшеңіз')}
        <input value={value} list="s24-streets" maxLength={80} autoComplete="off" placeholder="Лермонтова" onChange={(e) => { setValue(e.target.value); setError(''); }} />
        <datalist id="s24-streets">{streets.map((s) => <option key={s} value={s} />)}</datalist></label>}
      {error && <p className="pm-error" role="alert">{error}</p>}
      {!street && <button type="submit" className="dm-cta" disabled={busy}>{signedIn ? say('Предупреждать меня', 'Маған ескерту') : say('Войти и выбрать улицу', 'Кіріп, көшені таңдау')}</button>}
      {street && <PushMoment title={say('Чтобы сообщение пришло на телефон', 'Хабар телефонға келуі үшін')} text={say('Разрешите уведомления для сайта.', 'Сайтқа хабарландыруға рұқсат беріңіз.')}
        done={say('Готово! Предупредим на этот телефон.', 'Дайын! Осы телефонға ескертеміз.')} />}
      {street && <div className="pm-street-links">
        <button type="button" disabled={busy} onClick={() => { setValue(street); setStreet(null); }}>{say('Другая улица', 'Басқа көше')}</button>
        <button type="button" disabled={busy} onClick={() => void run(streetAlerts.leave)}>{say('Не предупреждать', 'Ескертпеу')}</button></div>}
    </form>
  );
}
