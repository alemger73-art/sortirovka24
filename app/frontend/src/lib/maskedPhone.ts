/** The screen is often shown to other people: «+7 700 ••• 50 45», or «+7 700 ••• •• 45» when only the last two digits are wanted. */
export function maskedPhone(phone = '', open: 2 | 4 = 4): string {
  const d = phone.replace(/\D/g, '');
  return d.length === 11 ? `+7 ${d.slice(1, 4)} ••• ${open === 4 ? d.slice(7, 9) : '••'} ${d.slice(9)}` : phone;
}
