import { JUSTCONNECT_PRODUCTS, JUSTCONNECT_SETTINGS } from '../data/justconnectCatalog.js';
import Product from '../models/Product.js';
import { badRequest, isId, num, slugKey, str } from './http.js';

export const PRODUCT_ICONS = [
  'message-circle', 'phone-call', 'message-square-text', 'messages-square', 'bot', 'megaphone', 'contact', 'receipt',
  'send', 'layers', 'smartphone', 'mail', 'globe', 'database', 'cloud', 'headset', 'mic', 'radio', 'workflow',
  'sparkles', 'briefcase', 'package', 'store', 'zap',
];

const HEX = /^#[0-9a-f]{6}$/i;

const cleanLines = (lines) => (Array.isArray(lines) ? lines : []).slice(0, 30).map((line) => ({
  label: str(line?.label, 80), value: str(line?.value, 120), unit: str(line?.unit, 40), type: line?.type === 'text' ? 'text' : 'price',
})).filter((line) => line.label || line.value);

export function cleanProduct(input = {}) {
  const name = str(input.name, 80);
  if (!name) throw badRequest('Give the product a name.');
  const plans = (Array.isArray(input.plans) ? input.plans : []).slice(0, 12).map((plan, index) => ({
    ...(isId(plan?._id) ? { _id: plan._id } : {}),
    name: str(plan?.name, 80) || `Plan ${index + 1}`,
    caption: str(plan?.caption, 40),
    badge: str(plan?.badge, 30),
    price: num(plan?.price),
    unit: str(plan?.unit, 40),
    gst: Boolean(plan?.gst),
    setupFee: num(plan?.setupFee),
    setupLabel: str(plan?.setupLabel, 40) || 'One-time cost',
    qty: num(plan?.qty, { min: 0, max: 1e9 }) ?? 1,
    qtyLabel: str(plan?.qtyLabel, 30),
    lines: cleanLines(plan?.lines),
    note: str(plan?.note, 300),
  }));
  const addOns = (Array.isArray(input.addOns) ? input.addOns : []).slice(0, 12).map((addOn) => ({
    ...(isId(addOn?._id) ? { _id: addOn._id } : {}),
    name: str(addOn?.name, 80),
    price: num(addOn?.price),
    unit: str(addOn?.unit, 40),
    gst: Boolean(addOn?.gst),
    items: (Array.isArray(addOn?.items) ? addOn.items : []).map((item) => str(item, 80)).filter(Boolean).slice(0, 20),
  })).filter((addOn) => addOn.name);
  return {
    name,
    key: slugKey(input.key || name).replace(/_/g, '-'),
    tagline: str(input.tagline, 160),
    icon: PRODUCT_ICONS.includes(input.icon) ? input.icon : 'package',
    color: HEX.test(input.color) ? input.color : '#475569',
    note: str(input.note, 120),
    isActive: input.isActive !== false,
    details: cleanLines(input.details),
    plans,
    addOns,
  };
}

// Adds the JustConnect cards to a business. Cards it already has (same key) are left alone unless
// replace is set, which clears the catalog first.
export async function loadJustConnect(business, { replace = false, actor } = {}) {
  if (replace) await Product.deleteMany({ business: business._id });
  const existing = new Set(await Product.distinct('key', { business: business._id }));
  const last = await Product.findOne({ business: business._id }).sort({ order: -1 }).select('order').lean();
  let order = last?.order || 0;
  const toAdd = JUSTCONNECT_PRODUCTS.filter((product) => !existing.has(product.key)).map((product) => ({
    ...cleanProduct(product), key: product.key, business: business._id, order: (order += 1), updatedBy: actor,
  }));
  if (toAdd.length) await Product.insertMany(toAdd);
  const settings = business.catalogSettings || {};
  if (!settings.label || settings.label === 'Products') business.set('catalogSettings.label', JUSTCONNECT_SETTINGS.label);
  if (!settings.otherLabel) business.set('catalogSettings.otherLabel', JUSTCONNECT_SETTINGS.otherLabel);
  business.set('features.catalog', true);
  await business.save();
  return toAdd.length;
}
