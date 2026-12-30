/** The order stores the address as text; the form edits it in parts. */
export interface AddressDetails { flat: string; entrance: string; floor: string; intercom: string }
export const NO_DETAILS: AddressDetails = { flat: '', entrance: '', floor: '', intercom: '' };

const PARTS: [keyof AddressDetails, string][] = [['flat', 'кв.'], ['entrance', 'подъезд'], ['floor', 'этаж'], ['intercom', 'домофон']];

/** «кв. 42, подъезд 2, этаж 3, домофон 42К»: only what the customer filled in. */
export const formatDetails = (d: AddressDetails) => PARTS.flatMap(([key, label]) => (d[key].trim() ? [`${label} ${d[key].trim()}`] : [])).join(', ');

export function parseDetails(text: string): AddressDetails {
  const details = { ...NO_DETAILS };
  for (const part of text.split(',').map((p) => p.trim()).filter(Boolean)) {
    const known = PARTS.find(([, label]) => part.toLowerCase().startsWith(label));
    if (known) details[known[0]] = part.slice(known[1].length).trim();
    else if (!details.flat) details.flat = part;
  }
  return details;
}

/** «ул. Дружбы, 124» → street and house; text without a number stays in the street field. */
export function splitAddress(address: string): { street: string; house: string } {
  const m = /^(.*?\p{L}.*?)[,\s]+(\d+[\p{L}\d/-]*)$/u.exec(address.trim());
  return m ? { street: m[1].replace(/,\s*$/, '').trim(), house: m[2] } : { street: address.trim(), house: '' };
}
export const joinAddress = (street: string, house: string) => [street.trim().replace(/,\s*$/, ''), house.trim()].filter(Boolean).join(', ');
