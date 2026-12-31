import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { businessUnavailable, protect } from '../middleware/auth.js';
import { validAddress } from '../lib/email.js';
import { badRequest, httpError, str, wrap } from '../lib/http.js';
import { changeNewLeadCc } from '../lib/leadEmail.js';
import { mobileFrom, signInEmail } from '../lib/members.js';
import { finishReset, linksCanGo, openResetLink, sendResetLink } from '../lib/passwordReset.js';
import { photoBody, pictureOf, removeOwnPhoto, saveOwnPhoto } from '../lib/photos.js';
import { askedFrom } from '../lib/publicAddress.js';
import Business from '../models/Business.js';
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
  photo: user.photo || '',
  photoIsOwn: Boolean(user.photoIsOwn),
  role: user.role,
  reportsTo: user.reportsTo || null,
  business: user.business?._id || user.business || null,
});

const signToken = (user) => jwt.sign({ sub: user.id, role: user.role, v: user.sessionVersion || 0 }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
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
  const [userCount, platform, passwordReset] = await Promise.all([User.estimatedDocumentCount(), getPlatform(), linksCanGo()]);
  return res.json({ setupRequired: userCount === 0, setupEnabled: Boolean(process.env.SETUP_KEY), passwordReset, ...branding(platform) });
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

// My profile. The email ID is what the person signs in with, so changing it takes their password.
router.patch('/me', protect, wrap(async (req, res) => {
  const { firstName, lastName, phone, email } = req.body;
  const emailBefore = req.user.email;
  if (firstName !== undefined) {
    if (!str(firstName)) throw badRequest('Your first name cannot be empty.');
    req.user.firstName = str(firstName, 60);
  }
  if (lastName !== undefined) req.user.lastName = str(lastName, 60);
  if (phone !== undefined) req.user.phone = mobileFrom(phone, 'Enter your mobile number.');
  if (email !== undefined) {
    const wanted = await signInEmail(email, req.user);
    if (wanted !== emailBefore) {
      const account = await User.findById(req.user._id).select('+password');
      if (!(await account.comparePassword(String(req.body.currentPassword || '')))) throw badRequest('To change your email ID, type your current password. The one typed is not correct.', { code: 'WRONG_PASSWORD' });
      req.user.email = wanted;
    }
  }
  await req.user.save();
  if (req.user.email !== emailBefore && req.user.business) await changeNewLeadCc(await Business.findById(req.user.business), emailBefore, req.user.email);
  return res.json({ user: serializeUser(req.user) });
}));

router.put('/me/photo', protect, photoBody, wrap(async (req, res) => {
  await saveOwnPhoto(req.user, pictureOf(req));
  return res.json({ user: serializeUser(await User.findById(req.user._id)) });
}));

router.delete('/me/photo', protect, wrap(async (req, res) => {
  await removeOwnPhoto(req.user);
  return res.json({ user: serializeUser(await User.findById(req.user._id)) });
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

// ---------- "Forgot password?" (lib/passwordReset.js) ----------

const MINUTE = 60000;
const limited = (words, options) => rateLimit({
  standardHeaders: true,
  legacyHeaders: false,
  ...options,
  handler: (req, res) => {
    const minutes = Math.max(1, Math.ceil((req.rateLimit.resetTime - Date.now()) / MINUTE));
    return res.status(429).json({ code: 'TOO_MANY_ATTEMPTS', message: `${words} ${minutes === 1 ? '1 minute' : `${minutes} minutes`}.` });
  },
});
// Counted for whatever address is typed, so these limits do not tell who has an account either.
const askedOften = 'A link was asked for several times. Look in your inbox and in Spam, or try again in';
const asksForOneEmail = limited(askedOften, { windowMs: 30 * MINUTE, max: 3, keyGenerator: (req) => req.body.email });
const asksFromOnePlace = limited(askedOften, { windowMs: 60 * MINUTE, max: 30 });
const wrongLinks = limited('Too many tries. Try again in', { windowMs: 15 * MINUTE, max: 40, skipSuccessfulRequests: true });

function typedEmail(req, res, next) {
  req.body.email = str(req.body.email, 200).toLowerCase();
  return validAddress(req.body.email) ? next() : next(badRequest('Type the email address you sign in with.'));
}

// The same words whether the email has an account or not, and the link is made after the answer has gone.
router.post('/forgot-password', typedEmail, asksFromOnePlace, asksForOneEmail, wrap(async (req, res) => {
  if (!(await linksCanGo())) throw httpError(409, 'Passwords cannot be reset by email yet. Ask your Business Admin to set a new one for you in Team.', { code: 'RESET_OFF' });
  res.json({ ok: true });
  sendResetLink(req.body.email, askedFrom(req))
    .then((reason) => { if (reason) console.info(`Password link not sent: ${reason}.`); })
    .catch((error) => console.error(`Password link not sent: ${error.message}`));
}));

// The link from the email: whose password it sets, and then the new password.
router.post('/reset-password/check', wrongLinks, wrap(async (req, res) => res.json(await openResetLink(req.body.token))));
router.post('/reset-password', wrongLinks, wrap(async (req, res) => res.json(await finishReset(req.body.token, req.body.password))));

export default router;
