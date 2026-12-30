import mongoose from 'mongoose';
import { EMAIL_REPLY_TO, EMAIL_STATUSES } from '../config/defaults.js';

// One email sent from LeadFlow (lib/sendEmail.js): what it said, who got it, and what Brevo reported about
// it afterwards. It is the only copy the team has, because it never passes through anyone's own mailbox.
// Attached files are not kept, only their names and sizes.

const personSchema = new mongoose.Schema({
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
  name: { type: String, trim: true, maxlength: 120, default: '' },
}, { _id: false });

// rank: the status's place in EMAIL_STATUSES, so a report arriving late never replaces a later one.
// noted: a problem with this address is already written in the lead's history.
const recipientSchema = new mongoose.Schema({
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 160 },
  name: { type: String, trim: true, maxlength: 120, default: '' },
  copy: { type: Boolean, default: false },
  status: { type: String, enum: EMAIL_STATUSES, default: 'sent' },
  rank: { type: Number, default: 0 },
  statusAt: { type: Date, default: null },
  reason: { type: String, trim: true, maxlength: 300, default: '' },
  noted: { type: Boolean, default: false },
}, { _id: false });

const attachmentSchema = new mongoose.Schema({
  name: { type: String, trim: true, maxlength: 160, default: '' },
  size: { type: Number, default: 0 },
  quotation: { type: String, trim: true, maxlength: 40, default: '' }, // its number, for the quotation PDF
}, { _id: false });

const emailMessageSchema = new mongoose.Schema({
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
  // What LeadFlow sent by itself: the email to the team about a new lead (lib/leadEmail.js). '' for one a person sent.
  kind: { type: String, enum: ['', 'new_lead'], default: '' },
  // From a lead, from a customer, or a test from Settings → Email (neither).
  lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', default: null },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
  // Named by the window that sends it, so pressing Send twice never sends it twice.
  requestId: { type: String, required: true, maxlength: 60 },
  from: { type: personSchema, required: true },
  replyTo: { type: personSchema, required: true },
  replyMode: { type: String, enum: EMAIL_REPLY_TO, default: 'person' },
  recipients: { type: [recipientSchema], default: [] },
  subject: { type: String, required: true, trim: true, maxlength: 200 },
  text: { type: String, required: true, maxlength: 20000 },
  html: { type: Buffer, default: null }, // how it looked, when it is more than plain text: compressed
  footer: { type: String, maxlength: 500, default: '' },
  logo: { type: mongoose.Schema.Types.ObjectId, ref: 'EmailLogo', default: null }, // the one on top of it
  attachments: { type: [attachmentSchema], default: [] },
  // unsure: Brevo did not answer in time, so it may or may not have gone.
  state: { type: String, enum: ['sending', 'sent', 'unsure'], default: 'sending' },
  messageId: { type: String, default: '' }, // Brevo's own, as it gave it: <…@…>
  sentBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  sentAt: { type: Date, default: null },
}, { timestamps: true });

emailMessageSchema.index({ business: 1, requestId: 1 }, { unique: true });
emailMessageSchema.index({ business: 1, messageId: 1 });
emailMessageSchema.index({ business: 1, customer: 1, createdAt: -1 });
emailMessageSchema.index({ lead: 1 });

export default mongoose.model('EmailMessage', emailMessageSchema);
