import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { businessUnavailable, protect } from '../middleware/auth.js';
import { badRequest, str, wrap } from '../lib/http.js';
import { getPlatform } from '../models/Platform.js';
import User from '../models/User.js';

const router = Router();
const signInLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many sign-in attempts. Please wait a few minutes and try again.' } });

export const serializeUser = (user) => ({
  _id: user._id,
  id: user.id,
  firstName: user.firstName,
  lastName: user.lastName,
  name: user.name,
  email: user.email,
  phone: user.phone || '',
  role: user.role,
  reportsTo: user.reportsTo || null,
  business: user.business?._id || user.business || null,
});

const signToken = (user) => jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
const branding = (platform) => ({ appName: platform.appName, accent: platform.accent });

router.post('/login', signInLimiter, wrap(async (req, res) => {
  const email = str(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || '');
  if (!email || !password) throw badRequest('Enter your email and password.');
  const user = await User.findOne({ email }).select('+password').populate('business', 'name isActive subscriptionStatus');
  if (!user || !user.isActive || !(await user.comparePassword(password))) return res.status(401).json({ message: 'That email and password do not match an active account.' });
  if (user.role !== 'super_admin') {
    if (!user.business) return res.status(403).json({ message: 'Your account is not part of a business yet. Ask your Super Admin to add you.' });
    if (businessUnavailable(user.business)) return res.status(403).json({ message: 'Your business workspace is currently unavailable. Please contact your Super Admin.' });
  }
  user.lastLoginAt = new Date();
  await user.save();
  return res.json({ token: signToken(user), user: serializeUser(user) });
}));

router.get('/setup-status', wrap(async (req, res) => {
  const [userCount, platform] = await Promise.all([User.estimatedDocumentCount(), getPlatform()]);
  return res.json({ setupRequired: userCount === 0, setupEnabled: Boolean(process.env.SETUP_KEY), ...branding(platform) });
}));

router.post('/bootstrap', signInLimiter, wrap(async (req, res) => {
  const { firstName, lastName, email, password, setupKey } = req.body;
  if (!process.env.SETUP_KEY) return res.status(503).json({ message: 'First-time setup is off. Add SETUP_KEY to server/.env and restart the server.' });
  if (setupKey !== process.env.SETUP_KEY) return res.status(403).json({ message: 'That setup key is not correct.' });
  if (await User.exists({})) return res.status(409).json({ message: 'The Super Admin already exists. Please sign in.' });
  if (!str(firstName) || !str(email)) throw badRequest('Enter a name and an email address.');
  if (String(password || '').length < 8) throw badRequest('Use a password of at least 8 characters.');
  const user = await User.create({ firstName, lastName, email, password, role: 'super_admin' });
  return res.status(201).json({ token: signToken(user), user: serializeUser(user) });
}));

router.get('/me', protect, wrap(async (req, res) => {
  const platform = await getPlatform();
  return res.json({ user: serializeUser(req.user), platform: branding(platform) });
}));

router.patch('/me', protect, wrap(async (req, res) => {
  const { firstName, lastName, phone } = req.body;
  if (firstName !== undefined) {
    if (!str(firstName)) throw badRequest('Your first name cannot be empty.');
    req.user.firstName = str(firstName, 60);
  }
  if (lastName !== undefined) req.user.lastName = str(lastName, 60);
  if (phone !== undefined) req.user.phone = str(phone, 20);
  await req.user.save();
  return res.json({ user: serializeUser(req.user) });
}));

router.post('/password', protect, wrap(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(String(currentPassword || '')))) throw badRequest('Your current password is not correct.');
  if (String(newPassword || '').length < 8) throw badRequest('Use a new password of at least 8 characters.');
  user.password = newPassword;
  await user.save();
  return res.json({ ok: true });
}));

export default router;
