import { Router } from 'express';
import mongoose from 'mongoose';
import { LOGGABLE_ACTIVITY_TYPES, PRIORITIES } from '../config/defaults.js';
import { protect, workspace } from '../middleware/auth.js';
import {
  approvalNow, canDeleteLead, canDeleteLeads, canEditLead, canEditPrices, canExport, canSeeCustomer, canSeeLead, isManager, leadScope,
} from '../lib/access.js';
import { createCustomer, resolveOwner } from '../lib/customers.js';
import {
  badRequest, cleanList, dateOrNull, dayRange, escapeRegex, forbidden, isId, notFound, num, str, wrap,
} from '../lib/http.js';
import { emailNewLead, newLeadPeople } from '../lib/leadEmail.js';
import { populateLead } from '../lib/leadView.js';
import { assertQuotationStage, requestDiscountApproval } from '../lib/discountApproval.js';
import { numberText } from '../lib/quotation.js';
import { quotationSettingsOf } from '../lib/business.js';
import {
  DISCOUNT_KINDS, computeQuote, discountOff, lineText, lineValue, priceNegotiated, rateNegotiated, round2, rupees,
} from '../lib/quote.js';
import Business from '../models/Business.js';
import Customer from '../models/Customer.js';
import Lead from '../models/Lead.js';
import Product from '../models/Product.js';
import User from '../models/User.js';

const router = Router();
router.use(protect, workspace);

const PEOPLE = 'firstName lastName role photo';
const CUSTOMER_BRIEF = 'companyName contactName phone whatsapp email gstin legalName tradeName address.city address.state type';
const oid = (value) => new mongoose.Types.ObjectId(String(value));
const personName = (user) => [user?.firstName, user?.lastName].filter(Boolean).join(' ');

const sortedStages = (business) => [...business.pipelineStages].sort((a, b) => a.order - b.order);
const stageByKey = (business, key) => business.pipelineStages.find((stage) => stage.key === String(key || '').toLowerCase());
const wonStage = (business) => business.pipelineStages.find((stage) => stage.isWon) || sortedStages(business).at(-1);
const firstOpenStage = (business) => sortedStages(business).find((stage) => !stage.isWon) || sortedStages(business)[0];
const lastOpenStage = (business) => sortedStages(business).filter((stage) => !stage.isWon).at(-1) || firstOpenStage(business);

// A line's negotiated discount (a % up to 100, or rupees). Only whoever may change prices can give
// or change one; for anyone else a line keeps the discount it had (none on a new line).
function lineDiscountFrom(raw, base, mayPrice) {
  const kept = { discount: Number(base?.discount) || 0, discountKind: DISCOUNT_KINDS.includes(base?.discountKind) ? base.discountKind : 'percent' };
  if (!mayPrice || (raw?.discount === undefined && raw?.discountKind === undefined)) return kept;
  const discountKind = DISCOUNT_KINDS.includes(raw.discountKind) ? raw.discountKind : kept.discountKind;
  const discount = raw.discount === undefined ? kept.discount : round2(num(raw.discount, { max: discountKind === 'percent' ? 100 : 1e12 }) ?? 0);
  return { discount, discountKind };
}

// The extra discount on the whole quote ({ kind, value, label }), or null for none.
function quoteDiscountFrom(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = DISCOUNT_KINDS.includes(raw.kind) ? raw.kind : 'percent';
  const value = round2(num(raw.value, { max: kind === 'percent' ? 100 : 1e12 }) ?? 0);
  return value > 0 ? { kind, value, label: str(raw.label, 60) } : null;
}

// A plan's rates with the values agreed for this customer (`incoming`, by position). Empty puts the
// card's value back. Only whoever may change prices can negotiate; anyone else keeps the rates as they are.
function negotiatedRates(rates, incoming, mayPrice) {
  if (!mayPrice || !Array.isArray(incoming)) return rates;
  return rates.map((rate, index) => {
    const raw = incoming[index];
    if (rate.type === 'price' && raw?.discount !== undefined && Number.isFinite(Number(rate.listValue))) {
      const discountKind = raw.discountKind === 'amount' ? 'amount' : 'percent';
      const discount = round2(num(raw.discount, { max: discountKind === 'percent' ? 100 : Number(rate.listValue) }) ?? 0);
      if (discount > 0) return { ...rate, discount, discountKind, value: String(round2(Number(rate.listValue) - discountOff(Number(rate.listValue), discountKind, discount))) };
      rate = { ...rate, discount: 0, discountKind };
    }
    if (raw?.value === undefined || raw?.value === null) return rate;
    const typed = str(raw.value, 120);
    if (!typed) return { ...rate, value: rate.listValue };
    if (rate.type === 'price') {
      const amount = Number(typed.replace(/[₹,\s]/g, ''));
      if (!Number.isFinite(amount) || amount < 0) throw badRequest(`${rate.label || 'A rate'}: enter an amount, such as 0.85.`);
      return { ...rate, value: String(amount) };
    }
    return { ...rate, value: typed };
  });
}

// The wording of a line's details with its rates as they are now (they sit from `ratesAt`).
const withRates = (item, rates) => [
  ...item.details.slice(0, item.ratesAt),
  ...rates.map(lineText),
  ...item.details.slice(item.ratesAt + (item.rates?.length || 0)),
];

// "Negotiated prices · WhatsApp (WABA) — Monthly: price ₹4,500 (card ₹5,000); Marketing message ₹0.85 / message
// (card ₹1 / message)", so the Business Admin sees in the lead's history what an Agent agreed.
function negotiationText(items) {
  const parts = [];
  for (const item of items) {
    const changes = [];
    if (priceNegotiated(item)) changes.push(`price ${rupees(item.price)} (card ${rupees(item.listPrice)})`);
    for (const rate of item.rates || []) {
      if (rateNegotiated(rate)) changes.push(`${rate.label} ${lineValue(rate)} (card ${lineValue({ ...rate, value: rate.listValue })})`);
    }
    if (changes.length) parts.push(`${item.productName ? `${item.productName} — ` : ''}${item.name}: ${changes.join('; ')}`);
  }
  return parts.length ? `Negotiated prices · ${parts.join(' · ')}`.slice(0, 2000) : '';
}

// " (₹500 discount given)" after a quote's total in the lead's history.
const discountNote = (quote) => (quote.discount > 0 ? ` (${rupees(quote.discount)} discount given)` : '');

// Quote lines. New catalog lines copy the product and plan as they are now; lines already on the
// lead keep their copy, and only quantity, price, one-time fee and GST can change on them. GST
// starts as the plan has it; whoever may change prices may also switch it on or off for a line.
async function buildItems(req, incoming, existing = []) {
  if (incoming === undefined || incoming === null) return [];
  if (!Array.isArray(incoming)) throw badRequest('The quote lines are not in the right shape.');
  if (incoming.length > 50) throw badRequest('A quote can have at most 50 lines.');
  const mayPrice = canEditPrices(req);
  const gstOf = (raw, fallback) => (mayPrice && typeof raw?.gst === 'boolean' ? raw.gst : Boolean(fallback));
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
      } : {};
      const rates = base.rates?.length ? negotiatedRates(base.rates, raw.rates, mayPrice) : base.rates || [];
      out.push({
        ...base,
        ...custom,
        rates,
        details: rates === base.rates ? base.details : withRates(base, rates),
        qty: qty ?? base.qty,
        price: mayPrice || base.listPrice === null ? (num(raw.price) ?? base.price) : base.price,
        ...lineDiscountFrom(raw, base, mayPrice),
        setupFee: mayPrice ? (num(raw.setupFee) ?? base.setupFee) : base.setupFee,
        gst: gstOf(raw, base.gst),
        note,
      });
      continue;
    }
    if (raw?.kind === 'custom') {
      if (!mayPrice) throw forbidden('You can add catalog items only. Ask an Admin to add a custom line.');
      const name = str(raw.name, 120);
      if (!name) throw badRequest('Each custom line needs a name.');
      out.push({ kind: 'custom', name, unit: str(raw.unit, 40), listPrice: null, price: num(raw.price) ?? 0, qty: qty ?? 1, ...lineDiscountFrom(raw, null, mayPrice), gst: Boolean(raw.gst), setupFee: num(raw.setupFee) ?? 0, details: [], note });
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
        qty: qty ?? 1, ...lineDiscountFrom(raw, null, mayPrice), gst: gstOf(raw, addOn.gst), setupFee: 0, details: addOn.items, note,
      });
      continue;
    }
    const plan = product.plans.id(raw.planRef);
    if (!plan) throw badRequest(`A plan of ${product.name} is no longer available. Please pick it again.`);
    const listPrice = plan.price ?? null;
    const listSetup = plan.setupFee ?? 0;
    const cardRates = plan.lines.map((line) => ({ label: line.label, value: line.value, unit: line.unit, type: line.type, listValue: line.value }));
    const rates = negotiatedRates(cardRates, raw.rates, mayPrice);
    const productDetails = product.details.map(lineText);
    out.push({
      kind: 'plan', product: product._id, planRef: String(plan._id), productName: product.name, name: plan.name, caption: plan.caption,
      unit: plan.unit, listPrice, price: listPrice === null || mayPrice ? (num(raw.price) ?? listPrice ?? 0) : listPrice,
      qty: qty ?? plan.qty ?? 1, qtyLabel: plan.qtyLabel, ...lineDiscountFrom(raw, null, mayPrice), gst: gstOf(raw, plan.gst),
      setupFee: mayPrice ? (num(raw.setupFee) ?? listSetup) : listSetup, setupLabel: listSetup ? plan.setupLabel : '',
      details: [...productDetails, ...rates.map(lineText), ...(product.note ? [product.note] : [])],
      rates,
      ratesAt: productDetails.length,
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
      $or: [{ companyName: pattern }, { contactName: pattern }, { phone: pattern }, { 'phones.number': pattern }, { email: pattern }, { gstin: pattern }, { legalName: pattern }, { tradeName: pattern }],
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
    // The list leaves out the activity and the quotation's history and approved copies (the lead itself has them).
    Lead.find(filter).select('-activities -quotation.history -quotation.versions.content').populate('customer', CUSTOMER_BRIEF).populate('assignedTo', PEOPLE)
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

  let lead;
  try {
    const discount = items.length && canEditPrices(req) ? quoteDiscountFrom(body.discount) : null;
    const quote = computeQuote(items, business.catalogSettings?.gstRate, discount);
    const { counters } = await Business.findByIdAndUpdate(business._id, { $inc: { 'counters.lead': 1 } }, { new: true, projection: { counters: 1 } });
    const nextFollowUpAt = dateOrNull(body.nextFollowUpAt);
    lead = new Lead({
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
      value: items.length ? quote.net : (num(body.value) ?? 0),
      items,
      discount,
      quote,
      expectedCloseDate: dateOrNull(body.expectedCloseDate),
      nextFollowUpAt,
      followUpNote: str(body.followUpNote, 300),
      assignedTo,
      createdBy: req.user._id,
      activities: [{ type: 'system', text: createdCustomer ? 'Lead created with a new customer' : 'Lead created', actor: req.user._id }],
    });
    if (items.length) lead.activities.push({ type: 'quote', text: `Quote of ${rupees(quote.total)} prepared${discountNote(quote)}`, actor: req.user._id, metadata: { total: quote.total } });
    const negotiated = negotiationText(items);
    if (negotiated) lead.activities.push({ type: 'quote', text: negotiated, actor: req.user._id });
    if (str(body.note)) lead.activities.push({ type: 'note', text: str(body.note, 2000), actor: req.user._id });
    if (nextFollowUpAt) lead.activities.push({ type: 'followup', text: 'Follow-up scheduled', actor: req.user._id, metadata: { at: nextFollowUpAt, note: lead.followUpNote } });
    requestDiscountApproval(req, lead);
    assertQuotationStage(req, lead);
    await lead.save();
    if (stage.isWon) await Customer.updateOne({ _id: customer._id }, { $set: { type: 'customer' } });
    await populateLead(lead);
  } catch (error) {
    if (createdCustomer) await Customer.deleteOne({ _id: customer._id });
    throw error;
  }
  // The lead is saved. The team's email about it goes out after the answer, so nobody waits for it.
  const team = await newLeadPeople(req, lead);
  res.status(201).json({ lead, emailing: (team?.people || []).map((person) => person.name || person.email) });
  if (team) emailNewLead(req, lead, team).catch((error) => console.error('New lead email:', error));
}));

async function loadEditable(req) {
  if (!isId(req.params.id)) throw notFound('Lead not found.');
  const lead = await Lead.findOne({ _id: req.params.id, business: req.business._id }).select('+discountApproval.snapshot');
  if (!lead || !canSeeLead(req, lead)) throw notFound('Lead not found.');
  if (!canEditLead(req, lead)) throw forbidden('You can only update your own leads.');
  return lead;
}

router.get('/:id', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Lead not found.');
  const lead = await Lead.findOne({ _id: req.params.id, business: req.business._id });
  if (!lead || !canSeeLead(req, lead)) throw notFound('Lead not found.');
  await populateLead(lead);
  return res.json({ lead, canEdit: canEditLead(req, lead), approval: approvalNow(req) });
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
      // What the person confirmed as done before moving on (the window on the stage rail), and their note.
      const confirmed = cleanList(body.stageDone, { max: 20, length: 40 });
      const done = sortedStages(business).filter((item) => confirmed.includes(item.key));
      const note = str(body.stageNote, 300);
      log('stage', `Moved from ${from?.name || lead.stage} to ${stage.name}${done.length ? ` · ${done.map((item) => item.name).join(', ')} done` : ''}`, {
        from: lead.stage, to: stage.key, ...(done.length ? { done: done.map((item) => item.key) } : {}), ...(note ? { note } : {}),
      });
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

  // The quote: its lines and the extra discount on the whole of it (which needs a lines' quote).
  const discountChanged = body.discount !== undefined && canEditPrices(req);
  if (body.items !== undefined || discountChanged) {
    const negotiatedBefore = negotiationText(lead.items);
    if (body.items !== undefined) lead.items = await buildItems(req, body.items, lead.items);
    const negotiatedNow = negotiationText(lead.items);
    if (negotiatedNow !== negotiatedBefore) log('quote', negotiatedNow || 'Back to the catalog card prices');
    if (discountChanged) lead.discount = quoteDiscountFrom(body.discount);
    if (!lead.items.length) lead.discount = null;
    lead.quote = computeQuote(lead.items, business.catalogSettings?.gstRate, lead.discount);
    requestDiscountApproval(req, lead);
    if (lead.items.length) lead.value = lead.quote.net;
    log('quote', lead.items.length ? `Quote updated — ${rupees(lead.quote.total)}${discountNote(lead.quote)}` : 'Quote cleared', { total: lead.quote.total });
    // A quotation waiting for approval, or already approved, has to be approved again with the new quote.
    const quotation = lead.quotation;
    if (quotation && ['pending', 'approved'].includes(quotation.status)) {
      const wasApproved = quotation.status === 'approved';
      if (wasApproved) quotation.revision += 1;
      Object.assign(quotation, { status: 'draft', submittedBy: null, submittedAt: null, reviewedBy: null, reviewedAt: null, reviewNote: '' });
      quotation.history.push({ action: 'reset', by: req.user._id, note: body.items !== undefined ? 'The quote lines changed' : 'The discount changed', revision: quotation.revision });
      const number = numberText(quotationSettingsOf(business).numberPrefix, quotation.number, quotation.revision);
      log('quotation', wasApproved ? `Quotation ${number} started: the quote changed after the last one was final` : `Quotation ${number} is back in draft: the quote changed`);
    }
  }
  if (body.value !== undefined && !lead.items.length) lead.value = num(body.value) ?? 0;

  assertQuotationStage(req, lead);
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

// Deleting hides the lead from everyone in the business (lists, quotations, follow-ups, reports) and
// keeps it for the Super Admin, who can restore it or delete it permanently (routes/deletedLeads.js).
router.delete('/:id', wrap(async (req, res) => {
  if (!canDeleteLeads(req)) throw forbidden('Only the Business Admin can delete leads in this business.');
  if (!isId(req.params.id)) throw notFound('Lead not found.');
  const lead = await Lead.findOne({ _id: req.params.id, business: req.business._id });
  if (!lead || !canSeeLead(req, lead)) throw notFound('Lead not found.');
  if (!canDeleteLead(req, lead)) throw forbidden('You can delete only your own leads.');
  const reason = str(req.body?.reason, 300);
  Object.assign(lead, { deletedAt: new Date(), deletedBy: req.user._id, deleteReason: reason });
  lead.activities.push({ type: 'system', text: `Lead deleted${reason ? ` — ${reason}` : ''}`, actor: req.user._id });
  await lead.save();
  return res.status(204).send();
}));

export default router;
