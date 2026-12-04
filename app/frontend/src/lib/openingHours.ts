/**
 * «Открыто сейчас» for the district map. Reads the free-text hours an admin types
 * («Пн–Пт 09:00–18:00, Сб 10:00–14:00», «Ежедневно 9–22», «Круглосуточно») and the
 * OpenStreetMap form («Mo-Fr 09:00-18:00; Sa off»). Anything it cannot read gives null —
 * better no badge than a wrong one.
 */
export type DayRanges = [number, number][]; // minutes from midnight; end may exceed 1440 (past midnight)
export type WeekSchedule = DayRanges[]; // index 0 = Monday … 6 = Sunday
export interface OpenStatus { open: boolean; closesAt?: string; allDay?: boolean }

const DISTRICT_TIME_ZONE = 'Asia/Almaty';
const MINUTES_IN_DAY = 1440;
const DAY_WORDS: [RegExp, number][] = [
  [/^(пн|пон|понедельник|mo|mon|дүйсенбі)$/, 0], [/^(вт|вторник|tu|tue|сейсенбі)$/, 1],
  [/^(ср|среда|we|wed|сәрсенбі)$/, 2], [/^(чт|четверг|th|thu|бейсенбі)$/, 3],
  [/^(пт|пятница|fr|fri|жұма)$/, 4], [/^(сб|суббота|sa|sat|сенбі)$/, 5],
  [/^(вс|воскресенье|su|sun|жексенбі)$/, 6],
];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const DAY_TOKEN = '[a-zа-яёәғқңөұүһі]+';
const TIME = '(\\d{1,2})(?:[:.](\\d{2}))?';
const TIME_RANGE = new RegExp(`${TIME}\\s*[-–—]\\s*${TIME}`, 'g');
const CLOSED_WORDS = /выходной|закрыто|не работает|off|closed|демалыс/;
const BREAK_WORDS = /обед|перерыв|түскі|break/;
const ROUND_THE_CLOCK = /24\s*\/\s*7|круглосуточно|тәулік бойы|24 часа/;

function dayIndex(word: string): number {
  return DAY_WORDS.find(([pattern]) => pattern.test(word))?.[1] ?? -1;
}

/** Days named in a segment: «пн-пт», «сб, вс», «будни», «ежедневно». Empty when none are named. */
function daysOf(segment: string): number[] {
  if (/ежедневно|без выходных|каждый день|күн сайын/.test(segment)) return EVERY_DAY;
  if (/будни|рабочие дни|жұмыс күндері/.test(segment)) return [0, 1, 2, 3, 4];
  if (/выходные|демалыс күндері/.test(segment)) return [5, 6];
  const days = new Set<number>();
  const range = new RegExp(`(${DAY_TOKEN})\\.?\\s*[-–—]\\s*(${DAY_TOKEN})`, 'g');
  const rest = segment.replace(range, (whole, first: string, last: string) => {
    const from = dayIndex(first); const to = dayIndex(last);
    if (from < 0 || to < 0) return whole;
    for (let day = from; ; day = (day + 1) % 7) { days.add(day); if (day === to) break; }
    return ' ';
  });
  for (const word of rest.match(new RegExp(DAY_TOKEN, 'g')) || []) {
    const day = dayIndex(word);
    if (day >= 0) days.add(day);
  }
  return [...days];
}

function rangesOf(segment: string): DayRanges {
  const ranges: DayRanges = [];
  for (const match of segment.matchAll(TIME_RANGE)) {
    const start = Number(match[1]) * 60 + Number(match[2] || 0);
    let end = Number(match[3]) * 60 + Number(match[4] || 0);
    if (start > MINUTES_IN_DAY || end > MINUTES_IN_DAY) continue;
    if (end <= start) end += MINUTES_IN_DAY;
    ranges.push([start, end]);
  }
  return ranges;
}

/** The database sends «no hours» as null as well as an empty string; both mean «unknown», never a crash. */
export function parseOpeningHours(text?: string | null): WeekSchedule | null {
  const source = (text || '').toLocaleLowerCase().replace(/ё/g, 'е').trim();
  if (!source) return null;
  const week: WeekSchedule = EVERY_DAY.map(() => []);
  let understood = false;
  let carriedDays: number[] = []; // «пн, ср, пт 9-18» arrives as three comma segments
  let lastDays: number[] = EVERY_DAY; // «пн-пт 9-13, 14-18»: the second range belongs to the same days
  for (const segment of source.split(/[;,\n]+/).map((part) => part.trim()).filter(Boolean)) {
    if (BREAK_WORDS.test(segment)) continue;
    const named = daysOf(segment);
    const allDay = ROUND_THE_CLOCK.test(segment);
    const ranges: DayRanges = allDay ? [[0, MINUTES_IN_DAY]] : rangesOf(segment);
    if (CLOSED_WORDS.test(segment) && !ranges.length) {
      for (const day of [...carriedDays, ...named]) week[day] = [];
      understood = understood || named.length > 0; carriedDays = [];
      continue;
    }
    if (!ranges.length) { carriedDays = [...carriedDays, ...named]; continue; }
    const days = named.length || carriedDays.length ? [...carriedDays, ...named] : lastDays;
    const startsNewDays = named.length > 0 || carriedDays.length > 0;
    for (const day of days) week[day] = startsNewDays ? [...ranges] : [...week[day], ...ranges];
    lastDays = days; carriedDays = []; understood = true;
  }
  return understood ? week : null;
}

function districtClock(now: Date): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: DISTRICT_TIME_ZONE, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now);
  const read = (type: string) => parts.find((part) => part.type === type)?.value || '';
  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(read('weekday'));
  return { day, minutes: (Number(read('hour')) % 24) * 60 + Number(read('minute')) };
}

function clockText(minutes: number): string {
  const wrapped = minutes % MINUTES_IN_DAY;
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

export function openStatus(text: string | null | undefined, now = new Date()): OpenStatus | null {
  const week = parseOpeningHours(text);
  if (!week) return null;
  const { day, minutes } = districtClock(now);
  if (day < 0) return null;
  const today = week[day].find(([start, end]) => minutes >= start && minutes < end);
  // A shift that began yesterday and runs past midnight (22:00–02:00).
  const overnight = week[(day + 6) % 7].find(([, end]) => end > MINUTES_IN_DAY && minutes < end - MINUTES_IN_DAY);
  const current = today || overnight;
  if (!current) return { open: false };
  if (current[0] === 0 && current[1] === MINUTES_IN_DAY) return { open: true, allDay: true };
  return { open: true, closesAt: clockText(current[1]) };
}
