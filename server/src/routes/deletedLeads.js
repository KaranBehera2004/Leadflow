import { Router } from 'express';
import mongoose from 'mongoose';
import { allowRoles, protect } from '../middleware/auth.js';
import { badRequest, escapeRegex, isId, notFound, str, wrap } from '../lib/http.js';
import { PEOPLE, populateLead } from '../lib/leadView.js';
import Business from '../models/Business.js';
import Customer from '../models/Customer.js';
import EmailMessage from '../models/EmailMessage.js';
import Lead from '../models/Lead.js';

// Deleted leads (#/admin/deleted-leads): leads that someone deleted inside a business. Only the Super
// Admin sees them here, and either restores them to their business or deletes them permanently.
// Every query names `deletedAt`, which is what lets it past the Lead model's hide-deleted filter.

const router = Router();
router.use(protect, allowRoles('super_admin'));

const DELETED = { $ne: null };
const CUSTOMER_BRIEF = 'companyName contactName phone legalName tradeName';
const PAGE_SIZE = 25;
const oid = (value) => new mongoose.Types.ObjectId(String(value));

function idsFrom(body) {
  const ids = [...new Set((Array.isArray(body?.ids) ? body.ids : []).map(String))].filter(isId);
  if (!ids.length) throw badRequest('Choose at least one lead.');
  if (ids.length > 500) throw badRequest('Choose at most 500 leads at a time.');
  return ids;
}

// Why a deleted lead cannot go back to its business, or '' when it can.
function restoreBlocker(business, customerExists) {
  if (!business) return 'Its business no longer exists.';
  if (!customerExists) return 'Its customer was deleted from Customers, so the lead has no customer to go back to.';
  return '';
}

router.get('/count', wrap(async (req, res) => {
  res.json({ count: await Lead.countDocuments({ deletedAt: DELETED }) });
}));

router.get('/', wrap(async (req, res) => {
  const filter = { deletedAt: DELETED };
  if (isId(req.query.business)) filter.business = oid(req.query.business);
  const text = str(req.query.q, 80);
  if (text) {
    const pattern = new RegExp(escapeRegex(text), 'i');
    const customers = await Customer.find({
      ...(filter.business ? { business: filter.business } : {}),
      $or: [{ companyName: pattern }, { contactName: pattern }, { phone: pattern }, { 'phones.number': pattern }, { legalName: pattern }, { tradeName: pattern }],
    }).select('_id').limit(1000).lean();
    const or = [{ title: pattern }, { deleteReason: pattern }, { customer: { $in: customers.map((customer) => customer._id) } }];
    const number = text.match(/^(?:ld[-\s]?)?0*(\d{1,9})$/i);
    if (number) or.push({ number: Number(number[1]) });
    filter.$or = or;
  }
  const page = Math.max(Number(req.query.page) || 1, 1);
  const [leads, total, perBusiness] = await Promise.all([
    Lead.find(filter).select('-activities -quotation.history -quotation.versions')
      .populate('business', 'name').populate('customer', CUSTOMER_BRIEF).populate('deletedBy', PEOPLE).populate('assignedTo', PEOPLE)
      .sort({ deletedAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE),
    Lead.countDocuments(filter),
    Lead.aggregate([{ $match: { deletedAt: DELETED } }, { $group: { _id: '$business', count: { $sum: 1 } } }]),
  ]);
  const names = new Map((await Business.find({ _id: { $in: perBusiness.map((row) => row._id) } }).select('name').lean()).map((business) => [String(business._id), business.name]));
  const businesses = perBusiness
    .map((row) => ({ _id: row._id, name: names.get(String(row._id)) || 'Removed business', count: row.count }))
    .sort((a, b) => a.name.localeCompare(b.name));
  res.json({
    leads,
    total,
    page,
    pages: Math.max(Math.ceil(total / PAGE_SIZE), 1),
    businesses,
    all: businesses.reduce((sum, row) => sum + row.count, 0),
  });
}));

router.get('/:id', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Deleted lead not found.');
  const lead = await Lead.findOne({ _id: req.params.id, deletedAt: DELETED });
  if (!lead) throw notFound('Deleted lead not found. It may have been restored or deleted permanently.');
  await populateLead(lead);
  await lead.populate([{ path: 'business', select: 'name pipelineStages' }, { path: 'deletedBy', select: PEOPLE }]);
  const blocker = restoreBlocker(lead.business, Boolean(lead.customer));
  res.json({ lead, canRestore: !blocker, restoreBlocker: blocker });
}));

// Puts leads back in their business, as they were. A lead whose stage was removed meanwhile goes to
// the first open stage (or the won stage, if it was won).
router.post('/restore', wrap(async (req, res) => {
  const ids = idsFrom(req.body);
  const leads = await Lead.find({ _id: { $in: ids }, deletedAt: DELETED });
  const [businesses, customers] = await Promise.all([
    Business.find({ _id: { $in: leads.map((lead) => lead.business) } }),
    Customer.find({ _id: { $in: leads.map((lead) => lead.customer) } }).select('_id').lean(),
  ]);
  const businessById = new Map(businesses.map((business) => [String(business._id), business]));
  const customerIds = new Set(customers.map((customer) => String(customer._id)));
  const restored = [];
  const skipped = [];
  for (const lead of leads) {
    const business = businessById.get(String(lead.business));
    const blocker = restoreBlocker(business, customerIds.has(String(lead.customer)));
    if (blocker) {
      skipped.push({ _id: lead._id, number: lead.number, reason: blocker });
      continue;
    }
    const stages = [...business.pipelineStages].sort((a, b) => a.order - b.order);
    if (!stages.some((stage) => stage.key === lead.stage)) {
      const target = (lead.status === 'won' ? stages.find((stage) => stage.isWon) : stages.find((stage) => !stage.isWon)) || stages[0];
      lead.activities.push({ type: 'stage', text: `Moved to ${target.name}: its stage was removed while it was deleted`, actor: req.user._id, metadata: { from: lead.stage, to: target.key } });
      lead.stage = target.key;
    }
    Object.assign(lead, { deletedAt: null, deletedBy: null, deleteReason: '' });
    lead.activities.push({ type: 'system', text: 'Lead restored by the Super Admin', actor: req.user._id });
    await lead.save();
    restored.push(lead._id);
  }
  res.json({ restored: restored.length, skipped });
}));

// Removes deleted leads for good: the lead, its quote, its quotation, its activity and its emails.
router.post('/purge', wrap(async (req, res) => {
  const ids = idsFrom(req.body);
  const leads = await Lead.find({ _id: { $in: ids }, deletedAt: DELETED }).select('_id').lean();
  const result = await Lead.deleteMany({ _id: { $in: leads.map((lead) => lead._id) }, deletedAt: DELETED });
  await EmailMessage.deleteMany({ lead: { $in: leads.map((lead) => lead._id) } });
  res.json({ deleted: result.deletedCount || 0 });
}));

export default router;
