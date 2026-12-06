import mongoose from 'mongoose';
import { ACTIVITY_TYPES, PRIORITIES } from '../config/defaults.js';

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
  qtyLabel: { type: String, trim: true, maxlength: 30, default: '' },
  gst: { type: Boolean, default: false },
  setupFee: { type: Number, min: 0, default: 0 },
  setupLabel: { type: String, trim: true, maxlength: 40, default: '' },
  details: { type: [String], default: [] },
  note: { type: String, trim: true, maxlength: 300, default: '' },
});

const activitySchema = new mongoose.Schema({
  type: { type: String, enum: ACTIVITY_TYPES, required: true },
  text: { type: String, required: true, trim: true, maxlength: 2000 },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  metadata: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: true });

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
  quote: {
    subtotal: { type: Number, default: 0 },
    oneTime: { type: Number, default: 0 },
    taxable: { type: Number, default: 0 },
    gstRate: { type: Number, default: 18 },
    tax: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
  },
  expectedCloseDate: Date,
  nextFollowUpAt: Date,
  followUpNote: { type: String, trim: true, maxlength: 300, default: '' },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tags: [{ type: String, trim: true, lowercase: true }],
  activities: { type: [activitySchema], default: [] },
}, { timestamps: true });

leadSchema.index({ business: 1, number: 1 }, { unique: true });
leadSchema.index({ business: 1, status: 1, stage: 1, updatedAt: -1 });
leadSchema.index({ business: 1, assignedTo: 1, updatedAt: -1 });
leadSchema.index({ business: 1, nextFollowUpAt: 1 });
leadSchema.index({ business: 1, customer: 1 });
leadSchema.set('toJSON', { virtuals: true, versionKey: false });

export default mongoose.model('Lead', leadSchema);
