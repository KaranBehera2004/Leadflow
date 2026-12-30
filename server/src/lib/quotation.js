import BusinessAsset from '../models/BusinessAsset.js';
import { quotationSettingsOf } from './business.js';
import { num, str } from './http.js';
import { pickBank, pickPayment } from './payment.js';
import { computeQuote } from './quote.js';

// Quotations: what a quotation PDF says (its content), who must approve one, and how the lead's
// stage follows it. The PDF itself is drawn in quotationPdf.js from a content object and the
// business's design.

export const personName = (user) => (user ? [user.firstName, user.lastName].filter(Boolean).join(' ') : '');
const DAY = 86400000;

/** QT-0007, or QT-0007-R2 from the second revision on. */
export function numberText(prefix, number, revision = 0) {
  return `${prefix ?? 'QT-'}${String(number || 0).padStart(4, '0')}${revision ? `-R${revision}` : ''}`;
}

/** The words of a quotation that can be edited (and sent with a preview before they're saved). */
export function pickQuotationFields(input = {}, base = {}) {
  const out = {};
  if (input.subject !== undefined) out.subject = str(input.subject, 200);
  if (input.intro !== undefined) out.intro = str(input.intro, 2000);
  if (typeof input.customIntro === 'boolean') out.customIntro = input.customIntro;
  if (input.notes !== undefined) out.notes = str(input.notes, 2000);
  if (typeof input.customTerms === 'boolean') out.customTerms = input.customTerms;
  if (input.terms !== undefined) out.terms = str(input.terms, 4000);
  if (typeof input.customPayment === 'boolean') out.customPayment = input.customPayment;
  if (input.payment !== undefined) out.payment = pickPayment(input.payment);
  if (input.validityDays !== undefined) out.validityDays = Math.round(num(input.validityDays, { min: 1, max: 365 }) ?? base.validityDays ?? 15);
  return out;
}

const plainItem = (item) => ({
  kind: item.kind, productName: item.productName || '', name: item.name, caption: item.caption || '', unit: item.unit || '',
  listPrice: item.listPrice ?? null, price: Number(item.price) || 0, qty: Number(item.qty) || 0, qtyLabel: item.qtyLabel || '', gst: Boolean(item.gst),
  discount: Number(item.discount) || 0, discountKind: item.discountKind === 'amount' ? 'amount' : 'percent',
  setupFee: Number(item.setupFee) || 0, setupLabel: item.setupLabel || '', details: [...(item.details || [])], note: item.note || '',
});

const businessPart = (business) => ({
  name: business.name, legalName: business.legalName || '', address: { ...(business.address?.toObject?.() || business.address || {}) },
  phone: business.phone || '', email: business.primaryEmail || '', website: business.website || '', gstin: business.gstin || '',
});

/**
 * Everything a quotation PDF says. lead: with its customer (and assignedTo / createdBy) populated;
 * quotation: the lead's quotation with any unsaved changes over it; at: the quotation's date
 * (approval day for an approved one).
 */
export function quotationContent({ lead, business, quotation, at = new Date(), approvedBy = null }) {
  const settings = quotationSettingsOf(business);
  const catalog = business.catalogSettings || {};
  const customer = lead.customer || {};
  const customerName = customer.legalName || customer.companyName || customer.tradeName || customer.contactName || 'Customer';
  const subject = quotation.subject || lead.title;
  const validityDays = quotation.validityDays || catalog.quoteValidityDays || 15;
  const fill = (text) => String(text || '')
    .replaceAll('{contact}', customer.contactName || 'Sir / Madam')
    .replaceAll('{customer}', customerName)
    .replaceAll('{business}', business.legalName || business.name)
    .replaceAll('{subject}', subject);
  const items = (lead.items || []).map(plainItem);
  const discount = items.length && Number(lead.discount?.value) > 0
    ? { kind: lead.discount.kind === 'amount' ? 'amount' : 'percent', value: Number(lead.discount.value), label: lead.discount.label || '' }
    : null;
  const date = new Date(at);
  return {
    number: quotation.number,
    revision: quotation.revision || 0,
    numberText: numberText(settings.numberPrefix, quotation.number, quotation.revision),
    date,
    validUntil: new Date(date.getTime() + validityDays * DAY),
    validityDays,
    leadNumber: lead.number,
    business: businessPart(business),
    customer: {
      name: customerName,
      companyName: customer.companyName || '',
      tradeName: customer.tradeName || '',
      legalName: customer.legalName || '',
      contactName: customer.contactName || '',
      designation: customer.designation || '',
      address: { ...(customer.address?.toObject?.() || customer.address || {}) },
      phone: customer.phone || '',
      email: customer.email || '',
      gstin: customer.gstin || '',
    },
    subject,
    intro: fill(quotation.customIntro ? quotation.intro : settings.intro),
    notes: quotation.notes || '',
    terms: quotation.customTerms ? quotation.terms || '' : catalog.quoteTerms || '',
    payment: pickPayment(quotation.customPayment ? quotation.payment : catalog.payment),
    bank: pickBank(catalog.bank),
    bankDetails: catalog.bankDetails || '',
    items,
    discount,
    quote: items.length ? computeQuote(items, lead.quote?.gstRate ?? catalog.gstRate, discount) : null,
    estimatedValue: Number(lead.value) || 0,
    preparedBy: personName(lead.assignedTo) || personName(lead.createdBy),
    approvedBy: personName(approvedBy),
  };
}

/** A made-up lead with a quote, for showing a design before the business has one of its own. */
export const sampleLead = (business) => ({
  number: 1,
  title: 'WhatsApp Business API and Cloud Telephony',
  value: 0,
  customer: {
    companyName: 'Sample Customer Pvt Ltd', legalName: 'Sample Customer Private Limited', contactName: 'Ravi Kumar', designation: 'Purchase Manager',
    address: { line1: 'Plot 12, Hitech City Road', city: 'Hyderabad', state: business.address?.state || 'Telangana', pincode: '500081' },
    phone: '+91 98765 43210', email: 'ravi@samplecustomer.in', gstin: '36AABCS1234F1Z5',
  },
  items: [
    { kind: 'plan', productName: 'WhatsApp (WABA)', name: 'Growth', caption: 'Yearly', unit: 'year', price: 60000, listPrice: 60000, qty: 1, gst: true, setupFee: 5000, setupLabel: 'One-time setup', details: ['Wallet: ₹10,000 included', 'Marketing message: ₹0.90 / message', 'Green tick application support'] },
    { kind: 'plan', productName: 'Cloud Telephony', name: 'Standard', caption: 'Per user', unit: 'user / year', price: 800, listPrice: 800, qty: 10, qtyLabel: 'users', gst: true, details: ['Free minutes: 500 / month'] },
    { kind: 'addon', productName: 'Cloud Telephony', name: 'AI call summaries', caption: 'Add-on', unit: 'user / year', price: 1200, listPrice: 1200, qty: 10, qtyLabel: 'users', gst: true, details: [] },
  ],
  quote: { gstRate: business.catalogSettings?.gstRate ?? 18 },
});

/** A made-up quotation for the design page when the business has no quoted lead yet. */
export function sampleContent(business) {
  const catalog = business.catalogSettings || {};
  const lead = sampleLead(business);
  const content = quotationContent({ lead, business, quotation: { number: 1, revision: 0, validityDays: catalog.quoteValidityDays || 15 } });
  return { ...content, preparedBy: 'Your name' };
}

/** The business's logo, signature and stamp images, by kind (only those it has). */
export async function quotationAssets(business) {
  const assets = await BusinessAsset.find({ business: business._id });
  return Object.fromEntries(assets.map((asset) => [asset.kind, asset.data]));
}

/**
 * Moves an open lead forward to the stage with this key, when the business has one, it's further
 * along than where the lead is, and the design says stages follow quotations. Logged on the lead.
 */
export function followStage(lead, business, key, actor) {
  if (!quotationSettingsOf(business).moveStages || lead.status !== 'open') return false;
  const stages = [...business.pipelineStages].sort((a, b) => a.order - b.order);
  const target = stages.find((stage) => stage.key === key);
  const current = stages.find((stage) => stage.key === lead.stage);
  if (!target || target.isWon || (current && current.order >= target.order)) return false;
  lead.activities.push({ type: 'stage', text: `Moved from ${current?.name || lead.stage} to ${target.name}`, actor, metadata: { from: lead.stage, to: target.key, auto: 'quotation' } });
  lead.stage = target.key;
  return true;
}

/** Why a quotation that is not final yet cannot go to the customer. */
export const notFinalYet = (business) => (quotationSettingsOf(business).approval === 'none'
  ? 'Finalise the quotation before you send it.' : 'Only an approved quotation can be sent. Send it for approval first.');

/** A PDF's file name: "QT-0007 - Sample Customer Pvt Ltd.pdf". */
export const pdfFileName = (content) => `${content.numberText} - ${content.customer.name}`.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) + '.pdf';
