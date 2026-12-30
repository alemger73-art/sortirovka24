/** «Уведомления»: own messages and, for a shop owner, the work of the shop — each with its own number of unread. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CarFront, ChevronRight, CircleCheck, Coins, Megaphone, MessageCircle, Newspaper, Package, Settings, TriangleAlert, Truck, Wallet, Wrench, type LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import Notice from './Notice';
import StreetAlertCard from '@/components/StreetAlertCard';
import NotificationSwitches from './NotificationSwitches';
import PageHead from './PageHead';
import PushCard from './PushCard';
import Skeleton from './Skeleton';
import Segmented from '@/components/dam/Segmented';
import Sheet from '@/components/dam/Sheet';
import { useModules } from '@/hooks/useModules';
import { useMyShops } from '@/hooks/useMyShops';
import { useOverlay } from '@/hooks/useOverlay';
import { useSay } from '@/hooks/useSay';
import { useScrollMemory } from '@/hooks/useScrollMemory';
import { notificationVisible } from '@/lib/cabinetModuleVisibility';
import { useTaxiEnabled } from '@/hooks/useTaxiEnabled';
import { accountApi, getAccountToken, type NotificationScope, type UserNotificationItem } from '@/lib/accountApi';
import { unitForm } from '@/lib/countdown';
import { clock, dayTitle } from '@/lib/dates';
import { badge, setUnread } from '@/lib/unread';

const PAGE = 20;
const REFRESH_MS = 30_000;

const BY_CATEGORY: Record<string, LucideIcon> = { food: Package, store: Package, logistics: Truck, taxi: CarFront, master: Wrench, announcements: Megaphone, news: Newspaper, salary: Wallet, message: MessageCircle };

function iconOf(n: UserNotificationItem): [LucideIcon, string?] {
  if (n.category === 'bonus') return [Coins, 'is-gold'];
  if (/отмен|отклон|истекает|возврат|бас тарт/i.test(n.title)) return [TriangleAlert, 'is-red'];
  if (/доставлен|выдан|опубликован|одобрен|готов/i.test(n.title)) return [CircleCheck, 'is-ok'];
  if (/в пути|курьер/i.test(n.title)) return [Truck];
  return [BY_CATEGORY[n.category] ?? Bell];
}

const safePath = (path?: string | null): path is string => Boolean(path && path.startsWith('/') && !path.startsWith('//') && !/[\\\s]/.test(path));

interface Feed { items: UserNotificationItem[]; more: boolean }
/** «Назад» from an order shows the list at once, where it was. The key carries the account, so nobody sees another person's list. */
const remembered = new Map<string, Feed>();
const memoryKey = (scope: NotificationScope, shop?: string) => `${getAccountToken()}|${scope}|${shop ?? ''}`;

export default function NotificationCenter() {
  const say = useSay();
  const kz = say('', 'kz') === 'kz';
  const navigate = useNavigate();
  const shops = useMyShops();
  const { isEnabled } = useModules();
  const taxi = useTaxiEnabled();
  /** A message about a section that is switched off stays readable, but leads nowhere. */
  const target = (n: UserNotificationItem) => (safePath(n.path) && notificationVisible(n, isEnabled, taxi) ? n.path : null);
  const [tab, setTab] = useState<NotificationScope>(() => (sessionStorage.getItem('s24_notify_tab') === 'shop' ? 'shop' : 'personal'));
  const [shopSlug, setShopSlug] = useState('');
  const [settings, openSettings, closeSettings] = useOverlay('sheet');
  const scope: NotificationScope = tab === 'shop' && shops.length > 0 ? 'shop' : 'personal';
  const shop = scope === 'shop' && shops.length > 1 ? shopSlug || shops[0].slug : undefined;
  const key = memoryKey(scope, shop);
  const [feed, setFeed] = useState<Feed | null>(() => remembered.get(key) ?? null);
  const [unread, setCounts] = useState<Record<NotificationScope, number>>({ personal: 0, shop: 0 });
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const asked = useRef(key);
  const reading = useRef(new Set<number>());
  useScrollMemory('notifications');

  const keep = useCallback((forKey: string, next: Feed) => { remembered.set(forKey, next); if (asked.current === forKey) setFeed(next); }, []);

  const load = useCallback(async (before?: number) => {
    try {
      const page = await accountApi.notifications({ scope, shop, limit: PAGE, before });
      setUnread(page.unread_count); setCounts(page.unread ?? { personal: page.unread_count ?? 0, shop: 0 }); setFailed(false);
      const old = remembered.get(key);
      if (before) keep(key, { items: [...(old?.items ?? []), ...page.items.filter((n) => !old?.items.some((o) => o.id === n.id))], more: page.has_more });
      else {
        // A refresh replaces the first page and keeps what was already opened below it.
        const last = page.items[page.items.length - 1]?.id ?? 0;
        const tail = page.has_more ? (old?.items ?? []).filter((n) => n.id < last) : [];
        keep(key, { items: [...page.items, ...tail], more: tail.length ? old?.more ?? page.has_more : page.has_more });
      }
    } catch { setFailed(true); }
  }, [key, keep, scope, shop]);

  useEffect(() => {
    asked.current = key;
    setFeed(remembered.get(key) ?? null);
    void load();
    const refresh = () => { if (!document.hidden) void load(); };
    const timer = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [key, load]);

  const choose = (next: NotificationScope) => { sessionStorage.setItem('s24_notify_tab', next); setTab(next); };
  const count = unread[scope];

  const open = (n: UserNotificationItem) => {
    if (!n.is_read && !reading.current.has(n.id)) {
      reading.current.add(n.id);
      // Reading the message changes nothing in the order: a shop order waits until it is accepted by hand.
      accountApi.markNotificationRead(n.id).then(() => {
        const now = remembered.get(key);
        if (now) keep(key, { ...now, items: now.items.map((i) => (i.id === n.id ? { ...i, is_read: true } : i)) });
        setCounts((c) => ({ ...c, [scope]: Math.max(0, c[scope] - 1) }));
        setUnread(unread.personal + unread.shop - 1);
      }).catch(() => undefined).finally(() => reading.current.delete(n.id));
    }
    const path = target(n);
    if (path) navigate(path);
  };

  const readAll = async () => {
    const newest = feed?.items[0]?.id;
    if (busy || !newest) return;
    setBusy(true);
    try {
      await accountApi.markAllNotificationsRead({ scope, shop, up_to: newest });
      const now = remembered.get(key);
      if (now) keep(key, { ...now, items: now.items.map((i) => (i.id <= newest ? { ...i, is_read: true } : i)) });
      await load();
    } catch { setFailed(true); }
    finally { setBusy(false); }
  };

  const days = useMemo(() => {
    const out: { title: string; items: UserNotificationItem[] }[] = [];
    for (const n of feed?.items ?? []) {
      const title = dayTitle(n.created_at, kz);
      if (out[out.length - 1]?.title === title) out[out.length - 1].items.push(n); else out.push({ title, items: [n] });
    }
    return out;
  }, [feed, kz]);

  return (
    <>
      <PageHead title={say('Уведомления', 'Хабарландырулар')}>
        <button type="button" className="ac-icon" onClick={() => openSettings('notify')} aria-label={say('Настройки уведомлений', 'Хабарландыру баптаулары')} data-testid="notify-settings"><Settings aria-hidden="true" /></button>
      </PageHead>
      <main className="ac-page">
        <PushCard />
        {shops.length > 0 && (
          <div className="ac-tabs">
            <Segmented<NotificationScope> label={say('Чьи уведомления', 'Кімнің хабарландырулары')} value={scope} onChange={choose} options={[{ id: 'personal', label: say('Личные', 'Жеке') }, { id: 'shop', label: say('Магазин', 'Дүкен') }]} />
            {scope === 'shop' && shops.length > 1 && <div className="ac-shops" role="group" aria-label={say('Магазин', 'Дүкен')}>{shops.map((s) => <button key={s.slug} type="button" aria-pressed={s.slug === shop} onClick={() => setShopSlug(s.slug)}>{s.name}</button>)}</div>}
          </div>
        )}
        {count > 0 && (
          <div className="ac-unread">
            <b key={count} data-testid="unread-count">{badge(count)} {say(unitForm('непрочитанное|непрочитанных|непрочитанных', count), 'оқылмаған')}</b>
            <button type="button" disabled={busy} onClick={() => void readAll()} data-testid="read-all">{say('Прочитать все', 'Барлығын оқу')}</button>
          </div>
        )}
        {failed && <Notice onRetry={() => void load()} />}
        {!feed && !failed && <Skeleton rows={5} height={70} />}
        {feed && feed.items.length === 0 && (
          <div className="dm-empty is-small"><Bell aria-hidden="true" /><h2>{say('Пока тихо', 'Әзірге тыныш')}</h2>
            <p>{scope === 'shop' ? say('Новые заказы магазина появятся здесь', 'Дүкеннің жаңа тапсырыстары осы жерде көрінеді') : say('Здесь появятся заказы, бонусы и важные новости', 'Мұнда тапсырыстар, бонустар және маңызды жаңалықтар көрінеді')}</p></div>
        )}
        {days.map((day, i) => (
          <section key={`${day.title}${i}`}>
            {day.title && <h2 className="ac-day">{day.title}</h2>}
            <div className="ac-list">
              {day.items.map((n) => {
                const [Icon, tone] = iconOf(n);
                return (
                  <button key={n.id} type="button" className={`ac-note${n.is_read ? ' is-read' : ''}`} onClick={() => open(n)} data-testid="notification">
                    <i aria-hidden="true" /><Icon className={tone} aria-hidden="true" />
                    <div><p><b>{n.title}</b><time dateTime={n.created_at ?? undefined}>{clock(n.created_at)}</time></p>{n.body && <small>{n.body}</small>}{!n.is_read && <span className="sr-only">{say('Новое', 'Жаңа')}</span>}</div>
                    {target(n) && <ChevronRight aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        {feed?.more && <div className="ac-more"><button type="button" className="dm-soft" onClick={() => void load(feed.items[feed.items.length - 1].id)}>{say('Показать ещё', 'Тағы көрсету')}</button></div>}
      </main>
      {settings === 'notify' && <Sheet title={say('Настройки уведомлений', 'Хабарландыру баптаулары')} onClose={closeSettings} testId="notify-sheet"><PushCard canDisable /><NotificationSwitches /><StreetAlertCard /></Sheet>}
    </>
  );
}
