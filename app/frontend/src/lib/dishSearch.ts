/** Menu search by name, description, contents and category; forgives common spellings («манти», «пица», «кола»). */
const SPELLINGS: [RegExp, string][] = [
  [/мант[иы]|мәнті/g, 'манты'], [/пиц+а?/g, 'пицц'], [/лағман|лагмон|лагм[аэ]н/g, 'лагман'], [/кока[\s-]?кола|coca[\s-]?cola|кола/g, 'cola'],
  [/уфо|нло/g, 'ufo'], [/бургир|burger|гамбургер/g, 'бургер'], [/картошка|картоха|free|fries/g, 'картофель'], [/нагет+с/g, 'наггетс'],
  [/пеперони|пепироне|pepperoni/g, 'пепперони'], [/чебупели/g, 'закуски'], [/ё/g, 'е'],
];
const normal = (s: string) => SPELLINGS.reduce((text, [wrong, right]) => text.replace(wrong, right), s.toLowerCase()).replace(/[«»"'’.,()–—-]/g, ' ').replace(/\s+/g, ' ').trim();

/** One extra, missing or wrong letter is fine in words of five letters and longer. */
function close(word: string, query: string): boolean {
  if (word.startsWith(query)) return true;
  if (query.length < 5 || Math.abs(word.length - query.length) > 1) return false;
  let i = 0;
  while (i < query.length && word[i] === query[i]) i += 1;
  return word.slice(i + 1) === query.slice(i + 1) || word.slice(i) === query.slice(i + 1) || word.slice(i + 1) === query.slice(i);
}

export function matchesDish(query: string, name: string, rest: string): boolean {
  const words = normal(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const text = normal(`${name} ${rest}`);
  const tokens = text.split(' ');
  return words.every((w) => text.includes(w) || tokens.some((t) => close(t, w)));
}

/** Dishes whose name matches go before those found by description or category. */
export function searchDishes<T>(list: T[], query: string, nameOf: (x: T) => string, restOf: (x: T) => string): T[] {
  const found = list.filter((x) => matchesDish(query, nameOf(x), restOf(x)));
  const byName = found.filter((x) => matchesDish(query, nameOf(x), ''));
  return [...byName, ...found.filter((x) => !byName.includes(x))];
}
