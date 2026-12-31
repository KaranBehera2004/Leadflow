const inrFormat = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inrPaise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inrCompactFormat = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 });
const numberFormat = new Intl.NumberFormat('en-IN');

// ₹12,34,567 — paise only when there are paise.
export function inr(value) {
  const amount = Number(value) || 0;
  return Number.isInteger(Math.round(amount * 100) / 100) ? inrFormat.format(amount) : inrPaise.format(amount);
}
export const inrCompact = (value) => inrCompactFormat.format(Number(value) || 0); // ₹12.3L, ₹4.5Cr
export const count = (value) => numberFormat.format(Number(value) || 0);

export const leadNo = (number) => `LD-${String(number || 0).padStart(4, '0')}`;
export const personName = (user) => (user ? user.name || [user.firstName, user.lastName].filter(Boolean).join(' ') : '');
/** "Asha", "Asha and Vikram", "Asha, Vikram, Meera and 2 more". */
export const namesText = (list) => (list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] || '');
export const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';

export const digitsOf = (value) => String(value || '').replace(/\D/g, '');
/** A number as WhatsApp reads it, spaced for reading: 10 digits are Indian (+91). */
export function showNumber(value) {
  const raw = String(value || '').trim();
  const plain = digitsOf(raw);
  const indian = !raw.startsWith('+') && plain.length === 10 ? plain : plain.length === 12 && plain.startsWith('91') ? plain.slice(2) : '';
  if (indian) return `+91 ${indian.slice(0, 5)} ${indian.slice(5)}`;
  return plain ? `+${plain}` : '';
}
/** Whether WhatsApp can take a number: 10 to 15 digits, or + and its country code. The server reads it the same way. */
export function reachable(value) {
  const { length } = digitsOf(value);
  return length <= 15 && length >= (String(value || '').trim().startsWith('+') ? 8 : 10);
}

export const customerName = (customer) => (customer ? customer.companyName || customer.tradeName || customer.legalName || customer.contactName || 'Customer' : 'Customer');

const dayMonth = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const timeOnly = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });
const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function dateShort(value) {
  if (!value) return '';
  const date = new Date(value);
  return date.getFullYear() === new Date().getFullYear() ? dayMonth.format(date) : dayMonthYear.format(date);
}
export const dateLong = (value) => (value ? dayMonthYear.format(new Date(value)) : '');
export const dateTime = (value) => (value ? `${dateShort(value)}, ${timeOnly.format(new Date(value))}` : '');
export const timeOf = (value) => (value ? timeOnly.format(new Date(value)) : '');

export function relative(value) {
  if (!value) return '';
  const seconds = (new Date(value).getTime() - Date.now()) / 1000;
  const steps = [[60, 'second'], [3600, 'minute'], [86400, 'hour'], [604800, 'day'], [2629800, 'week'], [31557600, 'month'], [Infinity, 'year']];
  const sizes = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2629800, year: 31557600 };
  const [, unit] = steps.find(([limit]) => Math.abs(seconds) < limit);
  if (unit === 'second') return 'just now';
  return relativeFormat.format(Math.round(seconds / sizes[unit]), unit);
}

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// 'overdue' (before today), 'today', 'upcoming' or '' — matches the server's follow-up filters.
export function followUpState(value) {
  if (!value) return '';
  const date = new Date(value);
  const today = startOfDay(new Date());
  const tomorrow = new Date(today.getTime() + 86400000);
  if (date < today) return 'overdue';
  if (date < tomorrow) return 'today';
  return 'upcoming';
}

export function followUpText(value) {
  if (!value) return 'Not scheduled';
  const state = followUpState(value);
  if (state === 'today') return `Today, ${timeOf(value)}`;
  const tomorrow = new Date(startOfDay(new Date()).getTime() + 86400000);
  if (startOfDay(new Date(value)).getTime() === tomorrow.getTime()) return `Tomorrow, ${timeOf(value)}`;
  return dateTime(value);
}

const pad = (n) => String(n).padStart(2, '0');
export function toInputDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function toInputDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return `${toInputDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export const fromInput = (value) => (value ? new Date(value).toISOString() : null);

// Quick follow-up choices: tomorrow 10:00, in 3 days 10:00, next Monday 10:00.
export function quickDate(kind) {
  const date = startOfDay(new Date());
  if (kind === 'today') {
    const later = new Date(Date.now() + 2 * 3600000);
    later.setMinutes(0, 0, 0);
    return later;
  }
  if (kind === 'tomorrow') date.setDate(date.getDate() + 1);
  if (kind === '3days') date.setDate(date.getDate() + 3);
  if (kind === 'week') date.setDate(date.getDate() + 7);
  date.setHours(10, 0, 0, 0);
  return date;
}

export function hexToRgba(hex, alpha) {
  const clean = String(hex || '#64748b').replace('#', '');
  const value = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

export const greeting = () => {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
};

// Indian numbering in words, for quotations: 1,20,500 → "One lakh twenty thousand five hundred".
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
