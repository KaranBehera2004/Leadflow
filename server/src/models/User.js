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
  lastLoginAt: Date,
  // Deleted from the team (routes/users.js): hidden from Team and every picker, cannot sign in, and the
  // email is freed for a new account (the old one is kept in deletedEmail). The record stays, so past
  // lead history and closed leads still show the person's name.
  deletedAt: { type: Date, default: null },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  deletedEmail: { type: String, trim: true, lowercase: true, default: '' },
}, { timestamps: true });

userSchema.index({ business: 1, role: 1 });
userSchema.index({ business: 1, reportsTo: 1 });
userSchema.virtual('name').get(function getName() { return [this.firstName, this.lastName].filter(Boolean).join(' '); });
userSchema.set('toJSON', { virtuals: true, versionKey: false, transform: (_, ret) => { delete ret.password; return ret; } });
userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  return next();
});
userSchema.methods.comparePassword = function comparePassword(candidate) { return bcrypt.compare(candidate, this.password); };

export default mongoose.model('User', userSchema);
