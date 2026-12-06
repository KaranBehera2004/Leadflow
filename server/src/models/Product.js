import mongoose from 'mongoose';

// A catalog card (e.g. "WhatsApp (WABA)") with its plans and add-ons.
const lineSchema = new mongoose.Schema({
  label: { type: String, trim: true, maxlength: 80, default: '' },
  value: { type: String, trim: true, maxlength: 120, default: '' },
  unit: { type: String, trim: true, maxlength: 40, default: '' },
  type: { type: String, enum: ['price', 'text'], default: 'price' },
}, { _id: false });

const planSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  caption: { type: String, trim: true, maxlength: 40, default: '' },
  badge: { type: String, trim: true, maxlength: 30, default: '' },
  price: { type: Number, min: 0, default: null },
  unit: { type: String, trim: true, maxlength: 40, default: '' },
  gst: { type: Boolean, default: false },
  setupFee: { type: Number, min: 0, default: null },
  setupLabel: { type: String, trim: true, maxlength: 40, default: 'One-time cost' },
  qty: { type: Number, min: 0, default: 1 },
  qtyLabel: { type: String, trim: true, maxlength: 30, default: '' },
  lines: { type: [lineSchema], default: [] },
  note: { type: String, trim: true, maxlength: 300, default: '' },
});

const addOnSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  price: { type: Number, min: 0, default: null },
  unit: { type: String, trim: true, maxlength: 40, default: '' },
  gst: { type: Boolean, default: false },
  items: { type: [String], default: [] },
});

const productSchema = new mongoose.Schema({
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
  key: { type: String, trim: true, lowercase: true, default: '' },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  tagline: { type: String, trim: true, maxlength: 160, default: '' },
  icon: { type: String, trim: true, default: 'package' },
  color: { type: String, trim: true, default: '#475569' },
  note: { type: String, trim: true, maxlength: 120, default: '' },
  order: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  details: { type: [lineSchema], default: [] },
  plans: { type: [planSchema], default: [] },
  addOns: { type: [addOnSchema], default: [] },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

productSchema.index({ business: 1, order: 1 });
productSchema.set('toJSON', { virtuals: true, versionKey: false });

export default mongoose.model('Product', productSchema);
