import mongoose from 'mongoose';
import { ACTIVITY_TYPES, PRIORITIES, QUOTATION_STATUSES } from '../config/defaults.js';
import { PAYMENT_LENGTHS, textFields } from '../lib/payment.js';
import { DISCOUNT_KINDS } from '../lib/quote.js';

// A rate included in a catalog plan (wallet, per-message, per-minute…) as quoted: the value agreed
// with this customer, and the card's value when it was quoted (listValue).
const rateSchema = new mongoose.Schema({
  label: { type: String, trim: true, maxlength: 80, default: '' },
  value: { type: String, trim: true, maxlength: 120, default: '' },
  unit: { type: String, trim: true, maxlength: 40, default: '' },
  type: { type: String, enum: ['price', 'text'], default: 'price' },
  listValue: { type: String, trim: true, maxlength: 120, default: '' },
  discount: { type: Number, min: 0, default: 0 },
  discountKind: { type: String, enum: DISCOUNT_KINDS, default: 'percent' },
}, { _id: false });

// A quote line. Catalog lines keep a copy of the product and plan as they were when quoted, so a
// later price change in the catalog never rewrites an old quote.
const itemSchema = new mongoose.Schema({
  kind: { type: String, enum: ['plan', 'addon', 'custom'], default: 'plan' },
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
  planRef: { type: String, default: '' }, // the plan or add-on id inside the product
  productName: { type: String, trim: true, maxlength: 80, default: '' },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  caption: { type: String, trim: true, maxlength: 40, default: '' },
  unit: { type: String, trim: true, maxlength: 40, default: '' },
  listPrice: { type: Number, default: null },
  price: { type: Number, min: 0, default: 0 },
  qty: { type: Number, min: 0, default: 1 },
  // A negotiated discount on this line's price × quantity: a % (0–100) or a rupee amount.
  discount: { type: Number, min: 0, default: 0 },
  discountKind: { type: String, enum: DISCOUNT_KINDS, default: 'percent' },
  qtyLabel: { type: String, trim: true, maxlength: 30, default: '' },
  gst: { type: Boolean, default: false },
  setupFee: { type: Number, min: 0, default: 0 },
  setupLabel: { type: String, trim: true, maxlength: 40, default: '' },
  details: { type: [String], default: [] },
  // A plan's rates, which can be negotiated for this customer. Their wording sits in `details` from
  // position `ratesAt`, so the quotation lists the negotiated values.
  rates: { type: [rateSchema], default: [] },
  ratesAt: { type: Number, default: 0 },
  note: { type: String, trim: true, maxlength: 300, default: '' },
});

// An extra discount on the whole quote, taken before GST (lib/quote.js computeQuote).
const quoteDiscountSchema = new mongoose.Schema({
  kind: { type: String, enum: DISCOUNT_KINDS, default: 'percent' },
  value: { type: Number, min: 0, default: 0 },
  label: { type: String, trim: true, maxlength: 60, default: '' },
}, { _id: false });

const activitySchema = new mongoose.Schema({
  type: { type: String, enum: ACTIVITY_TYPES, required: true },
  text: { type: String, required: true, trim: true, maxlength: 2000 },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  metadata: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: true });

// The lead's quotation: the words around its quote lines, where it is in the approval, and every
// approved version as it was approved (`versions`, newest last), which is what gets downloaded.
// draft → pending (waiting for the Business Admin) → approved, or changes (sent back with a note).
// Changing an approved quotation starts the next revision as a draft.
const quotationEventSchema = new mongoose.Schema({
  action: { type: String, enum: ['created', 'submitted', 'approved', 'changes', 'withdrawn', 'revised', 'reset'], required: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  at: { type: Date, default: Date.now },
  note: { type: String, trim: true, maxlength: 1000, default: '' },
  revision: { type: Number, default: 0 },
}, { _id: false });

const quotationVersionSchema = new mongoose.Schema({
  revision: { type: Number, required: true },
  approvedAt: { type: Date, required: true },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  total: { type: Number, default: 0 },
  // Everything the PDF says, as it was approved (lib/quotation.js quotationContent).
  content: { type: mongoose.Schema.Types.Mixed, required: true },
}, { _id: false });

// Lead JSON lists the versions without their content (the PDF route reads it), except what each says about
// paying and its terms: the screens show those as approved, also after the business changes its own.
quotationVersionSchema.set('toJSON', {
  transform: (doc, ret) => {
    const { content, ...version } = ret;
    if (!content) return version;
    const { payment, bank, bankDetails, terms } = content;
    return { ...version, says: { payment, bank, bankDetails, terms } };
  },
});

const quotationSchema = new mongoose.Schema({
  number: { type: Number, required: true },
  revision: { type: Number, default: 0 },
  status: { type: String, enum: QUOTATION_STATUSES, default: 'draft' },
  subject: { type: String, trim: true, maxlength: 200, default: '' },
  // Empty: the business's standard introduction (Quotation design).
  intro: { type: String, trim: true, maxlength: 2000, default: '' },
  customIntro: { type: Boolean, default: false },
  notes: { type: String, trim: true, maxlength: 2000, default: '' },
  // Off: the business's standard terms & conditions.
  customTerms: { type: Boolean, default: false },
  terms: { type: String, trim: true, maxlength: 4000, default: '' },
  // Off: the business's standard payment lines (Bank information). The account is always the business's.
  customPayment: { type: Boolean, default: false },
  payment: textFields(PAYMENT_LENGTHS),
  validityDays: { type: Number, min: 1, max: 365, default: 15 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  submittedAt: { type: Date, default: null },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  reviewNote: { type: String, trim: true, maxlength: 1000, default: '' },
  history: { type: [quotationEventSchema], default: [] },
  versions: { type: [quotationVersionSchema], default: [] },
}, { _id: false, timestamps: true });

const leadSchema = new mongoose.Schema({
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
  number: { type: Number, required: true },
  type: { type: String, enum: ['catalog', 'other'], default: 'other' },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  stage: { type: String, trim: true, lowercase: true, required: true },
  status: { type: String, enum: ['open', 'won', 'lost'], default: 'open' },
  lostReason: { type: String, trim: true, maxlength: 200, default: '' },
  closedAt: Date,
  priority: { type: String, enum: PRIORITIES, default: 'warm' },
  source: { type: String, trim: true, maxlength: 60, default: '' },
  requirement: { type: String, trim: true, maxlength: 4000, default: '' },
  value: { type: Number, min: 0, default: 0 },
  items: { type: [itemSchema], default: [] },
  discount: { type: quoteDiscountSchema, default: null },
  discountApproval: {
    status: { type: String, enum: ['not_required', 'pending', 'approved', 'rejected'], default: 'not_required' },
    snapshot: { type: String, default: '', select: false },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    requestedAt: Date,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: Date,
    reviewNote: { type: String, trim: true, maxlength: 1000, default: '' },
  },
  quote: {
    gross: { type: Number, default: 0 },
    lineDiscount: { type: Number, default: 0 },
    subtotal: { type: Number, default: 0 },
    oneTime: { type: Number, default: 0 },
    extraDiscount: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    net: { type: Number, default: 0 },
    taxable: { type: Number, default: 0 },
    gstRate: { type: Number, default: 18 },
    tax: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
  },
  quotation: { type: quotationSchema, default: null },
  expectedCloseDate: Date,
  nextFollowUpAt: Date,
  followUpNote: { type: String, trim: true, maxlength: 300, default: '' },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tags: [{ type: String, trim: true, lowercase: true }],
  activities: { type: [activitySchema], default: [] },
  // Deleted by someone in the business: hidden everywhere, kept for the Super Admin, who can restore
  // it or delete it permanently (routes/deletedLeads.js).
  deletedAt: { type: Date, default: null },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  deleteReason: { type: String, trim: true, maxlength: 300, default: '' },
}, { timestamps: true, optimisticConcurrency: true });

// Every lead query leaves out deleted leads, unless it names `deletedAt` itself (at the top of its
// filter, or of the first $match of an aggregate), as the Super Admin's deleted-leads screen does.
// Deleting queries are not filtered, so removing leads for good never leaves deleted ones behind.
const HIDE_DELETED = ['find', 'findOne', 'findOneAndUpdate', 'countDocuments', 'distinct', 'updateOne', 'updateMany', 'replaceOne'];
leadSchema.pre(HIDE_DELETED, function hideDeleted() {
  if (!Object.hasOwn(this.getFilter(), 'deletedAt')) this.where({ deletedAt: null });
});
leadSchema.pre('aggregate', function hideDeletedInAggregate() {
  const first = this.pipeline()[0]?.$match;
  if (!first || !Object.hasOwn(first, 'deletedAt')) this.pipeline().unshift({ $match: { deletedAt: null } });
});

leadSchema.index({ business: 1, number: 1 }, { unique: true });
leadSchema.index({ deletedAt: -1 }, { partialFilterExpression: { deletedAt: { $type: 'date' } } });
leadSchema.index({ business: 1, status: 1, stage: 1, updatedAt: -1 });
leadSchema.index({ business: 1, assignedTo: 1, updatedAt: -1 });
leadSchema.index({ business: 1, nextFollowUpAt: 1 });
leadSchema.index({ business: 1, customer: 1 });
leadSchema.index({ business: 1, 'quotation.status': 1, 'quotation.updatedAt': -1 });
leadSchema.index({ business: 1, 'discountApproval.status': 1, 'discountApproval.requestedAt': -1 });
leadSchema.set('toJSON', { virtuals: true, versionKey: false, transform: (_, ret) => { if (ret.discountApproval) delete ret.discountApproval.snapshot; return ret; } });

export default mongoose.model('Lead', leadSchema);
