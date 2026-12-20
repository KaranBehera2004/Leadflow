import { customerName, dateLong, leadNo, personName } from './format';
import { latestVersion, quotationNumber } from './quotation';

// Where a WhatsApp template's blanks ({{1}}, {{2}}…) take their values from: the lead, its customer,
// its approved quotation, or the person sending. The Business Admin or a manager saves the choice once
// per template (Send WhatsApp → Save for the team; server routes/whatsapp.js); otherwise each blank is
// guessed from the words around it. Keys match the server's TEMPLATE_FIELD_KEYS (config/defaults.js).

export const FIELD_OPTIONS = [
  { value: 'customerName', label: 'Customer name', group: 'Customer' },
  { value: 'companyName', label: 'Customer’s company', group: 'Customer' },
  { value: 'requirement', label: 'Requirement (lead title)', group: 'Customer' },
  { value: 'leadNumber', label: 'Lead number', group: 'Customer' },
  { value: 'quotationNumber', label: 'Quotation number', group: 'Quotation' },
  { value: 'productName', label: 'Product name', group: 'Quotation' },
  { value: 'quantity', label: 'Quantity', group: 'Quotation' },
  { value: 'unitPrice', label: 'Unit price', group: 'Quotation' },
  { value: 'totalAmount', label: 'Total amount (with GST)', group: 'Quotation' },
  { value: 'quotationDate', label: 'Quotation date', group: 'Quotation' },
  { value: 'validityDate', label: 'Validity date', group: 'Quotation' },
  { value: 'brand', label: 'Our brand (WhatsApp name)', group: 'Us' },
  { value: 'businessName', label: 'Our business name', group: 'Us' },
  { value: 'senderName', label: 'My name', group: 'Us' },
  { value: 'senderPhone', label: 'My phone', group: 'Us' },
  { value: 'ownerName', label: 'Lead owner', group: 'Us' },
  { value: 'today', label: 'Today’s date', group: 'Other' },
  { value: 'custom', label: 'Type a value', group: 'Other' },
];
const FIELD_KEYS = FIELD_OPTIONS.map((option) => option.value);
export const QUOTATION_FIELDS = ['quotationNumber', 'productName', 'quantity', 'unitPrice', 'totalAmount', 'quotationDate', 'validityDate'];

const DAY = 24 * 60 * 60 * 1000;
const grouped = (value) => {
  const amount = Math.round((Number(value) || 0) * 100) / 100;
  return amount.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 });
};
const lineName = (item) => [item.productName, item.name].filter((part, index, all) => part && all.indexOf(part) === index).join(' ');
const lineQty = (item) => `${grouped(item.qty ?? 1)}${item.qtyLabel ? ` ${item.qtyLabel}` : ''}`;

/** Where a blank sits in the template's text: the words just before it on its line, and the line above. */
export function blankContext(text, fills) {
  const source = String(text || '');
  const at = source.indexOf(fills);
  if (at < 0) return { before: '', line: '', above: '' };
  const lineStart = source.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = source.indexOf('\n', at);
  const lines = source.slice(0, lineStart).split('\n').map((line) => line.trim()).filter(Boolean);
  return {
    before: source.slice(lineStart, at),
    line: source.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim(),
    above: lines.at(-1) || '',
  };
}

/** The best guess for a blank from the words around it; the first blank is the customer's name. */
export function guessField(text, blank, index = 0) {
  const { before, above } = blankContext(text, blank.fills);
  // Only the words since the previous blank on the line: "your quotation {{2}} for {{3}}" → "for".
  const near = before.split(/\{\{[^}]*\}\}/).at(-1).toLowerCase();
  // Whole words only: "Update on" is not a date, "Delhi" is not "hi".
  const tests = [
    [/\bunit\s*(price|rate|cost)\b|\b(price|rate)\s*per\b|\bper\s*unit\b/, 'unitPrice'],
    [/\b(total|grand|amount|value|payable|price|cost)\b/, 'totalAmount'],
    [/\b(quot\w*|proposal|estimate|ref\w*)\s*(no\b|no\.|num\w*|#|id\b)|\b(quotation|proposal|estimate)\W*$/, 'quotationNumber'],
    [/\b(contact|customer|client)\s*name\b/, 'customerName'],
    [/\b(valid\w*|expir\w*)/, 'validityDate'],
    [/\b(qty|quantity|users|licen[cs]es|seats)\b|\bno\.?\s*of\b/, 'quantity'],
    [/\b(products?|plans?|packages?|services?|items?|solutions?)\b/, 'productName'],
    [/\blead\s*(no\b|num\w*|id\b|#)/, 'leadNumber'],
    [/\bdated?\b/, 'quotationDate'],
    [/\b(dear|hi|hello|hey|namaste)\W*$/, 'customerName'],
    [/\b(interest(ed)?\s+in(\s+(our|the))?|for|regarding|about|update\s+on)\W*$/, 'requirement'],
    [/\b(greetings\s+from|team|considering|choosing|contacting|joining|from|with|at|by)\W*$/, 'brand'],
    [/\b(company|organi[sz]ation|firm)\b/, 'companyName'],
    [/\b(phone|mobile|call|whatsapp|contact)\b/, 'senderPhone'],
    [/\bname\b/, 'customerName'],
  ];
  const hit = tests.find(([pattern]) => pattern.test(near));
  if (hit) return hit[1];
  if (!near.trim() && /(regards|thanks|thank you|sincerely|cheers|warm wishes)\W*$/i.test(above)) return 'senderName';
  return index === 0 ? 'customerName' : 'custom';
}

/** Whether the template already writes the rupee sign right before the blank (Unit Price: ₹{{7}}). */
const rupeeBefore = (text, fills) => /(₹|rs\.?|inr)\s*$/i.test(blankContext(text, fills).before);

/** The value of a field for this lead, as WhatsApp text. Amounts carry ₹ unless the template has it. */
export function fieldValue(field, { lead = {}, business = {}, user = {}, text = '', fills = '', custom = '' }) {
  const customer = lead.customer || {};
  const quotation = lead.quotation || null;
  const version = quotation?.status === 'approved' ? latestVersion(quotation) : null;
  const items = lead.items || [];
  const money = (amount) => `${rupeeBefore(text, fills) ? '' : '₹'}${grouped(amount)}`;
  const quoteDate = version?.approvedAt || quotation?.updatedAt || null;
  switch (field) {
    case 'customerName': return customer.contactName || customerName(customer);
    case 'companyName': return customer.companyName || customer.tradeName || customer.legalName || '';
    case 'brand': return business.whatsapp?.number?.name || business.name || '';
    case 'businessName': return business.name || '';
    case 'requirement': return quotation?.subject || lead.title || '';
    case 'leadNumber': return lead.number ? leadNo(lead.number) : '';
    case 'quotationNumber': return quotation ? quotationNumber(business, quotation) : '';
    case 'productName': return items.map(lineName).filter(Boolean).join(', ');
    case 'quantity': return items.map(lineQty).join(', ');
    case 'unitPrice': return items.map((item) => money(item.price)).join(', ');
    case 'totalAmount': {
      const total = version?.total ?? (lead.quote?.total || lead.value || 0);
      return total ? money(total) : '';
    }
    case 'quotationDate': return quoteDate ? dateLong(quoteDate) : '';
    case 'validityDate': {
      if (!quotation) return '';
      const days = quotation.validityDays || business.catalogSettings?.quoteValidityDays || 15;
      return dateLong(new Date(new Date(quoteDate || Date.now()).getTime() + days * DAY));
    }
    case 'senderName': return personName(user);
    case 'senderPhone': return user.phone || '';
    case 'ownerName': return personName(lead.assignedTo) || personName(lead.createdBy);
    case 'today': return dateLong(new Date());
    default: return custom || '';
  }
}

/**
 * Each blank's field and value for one template: what the team saved, else the guess.
 * Returns { fields: {key: {field, text}}, values: {key: value} } for the body or the heading.
 */
export function fillBlanks({ blanks = [], text = '', saved = {}, context }) {
  const fields = {};
  const values = {};
  blanks.forEach((blank, index) => {
    const kept = saved?.[blank.key];
    const field = FIELD_KEYS.includes(kept?.field) ? kept.field : guessField(text, blank, index);
    const custom = field === 'custom' ? kept?.text || '' : '';
    fields[blank.key] = field === 'custom' ? { field, text: custom } : { field };
    values[blank.key] = fieldValue(field, { ...context, text, fills: blank.fills, custom });
  });
  return { fields, values };
}

/** WhatsApp takes a value on one line, with no tabs and never more than 4 spaces in a row. */
export const oneLine = (value) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {5,}/g, '    ');

/** Whether two sets of fields say the same thing (to tell if the team's saved choice was changed). */
export function sameFields(a = {}, b = {}) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].every((key) => a?.[key]?.field === b?.[key]?.field && (a?.[key]?.field !== 'custom' || (a?.[key]?.text || '') === (b?.[key]?.text || '')));
}
