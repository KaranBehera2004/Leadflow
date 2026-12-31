import { Router } from 'express';
import mongoose from 'mongoose';
import { ACCENTS } from '../config/defaults.js';
import { allowRoles, protect } from '../middleware/auth.js';
import { normalizeStages, pickFeatures, pickList, pickRules } from '../lib/business.js';
import { inspectGstin } from '../lib/gstin.js';
import { badRequest, num, str, wrap } from '../lib/http.js';
import { choosePasswordEmail, passwordEmailView, testPasswordEmail } from '../lib/passwordReset.js';
import { askedFrom } from '../lib/publicAddress.js';
import { decryptSecret, encryptSecret, maskSecret } from '../lib/secrets.js';
import Business from '../models/Business.js';
import Customer from '../models/Customer.js';
import Lead from '../models/Lead.js';
import { getPlatform } from '../models/Platform.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import { fetchTaxpayer, providerReady } from '../services/gstLookup.js';

const router = Router();
router.use(protect, allowRoles('super_admin'));

// Where the data lives, without ever showing the connection string or its password.
export function databaseInfo() {
  const { host = '', name = '', readyState } = mongoose.connection;
  const kind = /mongodb\.net$/i.test(host) ? 'atlas' : /^(127\.0\.0\.1|localhost|::1)$/i.test(host) ? 'local' : 'server';
  return { host, name, kind, connected: readyState === 1 };
}

function platformView(platform) {
  const plain = platform.toObject();
  const gst = plain.gst || {};
  const secret = decryptSecret(gst.clientSecret);
  const apiKey = decryptSecret(gst.apiKey);
  return {
    appName: plain.appName,
    accent: plain.accent,
    defaults: { ...plain.defaults, stages: [...(plain.defaults?.stages || [])].sort((a, b) => a.order - b.order) },
    gst: {
      provider: gst.provider,
      environment: gst.environment,
      clientId: gst.clientId,
      hasClientSecret: Boolean(secret),
      clientSecretMask: maskSecret(secret),
      url: gst.url,
      method: gst.method,
      headerName: gst.headerName,
      headerValue: gst.headerValue,
      bodyTemplate: gst.bodyTemplate,
      hasApiKey: Boolean(apiKey),
      apiKeyMask: maskSecret(apiKey),
      cacheDays: gst.cacheDays,
      ready: providerReady(gst),
    },
  };
}

router.get('/', wrap(async (req, res) => {
  const platform = await getPlatform();
  const [businesses, users, leads, customers, products] = await Promise.all([
    Business.estimatedDocumentCount(), User.estimatedDocumentCount(), Lead.countDocuments(),
    Customer.estimatedDocumentCount(), Product.estimatedDocumentCount(),
  ]);
  return res.json({
    platform: platformView(platform),
    system: { database: databaseInfo(), counts: { businesses, users, leads, customers, products }, node: process.version, environment: process.env.NODE_ENV || 'development' },
  });
}));

router.patch('/', wrap(async (req, res) => {
  const platform = await getPlatform();
  const { appName, accent, defaults, gst } = req.body;
  if (appName !== undefined) platform.appName = str(appName, 40) || 'LeadFlow';
  if (accent !== undefined) {
    if (!ACCENTS.includes(accent)) throw badRequest('Choose one of the listed colours.');
    platform.accent = accent;
  }
  if (defaults) {
    if (defaults.stages !== undefined) platform.defaults.stages = normalizeStages(defaults.stages);
    if (defaults.sources !== undefined) platform.defaults.sources = pickList(defaults.sources);
    if (defaults.lostReasons !== undefined) platform.defaults.lostReasons = pickList(defaults.lostReasons);
    if (defaults.features) Object.entries(pickFeatures(defaults.features)).forEach(([key, value]) => platform.set(`defaults.features.${key}`, value));
    if (defaults.rules) Object.entries(pickRules(defaults.rules)).forEach(([key, value]) => platform.set(`defaults.rules.${key}`, value));
    if (defaults.gstRate !== undefined) platform.defaults.gstRate = num(defaults.gstRate, { max: 100 }) ?? 18;
    if (defaults.userLimit !== undefined) platform.defaults.userLimit = Math.round(num(defaults.userLimit, { min: 1, max: 100000 }) ?? 25);
    if (defaults.leadLimit !== undefined) platform.defaults.leadLimit = Math.round(num(defaults.leadLimit, { min: 1, max: 10000000 }) ?? 10000);
  }
  if (gst) {
    if (gst.provider !== undefined) {
      if (!['none', 'gstincheck', 'cashfree', 'custom'].includes(gst.provider)) throw badRequest('Unknown GST provider.');
      platform.gst.provider = gst.provider;
    }
    if (gst.environment !== undefined) platform.gst.environment = gst.environment === 'sandbox' ? 'sandbox' : 'production';
    if (gst.clientId !== undefined) platform.gst.clientId = str(gst.clientId, 200);
    if (gst.clientSecret) platform.gst.clientSecret = encryptSecret(str(gst.clientSecret, 500));
    if (gst.clearClientSecret) platform.gst.clientSecret = '';
    if (gst.url !== undefined) {
      const url = str(gst.url, 500);
      if (url && !/^https?:\/\//i.test(url)) throw badRequest('The GST service URL must start with https://');
      platform.gst.url = url;
    }
    if (gst.method !== undefined) platform.gst.method = gst.method === 'POST' ? 'POST' : 'GET';
    if (gst.headerName !== undefined) platform.gst.headerName = str(gst.headerName, 80);
    if (gst.headerValue !== undefined) platform.gst.headerValue = str(gst.headerValue, 300) || '{key}';
    if (gst.bodyTemplate !== undefined) platform.gst.bodyTemplate = str(gst.bodyTemplate, 1000);
    if (gst.apiKey) platform.gst.apiKey = encryptSecret(str(gst.apiKey, 500));
    if (gst.clearApiKey) platform.gst.apiKey = '';
    if (gst.cacheDays !== undefined) platform.gst.cacheDays = Math.round(num(gst.cacheDays, { max: 365 }) ?? 30);
  }
  await platform.save();
  return res.json({ platform: platformView(platform) });
}));

// Which address the links of "Forgot password?" come from (lib/passwordReset.js).
router.get('/password-email', wrap(async (req, res) => res.json({ passwordEmail: await passwordEmailView(await getPlatform()) })));
router.put('/password-email', wrap(async (req, res) => {
  const platform = await getPlatform();
  await choosePasswordEmail(platform, req.body.chosen);
  return res.json({ passwordEmail: await passwordEmailView(platform) });
}));
router.post('/password-email/test', wrap(async (req, res) => {
  await testPasswordEmail(await getPlatform(), req.user, req.body.chosen, askedFrom(req));
  return res.json({ to: req.user.email });
}));

// Calls the provider directly (no cache) so the Super Admin can see the set-up works.
router.post('/gst-test', wrap(async (req, res) => {
  const check = inspectGstin(req.body.gstin);
  if (!check.valid) throw badRequest(check.message);
  const platform = await getPlatform();
  try {
    const { data, raw } = await fetchTaxpayer(check.gstin, platform.gst);
    return res.json({ ok: true, check, data, raw: JSON.stringify(raw, null, 2).slice(0, 4000) });
  } catch (error) {
    return res.status(200).json({ ok: false, check, message: error.message, raw: error.extra?.raw ? JSON.stringify(error.extra.raw, null, 2).slice(0, 4000) : '' });
  }
}));

export default router;
