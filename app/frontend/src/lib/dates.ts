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

/** «Сегодня», «Вчера» or «28 декабря». */
export function dayTitle(raw: string | null | undefined, kz: boolean): string {
  const date = parse(raw);
  if (!date) return '';
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(date)) / 86_400_000);
  if (days === 0) return kz ? 'Бүгін' : 'Сегодня';
  if (days === 1) return kz ? 'Кеше' : 'Вчера';
  return withYear(date, kz);
}
