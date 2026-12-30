/** Offers notifications at the moment a person sees why they need them. Every phone gets the step that works on it:
 *  the button, the way out of an in-app window (they have no notifications), installation on an iPhone or the settings. */
import { useEffect, useState } from 'react';
import { Bell, Check, ExternalLink } from 'lucide-react';
import { InstallHelp } from '@/components/InstallAppBanner';
import { useSay } from '@/hooks/useSay';
import { humanizeApiError } from '@/lib/apiErrors';
import { enablePushNotifications, getPushPermissionState, type PushPermissionState } from '@/lib/pushNotifications';
import { chromeIntentUrl, needsChromeForInstall, pwaEvent } from '@/lib/pwa';
import '@/styles/push-moment.css';

const CHANGED = 's24:push-changed';

export function usePushState() {
  const [state, setState] = useState<PushPermissionState | null>(null);
  useEffect(() => {
    let live = true;
    const refresh = () => { getPushPermissionState().catch((): PushPermissionState => 'unsupported').then((s) => { if (live) setState(s); }); };
    refresh();
    window.addEventListener('focus', refresh); // back from the phone settings
    window.addEventListener(CHANGED, refresh);
    return () => { live = false; window.removeEventListener('focus', refresh); window.removeEventListener(CHANGED, refresh); };
  }, []);
  return [state, setState] as const;
}

/** Nothing to offer: already on, or a browser that can neither show notifications nor hand the page to Chrome. */
export const canOffer = (state: PushPermissionState | null) => !!state && state !== 'enabled' && (state !== 'unsupported' || needsChromeForInstall());

export default function PushMoment({ title, text, done, before }: {
  title: string; text: string; /** Shown once notifications are on. */ done: string; /** Runs before the phone is asked. */ before?: () => Promise<void>;
}) {
  const say = useSay();
  const [state, setState] = usePushState();
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [help, setHelp] = useState(false);
  if (asked && state === 'enabled') return <div className="pm is-done" role="status" data-testid="push-moment-done"><Check aria-hidden="true" /><p>{done}</p></div>;
  if (!canOffer(state)) return null;

  const run = async (step: () => Promise<void> | void) => {
    setBusy(true); setError('');
    try { await before?.(); await step(); } catch (e) { setError(humanizeApiError(e)); } finally { setBusy(false); }
  };
  const steps: Record<string, { note?: string; label: string; go: () => Promise<void> | void }> = {
    disabled: { label: say('Включить уведомления', 'Хабарландыруды қосу'), go: async () => { const next = await enablePushNotifications(); setAsked(true); setState(next); window.dispatchEvent(new Event(CHANGED)); } },
    'needs-install': { note: say('На iPhone уведомления приходят только в установленное приложение. Это два шага.', 'iPhone-да хабарландыру тек орнатылған қолданбаға келеді. Екі-ақ қадам.'),
      label: say('Показать, как', 'Қалай екенін көрсету'), go: () => { pwaEvent('pwa_install_help_shown'); setHelp(true); } },
    unsupported: { note: say('В этом окне уведомления не работают. Откройте сайт в Chrome и войдите тем же номером.', 'Бұл терезеде хабарландыру жұмыс істемейді. Сайтты Chrome-да ашып, сол нөмірмен кіріңіз.'),
      label: say('Открыть в Chrome', 'Chrome-да ашу'), go: () => { pwaEvent('pwa_open_in_chrome'); window.location.href = chromeIntentUrl(); } },
  };
  const step = steps[state!];
  return (
    <div className="pm" data-testid="push-moment" data-state={state}>
      <Bell aria-hidden="true" />
      <div>
        <b>{title}</b>
        <p>{state === 'denied'
          ? say('Телефон запретил уведомления для сайта. Настройки → Приложения → «Сортировка 24» или Chrome → Уведомления → Разрешить.', 'Телефон сайт хабарландыруына тыйым салған. Баптаулар → Қолданбалар → «Сортировка 24» не Chrome → Хабарландырулар → Рұқсат беру.')
          : step.note || text}</p>
        {error && <p role="alert" className="pm-error">{error}</p>}
        {step && <button type="button" disabled={busy} onClick={() => void run(step.go)}>{busy ? say('Включаем…', 'Қосылуда…') : step.label}{state === 'unsupported' && <ExternalLink aria-hidden="true" />}</button>}
      </div>
      <InstallHelp open={help} onOpenChange={setHelp} />
    </div>
  );
}
