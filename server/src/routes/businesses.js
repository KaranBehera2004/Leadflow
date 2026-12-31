import { Router } from 'express';
import { SUBSCRIPTION_STATUSES, clone } from '../config/defaults.js';
import { allowRoles, protect } from '../middleware/auth.js';
import { checkedCatalogSettings, pickFeatures, pickProfile, pickRules, workspaceView } from '../lib/business.js';
import { loadJustConnect } from '../lib/catalog.js';
import { badRequest, isId, notFound, num, str, wrap } from '../lib/http.js';
import { mobileFrom } from '../lib/members.js';
import Business from '../models/Business.js';
import Customer from '../models/Customer.js';
import Lead from '../models/Lead.js';
import { getPlatform } from '../models/Platform.js';
import Product from '../models/Product.js';
import User from '../models/User.js';

const router = Router();
router.use(protect, allowRoles('super_admin'));

const slugify = (value = '') => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'business';

async function statsFor(ids) {
  const [members, leads, customers, products] = await Promise.all([
    User.aggregate([{ $match: { business: { $in: ids }, deletedAt: null } }, { $group: { _id: '$business', total: { $sum: 1 }, active: { $sum: { $cond: ['$isActive', 1, 0] } } } }]),
    Lead.aggregate([{ $match: { business: { $in: ids } } }, {
      $group: {
        _id: '$business',
        total: { $sum: 1 },
        open: { $sum: { $cond: [{ $eq: ['$status', 'open'] }, 1, 0] } },
        openValue: { $sum: { $cond: [{ $eq: ['$status', 'open'] }, '$value', 0] } },
        won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
        wonValue: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, '$value', 0] } },
        lastLeadAt: { $max: '$createdAt' },
      },
    }]),
    Customer.aggregate([{ $match: { business: { $in: ids } } }, { $group: { _id: '$business', total: { $sum: 1 } } }]),
    Product.aggregate([{ $match: { business: { $in: ids } } }, { $group: { _id: '$business', total: { $sum: 1 } } }]),
  ]);
  const index = (rows) => Object.fromEntries(rows.map((row) => [String(row._id), row]));
  const [m, l, c, p] = [index(members), index(leads), index(customers), index(products)];
  return (id) => {
    const key = String(id);
    return {
      members: m[key]?.active || 0,
      membersTotal: m[key]?.total || 0,
      leads: l[key]?.total || 0,
      openLeads: l[key]?.open || 0,
      openValue: l[key]?.openValue || 0,
      wonLeads: l[key]?.won || 0,
      wonValue: l[key]?.wonValue || 0,
      lastLeadAt: l[key]?.lastLeadAt || null,
      customers: c[key]?.total || 0,
      products: p[key]?.total || 0,
    };
  };
}

router.get('/', wrap(async (req, res) => {
  const businesses = await Business.find().sort({ createdAt: -1 });
  const stats = await statsFor(businesses.map((business) => business._id));
  return res.json({ businesses: businesses.map((business) => ({ ...workspaceView(business), stats: stats(business._id) })) });
}));

router.post('/', wrap(async (req, res) => {
  const { template = 'blank', admin } = req.body;
  const profile = pickProfile({ ...req.body, name: req.body.name ?? '' });
  if (!profile.name) throw badRequest('Enter the business name.');

  let adminInput = null;
  if (admin && (admin.email || admin.firstName || admin.password)) {
    adminInput = { firstName: str(admin.firstName, 60), lastName: str(admin.lastName, 60), email: str(admin.email, 160).toLowerCase(), password: String(admin.password || '') };
    if (!adminInput.firstName || !adminInput.email) throw badRequest('Enter the Business Admin\'s name and email, or leave that section empty.');
    adminInput.phone = mobileFrom(admin.phone, 'Enter the Business Admin\'s mobile number.');
    if (adminInput.password.length < 8) throw badRequest('The Business Admin\'s password needs at least 8 characters.');
    if (await User.exists({ email: adminInput.email })) throw badRequest('Another account already uses the Business Admin\'s email address.');
  }

  const platform = await getPlatform();
  const { defaults } = platform.toObject();
  const baseSlug = slugify(req.body.slug || profile.name);
  let slug = baseSlug;
  for (let n = 2; await Business.exists({ slug }); n += 1) slug = `${baseSlug}-${n}`;

  const business = await Business.create({
    ...profile,
    slug,
    plan: str(req.body.plan, 40) || 'starter',
    subscriptionStatus: SUBSCRIPTION_STATUSES.includes(req.body.subscriptionStatus) ? req.body.subscriptionStatus : 'trial',
    limits: {
      users: Math.round(num(req.body.limits?.users, { min: 1, max: 100000 }) ?? defaults.userLimit ?? 25),
      leads: Math.round(num(req.body.limits?.leads, { min: 1, max: 10000000 }) ?? defaults.leadLimit ?? 10000),
    },
    features: { ...defaults.features, ...pickFeatures(req.body.features) },
    rules: { ...defaults.rules, ...pickRules(req.body.rules) },
    catalogSettings: { gstRate: defaults.gstRate ?? 18 },
    pipelineStages: clone([...defaults.stages].sort((a, b) => a.order - b.order)),
    sources: [...defaults.sources],
    lostReasons: [...defaults.lostReasons],
  });

  try {
    if (template === 'justconnect') await loadJustConnect(business, { actor: req.user._id });
    if (adminInput) await User.create({ ...adminInput, role: 'business_admin', business: business._id });
  } catch (error) {
    await Product.deleteMany({ business: business._id });
    await business.deleteOne();
    throw error;
  }
  const stats = await statsFor([business._id]);
  return res.status(201).json({ business: { ...workspaceView(business), stats: stats(business._id) } });
}));

router.get('/:id', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Business not found.');
  const business = await Business.findById(req.params.id);
  if (!business) throw notFound('Business not found.');
  const [stats, members] = await Promise.all([
    statsFor([business._id]),
    User.find({ business: business._id, deletedAt: null }).sort({ role: 1, firstName: 1 }),
  ]);
  return res.json({ business: { ...workspaceView(business), stats: stats(business._id) }, members });
}));

router.patch('/:id', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Business not found.');
  const business = await Business.findById(req.params.id);
  if (!business) throw notFound('Business not found.');
  const body = req.body;
  business.set(pickProfile(body));
  if (body.plan !== undefined) business.plan = str(body.plan, 40) || 'starter';
  if (body.subscriptionStatus !== undefined) {
    if (!SUBSCRIPTION_STATUSES.includes(body.subscriptionStatus)) throw badRequest('Unknown subscription status.');
    business.subscriptionStatus = body.subscriptionStatus;
  }
  if (typeof body.isActive === 'boolean') business.isActive = body.isActive;
  if (body.limits?.users !== undefined) business.set('limits.users', Math.round(num(body.limits.users, { min: 1, max: 100000 }) ?? business.limits.users));
  if (body.limits?.leads !== undefined) business.set('limits.leads', Math.round(num(body.limits.leads, { min: 1, max: 10000000 }) ?? business.limits.leads));
  Object.entries(pickFeatures(body.features)).forEach(([key, value]) => business.set(`features.${key}`, value));
  Object.entries(pickRules(body.rules)).forEach(([key, value]) => business.set(`rules.${key}`, value));
  Object.entries(checkedCatalogSettings(body.catalogSettings)).forEach(([key, value]) => business.set(`catalogSettings.${key}`, value));
  await business.save();
  const stats = await statsFor([business._id]);
  return res.json({ business: { ...workspaceView(business), stats: stats(business._id) } });
}));

export default router;
