/** Preorder slots in Karaganda time. The server lists only the free ones; the rest of the working day is shown greyed out. */
import { dayMonth } from '@/lib/dates';
import { scheduleLocal, type CheckoutConfiguration } from '@/components/damalem/PreorderFields';

export interface Slot { label: string; value: string | null }
export interface Day { date: string; slots: Slot[] }

const minutes = (label: string) => { const [h, m] = label.split(':').map(Number); return h * 60 + m; };

export function preorderDays(config: CheckoutConfiguration | null): Day[] {
  if (!config?.policy.enabled) return [];
  const labels = [...new Set(config.days.flatMap((d) => d.slots.map((s) => s.label)))].sort((a, b) => minutes(a) - minutes(b));
  return config.days.filter((d) => d.slots.length).map((d) => ({
    date: d.date,
    slots: labels.map((label) => { const slot = d.slots.find((s) => s.label === label); return { label, value: slot ? scheduleLocal(slot.value) : null }; }),
  }));
}

export const slotIsFree = (config: CheckoutConfiguration, value: string) => preorderDays(config).some((d) => d.slots.some((s) => s.value === value));

const localDate = (shift = 0, now = Date.now()) => new Date(now + 5 * 3600_000 + shift * 86400_000).toISOString().slice(0, 10);

/** The calendar day of «2026-12-30», whatever the time zone of the phone. */
const dayOf = (date: string, kz: boolean) => dayMonth(new Date(`${date}T12:00:00`), kz);

/** «Сегодня», «Завтра» or «2 января». */
export function dayName(date: string, kz: boolean): string {
  if (date === localDate()) return kz ? 'Бүгін' : 'Сегодня';
  if (date === localDate(1)) return kz ? 'Ертең' : 'Завтра';
  return dayOf(date, kz);
}
/** «30 декабря в 11:30» for a chosen «2026-12-30T11:30». */
export function slotText(value: string, kz: boolean): string {
  const date = dayOf(value.slice(0, 10), kz);
  return kz ? `${date}, ${value.slice(11, 16)}` : `${date} в ${value.slice(11, 16)}`;
}
