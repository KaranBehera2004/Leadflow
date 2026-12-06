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

// A catalog line such as { label: 'Marketing message', value: '1', unit: 'message', type: 'price' }.
export function lineValue(line = {}) {
  if (line.type === 'text' || !hasNumber(line.value)) return [line.value, line.unit].filter((part) => String(part ?? '').trim()).join(' ');
  return `${rupees(line.value)}${line.unit ? ` / ${line.unit}` : ''}`;
}

export const lineText = (line = {}) => `${line.label}: ${lineValue(line)}`;

export function planPriceText(plan = {}) {
  if (!hasNumber(plan.price)) return 'Price on request';
  return `${rupees(plan.price)}${plan.unit ? ` / ${plan.unit}` : ''}`;
}

export const lineAmount = (item = {}) => round2((Number(item.price) || 0) * (Number(item.qty) || 0));

export function computeQuote(items = [], gstRate = 18) {
  const rate = Number.isFinite(Number(gstRate)) ? Number(gstRate) : 18;
  let subtotal = 0;
  let oneTime = 0;
  let taxable = 0;
  for (const item of items) {
    const amount = lineAmount(item);
    const setup = round2(item.setupFee);
    subtotal += amount;
    oneTime += setup;
    if (item.gst) taxable += amount + setup;
  }
  const tax = round2((taxable * rate) / 100);
  return {
    subtotal: round2(subtotal),
    oneTime: round2(oneTime),
    taxable: round2(taxable),
    gstRate: rate,
    tax,
    total: round2(subtotal + oneTime + tax),
  };
}
