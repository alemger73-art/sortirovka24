/** Dates in the two languages of the site. Many browsers have no Kazakh month names and would print «M12 30». */
const KZ_MONTHS = ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'];

/** «30 декабря» of the calendar day the date shows on this phone. */
export function dayMonth(date: Date, kz: boolean): string {
  return kz ? `${date.getDate()} ${KZ_MONTHS[date.getMonth()]}` : date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

const parse = (raw?: string | null): Date | null => {
  const date = raw ? new Date(raw) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

export function clock(raw?: string | null): string {
  return parse(raw)?.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) ?? '';
}

const withYear = (date: Date, kz: boolean) => {
  const year = date.getFullYear();
  return `${dayMonth(date, kz)}${year === new Date().getFullYear() ? '' : kz ? `, ${year}` : ` ${year}`}`;
};

/** «23 ноября, 18:50»; the year is added when it is not the current one. */
export function dayTime(raw: string | null | undefined, kz: boolean): string {
  const date = parse(raw);
  return date ? `${withYear(date, kz)}, ${clock(raw)}` : '';
}

function titleOf(date: Date, today: Date, kz: boolean): string {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(today) - start(date)) / 86_400_000);
  if (days === 0) return kz ? 'Бүгін' : 'Сегодня';
  if (days === 1) return kz ? 'Кеше' : 'Вчера';
  return withYear(date, kz);
}

/** «Сегодня», «Вчера» or «28 декабря» by the clock of this phone. */
export function dayTitle(raw: string | null | undefined, kz: boolean): string {
  const date = parse(raw);
  return date ? titleOf(date, new Date(), kz) : '';
}

const KARAGANDA_OFFSET_MIN = 5 * 60;

/** A date whose day and hour read as in Karaganda, wherever the phone is. Not `Intl`: older phones still know the city by UTC+6. */
function inKaraganda(date: Date): Date {
  return new Date(date.getTime() + (KARAGANDA_OFFSET_MIN + date.getTimezoneOffset()) * 60_000);
}

/** The day of a publication in Karaganda: «Сегодня», «Вчера», «28 декабря». */
export function newsDay(raw: string | null | undefined, kz: boolean): string {
  const date = parse(raw);
  return date ? titleOf(inKaraganda(date), inKaraganda(new Date()), kz) : '';
}

/** «1 января, 02:00» in Karaganda; midnight means that only the day is known. */
export function newsMoment(raw: string | null | undefined, kz: boolean): string {
  const date = parse(raw);
  if (!date) return '';
  const local = inKaraganda(date);
  const time = local.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return withYear(local, kz) + (time === '00:00' ? '' : `, ${time}`);
}

/** Term given by whole days: «28–31 декабря», «31 декабря — 5 января», «с 1 января», «до 8 января». */
export function term(from: string | null | undefined, until: string | null | undefined, kz: boolean): string {
  const [a, b] = [from, until].map((d) => parse(d && `${d}T00:00`));
  const day = (d: Date) => dayMonth(d, kz);
  if (a && b) return a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear() ? (a.getDate() === b.getDate() ? day(a) : `${a.getDate()}–${day(b)}`) : `${day(a)} — ${day(b)}`;
  if (a) return kz ? `${day(a)} бастап` : `с ${day(a)}`;
  if (b) return kz ? `${day(b)} дейін` : `до ${day(b)}`;
  return '';
}
