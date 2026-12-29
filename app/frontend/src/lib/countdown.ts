/** Time left to a moment, split for the New Year clock, and Russian/Kazakh unit forms. */
export interface TimeLeft { days: number; hours: number; minutes: number; seconds: number }

export function timeLeft(ms: number): TimeLeft {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 };
}

/** Russian needs one/few/many forms («день|дня|дней»); Kazakh has one, so its entry repeats it. */
export function unitForm(forms: string, n: number): string {
  const [one, few, many] = forms.split('|');
  const d10 = n % 10;
  const d100 = n % 100;
  if (d10 === 1 && d100 !== 11) return one;
  if (d10 >= 2 && d10 <= 4 && (d100 < 12 || d100 > 14)) return few ?? one;
  return many ?? one;
}
