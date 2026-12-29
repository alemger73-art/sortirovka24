/** Push on this phone: on, one button to switch it on, or what to do when the phone forbids it. Nothing is asked without a tap. */
import { useEffect, useState } from 'react';
import { Bell, BellOff, Check } from 'lucide-react';
import InstallAppBanner from '@/components/InstallAppBanner';
import { useSay } from '@/hooks/useSay';
import { humanizeApiError } from '@/lib/apiErrors';
import { disablePushNotifications, enablePushNotifications, getPushPermissionState, type PushPermissionState } from '@/lib/pushNotifications';

export default function PushCard({ canDisable = false }: { /** «Отключить» lives in the settings, not above the list. */ canDisable?: boolean }) {
  const say = useSay();
  const [state, setState] = useState<PushPermissionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    const refresh = () => { getPushPermissionState().catch((): PushPermissionState => 'unsupported').then((s) => { if (live) setState(s); }); };
    refresh();
    window.addEventListener('focus', refresh); // back from the phone settings
    return () => { live = false; window.removeEventListener('focus', refresh); };
  }, []);
  const change = async (on: boolean) => {
    setBusy(true); setError('');
    try { setState(on ? await enablePushNotifications() : await disablePushNotifications()); }
    catch (e) { setError(humanizeApiError(e)); }
    finally { setBusy(false); }
  };
  if (!state) return <div className="ac-push" aria-hidden="true" />;

  const on = state === 'enabled';
  const hint: Partial<Record<PushPermissionState, string>> = {
    denied: say('Телефон запретил их для сайта. Откройте Настройки → Приложения → «Сортировка 24» (или Chrome) → Уведомления → Разрешить и вернитесь сюда.',
      'Телефон сайтқа тыйым салған. Баптаулар → Қолданбалар → «Сортировка 24» (немесе Chrome) → Хабарландырулар → Рұқсат беру, содан кейін осында оралыңыз.'),
    'needs-install': say('На iPhone они приходят только в установленное приложение. Установите его и включите здесь.', 'iPhone-да олар тек орнатылған қолданбаға келеді. Оны орнатып, осы жерде қосыңыз.'),
    unsupported: say('Этот браузер их не умеет. Откройте сайт в Chrome на Android или в Safari на iPhone.', 'Бұл браузер қолдамайды. Сайтты Android-та Chrome, iPhone-да Safari арқылы ашыңыз.'),
  };
  return (
    <div className={`ac-push${hint[state] ? ' is-tall' : ''}`} data-push-status={state}>
      <span>{on ? <Bell aria-hidden="true" /> : <BellOff aria-hidden="true" />}{on && <i><Check aria-hidden="true" /></i>}</span>
      <div>
        {on ? say('На этом устройстве включены', 'Осы құрылғыда қосулы') : say('Уведомления отключены', 'Хабарландырулар өшірулі')}
        {hint[state] && <small>{hint[state]}</small>}
        {error && <small role="alert" className="dm-note is-red">{error}</small>}
      </div>
      {state === 'disabled' && <button type="button" disabled={busy} onClick={() => void change(true)}>{busy ? say('Включаем…', 'Қосылуда…') : say('Включить', 'Қосу')}</button>}
      {on && canDisable && <button type="button" className="dm-soft" disabled={busy} onClick={() => void change(false)}>{say('Отключить', 'Өшіру')}</button>}
      {state === 'needs-install' && <InstallAppBanner manual />}
    </div>
  );
}
