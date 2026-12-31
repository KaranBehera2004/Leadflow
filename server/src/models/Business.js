import mongoose from 'mongoose';
import {
  DEFAULT_CATALOG_SETTINGS, DEFAULT_FEATURES, DEFAULT_LOST_REASONS, DEFAULT_QUOTATION_SETTINGS, DEFAULT_RULES, DEFAULT_SOURCES, DEFAULT_STAGES,
  EMAIL_REPLY_TO, FEATURE_KEYS, LOGO_SIZES, NEW_LEAD_EMAIL, QUOTATION_APPROVAL, QUOTATION_COLUMNS, QUOTATION_DENSITIES, QUOTATION_PAPERS, QUOTATION_TEMPLATES, RULE_KEYS,
  SUBSCRIPTION_STATUSES, TEMPLATE_FIELD_KEYS, clone,
} from '../config/defaults.js';
import { BANK_LENGTHS, PAYMENT_LENGTHS, textFields } from '../lib/payment.js';

const stageSchema = new mongoose.Schema({
  key: { type: String, required: true, trim: true, lowercase: true },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  color: { type: String, default: '#64748b' },
  order: { type: Number, required: true },
  isWon: { type: Boolean, default: false },
}, { _id: false });

// Where one WhatsApp template's blanks take their values from, saved by an Admin for the whole team
// (Send WhatsApp → Template → Save for the team). blanks/headerBlanks: { '0': { field, text } }, key
// counted from 0 as the WhatsApp app takes it; text is the value of a 'custom' field.
const templateFieldsSchema = new mongoose.Schema({
  templateId: { type: String, required: true, trim: true, maxlength: 120 },
  name: { type: String, trim: true, maxlength: 120, default: '' },
  blanks: { type: mongoose.Schema.Types.Mixed, default: {} },
  headerBlanks: { type: mongoose.Schema.Types.Mixed, default: {} },
  savedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  savedAt: { type: Date, default: null },
}, { _id: false });
export { TEMPLATE_FIELD_KEYS };

// The business's JustConnect WhatsApp account (Settings → WhatsApp): an API key made there, kept
// encrypted, and the number messages go from. `numbers` are the ones the key may use, as last checked.
const whatsappNumberSchema = new mongoose.Schema({
  id: { type: String, required: true },
  phone: { type: String, default: '' },
  name: { type: String, default: '' },
}, { _id: false });

const whatsappSchema = new mongoose.Schema({
  apiKey: { type: String, default: '' },
  keyPrefix: { type: String, default: '' },
  account: { type: String, default: '' },
  numbers: { type: [whatsappNumberSchema], default: [] },
  numberId: { type: String, default: '' },
  connectedAt: { type: Date, default: null },
  connectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { _id: false });

// The business's Brevo account, which sends its emails (Settings → Email): the API key, kept encrypted,
// and the addresses emails may come from. webhook: where Brevo reports deliveries to, once this server
// has a public address (routes/email.js); only a hash of the secret in that address is kept.
const emailSenderSchema = new mongoose.Schema({
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
  name: { type: String, trim: true, maxlength: 70, default: '' },
}, { _id: false });

const emailSchema = new mongoose.Schema({
  apiKey: { type: String, default: '' },
  keyHint: { type: String, default: '' },
  account: { type: String, trim: true, maxlength: 120, default: '' },
  senders: { type: [emailSenderSchema], default: [] },
  defaultSender: { type: String, trim: true, lowercase: true, default: '' },
  webhook: {
    id: { type: Number, default: null },
    tokenHash: { type: String, default: '' },
    triedAt: { type: Date, default: null },
  },
  connectedAt: { type: Date, default: null },
  connectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { _id: false });

// The key HRMS (JustConnect HR) reads this business with (Settings → HRMS, routes/hrms.js). Only a hash of it
// is kept, and it is never loaded with the business; hint is how the key starts, to recognise it.
const hrmsSchema = new mongoose.Schema({
  keyHash: { type: String, select: false }, // no default: one would be saved over the hash that was not loaded
  hint: { type: String, default: '' },
  createdAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  lastUsedAt: { type: Date, default: null },
}, { _id: false });

const emailTemplateSchema = new mongoose.Schema({
  id: { type: String, required: true, trim: true, maxlength: 40 },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  subject: { type: String, trim: true, maxlength: 200, default: '' },
  body: { type: String, trim: true, maxlength: 10000, default: '' },
  quotation: { type: Boolean, default: false },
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

// How the quotation PDF looks and who approves quotations (Business Admin → Quotation design).
// Images (logo, signature, stamp) are in BusinessAsset; `assets` holds when each was uploaded (0: none).
const Q = DEFAULT_QUOTATION_SETTINGS;
const text = (max, fallback) => ({ type: String, trim: true, maxlength: max, default: fallback });
const flag = (fallback) => ({ type: Boolean, default: fallback });
const quotationSettingsSchema = new mongoose.Schema({
  template: { type: String, enum: QUOTATION_TEMPLATES, default: Q.template },
  accent: text(7, Q.accent),
  paper: { type: String, enum: QUOTATION_PAPERS, default: Q.paper },
  density: { type: String, enum: QUOTATION_DENSITIES, default: Q.density },
  title: text(40, Q.title),
  numberPrefix: text(12, Q.numberPrefix),
  logoSize: { type: String, enum: LOGO_SIZES, default: Q.logoSize },
  showBusinessName: flag(Q.showBusinessName),
  showAddress: flag(Q.showAddress),
  showContact: flag(Q.showContact),
  showGstin: flag(Q.showGstin),
  customerHeading: text(40, Q.customerHeading),
  showAttention: flag(Q.showAttention),
  showCustomerGstin: flag(Q.showCustomerGstin),
  showSubject: flag(Q.showSubject),
  intro: text(2000, Q.intro),
  columns: booleans(QUOTATION_COLUMNS, Q.columns),
  hsnCode: text(20, Q.hsnCode),
  showItemDetails: flag(Q.showItemDetails),
  splitGst: flag(Q.splitGst),
  showAmountInWords: flag(Q.showAmountInWords),
  showTerms: flag(Q.showTerms),
  showBank: flag(Q.showBank),
  closing: text(300, Q.closing),
  signatoryName: text(80, Q.signatoryName),
  signatoryTitle: text(80, Q.signatoryTitle),
  showSignature: flag(Q.showSignature),
  footerNote: text(200, Q.footerNote),
  showPageNumbers: flag(Q.showPageNumbers),
  approval: { type: String, enum: QUOTATION_APPROVAL, default: Q.approval },
  approvalFor: { type: String, enum: QUOTATION_APPROVAL.filter((who) => who !== 'none'), default: Q.approvalFor },
  moveStages: flag(Q.moveStages),
  assets: {
    logo: { type: Number, default: 0 },
    signature: { type: Number, default: 0 },
    stamp: { type: Number, default: 0 },
  },
}, { _id: false });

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
    // "Bank information" on a quotation: how customers pay, the account they pay into, and anything else about it.
    payment: textFields(PAYMENT_LENGTHS, DEFAULT_CATALOG_SETTINGS.payment),
    bank: textFields(BANK_LENGTHS),
    bankDetails: { type: String, trim: true, maxlength: 2000, default: '' },
  },
  quotationSettings: { type: quotationSettingsSchema, default: () => ({}) },
  pipelineStages: { type: [stageSchema], default: () => clone(DEFAULT_STAGES) },
  sources: { type: [String], default: () => [...DEFAULT_SOURCES] },
  lostReasons: { type: [String], default: () => [...DEFAULT_LOST_REASONS] },
  counters: {
    lead: { type: Number, default: 0 },
    quotation: { type: Number, default: 0 },
  },
  whatsapp: { type: whatsappSchema, default: null },
  // Kept apart from the connection, so changing the key or reconnecting keeps them.
  whatsappTemplateFields: { type: [templateFieldsSchema], default: [] },
  email: { type: emailSchema, default: null },
  // Kept apart from the connection too. footer: the small line under every email; null writes it from the
  // business profile. logo: the picture on top (models/EmailLogo.js). newLead: who gets the email about a new
  // lead; newLeadCc: the addresses that get a copy of it. emailTemplates: unset until the business changes the
  // ready ones (config/defaults.js).
  emailOptions: {
    replyTo: { type: String, enum: EMAIL_REPLY_TO, default: 'person' },
    footer: { type: String, trim: true, maxlength: 500, default: null },
    logo: { type: mongoose.Schema.Types.ObjectId, ref: 'EmailLogo', default: null },
    newLead: booleans(Object.keys(NEW_LEAD_EMAIL), NEW_LEAD_EMAIL),
    newLeadCc: { type: [{ type: String, trim: true, lowercase: true, maxlength: 160 }], default: [] },
  },
  emailTemplates: { type: [emailTemplateSchema], default: undefined },
  hrms: { type: hrmsSchema, default: null },
}, { timestamps: true });

businessSchema.set('toJSON', { virtuals: true, versionKey: false });

export default mongoose.model('Business', businessSchema);
