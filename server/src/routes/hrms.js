import crypto from 'node:crypto';
import { Router } from 'express';
import { ROLE_NAMES } from '../config/defaults.js';
import { businessUnavailable, protect, workspace } from '../middleware/auth.js';
import { isOwner } from '../lib/access.js';
import { quotationSettingsOf } from '../lib/business.js';
import { badRequest, dayRange, escapeRegex, forbidden, isId, monthStart, notFound, str, wrap } from '../lib/http.js';
import { photoAt, photoBody, pictureOf, removeHrmsPhotos, saveHrmsPhoto } from '../lib/photos.js';
import { numberText, personName } from '../lib/quotation.js';
import { discountText, lineAmount } from '../lib/quote.js';
import Business from '../models/Business.js';
import Customer from '../models/Customer.js';
import Lead from '../models/Lead.js';
import MemberPhoto from '../models/MemberPhoto.js';
import User from '../models/User.js';

// HRMS (JustConnect HR) shows each employee's sales on their page there, and gives the team its profile photos
// here. It does both with a key the Business Admin makes in Settings → HRMS. The key opens the routes below and
// nothing else: it reads its own business, and the photos are all it can change.

const KEY = /^lf_hr_[a-f0-9]{48}$/;
const hashOf = (key) => crypto.createHash('sha256').update(key).digest('hex');
const PEOPLE = 'firstName lastName role';

// ---------- The key (Settings → HRMS) ----------

export const hrmsKeyRoutes = Router();
hrmsKeyRoutes.use(protect, workspace, (req, res, next) => (isOwner(req.user) ? next() : next(forbidden('Only the Business Admin can change the HRMS key.'))));

async function keyView(id) {
  const team = { business: id, isActive: true };
  const [{ hrms }, people, photos] = await Promise.all([
    Business.findById(id).select('hrms').populate('hrms.createdBy', PEOPLE),
    User.countDocuments(team),
    User.countDocuments({ ...team, photo: { $nin: ['', null] } }),
  ]);
  if (!hrms) return { made: false };
  return { made: true, hint: hrms.hint, createdAt: hrms.createdAt, createdBy: personName(hrms.createdBy), lastUsedAt: hrms.lastUsedAt, people, photos };
}

hrmsKeyRoutes.get('/', wrap(async (req, res) => res.json({ key: await keyView(req.business._id) })));

// A new key takes the place of the one before it. It is in this answer only: a hash of it is kept.
hrmsKeyRoutes.post('/', wrap(async (req, res) => {
  const secret = `lf_hr_${crypto.randomBytes(24).toString('hex')}`;
  const hrms = { keyHash: hashOf(secret), hint: secret.slice(0, 10), createdAt: new Date(), createdBy: req.user._id, lastUsedAt: null };
  await Business.updateOne({ _id: req.business._id }, { $set: { hrms } });
  return res.status(201).json({ key: await keyView(req.business._id), secret });
}));

// Without a key HRMS can no longer change or take back the photos it gave, so they go with it.
hrmsKeyRoutes.delete('/', wrap(async (req, res) => {
  await Business.updateOne({ _id: req.business._id }, { $set: { hrms: null } });
  await removeHrmsPhotos(req.business._id);
  return res.json({ key: { made: false } });
}));

// ---------- What HRMS reads with it ----------

const router = Router();

router.use(wrap(async (req, res, next) => {
  const key = (req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const business = KEY.test(key) ? await Business.findOne({ 'hrms.keyHash': hashOf(key) }) : null;
  if (!business) return res.status(401).json({ code: 'HRMS_KEY', message: 'This key does not work. Make a new one in LeadFlow → Settings → HRMS.' });
  if (businessUnavailable(business)) return res.status(403).json({ code: 'BUSINESS_UNAVAILABLE', message: 'This business is not active in LeadFlow.' });
  req.business = business;
  // "Last used" is written once a minute at most.
  if (!(business.hrms.lastUsedAt > Date.now() - 60000)) {
    await Business.updateOne({ _id: business._id, hrms: { $ne: null } }, { $set: { 'hrms.lastUsedAt': new Date() } }, { timestamps: false });
  }
  return next();
}));

const sum = (value) => ({ $sum: value });
const when = (condition, value = 1) => ({ $cond: [condition, value, 0] });
const is = (field, value) => ({ $eq: [`$${field}`, value] });
const customerName = (customer) => customer?.companyName || customer?.tradeName || customer?.legalName || customer?.contactName || '';
const leadNumber = (number) => `LD-${String(number || 0).padStart(4, '0')}`;

// What is one person's: the leads they own (assigned to them, as on the Team and Reports pages), the customers
// they look after, added or have a lead with, and the quotations on their leads or made by them.
const leadsOf = (req) => ({ business: req.business._id, assignedTo: req.member._id });
const addedBy = (req) => ({ business: req.business._id, createdBy: req.member._id });
const quotationsOf = (req) => ({ business: req.business._id, quotation: { $ne: null }, $or: [{ assignedTo: req.member._id }, { 'quotation.createdBy': req.member._id }] });
const followUpsOf = (req) => ({ ...leadsOf(req), status: 'open', nextFollowUpAt: { $ne: null } });
const customersOf = async (req) => ({
  business: req.business._id,
  $or: [{ owner: req.member._id }, { createdBy: req.member._id }, { _id: { $in: await Lead.distinct('customer', leadsOf(req)) } }],
});

// The parts of LeadFlow this business has switched on (Plan & features).
const sectionsOf = ({ features }) => ({ customers: features?.customers !== false, quotations: features?.catalog === true, followUps: features?.followUps !== false });

const memberView = (user, manager) => ({
  id: String(user._id), name: personName(user), email: user.email, phone: user.phone || '', role: user.role, roleName: ROLE_NAMES[user.role] || user.role,
  isActive: user.isActive, manager: personName(manager), lastLoginAt: user.lastLoginAt || null, joinedAt: user.createdAt,
});

function pageOf(req, usual = 20) {
  const limit = Math.min(Math.max(Number(req.query.limit) || usual, 1), 100);
  const page = Math.max(Math.floor(Number(req.query.page)) || 1, 1);
  return { limit, page, skip: (page - 1) * limit, answer: (rows, total) => ({ rows, total, page, pages: Math.max(Math.ceil(total / limit), 1) }) };
}

// How a customer is searched for: their names, number or email.
async function customersNamed(req, text) {
  const pattern = new RegExp(escapeRegex(text), 'i');
  return Customer.distinct('_id', {
    business: req.business._id,
    $or: [{ companyName: pattern }, { contactName: pattern }, { legalName: pattern }, { tradeName: pattern }, { phone: pattern }, { email: pattern }],
  });
}

const CUSTOMER = 'companyName contactName legalName tradeName phone email address.city address.state type';
const LEAD_ROW = 'number title type customer stage status lostReason priority source value quote.total quotation.number quotation.revision quotation.status '
  + 'nextFollowUpAt followUpNote expectedCloseDate closedAt assignedTo createdBy createdAt updatedAt';

function leadView(business, lead) {
  const stage = business.pipelineStages.find((item) => item.key === lead.stage);
  return {
    id: String(lead._id), number: leadNumber(lead.number), title: lead.title,
    customer: { id: lead.customer ? String(lead.customer._id) : null, name: customerName(lead.customer), contactName: lead.customer?.contactName || '', phone: lead.customer?.phone || '', email: lead.customer?.email || '', city: lead.customer?.address?.city || '' },
    stage: { name: stage?.name || lead.stage, color: stage?.color || '#64748b' },
    status: lead.status, lostReason: lead.lostReason || '', priority: lead.priority, source: lead.source || '',
    value: lead.value || 0, total: lead.quote?.total || 0,
    quotation: lead.quotation ? { number: quotationNumber(business, lead.quotation), status: lead.quotation.status } : null,
    nextFollowUpAt: lead.nextFollowUpAt || null, followUpNote: lead.followUpNote || '', expectedCloseDate: lead.expectedCloseDate || null, closedAt: lead.closedAt || null,
    owner: personName(lead.assignedTo), addedBy: personName(lead.createdBy), createdAt: lead.createdAt, updatedAt: lead.updatedAt,
  };
}
const quotationNumber = (business, quotation) => numberText(quotationSettingsOf(business).numberPrefix, quotation.number, quotation.revision);

const leadRows = (req, filter, sort, { skip, limit }) => Lead.find(filter).select(LEAD_ROW).populate('customer', CUSTOMER).populate('assignedTo createdBy', PEOPLE)
  .sort({ ...sort, _id: 1 }).skip(skip).limit(limit).lean().then((leads) => leads.map((lead) => leadView(req.business, lead)));

/** Which business the key is for (Connect and Test connection in HRMS). */
router.get('/me', wrap(async (req, res) => res.json({
  business: { id: String(req.business._id), name: req.business.name },
  members: await User.countDocuments({ business: req.business._id, deletedAt: null }),
})));

/** Everyone in the business, to match them with the employees in HRMS. photo: the version HRMS sent last. */
router.get('/members', wrap(async (req, res) => {
  const [users, stats, photos] = await Promise.all([
    User.find({ business: req.business._id, deletedAt: null }).sort({ firstName: 1, lastName: 1 }).populate('reportsTo', PEOPLE).lean(),
    Lead.aggregate([{ $match: { business: req.business._id } }, { $group: { _id: '$assignedTo', leads: sum(1), open: sum(when(is('status', 'open'))) } }]),
    MemberPhoto.find({ business: req.business._id }).select('user version').lean(),
  ]);
  const of = Object.fromEntries(stats.map((row) => [String(row._id), row]));
  const photoOf = Object.fromEntries(photos.map((photo) => [String(photo.user), photo.version]));
  const counts = (id) => ({ leads: of[id]?.leads || 0, open: of[id]?.open || 0 });
  return res.json({ members: users.map((user) => ({ ...memberView(user, user.reportsTo), ...counts(String(user._id)), photo: photoOf[String(user._id)] || '' })), unassigned: counts('null') });
}));

router.param('member', (req, res, next, id) => {
  if (!isId(id)) return next(notFound('This person is not in LeadFlow.'));
  return User.findOne({ _id: id, business: req.business._id, deletedAt: null }).populate('reportsTo', PEOPLE).lean()
    .then((member) => { req.member = member; next(member ? undefined : notFound('This person is not in LeadFlow.')); }).catch(next);
});

/** One person's numbers. `tz` is the viewer's Date#getTimezoneOffset, so "today" and "this month" are theirs. */
router.get('/members/:member', wrap(async (req, res) => {
  const { business, member } = req;
  const { start, end } = dayRange(req.query.tz);
  const month = monthStart(req.query.tz);
  const sections = sectionsOf(business);
  const open = is('status', 'open');
  const planned = { $gt: ['$nextFollowUpAt', null] };
  const [totals, stages, added, quotations, customers, team] = await Promise.all([
    Lead.aggregate([{ $match: leadsOf(req) }, {
      $group: {
        _id: null,
        leads: sum(1), open: sum(when(open)), openValue: sum(when(open, '$value')),
        won: sum(when(is('status', 'won'))), wonValue: sum(when(is('status', 'won'), '$value')), lost: sum(when(is('status', 'lost'))),
        wonThisMonth: sum(when({ $and: [is('status', 'won'), { $gte: ['$closedAt', month] }] })),
        wonValueThisMonth: sum(when({ $and: [is('status', 'won'), { $gte: ['$closedAt', month] }] }, '$value')),
        overdue: sum(when({ $and: [open, planned, { $lt: ['$nextFollowUpAt', start] }] })),
        today: sum(when({ $and: [open, { $gte: ['$nextFollowUpAt', start] }, { $lt: ['$nextFollowUpAt', end] }] })),
        upcoming: sum(when({ $and: [open, { $gte: ['$nextFollowUpAt', end] }] })),
      },
    }]),
    Lead.aggregate([{ $match: { ...leadsOf(req), status: 'open' } }, { $group: { _id: '$stage', count: sum(1), value: sum('$value') } }]),
    Lead.aggregate([{ $match: addedBy(req) }, { $group: { _id: null, all: sum(1), thisMonth: sum(when({ $gte: ['$createdAt', month] })) } }]),
    sections.quotations ? Lead.aggregate([{ $match: quotationsOf(req) }, { $group: { _id: '$quotation.status', count: sum(1) } }]) : [],
    sections.customers ? Customer.countDocuments(await customersOf(req)) : 0,
    User.find({ business: business._id, reportsTo: member._id, role: 'agent', deletedAt: null }).select(PEOPLE).sort({ firstName: 1 }).lean(),
  ]);
  const { _id: _, ...found } = totals[0] || {};
  const t = { leads: 0, open: 0, openValue: 0, won: 0, wonValue: 0, lost: 0, wonThisMonth: 0, wonValueThisMonth: 0, overdue: 0, today: 0, upcoming: 0, ...found };
  const byStatus = Object.fromEntries(quotations.map((row) => [row._id, row.count]));
  return res.json({
    member: memberView(member, member.reportsTo),
    team: team.map(personName),
    sections,
    totals: {
      ...t,
      winRate: t.won + t.lost ? Math.round((t.won / (t.won + t.lost)) * 100) : null,
      added: added[0]?.all || 0, addedThisMonth: added[0]?.thisMonth || 0, customers,
      quotations: { all: quotations.reduce((all, row) => all + row.count, 0), draft: 0, pending: 0, approved: 0, changes: 0, ...byStatus },
    },
    stages: [...business.pipelineStages].filter((stage) => !stage.isWon).sort((a, b) => a.order - b.order).map(({ key, name, color }) => {
      const row = stages.find((item) => item._id === key);
      return { name, color, count: row?.count || 0, value: row?.value || 0 };
    }),
  });
}));

/** Their leads. status: open | won | lost; show=added: the ones they added, whoever has them now. */
router.get('/members/:member/leads', wrap(async (req, res) => {
  const filter = req.query.show === 'added' ? addedBy(req) : leadsOf(req);
  if (['open', 'won', 'lost'].includes(req.query.status)) filter.status = req.query.status;
  const text = str(req.query.q, 80);
  if (text) {
    const number = text.match(/^(?:ld-?)?0*(\d{1,9})$/i);
    filter.$or = [{ title: new RegExp(escapeRegex(text), 'i') }, { customer: { $in: await customersNamed(req, text) } }, ...(number ? [{ number: Number(number[1]) }] : [])];
  }
  const page = pageOf(req);
  const [rows, total] = await Promise.all([leadRows(req, filter, { updatedAt: -1 }, page), Lead.countDocuments(filter)]);
  return res.json(page.answer(rows, total));
}));

/** Their follow-ups, the oldest first, each marked overdue, today or upcoming. */
router.get('/members/:member/follow-ups', wrap(async (req, res) => {
  const { start, end } = dayRange(req.query.tz);
  const filter = followUpsOf(req);
  const page = pageOf(req);
  const [rows, total] = await Promise.all([leadRows(req, filter, { nextFollowUpAt: 1 }, page), Lead.countDocuments(filter)]);
  return res.json(page.answer(rows.map((row) => ({ ...row, due: row.nextFollowUpAt < start ? 'overdue' : row.nextFollowUpAt < end ? 'today' : 'upcoming' })), total));
}));

router.get('/members/:member/quotations', wrap(async (req, res) => {
  const filter = quotationsOf(req);
  const page = pageOf(req);
  const [leads, total] = await Promise.all([
    Lead.find(filter).select('number title customer value quote.net quote.total quotation.number quotation.revision quotation.status quotation.subject quotation.createdBy quotation.submittedAt '
      + 'quotation.reviewedAt quotation.reviewedBy quotation.reviewNote quotation.createdAt quotation.updatedAt').populate('customer', CUSTOMER)
      .populate('quotation.createdBy quotation.reviewedBy', PEOPLE).sort({ 'quotation.updatedAt': -1, _id: 1 }).skip(page.skip).limit(page.limit).lean(),
    Lead.countDocuments(filter),
  ]);
  return res.json(page.answer(leads.map(({ quotation, ...lead }) => ({
    id: String(lead._id), number: quotationNumber(req.business, quotation), subject: quotation.subject || lead.title, status: quotation.status,
    lead: { id: String(lead._id), number: leadNumber(lead.number), title: lead.title }, customer: customerName(lead.customer),
    net: lead.quote?.net || lead.value || 0, total: lead.quote?.total || lead.value || 0, madeBy: personName(quotation.createdBy), createdAt: quotation.createdAt, updatedAt: quotation.updatedAt,
    submittedAt: quotation.submittedAt, reviewedAt: quotation.reviewedAt, reviewedBy: personName(quotation.reviewedBy), reviewNote: quotation.reviewNote || '',
  })), total));
}));

router.get('/members/:member/customers', wrap(async (req, res) => {
  const mine = await customersOf(req);
  const text = str(req.query.q, 80);
  const filter = text ? { $and: [mine, { _id: { $in: await customersNamed(req, text) } }] } : mine;
  const page = pageOf(req);
  const [customers, total] = await Promise.all([
    Customer.find(filter).populate('owner', PEOPLE).sort({ updatedAt: -1, _id: 1 }).skip(page.skip).limit(page.limit).lean(),
    Customer.countDocuments(filter),
  ]);
  const rows = await Lead.aggregate([
    { $match: { ...leadsOf(req), customer: { $in: customers.map((customer) => customer._id) } } },
    { $group: { _id: '$customer', leads: sum(1), open: sum(when(is('status', 'open'))), won: sum(when(is('status', 'won'))), wonValue: sum(when(is('status', 'won'), '$value')) } },
  ]);
  const of = Object.fromEntries(rows.map(({ _id, ...stats }) => [String(_id), stats]));
  return res.json(page.answer(customers.map((customer) => ({
    id: String(customer._id), name: customerName(customer), contactName: customer.contactName, designation: customer.designation || '', phone: customer.phone, altPhone: customer.altPhone || '',
    whatsapp: customer.whatsapp || '', email: customer.email || '', website: customer.website || '', industry: customer.industry || '', gstin: customer.gstin || '',
    address: ['line1', 'line2', 'city', 'district', 'state', 'pincode'].map((key) => customer.address?.[key]).filter(Boolean).join(', '), city: customer.address?.city || '',
    type: customer.type, source: customer.source || '', notes: customer.notes || '', owner: personName(customer.owner), createdAt: customer.createdAt,
    ...(of[String(customer._id)] || { leads: 0, open: 0, won: 0, wonValue: 0 }),
  })), total));
}));

/** What they did in LeadFlow, the newest first: notes, calls, messages, stage changes, quotations… */
router.get('/members/:member/activity', wrap(async (req, res) => {
  const page = pageOf(req);
  const [found] = await Lead.aggregate([
    { $match: { business: req.business._id, 'activities.actor': req.member._id } },
    { $project: { number: 1, title: 1, customer: 1, activities: 1 } },
    { $unwind: '$activities' },
    { $match: { 'activities.actor': req.member._id } },
    { $facet: { count: [{ $count: 'all' }], rows: [{ $sort: { 'activities.createdAt': -1, 'activities._id': -1 } }, { $skip: page.skip }, { $limit: page.limit }] } },
  ]);
  const customers = await Customer.find({ _id: { $in: found.rows.map((row) => row.customer) } }).select(CUSTOMER).lean();
  const names = Object.fromEntries(customers.map((customer) => [String(customer._id), customerName(customer)]));
  return res.json(page.answer(found.rows.map((row) => ({
    id: String(row.activities._id), type: row.activities.type, text: row.activities.text, at: row.activities.createdAt,
    lead: { id: String(row._id), number: leadNumber(row.number), title: row.title }, customer: names[String(row.customer)] || '',
  })), found.count[0]?.all || 0));
}));

/** Everything about one of their leads: one they own, added, quoted or worked on. */
router.get('/members/:member/leads/:lead', wrap(async (req, res) => {
  const me = req.member._id;
  const lead = isId(req.params.lead) ? await Lead.findOne({
    _id: req.params.lead, business: req.business._id, $or: [{ assignedTo: me }, { createdBy: me }, { 'quotation.createdBy': me }, { 'activities.actor': me }],
  }).select('-quotation.versions.content').populate('customer').populate('assignedTo createdBy activities.actor quotation.createdBy quotation.reviewedBy', PEOPLE).lean() : null;
  if (!lead) throw notFound('This lead is not one of theirs.');
  const { customer, quotation, quote = {} } = lead;
  return res.json({
    lead: {
      ...leadView(req.business, lead),
      requirement: lead.requirement || '',
      customer: {
        name: customerName(customer), contactName: customer?.contactName || '', designation: customer?.designation || '', phone: customer?.phone || '', whatsapp: customer?.whatsapp || '', email: customer?.email || '',
        gstin: customer?.gstin || '', address: ['line1', 'line2', 'city', 'state', 'pincode'].map((key) => customer?.address?.[key]).filter(Boolean).join(', '),
      },
      items: (lead.items || []).map((item) => ({
        name: [item.productName, item.name].filter(Boolean).join(' — '), qty: item.qty, unit: item.unit || '', price: item.price, discount: item.discount ? discountText(item.discountKind, item.discount) : '',
        setupFee: item.setupFee || 0, gst: Boolean(item.gst), amount: lineAmount(item), note: item.note || '',
      })),
      quote: { discount: quote.discount || 0, net: quote.net || 0, gstRate: quote.gstRate ?? 18, tax: quote.tax || 0, total: quote.total || 0 },
      quotation: quotation ? {
        number: quotationNumber(req.business, quotation), status: quotation.status, subject: quotation.subject || '', madeBy: personName(quotation.createdBy), createdAt: quotation.createdAt,
        reviewedBy: personName(quotation.reviewedBy), reviewedAt: quotation.reviewedAt, reviewNote: quotation.reviewNote || '',
      } : null,
      history: [...(lead.activities || [])].sort((a, b) => b.createdAt - a.createdAt).map((item) => ({ id: String(item._id), type: item.type, text: item.text, by: personName(item.actor), at: item.createdAt })),
    },
  });
}));

// ---------- Profile photos, sent by HRMS ----------

/** This person's photo, as the file itself. version: HRMS's name for it, given back by GET /members. */
router.put('/members/:member/photo', photoBody, wrap(async (req, res) => {
  const version = str(req.query.version, 64);
  if (!version) throw badRequest('Send the version of the photo too.');
  await saveHrmsPhoto(req.member, pictureOf(req), version);
  return res.json({ photo: version });
}));

router.delete('/members/:member/photo', wrap(async (req, res) => {
  await removeHrmsPhotos(req.business._id, req.member._id);
  return res.json({ photo: '' });
}));

/** All of them: LeadFlow was disconnected in HRMS. */
router.delete('/photos', wrap(async (req, res) => {
  await removeHrmsPhotos(req.business._id);
  return res.json({ ok: true });
}));

// The key reads, sends photos, and does nothing else.
router.use((req, res, next) => next(req.method === 'GET' ? notFound('There is nothing at this address.') : badRequest('This key cannot change this.')));

// Where a photo is shown from. The address cannot be guessed and is new with every photo, so a browser keeps
// the picture and does not ask again.
export const photoRoutes = Router();
photoRoutes.get('/:link', wrap(async (req, res) => {
  const photo = await photoAt(req.params.link);
  if (!photo) throw notFound();
  res.set({ 'Content-Type': photo.contentType, 'Cache-Control': 'private, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'cross-origin' });
  return res.send(photo.data);
}));

export default router;
