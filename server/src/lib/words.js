// Wording for quotations, shared with the screens: client/src/lib/format.js has the same
// rupeesInWords and districtOf — change both together.

// Indian numbering in words: 1,20,500 → "One lakh twenty thousand five hundred".
const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function belowHundred(n) { return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`; }
function belowThousand(n) {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  return [hundred ? `${ONES[hundred]} hundred` : '', rest ? belowHundred(rest) : ''].filter(Boolean).join(' ');
}
function integerWords(n) {
  if (n === 0) return 'zero';
  const parts = [];
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${integerWords(crore)} crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} thousand`);
  if (rest) parts.push(belowThousand(rest));
  return parts.join(' ');
}
export function rupeesInWords(value) {
  const amount = Math.round((Number(value) || 0) * 100);
  const rupees = Math.floor(amount / 100);
  const paise = amount % 100;
  const words = `${integerWords(rupees)} rupees${paise ? ` and ${belowHundred(paise)} paise` : ''} only`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// The district, unless it only repeats the city (GST records often give both as "Hyderabad").
export function districtOf(address = {}) {
  const district = String(address.district || '').trim();
  return district.toLowerCase() === String(address.city || '').trim().toLowerCase() ? '' : district;
}

const join = (...parts) => parts.filter((part) => String(part || '').trim()).join(', ');

/** An address as up to two lines: the street, then "City, District, State - PIN". */
export function addressLines(address = {}) {
  const place = join(address.city, districtOf(address), address.state);
  const pin = String(address.pincode || '').trim();
  return [join(address.line1, address.line2), place && pin ? `${place} - ${pin}` : place || pin].filter(Boolean);
}

/** 7 Dec 2026 */
export const longDate = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '');
/** 4:05 pm, with a normal space: some mail apps show the narrow one as a box. */
export const clock = (value) => new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).replace(/\s/g, ' ');
/** 7 Dec 2026, 4:05 pm */
export const longDateTime = (value) => (value ? `${longDate(value)}, ${clock(value)}` : '');

/** "Ravi, Meera and Priya" */
export const joined = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] || '');
