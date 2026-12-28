import mongoose from 'mongoose';

// A logo for the top of a business's emails (Settings → Email): a picture on its own website (link), or one
// uploaded here (data, a PNG), which mail apps load from the live LeadFlow server. Every change makes a new
// record, so an email keeps the logo it was sent with. width, height: how large it shows (lib/email.js).
// used: an email carries it, so it is never deleted.
const emailLogoSchema = new mongoose.Schema({
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
  link: { type: String, default: '' },
  data: { type: Buffer, default: null },
  width: { type: Number, required: true },
  height: { type: Number, required: true },
  used: { type: Boolean, default: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

export default mongoose.model('EmailLogo', emailLogoSchema);
