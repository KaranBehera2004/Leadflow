import { Router } from 'express';
import mongoose from 'mongoose';
import { LOGGABLE_ACTIVITY_TYPES, PRIORITIES } from '../config/defaults.js';
import { protect, workspace } from '../middleware/auth.js';
import {
  canDeleteLeads, canEditLead, canEditPrices, canExport, canSeeCustomer, canSeeLead, isManager, leadScope,
} from '../lib/access.js';
import { createCustomer, resolveOwner } from '../lib/customers.js';
import {
  badRequest, dateOrNull, dayRange, escapeRegex, forbidden, isId, notFound, num, str, wrap,
} from '../lib/http.js';
import { computeQuote, lineText, round2, rupees } from '../lib/quote.js';
import Business from '../models/Business.js';
import Customer from '../models/Customer.js';
import Lead from '../models/Lead.js';
import Product from '../models/Product.js';
import User from '../models/User.js';

const router = Router();
router.use(protect, workspace);

const PEOPLE = 'firstName lastName role';
const CUSTOMER_BRIEF = 'companyName contactName phone whatsapp email gstin legalName tradeName address.city address.state type';
const oid = (value) => new mongoose.Types.ObjectId(String(value));
const personName = (user) => [user?.firstName, user?.lastName].filter(Boolean).join(' ');

const sortedStages = (business) => [...business.pipelineStages].sort((a, b) => a.order - b.order);
const stageByKey = (business, key) => business.pipelineStages.find((stage) => stage.key === String(key || '').toLowerCase());
const wonStage = (business) => business.pipelineStages.find((stage) => stage.isWon) || sortedStages(business).at(-1);
const firstOpenStage = (business) => sortedStages(business).find((stage) => !stage.isWon) || sortedStages(business)[0];
const lastOpenStage = (business) => sortedStages(business).filter((stage) => !stage.isWon).at(-1) || firstOpenStage(business);

async function populateLead(lead) {
  await lead.populate([
    { path: 'customer' },
    { path: 'assignedTo', select: `${PEOPLE} email phone` },
    { path: 'createdBy', select: PEOPLE },
    { path: 'activities.actor', select: PEOPLE },
  ]);
  return lead;
}

// Quote lines. New catalog lines copy the product and plan as they are now; lines already on the
// lead keep their copy, and only quantity, price and one-time fee can change on them.
async function buildItems(req, incoming, existing = []) {
  if (incoming === undefined || incoming === null) return [];
  if (!Array.isArray(incoming)) throw badRequest('The quote lines are not in the right shape.');
  if (incoming.length > 50) throw badRequest('A quote can have at most 50 lines.');
  const mayPrice = canEditPrices(req);
  const productIds = [...new Set(incoming.map((line) => line?.product).filter(isId).map(String))];
  const products = new Map((await Product.find({ _id: { $in: productIds }, business: req.business._id })).map((product) => [String(product._id), product]));
  const previous = new Map(existing.map((line) => [String(line._id), line]));
  const out = [];

  for (const raw of incoming) {
    const qty = num(raw?.qty, { max: 1e9 });
    const note = str(raw?.note, 300);
    const kept = raw?._id && previous.get(String(raw._id));
    if (kept) {
      const base = kept.toObject();
      // A custom line is the business's own wording, so whoever may price it may also rename it.
      const custom = base.kind === 'custom' && mayPrice ? {
        name: str(raw.name, 120) || base.name,
        unit: raw.unit !== undefined ? str(raw.unit, 40) : base.unit,
        gst: raw.gst !== undefined ? Boolean(raw.gst) : base.gst,
      } : {};
      out.push({
        ...base,
        ...custom,
        qty: qty ?? base.qty,
        price: mayPrice || base.listPrice === null ? (num(raw.price) ?? base.price) : base.price,
        setupFee: mayPrice ? (num(raw.setupFee) ?? base.setupFee) : base.setupFee,
        note,
      });
      continue;
    }
    if (raw?.kind === 'custom') {
      if (!mayPrice) throw forbidden('You can add catalog items only. Ask an Admin to add a custom line.');
      const name = str(raw.name, 120);
      if (!name) throw badRequest('Each custom line needs a name.');
      out.push({ kind: 'custom', name, unit: str(raw.unit, 40), listPrice: null, price: num(raw.price) ?? 0, qty: qty ?? 1, gst: Boolean(raw.gst), setupFee: num(raw.setupFee) ?? 0, details: [], note });
      continue;
    }
    const product = products.get(String(raw?.product));
    if (!product) throw badRequest('A chosen product is no longer in the catalog. Please pick it again.');
    if (raw.kind === 'addon') {
      const addOn = product.addOns.id(raw.planRef);
      if (!addOn) throw badRequest(`An add-on of ${product.name} is no longer available. Please pick it again.`);
      const listPrice = addOn.price ?? null;
      out.push({
        kind: 'addon', product: product._id, planRef: String(addOn._id), productName: product.name, name: addOn.name, caption: 'Add-on',
        unit: addOn.unit, listPrice, price: listPrice === null || mayPrice ? (num(raw.price) ?? listPrice ?? 0) : listPrice,
        qty: qty ?? 1, gst: addOn.gst, setupFee: 0, details: addOn.items, note,
      });
      continue;
    }
    const plan = product.plans.id(raw.planRef);
    if (!plan) throw badRequest(`A plan of ${product.name} is no longer available. Please pick it again.`);
    const listPrice = plan.price ?? null;
    const listSetup = plan.setupFee ?? 0;
    out.push({
      kind: 'plan', product: product._id, planRef: String(plan._id), productName: product.name, name: plan.name, caption: plan.caption,
      unit: plan.unit, listPrice, price: listPrice === null || mayPrice ? (num(raw.price) ?? listPrice ?? 0) : listPrice,
      qty: qty ?? plan.qty ?? 1, qtyLabel: plan.qtyLabel, gst: plan.gst,
      setupFee: mayPrice ? (num(raw.setupFee) ?? listSetup) : listSetup, setupLabel: listSetup ? plan.setupLabel : '',
      details: [...product.details.map(lineText), ...plan.lines.map(lineText), ...(product.note ? [product.note] : [])],
      note,
    });
  }
  return out;
}

function defaultTitle(items, customer, requirement) {
  const names = [...new Set(items.filter((item) => item.kind !== 'addon').map((item) => item.productName || item.name))];
  if (names.length) return names.length > 2 ? `${names.slice(0, 2).join(' + ')} +${names.length - 2} more` : names.join(' + ');
  const firstLine = str(requirement, 400).split('\n')[0];
  if (firstLine) return firstLine.length > 70 ? `${firstLine.slice(0, 67)}…` : firstLine;
  return `Requirement — ${customer.companyName || customer.contactName}`;
}

async function buildFilter(req) {
  const q = req.query;
  const filter = leadScope(req);
  const and = [];
  if (filter.$or) {
    and.push({ $or: filter.$or });
    delete filter.$or;
  }
  if (q.type === 'catalog' || q.type === 'other') filter.type = q.type;
  if (['open', 'won', 'lost'].includes(q.status)) filter.status = q.status;
  else if (q.status === 'active') filter.status = { $ne: 'lost' }; // the pipeline board: open + won
  if (q.stage) filter.stage = String(q.stage).toLowerCase();
  if (PRIORITIES.includes(q.priority)) filter.priority = q.priority;
  if (q.source) filter.source = str(q.source, 60);
  if (q.assignedTo === 'me') filter.assignedTo = req.user._id;
  else if (q.assignedTo === 'none' && isManager(req.user)) filter.assignedTo = null;
  else if (isId(q.assignedTo) && isManager(req.user)) filter.assignedTo = oid(q.assignedTo);
  if (isId(q.product)) filter['items.product'] = oid(q.product);
  if (q.follow) {
    const { start, end } = dayRange(q.tz);
    const ranges = { overdue: { $lt: start }, today: { $gte: start, $lt: end }, due: { $lt: end }, upcoming: { $gte: end }, none: null };
    if (q.follow in ranges) {
      filter.status = 'open';
      filter.nextFollowUpAt = ranges[q.follow];
    }
  }
  const from = dateOrNull(q.from);
  const to = dateOrNull(q.to);
  if (from || to) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) };
  const text = str(q.q, 80);
  if (text) {
    const pattern = new RegExp(escapeRegex(text), 'i');
    const customers = await Customer.find({
      business: req.business._id,
      $or: [{ companyName: pattern }, { contactName: pattern }, { phone: pattern }, { email: pattern }, { gstin: pattern }, { legalName: pattern }, { tradeName: pattern }],
    }).select('_id').limit(1000).lean();
    const or = [{ title: pattern }, { requirement: pattern }, { customer: { $in: customers.map((customer) => customer._id) } }];
    const number = text.match(/^(?:ld[-\s]?)?0*(\d{1,9})$/i);
    if (number) or.push({ number: Number(number[1]) });
    and.push({ $or: or });
  }
  if (and.length) filter.$and = and;
  return filter;
}

const SORTS = {
  updated: { updatedAt: -1 },
  created: { createdAt: -1 },
  value: { value: -1, updatedAt: -1 },
  followup: { nextFollowUpAt: 1, updatedAt: -1 },
  number: { number: -1 },
};

router.get('/', wrap(async (req, res) => {
  const filter = await buildFilter(req);
  const { type: _type, ...tabFilter } = filter; // the All / catalog / Others tabs count without the type filter
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 500);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const [leads, total, summary, byType] = await Promise.all([
    Lead.find(filter).select('-activities').populate('customer', CUSTOMER_BRIEF).populate('assignedTo', PEOPLE)
      .populate('createdBy', PEOPLE).sort(SORTS[req.query.sort] || SORTS.updated).skip((page - 1) * limit).limit(limit),
    Lead.countDocuments(filter),
    Lead.aggregate([{ $match: filter }, { $group: { _id: null, value: { $sum: '$value' } } }]),
    Lead.aggregate([{ $match: tabFilter }, { $group: { _id: '$type', count: { $sum: 1 } } }]),
  ]);
  const types = Object.fromEntries(byType.map((row) => [row._id, row.count]));
  return res.json({
    leads,
    total,
    page,
    pages: Math.max(Math.ceil(total / limit), 1),
    summary: { value: summary[0]?.value || 0 },
    counts: { all: (types.catalog || 0) + (types.other || 0), catalog: types.catalog || 0, other: types.other || 0 },
  });
}));

// CSV of the leads matching the current filters.
router.get('/export', wrap(async (req, res) => {
  if (!canExport(req)) throw forbidden('Exporting is not allowed for your role.');
  const filter = await buildFilter(req);
  const leads = await Lead.find(filter).select('-activities').populate('customer').populate('assignedTo', PEOPLE).sort({ number: 1 }).limit(20000).lean();
  const stages = Object.fromEntries(req.business.pipelineStages.map((stage) => [stage.key, stage.name]));
  const offset = Number(req.query.tz) || 0;
  const when = (date) => (date ? new Date(new Date(date).getTime() - offset * 60000).toISOString().slice(0, 16).replace('T', ' ') : '');
  const header = ['Lead no.', 'Title', 'Type', 'Company', 'Contact', 'Phone', 'Email', 'GSTIN', 'City', 'State', 'Stage', 'Status', 'Priority', 'Source',
    'Value (₹)', 'Quote total incl. GST (₹)', 'Products', 'Owner', 'Next follow-up', 'Expected close', 'Lost reason', 'Created', 'Updated'];
  const catalogLabel = req.business.catalogSettings?.label || 'Catalog';
  const otherLabel = req.business.catalogSettings?.otherLabel || 'Others';
  const rows = leads.map((lead) => [
    `LD-${String(lead.number).padStart(4, '0')}`, lead.title, lead.type === 'catalog' ? catalogLabel : otherLabel,
    lead.customer?.companyName || '', lead.customer?.contactName || '', lead.customer?.phone || '', lead.customer?.email || '', lead.customer?.gstin || '',
    lead.customer?.address?.city || '', lead.customer?.address?.state || '', stages[lead.stage] || lead.stage, lead.status, lead.priority, lead.source,
    lead.value, lead.quote?.total || '', (lead.items || []).map((item) => `${item.productName ? `${item.productName} — ` : ''}${item.name} × ${item.qty}`).join('; '),
    personName(lead.assignedTo), when(lead.nextFollowUpAt), lead.expectedCloseDate ? when(lead.expectedCloseDate).slice(0, 10) : '', lead.lostReason, when(lead.createdAt), when(lead.updatedAt),
  ]);
  const cell = (value) => {
    let text = String(value ?? '');
    if (/^[=+\-@]/.test(text)) text = `'${text}`; // keep spreadsheet apps from running it as a formula
    return `"${text.replaceAll('"', '""')}"`;
  };
  const csv = `﻿${[header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`);
  return res.send(csv);
}));

router.post('/', wrap(async (req, res) => {
  const { business } = req;
  const body = req.body;
  if (await Lead.countDocuments({ business: business._id }) >= business.limits.leads) {
    throw badRequest(`This business has reached its limit of ${business.limits.leads} leads. The Super Admin can raise it.`);
  }
  const type = body.type === 'catalog' ? 'catalog' : 'other';
  if (type === 'catalog' && req.user.role !== 'super_admin' && !business.features.catalog) throw forbidden('The product catalog is switched off for this business.');

  const stage = body.stage ? stageByKey(business, body.stage) : firstOpenStage(business);
  if (!stage) throw badRequest('That stage does not exist in this business.');
  const items = await buildItems(req, body.items);
  const assignedTo = await resolveOwner(req, body.assignedTo);

  let customer;
  let createdCustomer = false;
  if (body.customerId) {
    customer = isId(body.customerId) ? await Customer.findOne({ _id: body.customerId, business: business._id }) : null;
    if (!customer || !(await canSeeCustomer(req, customer))) throw badRequest('That customer could not be found.');
  } else if (body.customer) {
    customer = await createCustomer(req, { ...body.customer, source: body.customer.source || body.source }, assignedTo);
    createdCustomer = true;
  } else {
    throw badRequest('Add the customer for this lead.');
  }

  try {
    const quote = computeQuote(items, business.catalogSettings?.gstRate);
    const { counters } = await Business.findByIdAndUpdate(business._id, { $inc: { 'counters.lead': 1 } }, { new: true, projection: { counters: 1 } });
    const nextFollowUpAt = dateOrNull(body.nextFollowUpAt);
    const lead = new Lead({
      business: business._id,
      number: counters.lead,
      type,
      title: str(body.title, 160) || defaultTitle(items, customer, body.requirement),
      customer: customer._id,
      stage: stage.key,
      status: stage.isWon ? 'won' : 'open',
      closedAt: stage.isWon ? new Date() : undefined,
      priority: PRIORITIES.includes(body.priority) ? body.priority : 'warm',
      source: str(body.source, 60),
      requirement: str(body.requirement, 4000),
      value: items.length ? round2(quote.subtotal + quote.oneTime) : (num(body.value) ?? 0),
      items,
      quote,
      expectedCloseDate: dateOrNull(body.expectedCloseDate),
      nextFollowUpAt,
      followUpNote: str(body.followUpNote, 300),
      assignedTo,
      createdBy: req.user._id,
      activities: [{ type: 'system', text: createdCustomer ? 'Lead created with a new customer' : 'Lead created', actor: req.user._id }],
    });
    if (items.length) lead.activities.push({ type: 'quote', text: `Quote of ${rupees(quote.total)} prepared`, actor: req.user._id, metadata: { total: quote.total } });
    if (str(body.note)) lead.activities.push({ type: 'note', text: str(body.note, 2000), actor: req.user._id });
    if (nextFollowUpAt) lead.activities.push({ type: 'followup', text: 'Follow-up scheduled', actor: req.user._id, metadata: { at: nextFollowUpAt, note: lead.followUpNote } });
    await lead.save();
    if (stage.isWon) await Customer.updateOne({ _id: customer._id }, { $set: { type: 'customer' } });
    await populateLead(lead);
    return res.status(201).json({ lead });
  } catch (error) {
    if (createdCustomer) await Customer.deleteOne({ _id: customer._id });
    throw error;
  }
}));

async function loadEditable(req) {
  if (!isId(req.params.id)) throw notFound('Lead not found.');
  const lead = await Lead.findOne({ _id: req.params.id, business: req.business._id });
  if (!lead || !canSeeLead(req, lead)) throw notFound('Lead not found.');
  if (!canEditLead(req, lead)) throw forbidden('You can only update your own leads.');
  return lead;
}

router.get('/:id', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Lead not found.');
  const lead = await Lead.findOne({ _id: req.params.id, business: req.business._id });
  if (!lead || !canSeeLead(req, lead)) throw notFound('Lead not found.');
  await populateLead(lead);
  return res.json({ lead, canEdit: canEditLead(req, lead) });
}));

router.patch('/:id', wrap(async (req, res) => {
  const { business } = req;
  const lead = await loadEditable(req);
  const body = req.body;
  const log = (type, text, metadata) => lead.activities.push({ type, text, actor: req.user._id, metadata });
  let becameWon = false;

  if (body.title !== undefined) {
    const title = str(body.title, 160);
    if (!title) throw badRequest('The lead needs a title.');
    lead.title = title;
  }
  if (body.requirement !== undefined) lead.requirement = str(body.requirement, 4000);
  if (body.source !== undefined) lead.source = str(body.source, 60);
  if (body.priority !== undefined && PRIORITIES.includes(body.priority) && body.priority !== lead.priority) {
    log('system', `Priority changed to ${body.priority}`);
    lead.priority = body.priority;
  }
  if (body.expectedCloseDate !== undefined) lead.expectedCloseDate = dateOrNull(body.expectedCloseDate);
  if (body.nextFollowUpAt !== undefined) {
    const next = dateOrNull(body.nextFollowUpAt);
    if ((next?.getTime() || 0) !== (lead.nextFollowUpAt?.getTime() || 0)) {
      log('followup', next ? 'Follow-up scheduled' : 'Follow-up cleared', next ? { at: next, note: str(body.followUpNote ?? lead.followUpNote, 300) } : undefined);
    }
    lead.nextFollowUpAt = next;
  }
  if (body.followUpNote !== undefined) lead.followUpNote = str(body.followUpNote, 300);

  if (body.stage !== undefined) {
    const stage = stageByKey(business, body.stage);
    if (!stage) throw badRequest('That stage does not exist in this business.');
    if (stage.key !== lead.stage) {
      const from = stageByKey(business, lead.stage);
      log('stage', `Moved from ${from?.name || lead.stage} to ${stage.name}`, { from: lead.stage, to: stage.key });
      lead.stage = stage.key;
      if (stage.isWon && lead.status !== 'won') {
        Object.assign(lead, { status: 'won', closedAt: new Date(), lostReason: '' });
        log('status', 'Marked as won');
        becameWon = true;
      } else if (!stage.isWon && lead.status !== 'open') {
        Object.assign(lead, { status: 'open', closedAt: undefined, lostReason: '' });
        log('status', 'Reopened');
      }
    }
  }

  if (body.status !== undefined && body.status !== lead.status) {
    if (body.status === 'lost') {
      const reason = str(body.lostReason, 200);
      if (!reason) throw badRequest('Choose why this lead was lost.');
      Object.assign(lead, { status: 'lost', lostReason: reason, closedAt: new Date() });
      log('status', `Marked as lost — ${reason}`);
    } else if (body.status === 'won') {
      const won = wonStage(business);
      if (lead.stage !== won.key) log('stage', `Moved to ${won.name}`, { from: lead.stage, to: won.key });
      Object.assign(lead, { stage: won.key, status: 'won', closedAt: new Date(), lostReason: '' });
      log('status', 'Marked as won');
      becameWon = true;
    } else if (body.status === 'open') {
      if (stageByKey(business, lead.stage)?.isWon) lead.stage = lastOpenStage(business).key;
      Object.assign(lead, { status: 'open', closedAt: undefined, lostReason: '' });
      log('status', 'Reopened');
    } else {
      throw badRequest('Unknown status.');
    }
  }

  if (body.assignedTo !== undefined) {
    if (!isManager(req.user)) throw forbidden('Only Admins can reassign leads.');
    const next = body.assignedTo ? await resolveOwner(req, body.assignedTo) : null;
    if (String(next || '') !== String(lead.assignedTo || '')) {
      const person = next ? await User.findById(next).select(PEOPLE) : null;
      log('assignment', person ? `Assigned to ${personName(person)}` : 'Unassigned');
      lead.assignedTo = next;
    }
  }

  if (body.items !== undefined) {
    const items = await buildItems(req, body.items, lead.items);
    lead.items = items;
    lead.quote = computeQuote(items, business.catalogSettings?.gstRate);
    if (items.length) lead.value = round2(lead.quote.subtotal + lead.quote.oneTime);
    log('quote', items.length ? `Quote updated — ${rupees(lead.quote.total)}` : 'Quote cleared', { total: lead.quote.total });
  }
  if (body.value !== undefined && !lead.items.length) lead.value = num(body.value) ?? 0;

  await lead.save();
  if (becameWon) await Customer.updateOne({ _id: lead.customer }, { $set: { type: 'customer' } });
  await populateLead(lead);
  return res.json({ lead, canEdit: true });
}));

// Log a call, meeting, WhatsApp, email or note — and optionally set the next follow-up.
router.post('/:id/activities', wrap(async (req, res) => {
  const lead = await loadEditable(req);
  const type = LOGGABLE_ACTIVITY_TYPES.includes(req.body.type) ? req.body.type : 'note';
  const text = str(req.body.text, 2000);
  if (!text) throw badRequest('Write a short note about what happened.');
  lead.activities.push({ type, text, actor: req.user._id });
  if (req.body.nextFollowUpAt !== undefined) {
    const next = dateOrNull(req.body.nextFollowUpAt);
    lead.nextFollowUpAt = next;
    lead.followUpNote = str(req.body.followUpNote, 300);
    lead.activities.push({ type: 'followup', text: next ? 'Follow-up scheduled' : 'Follow-up cleared', actor: req.user._id, metadata: next ? { at: next, note: lead.followUpNote } : undefined });
  }
  await lead.save();
  await populateLead(lead);
  return res.status(201).json({ lead, canEdit: true });
}));

router.delete('/:id', wrap(async (req, res) => {
  if (!canDeleteLeads(req)) throw forbidden('Only the Business Admin can delete leads.');
  if (!isId(req.params.id)) throw notFound('Lead not found.');
  const lead = await Lead.findOneAndDelete({ _id: req.params.id, business: req.business._id });
  if (!lead) throw notFound('Lead not found.');
  return res.status(204).send();
}));

export default router;
