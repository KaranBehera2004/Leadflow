import mongoose from 'mongoose';
import { addressSchema } from './Business.js';

const optionalUpper = (value) => {
  const clean = String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  return clean || undefined;
};

// One more number of the business (office, accounts, the owner…), with an optional name for it.
const numberSchema = new mongoose.Schema({
  number: { type: String, required: true, trim: true, maxlength: 20 },
  label: { type: String, trim: true, maxlength: 40, default: '' },
}, { _id: false });

const customerSchema = new mongoose.Schema({
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
  companyName: { type: String, trim: true, maxlength: 160, default: '' },
  contactName: { type: String, required: true, trim: true, maxlength: 120 },
  designation: { type: String, trim: true, maxlength: 80, default: '' },
  phone: { type: String, required: true, trim: true, maxlength: 20 },
  altPhone: { type: String, trim: true, maxlength: 20, default: '' },
  whatsapp: { type: String, trim: true, maxlength: 20, default: '' },
  // The business's other numbers (Business section of the form); WhatsApp can go to any of them.
  phones: { type: [numberSchema], default: [] },
  email: { type: String, trim: true, lowercase: true, maxlength: 160, default: '' },
  website: { type: String, trim: true, maxlength: 200, default: '' },
  industry: { type: String, trim: true, maxlength: 80, default: '' },
  // GST details — filled from the GSTIN when possible.
  gstin: { type: String, set: optionalUpper },
  legalName: { type: String, trim: true, maxlength: 200, default: '' },
  tradeName: { type: String, trim: true, maxlength: 200, default: '' },
  pan: { type: String, trim: true, uppercase: true, maxlength: 10, default: '' },
  constitution: { type: String, trim: true, maxlength: 80, default: '' },
  gstStatus: { type: String, trim: true, maxlength: 40, default: '' },
  gstRegisteredOn: { type: String, trim: true, maxlength: 20, default: '' },
  taxpayerType: { type: String, trim: true, maxlength: 60, default: '' },
  natureOfBusiness: { type: [String], default: [] },
  gstSource: { type: String, enum: ['', 'provider', 'customer', 'manual'], default: '' },
  address: { type: addressSchema, default: () => ({}) },
  type: { type: String, enum: ['prospect', 'customer'], default: 'prospect' },
  source: { type: String, trim: true, maxlength: 60, default: '' },
  notes: { type: String, trim: true, maxlength: 4000, default: '' },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

customerSchema.index({ business: 1, gstin: 1 }, { unique: true, partialFilterExpression: { gstin: { $type: 'string' } } });
customerSchema.index({ business: 1, phone: 1 });
customerSchema.index({ business: 1, updatedAt: -1 });
customerSchema.virtual('displayName').get(function displayName() { return this.companyName || this.tradeName || this.legalName || this.contactName; });
customerSchema.set('toJSON', { virtuals: true, versionKey: false });

export default mongoose.model('Customer', customerSchema);
