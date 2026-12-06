import { FEATURE_KEYS, RULE_KEYS } from '../config/defaults.js';
import Lead from '../models/Lead.js';
import { badRequest, cleanList, num, slugKey, str } from './http.js';

const HEX = /^#[0-9a-f]{6}$/i;

// Checks an edited stage list. Existing keys are kept so leads stay in their stage after a rename.
export function normalizeStages(input) {
  if (!Array.isArray(input) || input.length < 2 || input.length > 15) throw badRequest('Keep between 2 and 15 stages.');
  const used = new Set();
  const stages = input.map((stage, index) => {
    const name = str(stage?.name, 40);
    if (!name) throw badRequest(`Stage ${index + 1} needs a name.`);
    const base = slugKey(stage?.key || name);
    let key = base;
    for (let n = 2; used.has(key); n += 1) key = `${base}_${n}`;
    used.add(key);
    return { key, name, color: HEX.test(stage?.color) ? stage.color : '#64748b', order: index + 1, isWon: Boolean(stage?.isWon) };
  });
  if (stages.filter((stage) => stage.isWon).length !== 1) throw badRequest('Mark exactly one stage as the won stage (for example "Order closed").');
  return stages;
}

// Refuses to drop a stage that still holds leads.
export async function assertStagesRemovable(business, nextStages) {
  const keep = new Set(nextStages.map((stage) => stage.key));
  const removed = (business.pipelineStages || []).filter((stage) => !keep.has(stage.key));
  if (!removed.length) return;
  const counts = await Lead.aggregate([
    { $match: { business: business._id, stage: { $in: removed.map((stage) => stage.key) } } },
    { $group: { _id: '$stage', count: { $sum: 1 } } },
  ]);
  if (counts.length) {
    const stage = removed.find((item) => item.key === counts[0]._id);
    throw badRequest(`${counts[0].count} lead${counts[0].count === 1 ? ' is' : 's are'} still in "${stage?.name || counts[0]._id}". Move ${counts[0].count === 1 ? 'it' : 'them'} to another stage before removing it.`);
  }
}

export const pickBooleans = (input, keys) => Object.fromEntries(keys.filter((key) => typeof input?.[key] === 'boolean').map((key) => [key, input[key]]));
export const pickFeatures = (input) => pickBooleans(input, FEATURE_KEYS);
export const pickRules = (input) => pickBooleans(input, RULE_KEYS);

export function pickAddress(input = {}) {
  return {
    line1: str(input.line1, 200), line2: str(input.line2, 200), city: str(input.city, 80), district: str(input.district, 80),
    state: str(input.state, 80), pincode: str(input.pincode, 12), country: str(input.country, 60) || 'India',
  };
}

export function pickProfile(input = {}) {
  const profile = {};
  for (const [key, max] of [['name', 120], ['legalName', 200], ['phone', 20], ['primaryEmail', 160], ['website', 200], ['industry', 80]]) {
    if (input[key] !== undefined) profile[key] = str(input[key], max);
  }
  if (input.gstin !== undefined) profile.gstin = str(input.gstin, 15).toUpperCase();
  if (input.address !== undefined) profile.address = pickAddress(input.address);
  if (profile.name === '') throw badRequest('The business name cannot be empty.');
  return profile;
}

export function pickCatalogSettings(input = {}) {
  const out = {};
  if (input.label !== undefined) out.label = str(input.label, 40) || 'Products';
  if (input.otherLabel !== undefined) out.otherLabel = str(input.otherLabel, 40) || 'Others';
  if (input.gstRate !== undefined) out.gstRate = num(input.gstRate, { min: 0, max: 100 }) ?? 18;
  if (input.quoteValidityDays !== undefined) out.quoteValidityDays = Math.round(num(input.quoteValidityDays, { min: 1, max: 365 }) ?? 15);
  if (input.quoteTerms !== undefined) out.quoteTerms = str(input.quoteTerms, 4000);
  if (input.bankDetails !== undefined) out.bankDetails = str(input.bankDetails, 2000);
  return out;
}

export const pickList = (values) => cleanList(values, { max: 40, length: 60 });

// What every screen needs to know about the business it is working in.
export function workspaceView(business) {
  const plain = business.toObject ? business.toObject() : business;
  return {
    _id: plain._id,
    name: plain.name,
    slug: plain.slug,
    legalName: plain.legalName || '',
    gstin: plain.gstin || '',
    phone: plain.phone || '',
    primaryEmail: plain.primaryEmail || '',
    website: plain.website || '',
    industry: plain.industry || '',
    address: plain.address || {},
    plan: plain.plan,
    subscriptionStatus: plain.subscriptionStatus,
    isActive: plain.isActive,
    limits: plain.limits,
    features: plain.features,
    rules: plain.rules,
    catalogSettings: plain.catalogSettings,
    pipelineStages: [...(plain.pipelineStages || [])].sort((a, b) => a.order - b.order),
    sources: plain.sources || [],
    lostReasons: plain.lostReasons || [],
    createdAt: plain.createdAt,
  };
}
