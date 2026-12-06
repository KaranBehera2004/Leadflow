import mongoose from 'mongoose';

// GST provider answers, kept so the same GSTIN is not paid for twice within Platform → GST → cache days.
const gstRecordSchema = new mongoose.Schema({
  gstin: { type: String, required: true, unique: true },
  provider: { type: String, default: '' },
  data: { type: mongoose.Schema.Types.Mixed, required: true },
  fetchedAt: { type: Date, default: Date.now },
});

export default mongoose.model('GstRecord', gstRecordSchema);
