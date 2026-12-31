import { Router } from 'express';
import { protect, workspace } from '../middleware/auth.js';
import { canEditCustomer, canSeeCustomer, customerScope, isManager, isOwner, leadScope } from '../lib/access.js';
import { cleanCustomer, createCustomer, duplicateGstinError, resolveOwner } from '../lib/customers.js';
import { escapeRegex, forbidden, isId, notFound, str, wrap } from '../lib/http.js';
import Customer from '../models/Customer.js';
import EmailMessage from '../models/EmailMessage.js';
import Lead from '../models/Lead.js';

const router = Router();
router.use(protect, workspace);

const PEOPLE = 'firstName lastName role photo';

async function leadStats(ids) {
  const rows = await Lead.aggregate([
    { $match: { customer: { $in: ids } } },
    {
      $group: {
        _id: '$customer',
        leads: { $sum: 1 },
        open: { $sum: { $cond: [{ $eq: ['$status', 'open'] }, 1, 0] } },
        won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
        wonValue: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, '$value', 0] } },
        lastLeadAt: { $max: '$createdAt' },
      },
    },
  ]);
  return Object.fromEntries(rows.map((row) => [String(row._id), row]));
}

router.get('/', wrap(async (req, res) => {
  const filter = await customerScope(req);
  const { q, type, owner } = req.query;
  if (type === 'prospect' || type === 'customer') filter.type = type;
  if (owner && isManager(req.user)) filter.owner = owner === 'none' ? null : isId(owner) ? owner : undefined;
  if (filter.owner === undefined) delete filter.owner;
  if (q && str(q)) {
    const pattern = new RegExp(escapeRegex(str(q, 80)), 'i');
    const search = [{ companyName: pattern }, { contactName: pattern }, { phone: pattern }, { 'phones.number': pattern }, { email: pattern }, { gstin: pattern }, { legalName: pattern }, { tradeName: pattern }, { 'address.city': pattern }];
    filter.$and = [...(filter.$and || []), { $or: search }];
  }
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const [customers, total] = await Promise.all([
    Customer.find(filter).populate('owner', PEOPLE).sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit),
    Customer.countDocuments(filter),
  ]);
  const stats = await leadStats(customers.map((customer) => customer._id));
  return res.json({
    customers: customers.map((customer) => ({ ...customer.toJSON(), stats: stats[String(customer._id)] || { leads: 0, open: 0, won: 0, wonValue: 0 } })),
    total,
    page,
    pages: Math.max(Math.ceil(total / limit), 1),
  });
}));

router.get('/:id', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Customer not found.');
  const customer = await Customer.findOne({ _id: req.params.id, business: req.business._id }).populate('owner createdBy updatedBy', PEOPLE);
  if (!customer || !(await canSeeCustomer(req, customer))) throw notFound('Customer not found.');
  const leads = await Lead.find({ ...leadScope(req), customer: customer._id })
    .select('number title type stage status value quote.total nextFollowUpAt assignedTo createdAt updatedAt')
    .populate('assignedTo', PEOPLE)
    .sort({ createdAt: -1 });
  return res.json({ customer, leads, canEdit: await canEditCustomer(req, customer) });
}));

router.post('/', wrap(async (req, res) => {
  const owner = await resolveOwner(req, req.body.owner);
  const customer = await createCustomer(req, req.body, owner);
  await customer.populate('owner createdBy', PEOPLE);
  return res.status(201).json({ customer });
}));

router.patch('/:id', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Customer not found.');
  const customer = await Customer.findOne({ _id: req.params.id, business: req.business._id });
  if (!customer || !(await canSeeCustomer(req, customer))) throw notFound('Customer not found.');
  if (!(await canEditCustomer(req, customer))) throw forbidden('You can only edit your own customers.');
  const data = cleanCustomer(req.body, { partial: true });
  if (data.gstin) {
    const duplicate = await duplicateGstinError(req, data.gstin, customer._id);
    if (duplicate) throw duplicate;
  }
  if (req.body.owner !== undefined && isManager(req.user)) data.owner = await resolveOwner(req, req.body.owner);
  customer.set({ ...data, updatedBy: req.user._id });
  await customer.save();
  await customer.populate('owner createdBy updatedBy', PEOPLE);
  return res.json({ customer });
}));

router.delete('/:id', wrap(async (req, res) => {
  if (!isOwner(req.user)) throw forbidden('Only the Business Admin can delete customers.');
  if (!isId(req.params.id)) throw notFound('Customer not found.');
  const customer = await Customer.findOne({ _id: req.params.id, business: req.business._id });
  if (!customer) throw notFound('Customer not found.');
  const leads = await Lead.countDocuments({ business: req.business._id, customer: customer._id });
  if (leads) throw forbidden(`${customer.displayName} has ${leads} lead${leads === 1 ? '' : 's'}. Delete those leads first.`);
  await customer.deleteOne();
  // Emails sent from a lead go with the lead (a deleted one may still be restored).
  await EmailMessage.deleteMany({ business: req.business._id, customer: customer._id, lead: null });
  return res.status(204).send();
}));

export default router;
