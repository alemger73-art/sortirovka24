/** What may come to the phone. Each switch is kept on the server and is checked there before every push. */
import { useEffect, useState } from 'react';
import { useModules } from '@/hooks/useModules';
import { useMyShops } from '@/hooks/useMyShops';
import { useSay } from '@/hooks/useSay';
import { useTaxiEnabled } from '@/hooks/useTaxiEnabled';
import { loadNotificationPrefs, saveNotificationPrefs, type CabinetNotificationPrefs } from '@/lib/cabinetPreferences';

type Key = keyof CabinetNotificationPrefs;

export default function NotificationSwitches() {
  const say = useSay();
  const { isEnabled } = useModules();
  const taxi = useTaxiEnabled() === true;
  const shops = useMyShops();
  const [prefs, setPrefs] = useState<CabinetNotificationPrefs | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void loadNotificationPrefs().then(setPrefs); }, []);
  if (!prefs) return null;

  const set = async (keys: Key[], on: boolean) => {
    const next = { ...prefs, ...Object.fromEntries(keys.map((k) => [k, on])) };
    setPrefs(next); setFailed(false);
    try { await saveNotificationPrefs(next); } catch { setPrefs(prefs); setFailed(true); } // not saved — the switch goes back
  };
  const rows: { keys: Key[]; title: string; note?: string; shown?: boolean }[] = [
    { keys: ['orders', 'delivery'], title: say('Уведомления о заказах', 'Тапсырыстар туралы'), note: say('Принят, готовится, в пути, доставлен', 'Қабылданды, дайындалуда, жолда, жеткізілді') },
    { keys: ['bonuses'], title: say('Бонусы', 'Бонустар') },
    { keys: ['news'], title: say('Новости района', 'Аудан жаңалықтары') },
    { keys: ['marketing'], title: say('Акции и предложения', 'Акциялар мен ұсыныстар'), note: say('Только с вашего согласия', 'Тек сіздің келісіміңізбен') },
    { keys: ['announcements'], title: say('Сообщения по объявлениям', 'Хабарландырулар бойынша'), shown: isEnabled('announcements') },
    { keys: ['shop'], title: say('Рабочие уведомления магазина', 'Дүкеннің жұмыс хабарлары'), note: say('Новые заказы клиентов', 'Клиенттердің жаңа тапсырыстары'), shown: shops.length > 0 },
    { keys: ['master'], title: say('Заявки мастеру', 'Шеберге өтінімдер'), shown: isEnabled('masters') },
    { keys: ['taxi'], title: say('Такси', 'Такси'), shown: taxi },
  ];
  return (
    <div className="ac-switches">
      {failed && <p className="dm-alert" role="alert">{say('Настройка не сохранилась. Попробуйте ещё раз', 'Баптау сақталмады. Қайталап көріңіз')}</p>}
      {rows.filter((r) => r.shown !== false).map(({ keys, title, note }) => (
        <label key={keys[0]}><span>{title}{note && <small>{note}</small>}</span>
          <input type="checkbox" role="switch" checked={prefs[keys[0]]} onChange={(e) => void set(keys, e.target.checked)} data-testid={`notify-${keys[0]}`} /></label>
      ))}
    </div>
  );
}
