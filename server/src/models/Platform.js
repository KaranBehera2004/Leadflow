import mongoose from 'mongoose';
import {
  ACCENTS, DEFAULT_FEATURES, DEFAULT_LOST_REASONS, DEFAULT_RULES, DEFAULT_SOURCES, DEFAULT_STAGES, FEATURE_KEYS, RULE_KEYS, clone,
} from '../config/defaults.js';

// One document holds the platform settings the Super Admin controls.
const stageSchema = new mongoose.Schema({
  key: { type: String, required: true, trim: true, lowercase: true },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  color: { type: String, default: '#64748b' },
  order: { type: Number, required: true },
  isWon: { type: Boolean, default: false },
}, { _id: false });

const booleans = (keys, defaults) => Object.fromEntries(keys.map((key) => [key, { type: Boolean, default: defaults[key] }]));

const platformSchema = new mongoose.Schema({
  key: { type: String, default: 'platform', unique: true },
  appName: { type: String, trim: true, maxlength: 40, default: 'LeadFlow' },
  accent: { type: String, enum: ACCENTS, default: 'ember' },
  publicAddress: { type: String, default: '' }, // the live server's, which it writes itself (lib/publicAddress.js)
  defaults: {
    stages: { type: [stageSchema], default: () => clone(DEFAULT_STAGES) },
    sources: { type: [String], default: () => [...DEFAULT_SOURCES] },
    lostReasons: { type: [String], default: () => [...DEFAULT_LOST_REASONS] },
    features: booleans(FEATURE_KEYS, DEFAULT_FEATURES),
    rules: booleans(RULE_KEYS, DEFAULT_RULES),
    gstRate: { type: Number, min: 0, max: 100, default: 18 },
    userLimit: { type: Number, min: 1, default: 25 },
    leadLimit: { type: Number, min: 1, default: 10000 },
  },
  // Who sends the link of "Forgot password?" to everyone (lib/passwordReset.js): an address of a business that has
  // connected email. Until one is chosen, each business's own account sends it to its own people.
  passwordEmail: {
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', default: null },
    sender: { type: String, trim: true, lowercase: true, default: '' },
  },
  gst: {
    provider: { type: String, enum: ['none', 'gstincheck', 'cashfree', 'custom'], default: 'none' },
    environment: { type: String, enum: ['production', 'sandbox'], default: 'production' },
    clientId: { type: String, trim: true, default: '' },
    clientSecret: { type: String, default: '' }, // encrypted, see lib/secrets.js
    url: { type: String, trim: true, default: '' },
    method: { type: String, enum: ['GET', 'POST'], default: 'GET' },
    headerName: { type: String, trim: true, default: '' },
    headerValue: { type: String, trim: true, default: '{key}' },
    bodyTemplate: { type: String, trim: true, default: '{"gstin":"{gstin}"}' },
    apiKey: { type: String, default: '' }, // encrypted
    cacheDays: { type: Number, min: 0, max: 365, default: 30 },
  },
}, { timestamps: true });

export async function getPlatform() {
  const Platform = mongoose.model('Platform');
  try {
    return await Platform.findOneAndUpdate({ key: 'platform' }, { $setOnInsert: { key: 'platform' } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  } catch (error) {
    if (error.code === 11000) return Platform.findOne({ key: 'platform' }); // two first requests raced
    throw error;
  }
}

export default mongoose.model('Platform', platformSchema);
