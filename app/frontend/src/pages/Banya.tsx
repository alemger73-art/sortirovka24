/**
 * Баня — /banya: photos, what is included, the free hours of any day, booking with a Kaspi prepayment and bonuses
 * up to 15%, the resident's own bookings, the rules. The owner (while the page is hidden) also sees today's schedule.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock, Copy, Flame, Loader2, Minus, Phone, Plus, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { usePageSeo } from '@/hooks/usePageSeo';
import { getAccountToken } from '@/lib/accountApi';
import { openAuthPrompt } from '@/lib/localAuth';
import { banyaApi, hoursWord, tenge, type BanyaPage as PageData, type Booking, type Quote, type Slot } from '@/lib/banya';
import '@/styles/banya.css';

/** The owner's photos of the bathhouse, in the order a guest walks through it. */
const PHOTOS: { src: string; caption: string }[] = [
  { src: '/banya-foto/1.webp', caption: 'Комната отдыха: стол, диван, самовар' },
  { src: '/banya-foto/2.webp', caption: 'Комната отдыха' },
  { src: '/banya-foto/3.webp', caption: 'Прихожая с вешалкой' },
  { src: '/banya-foto/4.webp', caption: 'Печь-каменка в парилке' },
  { src: '/banya-foto/5.webp', caption: 'Помывочная с душем' },
  { src: '/banya-foto/6.webp', caption: 'Вход в парилку' },
  { src: '/banya-foto/7.webp', caption: 'Тазики и полки' },
  { src: '/banya-foto/8.webp', caption: 'Туалет' },
];
const WEEK = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Не получилось, попробуйте ещё раз');

function days(from: string, count: number) {
  const start = new Date(`${from}T12:00:00`);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { iso, day: d.getDate(), week: i === 0 ? 'сегодня' : i === 1 ? 'завтра' : WEEK[d.getDay()], month: MONTHS[d.getMonth()] };
  });
}
const humanDay = (iso: string) => { const d = new Date(`${iso}T12:00:00`); return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${WEEK[d.getDay()]}`; };

function Gallery({ title }: { title: string }) {
  const [at, setAt] = useState(0);
  if (!PHOTOS.length) {
    return (
      <div className="bn-photo is-empty" aria-hidden="true">
        <span className="bn-steam" /><span className="bn-steam is-2" /><span className="bn-steam is-3" />
        <Flame size={40} />
      </div>
    );
  }
  const go = (step: number) => setAt((i) => (i + step + PHOTOS.length) % PHOTOS.length);
  let touchX = 0;
  return (
    <div className="bn-photo" onTouchStart={(e) => { touchX = e.touches[0].clientX; }}
      onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - touchX; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); }}>
      <img src={PHOTOS[at].src} alt={`${title}: ${PHOTOS[at].caption}`} />
      <span className="bn-caption">{PHOTOS[at].caption}</span>
      <button type="button" className="bn-arrow is-prev" onClick={() => go(-1)} aria-label="Предыдущее фото"><ChevronLeft size={22} /></button>
      <button type="button" className="bn-arrow is-next" onClick={() => go(1)} aria-label="Следующее фото"><ChevronRight size={22} /></button>
      <div className="bn-dots">{PHOTOS.map((p, i) => (
        <button type="button" key={p.src} aria-label={`Фото ${i + 1}`} className={i === at ? 'is-on' : ''} onClick={() => setAt(i)} />
      ))}</div>
    </div>
  );
}

function Payment({ booking, onCancel }: { booking: Booking; onCancel: (b: Booking) => void }) {
  const copy = (value: string) => navigator.clipboard?.writeText(value).then(() => toast.success('Скопировано'));
  return (
    <div className="bn-pay">
      <strong>Бронь {booking.code} ждёт предоплату</strong>
      <ol>
        <li>Переведите <b>{tenge(booking.prepay)}</b> на Kaspi <b>{booking.kaspi_phone}</b> ({booking.kaspi_name})
          <button type="button" className="bn-copy" onClick={() => copy(booking.kaspi_phone.replace(/\s/g, ''))} aria-label="Скопировать номер"><Copy size={14} /></button></li>
        <li>В комментарии напишите <b>{booking.code}</b>
          <button type="button" className="bn-copy" onClick={() => copy(booking.code)} aria-label="Скопировать код"><Copy size={14} /></button></li>
        <li>До <b>{booking.hold_until}</b> — иначе время освободится. Как увидим перевод, бронь подтвердится, придёт уведомление.</li>
      </ol>
      <button type="button" className="bn-link" onClick={() => onCancel(booking)}>Отменить бронь</button>
    </div>
  );
}

export default function BanyaPage() {
  usePageSeo({ title: 'Баня в Рабочем посёлке — бронь онлайн | Сортировка 24',
    description: 'Баня в Рабочем посёлке: 4 000 ₸ в час, до 6 человек. Свободное время онлайн, бронь за минуту, оплата бонусами до 15%.' });
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState('');
  const [day, setDay] = useState('');
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [people, setPeople] = useState(4);
  const [minutes, setMinutes] = useState(120);
  const [start, setStart] = useState<number | null>(null);
  const [useBonus, setUseBonus] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(() => banyaApi.page().then((d) => { setData(d); setDay((cur) => cur || d.today); }).catch((e) => setError(errText(e))), []);
  useEffect(() => { void load(); }, [load]);
  const loadDay = useCallback((d: string) => { setSlots(null); banyaApi.day(d).then((g) => setSlots(g.slots)).catch((e) => toast.error(errText(e))); }, []);
  useEffect(() => { if (day) { setStart(null); loadDay(day); } }, [day, loadDay]);
  const s = data?.settings;
  const bonusWanted = useBonus ? (data?.mine?.bonus ?? 0) : 0;
  useEffect(() => {
    if (!s) return;
    banyaApi.quote(people, minutes, bonusWanted).then(setQuote).catch(() => setQuote(null));
  }, [s, people, minutes, bonusWanted]);
  const waiting = data?.mine?.bookings.some((b) => b.status === 'pending');
  useEffect(() => {
    if (!waiting) return undefined;
    const t = window.setInterval(() => { void load(); }, 15000);
    return () => window.clearInterval(t);
  }, [waiting, load]);

  const durations = useMemo(() => {
    if (!s) return [];
    const out: number[] = [];
    for (let m = s.min_hours * 60; m <= s.max_hours * 60; m += m < 180 ? 30 : 60) out.push(m);
    return out;
  }, [s]);
  const dates = useMemo(() => (data ? days(data.today, 14) : []), [data]);
  const fits = (slot: Slot) => slot.free && slot.max_minutes >= minutes;
  const chosen = slots?.find((x) => x.start === start);
  useEffect(() => { if (chosen && !fits(chosen)) setStart(null); }, [minutes]); // eslint-disable-line react-hooks/exhaustive-deps

  async function book() {
    if (!getAccountToken()) { openAuthPrompt('/banya', { title: 'Войдите, чтобы забронировать', text: 'Бронь и уведомления придут в ваш аккаунт.' }); return; }
    if (start === null) return;
    setSending(true);
    try {
      await banyaApi.book({ day, start, minutes, people, bonus: bonusWanted, note: '' });
      toast.success('Время держим за вами — осталось внести предоплату');
      await load(); loadDay(day); setStart(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { toast.error(errText(e)); loadDay(day); } finally { setSending(false); }
  }
  async function cancel(b: Booking) {
    if (!window.confirm(`Отменить бронь ${b.code} на ${humanDay(b.day)} ${b.start}?`)) return;
    try { await banyaApi.cancel(b.id); toast.success('Бронь отменена'); await load(); loadDay(day); } catch (e) { toast.error(errText(e)); }
  }

  if (error && !data) return <Layout><main className="bn"><div className="bn-in bn-empty">{error}</div></main></Layout>;
  if (!data || !s) return <Layout><main className="bn"><div className="bn-in bn-empty"><Loader2 className="bn-spin" /></div></main></Layout>;
  const pending = data.mine?.bookings.filter((b) => b.status === 'pending') ?? [];
  const upcoming = data.mine?.bookings.filter((b) => b.status === 'confirmed') ?? [];
  const past = data.mine?.bookings.filter((b) => !['pending', 'confirmed'].includes(b.status)).slice(0, 5) ?? [];
  const extra = Math.max(0, people - s.people_included);

  return (
    <Layout>
      <main className="bn">
        {data.owner_test && <div className="bn-test">Тестовый режим: страницу видите только вы. Открыть для всех — /баня открыть в Telegram.</div>}
        <section className="bn-hero">
          <div className="bn-in bn-hero-grid">
            <Gallery title={s.title} />
            <div className="bn-hero-text">
              <h1>{s.title}</h1>
              <p className="bn-address">{s.address} · {s.open}–{s.close}</p>
              <p className="bn-price"><b>{tenge(s.price_hour)}</b> в час за компанию до {s.people_included} человек</p>
              <ul className="bn-included">
                {s.included.map((x) => <li key={x}><Check size={15} />{x}</li>)}
                <li className="is-no"><X size={15} />Веник не входит</li>
              </ul>
              <div className="bn-hero-actions">
                <a className="bn-btn" href="#bn-book"><CalendarDays size={18} />Выбрать время</a>
                <a className="bn-btn is-ghost" href={`tel:${s.phone.replace(/\s/g, '')}`}><Phone size={17} />Позвонить</a>
              </div>
            </div>
          </div>
        </section>

        {(pending.length > 0 || upcoming.length > 0) && (
          <section className="bn-in bn-mine">
            {pending.map((b) => <Payment key={b.id} booking={b} onCancel={cancel} />)}
            {upcoming.map((b) => (
              <div className="bn-ticket" key={b.id}>
                <span className="bn-ticket-day">{humanDay(b.day)}</span>
                <strong>{b.start}–{b.end}</strong>
                <span>{b.people} чел · бронь {b.code} подтверждена</span>
                <span>Остаток на месте: <b>{tenge(b.rest)}</b></span>
                <button type="button" className="bn-link" onClick={() => cancel(b)}>Отменить</button>
              </div>
            ))}
          </section>
        )}

        <section className="bn-in bn-book" id="bn-book">
          <h2>Забронировать</h2>
          <div className="bn-dates" role="radiogroup" aria-label="День">
            {dates.map((d) => (
              <button type="button" role="radio" aria-checked={d.iso === day} key={d.iso} className={d.iso === day ? 'is-on' : ''} onClick={() => setDay(d.iso)}>
                <small>{d.week}</small><b>{d.day}</b><small>{d.month}</small>
              </button>
            ))}
          </div>

          <div className="bn-row">
            <div className="bn-field">
              <span><Users size={15} />Сколько человек</span>
              <div className="bn-stepper">
                <button type="button" onClick={() => setPeople((p) => Math.max(1, p - 1))} aria-label="Меньше"><Minus size={16} /></button>
                <b>{people}</b>
                <button type="button" onClick={() => setPeople((p) => Math.min(s.people_max, p + 1))} aria-label="Больше"><Plus size={16} /></button>
              </div>
              <small>{extra ? `+${tenge(extra * s.extra_person_hour)} в час за ${extra} чел. сверх ${s.people_included}` : `До ${s.people_included} человек — без доплаты`}</small>
            </div>
            <div className="bn-field">
              <span><Clock size={15} />На сколько</span>
              <div className="bn-chips">
                {durations.map((m) => <button type="button" key={m} className={m === minutes ? 'is-on' : ''} onClick={() => setMinutes(m)}>{hoursWord(m)}</button>)}
              </div>
            </div>
          </div>

          <div className="bn-field">
            <span>Свободное время — {humanDay(day)}</span>
            {!slots ? <div className="bn-slots-wait"><Loader2 className="bn-spin" size={20} /></div> : (
              <div className="bn-slots">
                {slots.map((x) => (
                  <button type="button" key={x.start} disabled={!fits(x)} className={x.start === start ? 'is-on' : x.free ? '' : 'is-busy'}
                    onClick={() => setStart(x.start)} title={x.free && !fits(x) ? `Свободно только ${hoursWord(x.max_minutes)}` : undefined}>{x.time}</button>
                ))}
              </div>
            )}
            <small className="bn-note">Между гостями {s.cleaning_min} минут на уборку — поэтому часть времени закрыта.</small>
          </div>

          <div className={`bn-summary${chosen ? ' is-ready' : ''}`}>
            {chosen && quote ? (
              <>
                <div className="bn-sum-line"><span>{humanDay(day)}, {chosen.time} · {hoursWord(minutes)} · {people} чел</span><b>{tenge(quote.total)}</b></div>
                {(data.mine?.bonus ?? 0) > 0 && (
                  <label className="bn-bonus">
                    <input type="checkbox" checked={useBonus} onChange={(e) => setUseBonus(e.target.checked)} />
                    Оплатить бонусами до {s.bonus_percent}% — у вас {Math.floor(data.mine?.bonus ?? 0).toLocaleString('ru-RU')}
                    {useBonus && quote.bonus > 0 && <b>−{tenge(quote.bonus)}</b>}
                  </label>
                )}
                <div className="bn-sum-line is-big"><span>К оплате</span><b>{tenge(quote.to_pay)}</b></div>
                <div className="bn-sum-line is-small"><span>Предоплата {s.prepay_percent}% на Kaspi сейчас · остальное на месте</span><b>{tenge(quote.prepay)}</b></div>
                <button type="button" className="bn-btn is-wide" disabled={sending} onClick={book}>
                  {sending ? <Loader2 className="bn-spin" size={18} /> : <Flame size={18} />}Забронировать</button>
              </>
            ) : <p className="bn-hint">Выберите день, время и сколько вас — цена посчитается сама.</p>}
          </div>
        </section>

        {past.length > 0 && (
          <section className="bn-in bn-history">
            <h2>Мои прошлые брони</h2>
            <ul>{past.map((b) => <li key={b.id}><span>{humanDay(b.day)}, {b.start}–{b.end}</span><span>{b.status_ru}</span></li>)}</ul>
          </section>
        )}

        {data.owner_day && (
          <section className="bn-in bn-owner">
            <h2>Сегодня в бане</h2>
            {data.owner_day.length ? <ul>{data.owner_day.map((b) => (
              <li key={b.id}><b>{b.start}–{b.end}</b><span>{b.name} {b.phone}</span><span>{b.people} чел · {tenge(b.to_pay)} · {b.status_ru}</span></li>
            ))}</ul> : <p className="bn-hint">Сегодня броней нет.</p>}
            <p className="bn-hint">Учёт, расходы и брони по телефону — командой /баня в Telegram.</p>
          </section>
        )}

        <section className="bn-in bn-rules">
          <h2>Правила</h2>
          <ol>
            <li>Бронь — от {s.min_hours === 1 ? '1 часа' : `${s.min_hours} ч`}, шаг 30 минут. Между гостями {s.cleaning_min} минут на уборку.</li>
            <li>{tenge(s.price_hour)} в час за компанию до {s.people_included} человек, каждый следующий — +{tenge(s.extra_person_hour)} в час. Комфортно — до {s.people_max} человек.</li>
            <li>Бронь подтверждается после предоплаты {s.prepay_percent}% на Kaspi в течение {s.hold_min} минут, иначе время освобождается.</li>
            <li>Отмена не позднее чем за {s.free_cancel_hours} часа — предоплату вернём или перенесём на другой день. Позже — предоплата не возвращается.</li>
            <li>Приходите вовремя: опоздание не продлевает сеанс. Продлить можно, если следующее время свободно.</li>
            <li>Бонусами Сортировка 24 можно оплатить до {s.bonus_percent}% сеанса.</li>
            <li>Включено: {s.included.join(', ').toLowerCase()}. Веник не входит — можно со своим.</li>
            <li>Нельзя: курить внутри, стеклянную посуду в парилке, в нетрезвом виде. Дети — только со взрослыми.</li>
            <li>Берегите имущество: за порчу — возмещение по стоимости.</li>
          </ol>
        </section>
      </main>
    </Layout>
  );
}
