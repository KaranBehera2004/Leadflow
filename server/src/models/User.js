import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { ROLES } from '../config/defaults.js';

export { ROLES };

const userSchema = new mongoose.Schema({
  firstName: { type: String, required: true, trim: true, maxlength: 60 },
  lastName: { type: String, trim: true, maxlength: 60, default: '' },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true },
  phone: { type: String, trim: true, maxlength: 20, default: '' },
  password: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, required: true, default: 'agent' },
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', default: null },
  reportsTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  isActive: { type: Boolean, default: true },
  // The address of their profile photo (models/MemberPhoto.js); empty: they have none, so their initials show.
  // photoIsOwn: it was added in LeadFlow, not sent by HRMS.
  photo: { type: String, default: '' },
  photoIsOwn: { type: Boolean, default: false },
  lastLoginAt: Date,
  // Deleted from the team (routes/users.js): hidden from Team and every picker, cannot sign in, and the
  // email is freed for a new account (the old one is kept in deletedEmail). The record stays, so past
  // lead history and closed leads still show the person's name.
  deletedAt: { type: Date, default: null },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  deletedEmail: { type: String, trim: true, lowercase: true, default: '' },
  // "Forgot password?" (lib/passwordReset.js): a hash of the newest link sent to this person, and when it ends.
  resetHash: { type: String, select: false },
  resetUntil: { type: Date, select: false },
  // One up with every password chosen through such a link. A sign-in carries the number it was made with, so
  // the ones from before end (middleware/auth.js).
  sessionVersion: { type: Number, default: 0 },
}, { timestamps: true });

userSchema.index({ business: 1, role: 1 });
userSchema.index({ business: 1, reportsTo: 1 });
userSchema.virtual('name').get(function getName() { return [this.firstName, this.lastName].filter(Boolean).join(' '); });
userSchema.set('toJSON', { virtuals: true, versionKey: false, transform: (_, ret) => {
  for (const key of ['password', 'resetHash', 'resetUntil', 'sessionVersion']) delete ret[key];
  return ret;
} });
userSchema.statics.hashPassword = (password) => bcrypt.hash(password, 12);
userSchema.pre('save', async function hashPassword(next) {
  // A reset link sent earlier ends with the password or the email address it was sent for.
  if (!this.isNew && (this.isModified('password') || this.isModified('email'))) {
    for (const key of ['resetHash', 'resetUntil']) { this.set(key, undefined); this.markModified(key); }
  }
  if (!this.isModified('password')) return next();
  this.password = await this.constructor.hashPassword(this.password);
  return next();
});
userSchema.methods.comparePassword = function comparePassword(candidate) { return bcrypt.compare(candidate, this.password); };

export default mongoose.model('User', userSchema);
