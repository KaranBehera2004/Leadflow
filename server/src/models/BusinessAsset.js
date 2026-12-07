import mongoose from 'mongoose';
import { QUOTATION_ASSETS } from '../config/defaults.js';

// Images a business puts on its quotations: its logo, the signatory's signature and the company
// stamp (PNG or JPEG, up to 1 MB each). Kept apart from the Business document, which every request
// loads, so the images are read only when a PDF is made or the design page shows them.
const businessAssetSchema = new mongoose.Schema({
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
  kind: { type: String, enum: QUOTATION_ASSETS, required: true },
  data: { type: Buffer, required: true },
  contentType: { type: String, enum: ['image/png', 'image/jpeg'], required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

businessAssetSchema.index({ business: 1, kind: 1 }, { unique: true });

export default mongoose.model('BusinessAsset', businessAssetSchema);
