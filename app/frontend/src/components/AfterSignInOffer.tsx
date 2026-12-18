import { useEffect, useState } from 'react';
import { Bell, Download, Gift } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { InstallHelp, startInstall } from '@/components/InstallAppBanner';
import { useLanguage } from '@/contexts/LanguageContext';
import { track } from '@/lib/analytics';
import { isNativeApp } from '@/lib/native';
import { isPwaStandalone } from '@/lib/pwa';
import { enablePushNotifications, getPushPermissionState, type PushPermissionState } from '@/lib/pushNotifications';

/**
 * Right after a sign-in, once: «the bonuses are on your account — put the app on the phone and turn on notifications».
 * People who installed the app come back six times as often as a casual visitor, yet the corner banner never shows
 * on /cabinet, where every sign-in lands. Shown on any page, a second after it opens; nothing when already installed
 * and notified.
 */
const KEY = 's24_after_signin_offer';

export function markSignedIn(): void {
  try { sessionStorage.setItem(KEY, '1'); } catch { /* storage optional */ }
}

function takeMark(): boolean {
  try {
    const due = sessionStorage.getItem(KEY) === '1';
    sessionStorage.removeItem(KEY);
    return due;
  } catch { return false; }
}

export default function AfterSignInOffer() {
  const { lang } = useLanguage();
  const tx = (ru: string, kz: string) => (lang === 'kz' ? kz : ru);
  const [due] = useState(takeMark);
  const [open, setOpen] = useState(false);
  const [push, setPush] = useState<PushPermissionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const installed = isNativeApp() || isPwaStandalone();

  useEffect(() => {
    if (!due) return;
    let alive = true;
    getPushPermissionState().catch(() => 'unsupported' as PushPermissionState).then((state) => {
      if (!alive) return;
      setPush(state);
      if (!installed || state === 'disabled') {
        window.setTimeout(() => { if (alive) { setOpen(true); track('after_signin_offer_shown', { installed }); } }, 1000);
      }
    });
    return () => { alive = false; };
  }, [due, installed]);

  async function enable() {
    track('after_signin_push_clicked');
    try { setPush(await enablePushNotifications()); } catch { setPush('unsupported'); }
  }

  const askPush = push === 'disabled';
  return <>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="rounded-3xl bg-white text-slate-900 dark:bg-slate-950 dark:text-white">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-400 text-blue-950"><Gift className="h-8 w-8" /></span>
          <DialogTitle className="text-xl">{tx('Вы вошли — бонусы на вашем счёте!', 'Кірдіңіз — бонустар шотыңызда!')}</DialogTitle>
          <DialogDescription className="text-base">
            {installed
              ? tx('Включите уведомления — сообщим о заказах, бонусах и конкурсе.', 'Хабарландыруларды қосыңыз — тапсырыс, бонус және байқау туралы хабарлаймыз.')
              : tx('Установите «Сортировка 24» на телефон: бонусы, заказ еды и объявления — в одно касание с главного экрана.',
                '«Сортировка 24»-ті телефонға орнатыңыз: бонустар, тағам тапсырысы және хабарландырулар — басты экраннан бір түртумен.')}
          </DialogDescription>
          {!installed && <button disabled={busy} onClick={() => { track('after_signin_install_clicked'); void startInstall({ busy, setBusy, setHelp }); }}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-lg font-semibold text-white disabled:opacity-60">
            <Download size={20} />{busy ? tx('Открываем…', 'Ашылуда…') : tx('Установить приложение', 'Қолданбаны орнату')}
          </button>}
          {askPush && <button onClick={() => void enable()}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-blue-600 px-4 py-3 font-semibold text-blue-700 dark:text-blue-300">
            <Bell size={20} />{tx('Включить уведомления', 'Хабарландыруларды қосу')}
          </button>}
          {push === 'enabled' && <p className="text-sm text-green-700 dark:text-green-400">{tx('Уведомления включены ✓', 'Хабарландырулар қосылды ✓')}</p>}
          <button onClick={() => setOpen(false)} className="py-1 text-sm text-slate-500 underline">{tx('Позже', 'Кейінірек')}</button>
        </div>
      </DialogContent>
    </Dialog>
    <InstallHelp open={help} onOpenChange={setHelp} />
  </>;
}
