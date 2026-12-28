// Quote maths and price wording. client/src/lib/quote.js is a copy of this file — change both together.

export const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

const hasNumber = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));

// ₹5,000 · ₹0.20 · ₹1 — paise only when there are paise.
export function rupees(value) {
  if (!hasNumber(value)) return '';
  const amount = Number(value);
  const decimals = Number.isInteger(round2(amount)) ? 0 : 2;
  return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

// Usage rates can be fractions of a paise; preserve them in plan details and quotations.
export function rateMoney(value) {
  if (!hasNumber(value)) return '';
  const amount = Number(value);
  return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 8 })}`;
}

// A catalog line such as { label: 'Marketing message', value: '1', unit: 'message', type: 'price' }.
export function lineValue(line = {}) {
  if (line.type === 'text' || !hasNumber(line.value)) return [line.value, line.unit].filter((part) => String(part ?? '').trim()).join(' ');
  return `${rateMoney(line.value)}${line.unit ? ` / ${line.unit}` : ''}`;
}

export const lineText = (line = {}) => `${line.label}: ${lineValue(line)}`;

export function planPriceText(plan = {}) {
  if (!hasNumber(plan.price)) return 'Price on request';
  return `${rupees(plan.price)}${plan.unit ? ` / ${plan.unit}` : ''}`;
}

/**
 * A plan priced per message (or call): the price is for one, and qty is how many the customer buys,
 * e.g. ₹0.12 / message × 1,00,000 messages = ₹12,000.
 */
export const isPerUnitPlan = (plan = {}) => hasNumber(plan.price) && Number(plan.qty) > 1;

/** 1,00,000 → "1 lakh", 25,00,000 → "25 lakh", 1,50,00,000 → "1.5 crore"; '' below a lakh. */
export function volumeWords(value) {
  const amount = Number(value) || 0;
  const say = (size, word) => `${Number((amount / size).toFixed(2)).toLocaleString('en-IN')} ${word}`;
  if (amount >= 1e7) return say(1e7, 'crore');
  if (amount >= 1e5) return say(1e5, 'lakh');
  return '';
}

/** "₹0.12 / message": a plan's price, with every paise a per-message rate has. */
export function unitPriceText(plan = {}) {
  if (!hasNumber(plan.price)) return 'Price on request';
  return `${rateMoney(plan.price)}${plan.unit ? ` / ${plan.unit}` : ''}`;
}

// Negotiated prices: a quote line keeps the catalog card's price (listPrice) and each included rate's
// card value (listValue) beside what was agreed with this customer; the quotation shows what was agreed.
export const priceNegotiated = (item = {}) => hasNumber(item.listPrice) && hasNumber(item.price) && Number(item.price) !== Number(item.listPrice);

export function rateNegotiated(rate = {}) {
  const now = String(rate.value ?? '').trim();
  const card = String(rate.listValue ?? '').trim();
  if (rate.type !== 'text' && hasNumber(now) && hasNumber(card)) return Number(now) !== Number(card);
  return now !== card;
}

/** Whether anything on a quote line differs from its catalog card. */
export const lineNegotiated = (item = {}) => priceNegotiated(item) || (item.rates || []).some(rateNegotiated);

/** Discounts and negotiated plan rates require authorisation before quotation. */
export const hasDiscount = (items = [], discount = null) => Number(discount?.value) > 0 || items.some((item) =>
  Number(item.discount) > 0 || (hasNumber(item.listPrice) && Number(item.price) < Number(item.listPrice))
  || (item.rates || []).some((rate) => Number(rate.discount) > 0 || rateNegotiated(rate)));

// Discounts are a percentage or a rupee amount. A discount never takes more than what it applies to.
export const DISCOUNT_KINDS = ['percent', 'amount'];

/** What a discount of `value` (a % when kind is 'percent', else ₹) takes off `base`. */
export function discountOff(base, kind, value) {
  const amount = Math.max(0, Number(base) || 0);
  const given = Math.max(0, Number(value) || 0);
  if (!amount || !given) return 0;
  return round2(Math.min(amount, kind === 'amount' ? given : (amount * Math.min(given, 100)) / 100));
}

/** "10%" or "₹500": how a discount was given, for labels. */
export const discountText = (kind, value) => (kind === 'amount' ? rupees(value) : `${round2(value)}%`);

/** A line's price × quantity, before its discount. */
export const lineGross = (item = {}) => round2((Number(item.price) || 0) * (Number(item.qty) || 0));
export const lineDiscount = (item = {}) => discountOff(lineGross(item), item.discountKind, item.discount);
/** A line's amount after its own discount (its one-time cost is separate). */
export const lineAmount = (item = {}) => round2(lineGross(item) - lineDiscount(item));

/**
 * The quote's totals. Each line's amount is after its own discount; `discount` ({ kind, value }) is
 * an extra discount on the whole quote (lines and one-time costs), taken before GST. GST is charged
 * on what is left of the lines that have GST, so the extra discount lowers it in proportion.
 *   subtotal  the lines' amounts, after their discounts
 *   net       subtotal + one-time costs − the extra discount: the deal value before GST
 */
export function computeQuote(items = [], gstRate = 18, discount = null) {
  const rate = Number.isFinite(Number(gstRate)) ? Number(gstRate) : 18;
  let gross = 0;
  let lineDiscounts = 0;
  let oneTime = 0;
  let withGst = 0;
  for (const item of items) {
    const amount = lineGross(item);
    const off = lineDiscount(item);
    const setup = round2(item.setupFee);
    gross += amount;
    lineDiscounts += off;
    oneTime += setup;
    if (item.gst) withGst += amount - off + setup;
  }
  const subtotal = round2(gross - lineDiscounts);
  const beforeExtra = round2(subtotal + oneTime);
  const extraDiscount = discountOff(beforeExtra, discount?.kind, discount?.value);
  const taxable = beforeExtra > 0 ? round2(withGst * (1 - extraDiscount / beforeExtra)) : 0;
  const tax = round2((taxable * rate) / 100);
  const net = round2(beforeExtra - extraDiscount);
  return {
    gross: round2(gross),
    lineDiscount: round2(lineDiscounts),
    subtotal,
    oneTime: round2(oneTime),
    extraDiscount,
    discount: round2(lineDiscounts + extraDiscount),
    net,
    taxable,
    gstRate: rate,
    tax,
    total: round2(net + tax),
  };
}
