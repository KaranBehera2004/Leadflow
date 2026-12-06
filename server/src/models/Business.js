import mongoose from 'mongoose';
import {
  DEFAULT_CATALOG_SETTINGS, DEFAULT_FEATURES, DEFAULT_LOST_REASONS, DEFAULT_RULES, DEFAULT_SOURCES, DEFAULT_STAGES,
  FEATURE_KEYS, RULE_KEYS, SUBSCRIPTION_STATUSES, clone,
} from '../config/defaults.js';

const stageSchema = new mongoose.Schema({
  key: { type: String, required: true, trim: true, lowercase: true },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  color: { type: String, default: '#64748b' },
  order: { type: Number, required: true },
  isWon: { type: Boolean, default: false },
}, { _id: false });

export const addressSchema = new mongoose.Schema({
  line1: { type: String, trim: true, default: '' },
  line2: { type: String, trim: true, default: '' },
  city: { type: String, trim: true, default: '' },
  district: { type: String, trim: true, default: '' },
  state: { type: String, trim: true, default: '' },
  pincode: { type: String, trim: true, default: '' },
  country: { type: String, trim: true, default: 'India' },
}, { _id: false });

const booleans = (keys, defaults) => Object.fromEntries(keys.map((key) => [key, { type: Boolean, default: defaults[key] }]));

const businessSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  legalName: { type: String, trim: true, default: '' },
  gstin: { type: String, trim: true, uppercase: true, default: '' },
  phone: { type: String, trim: true, default: '' },
  primaryEmail: { type: String, trim: true, lowercase: true, default: '' },
  website: { type: String, trim: true, default: '' },
  industry: { type: String, trim: true, default: '' },
  address: { type: addressSchema, default: () => ({}) },
  plan: { type: String, trim: true, default: 'starter' },
  subscriptionStatus: { type: String, enum: SUBSCRIPTION_STATUSES, default: 'trial' },
  isActive: { type: Boolean, default: true },
  limits: {
    users: { type: Number, default: 25, min: 1 },
    leads: { type: Number, default: 10000, min: 1 },
  },
  features: booleans(FEATURE_KEYS, DEFAULT_FEATURES),
  rules: booleans(RULE_KEYS, DEFAULT_RULES),
  catalogSettings: {
    label: { type: String, trim: true, maxlength: 40, default: DEFAULT_CATALOG_SETTINGS.label },
    otherLabel: { type: String, trim: true, maxlength: 40, default: DEFAULT_CATALOG_SETTINGS.otherLabel },
    gstRate: { type: Number, min: 0, max: 100, default: DEFAULT_CATALOG_SETTINGS.gstRate },
    quoteValidityDays: { type: Number, min: 1, max: 365, default: DEFAULT_CATALOG_SETTINGS.quoteValidityDays },
    quoteTerms: { type: String, trim: true, maxlength: 4000, default: '' },
    bankDetails: { type: String, trim: true, maxlength: 2000, default: '' },
  },
  pipelineStages: { type: [stageSchema], default: () => clone(DEFAULT_STAGES) },
  sources: { type: [String], default: () => [...DEFAULT_SOURCES] },
  lostReasons: { type: [String], default: () => [...DEFAULT_LOST_REASONS] },
  counters: {
    lead: { type: Number, default: 0 },
  },
}, { timestamps: true });

businessSchema.set('toJSON', { virtuals: true, versionKey: false });

export default mongoose.model('Business', businessSchema);
