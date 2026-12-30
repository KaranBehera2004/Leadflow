import express, { Router } from 'express';
import { QUOTATION_ASSETS, QUOTATION_STATUSES } from '../config/defaults.js';
import { protect, requireFeature, workspace } from '../middleware/auth.js';
import { approvalNow, canEditLead, canSeeLead, isOwner, leadScope, permissionsFor } from '../lib/access.js';
import { pickCatalogSettings, pickQuotationSettings, quotationSettingsOf, workspaceView } from '../lib/business.js';
import { badRequest, escapeRegex, forbidden, isId, notFound, str, wrap } from '../lib/http.js';
import { PEOPLE, populateLead } from '../lib/leadView.js';
import { assertDiscountApproved } from '../lib/discountApproval.js';
import {
  followStage, numberText, pdfFileName, personName, pickQuotationFields, quotationAssets, quotationContent, sampleContent,
} from '../lib/quotation.js';
import { renderQuotationPdf } from '../lib/quotationPdf.js';
import Business from '../models/Business.js';
import BusinessAsset from '../models/BusinessAsset.js';
import Customer from '../models/Customer.js';
import Lead from '../models/Lead.js';

// Quotations: each lead has one, with revisions. An Agent prepares it and sends it for approval;
// the Business Admin approves it or sends it back with a note; only an approved quotation can be
// downloaded as a PDF (drafts preview with a DRAFT watermark). The Business Admin designs the PDF, and
// can switch the approval off: then whoever prepares a quotation finalises it. A discount is approved
// before any of this, whatever that switch says (assertDiscountApproved).
const router = Router();
router.use(protect, workspace, requireFeature('catalog'));

const MAX_VERSIONS = 10;
const ownersOnly = (req, res, next) => (isOwner(req.user) ? next() : next(forbidden('Only the Business Admin can do this.')));

async function loadLead(req, { edit = false } = {}) {
  if (!isId(req.params.id)) throw notFound('Lead not found.');
  const lead = await Lead.findOne({ _id: req.params.id, business: req.business._id }).select('+discountApproval.snapshot');
  if (!lead || !canSeeLead(req, lead)) throw notFound('Lead not found.');
  if (edit && !canEditLead(req, lead)) throw forbidden('You can only work on quotations of your own leads.');
  assertDiscountApproved(lead);
  return lead;
}

function quotationOf(lead) {
  if (!lead.quotation) throw notFound('This lead has no quotation yet.');
  return lead.quotation;
}

const numberOf = (business, quotation) => numberText(quotationSettingsOf(business).numberPrefix, quotation.number, quotation.revision);
const event = (req, action, quotation, note = '') => quotation.history.push({ action, by: req.user._id, note: str(note, 1000), revision: quotation.revision });
const activity = (req, lead, text) => lead.activities.push({ type: 'quotation', text, actor: req.user._id });

async function respond(req, res, lead, status = 200) {
  await populateLead(lead);
  return res.status(status).json({ lead, canEdit: canEditLead(req, lead), approval: approvalNow(req) });
}

// The PDF answer: shown in the page (inline) or saved (attachment).
function sendPdf(res, pdf, name, disposition = 'inline') {
  const ascii = name.replace(/[^\x20-\x7e]/g, '').replace(/"/g, '') || 'quotation.pdf';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('Cache-Control', 'no-store');
  return res.send(pdf);
}

/** Approves the lead's quotation as it stands: freezes what it says as the new version. */
async function approve(req, lead, note) {
  const quotation = lead.quotation;
  const at = new Date();
  await lead.populate([{ path: 'customer' }, { path: 'assignedTo', select: PEOPLE }, { path: 'createdBy', select: PEOPLE }]);
  const content = quotationContent({ lead, business: req.business, quotation, at, approvedBy: req.user });
  quotation.versions.push({ revision: quotation.revision, approvedAt: at, approvedBy: req.user._id, total: content.quote?.total ?? content.estimatedValue, content });
  if (quotation.versions.length > MAX_VERSIONS) quotation.versions.splice(0, quotation.versions.length - MAX_VERSIONS);
  Object.assign(quotation, { status: 'approved', reviewedBy: req.user._id, reviewedAt: at, reviewNote: str(note, 1000) });
  event(req, 'approved', quotation, note);
}

// ---------- The list, and the counts for the sidebar ----------

const LIST_FIELDS = 'number title customer assignedTo createdBy stage status value quote quotation.number quotation.revision quotation.status '
  + 'quotation.subject quotation.submittedAt quotation.submittedBy quotation.reviewedAt quotation.reviewedBy quotation.reviewNote quotation.updatedAt '
  + 'quotation.createdBy quotation.createdAt';

router.get('/', wrap(async (req, res) => {
  const scope = { ...leadScope(req), quotation: { $ne: null } };
  const filter = { ...scope };
  if (QUOTATION_STATUSES.includes(req.query.status)) filter['quotation.status'] = req.query.status;
  const text = str(req.query.q, 80);
  if (text) {
    const pattern = new RegExp(escapeRegex(text), 'i');
    const customers = await Customer.find({ business: req.business._id, $or: [{ companyName: pattern }, { contactName: pattern }, { legalName: pattern }] }).select('_id').limit(500).lean();
    const or = [{ title: pattern }, { 'quotation.subject': pattern }, { customer: { $in: customers.map((customer) => customer._id) } }];
    const number = text.match(/(\d{1,9})/);
    if (number) or.push({ 'quotation.number': Number(number[1]) }, { number: Number(number[1]) });
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, { $or: or }];
      delete filter.$or;
    } else {
      filter.$or = or;
    }
  }
  const [leads, byStatus] = await Promise.all([
    Lead.find(filter).select(LIST_FIELDS).populate('customer', 'companyName contactName legalName tradeName')
      .populate('assignedTo', PEOPLE).populate('quotation.createdBy', PEOPLE).populate('quotation.submittedBy', PEOPLE).populate('quotation.reviewedBy', PEOPLE)
      .sort({ 'quotation.updatedAt': -1 }).limit(300),
    Lead.aggregate([{ $match: { ...leadScope(req), quotation: { $ne: null } } }, { $group: { _id: '$quotation.status', count: { $sum: 1 } } }]),
  ]);
  const counts = Object.fromEntries(QUOTATION_STATUSES.map((status) => [status, 0]));
  for (const row of byStatus) counts[row._id] = row.count;
  counts.all = Object.values(counts).reduce((sum, value) => sum + value, 0);
  return res.json({ leads, counts });
}));

// What needs someone's attention: quotations to approve (Business Admin) and ones sent back (everyone's own).
router.get('/summary', wrap(async (req, res) => {
  const scope = leadScope(req);
  const mine = { $or: [{ 'quotation.createdBy': req.user._id }, { 'quotation.submittedBy': req.user._id }, { assignedTo: req.user._id }] };
  const [toApprove, sentBack] = await Promise.all([
    isOwner(req.user) ? Lead.countDocuments({ ...scope, 'quotation.status': 'pending' }) : 0,
    Lead.countDocuments({ business: req.business._id, 'quotation.status': 'changes', ...mine }),
  ]);
  return res.json({ toApprove, sentBack });
}));

// ---------- The design: images and the preview ----------

const IMAGE_TYPES = ['image/png', 'image/jpeg'];
const kindOf = (req) => {
  if (!QUOTATION_ASSETS.includes(req.params.kind)) throw notFound('Unknown image.');
  return req.params.kind;
};
const imageType = (data) => {
  if (data.length > 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png';
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  return null;
};

router.get('/assets/:kind', wrap(async (req, res) => {
  const asset = await BusinessAsset.findOne({ business: req.business._id, kind: kindOf(req) });
  if (!asset) throw notFound('No image yet.');
  res.setHeader('Content-Type', asset.contentType);
  res.setHeader('Cache-Control', 'private, max-age=60');
  return res.send(asset.data);
}));

router.put('/assets/:kind', ownersOnly, express.raw({ type: IMAGE_TYPES, limit: '1mb' }), wrap(async (req, res) => {
  const kind = kindOf(req);
  const data = Buffer.isBuffer(req.body) ? req.body : null;
  const contentType = data?.length ? imageType(data) : null;
  if (!contentType) throw badRequest('Use a PNG or JPEG image, up to 1 MB.');
  await BusinessAsset.findOneAndUpdate(
    { business: req.business._id, kind },
    { $set: { data, contentType, updatedBy: req.user._id } },
    { upsert: true, setDefaultsOnInsert: true },
  );
  req.business.set(`quotationSettings.assets.${kind}`, Date.now());
  await req.business.save();
  return res.json({ business: workspaceView(req.business), permissions: permissionsFor(req) });
}));

router.delete('/assets/:kind', ownersOnly, wrap(async (req, res) => {
  const kind = kindOf(req);
  await BusinessAsset.deleteOne({ business: req.business._id, kind });
  req.business.set(`quotationSettings.assets.${kind}`, 0);
  await req.business.save();
  return res.json({ business: workspaceView(req.business), permissions: permissionsFor(req) });
}));

/** The design being edited over the saved one ("columns.qty" style keys from pickQuotationSettings). */
function designWith(business, input) {
  const design = quotationSettingsOf(business);
  for (const [key, value] of Object.entries(pickQuotationSettings(input || {}))) {
    if (key.startsWith('columns.')) design.columns[key.slice(8)] = value;
    else design[key] = value;
  }
  return design;
}

// The design page's preview: the newest quoted lead (or a made-up one) with the unsaved design.
router.post('/design-preview', ownersOnly, wrap(async (req, res) => {
  const base = req.business.toObject();
  const business = { ...base, catalogSettings: { ...base.catalogSettings, ...pickCatalogSettings(req.body.catalog || {}) } };
  const design = designWith(req.business, req.body.design);
  const lead = await Lead.findOne({ ...leadScope(req), 'items.0': { $exists: true } }).sort({ updatedAt: -1 })
    .populate('customer').populate('assignedTo', PEOPLE).populate('createdBy', PEOPLE);
  const content = lead
    ? quotationContent({ lead, business, quotation: lead.quotation?.toObject() || { number: (req.business.counters?.quotation || 0) + 1, subject: lead.title } })
    : sampleContent(business);
  const pdf = await renderQuotationPdf({ content, design, assets: await quotationAssets(req.business), watermark: { word: 'SAMPLE', line: 'Design preview', color: '#475569' } });
  return sendPdf(res, pdf, 'quotation-design-preview.pdf');
}));

// ---------- One lead's quotation ----------

// Start the lead's quotation (or get the one it has).
router.post('/lead/:id', wrap(async (req, res) => {
  const lead = await loadLead(req, { edit: true });
  if (lead.quotation) return respond(req, res, lead);
  if (lead.status === 'lost') throw badRequest('Reopen this lead before preparing a quotation.');
  const { counters } = await Business.findByIdAndUpdate(req.business._id, { $inc: { 'counters.quotation': 1 } }, { new: true, projection: { counters: 1 } });
  lead.quotation = {
    number: counters.quotation,
    subject: lead.title,
    validityDays: req.business.catalogSettings?.quoteValidityDays || 15,
    createdBy: req.user._id,
    history: [{ action: 'created', by: req.user._id }],
  };
  activity(req, lead, `Quotation ${numberOf(req.business, lead.quotation)} started`);
  followStage(lead, req.business, 'quotation', req.user._id);
  await lead.save();
  return respond(req, res, lead, 201);
}));

// Change its words. An approved one is changed through "revise"; one waiting for approval is
// withdrawn first (the Business Admin may change it while reviewing).
router.patch('/lead/:id', wrap(async (req, res) => {
  const lead = await loadLead(req, { edit: true });
  const quotation = quotationOf(lead);
  if (quotation.status === 'approved') throw badRequest('This quotation is approved. Choose “Make changes” to start a new revision.');
  if (quotation.status === 'pending' && !isOwner(req.user)) throw badRequest('It is waiting for approval. Withdraw it to make changes.');
  Object.assign(quotation, pickQuotationFields(req.body, quotation));
  await lead.save();
  return respond(req, res, lead);
}));

// Send it for approval, or finalise it straight away when this person's quotations don't need one. Once
// approval is switched off, that goes for one still waiting too (the Business Admin can approve it as before).
router.post('/lead/:id/submit', wrap(async (req, res) => {
  const lead = await loadLead(req, { edit: true });
  const quotation = quotationOf(lead);
  const { needed, off } = approvalNow(req);
  const released = quotation.status === 'pending' && off && !isOwner(req.user);
  if (!released && !['draft', 'changes'].includes(quotation.status)) throw badRequest('This quotation has already been sent.');
  if (!lead.items.length) throw badRequest('Add the quote lines before sending the quotation.');
  const number = numberOf(req.business, quotation);
  if (needed) {
    Object.assign(quotation, { status: 'pending', submittedBy: req.user._id, submittedAt: new Date(), reviewedBy: null, reviewedAt: null, reviewNote: '' });
    event(req, 'submitted', quotation, req.body.note);
    activity(req, lead, `Quotation ${number} sent to the Business Admin for approval`);
    followStage(lead, req.business, 'approval_pending', req.user._id);
  } else {
    if (released) event(req, 'withdrawn', quotation);
    Object.assign(quotation, { submittedBy: req.user._id, submittedAt: new Date() });
    await approve(req, lead, req.body.note);
    activity(req, lead, `Quotation ${number} finalised by ${personName(req.user)}${off && !isOwner(req.user) ? ', as quotation approval is switched off' : ''}`);
    followStage(lead, req.business, 'approval_received', req.user._id);
  }
  await lead.save();
  return respond(req, res, lead);
}));

router.post('/lead/:id/approve', ownersOnly, wrap(async (req, res) => {
  const lead = await loadLead(req);
  const quotation = quotationOf(lead);
  if (quotation.status !== 'pending') throw badRequest('Only a quotation waiting for approval can be approved.');
  if (!lead.items.length) throw badRequest('This quotation has no lines to approve.');
  await approve(req, lead, req.body.note);
  activity(req, lead, `Quotation ${numberOf(req.business, quotation)} approved by ${personName(req.user)}`);
  followStage(lead, req.business, 'approval_received', req.user._id);
  await lead.save();
  return respond(req, res, lead);
}));

router.post('/lead/:id/changes', ownersOnly, wrap(async (req, res) => {
  const lead = await loadLead(req);
  const quotation = quotationOf(lead);
  if (quotation.status !== 'pending') throw badRequest('Only a quotation waiting for approval can be sent back.');
  const note = str(req.body.note, 1000);
  if (!note) throw badRequest('Write what needs to change, so the Agent knows what to fix.');
  Object.assign(quotation, { status: 'changes', reviewedBy: req.user._id, reviewedAt: new Date(), reviewNote: note });
  event(req, 'changes', quotation, note);
  activity(req, lead, `Quotation ${numberOf(req.business, quotation)} sent back for changes: ${note}`);
  await lead.save();
  return respond(req, res, lead);
}));

router.post('/lead/:id/withdraw', wrap(async (req, res) => {
  const lead = await loadLead(req, { edit: true });
  const quotation = quotationOf(lead);
  if (quotation.status !== 'pending') throw badRequest('Only a quotation waiting for approval can be withdrawn.');
  Object.assign(quotation, { status: 'draft', submittedBy: null, submittedAt: null });
  event(req, 'withdrawn', quotation);
  activity(req, lead, `Quotation ${numberOf(req.business, quotation)} withdrawn from approval`);
  await lead.save();
  return respond(req, res, lead);
}));

// Change an approved quotation: the next revision starts as a draft. The approved one stays downloadable.
router.post('/lead/:id/revise', wrap(async (req, res) => {
  const lead = await loadLead(req, { edit: true });
  const quotation = quotationOf(lead);
  if (quotation.status !== 'approved') throw badRequest('Only an approved quotation is revised.');
  quotation.revision += 1;
  Object.assign(quotation, { status: 'draft', submittedBy: null, submittedAt: null, reviewedBy: null, reviewedAt: null, reviewNote: '' });
  event(req, 'revised', quotation);
  activity(req, lead, `Quotation ${numberOf(req.business, quotation)} started (revision ${quotation.revision})`);
  await lead.save();
  return respond(req, res, lead);
}));

// The live preview, with unsaved changes. Until it's approved, every page says DRAFT.
router.post('/lead/:id/preview', wrap(async (req, res) => {
  const lead = await loadLead(req);
  const quotation = quotationOf(lead);
  const design = quotationSettingsOf(req.business);
  const assets = await quotationAssets(req.business);
  const latest = quotation.versions.at(-1);
  if (quotation.status === 'approved' && latest) {
    return sendPdf(res, await renderQuotationPdf({ content: latest.content, design, assets }), pdfFileName(latest.content));
  }
  await lead.populate([{ path: 'customer' }, { path: 'assignedTo', select: PEOPLE }, { path: 'createdBy', select: PEOPLE }]);
  const draft = { ...quotation.toObject(), ...pickQuotationFields(req.body || {}, quotation) };
  const content = quotationContent({ lead, business: req.business, quotation: draft });
  const { needed, off } = approvalNow(req);
  const line = {
    pending: off ? 'Not finalised yet · not for sending' : 'Waiting for approval · not for sending',
    changes: 'Changes requested · not for sending',
    draft: needed ? 'Not approved yet · not for sending' : 'Not finalised yet · not for sending',
  }[quotation.status];
  return sendPdf(res, await renderQuotationPdf({ content, design, assets, watermark: { word: 'DRAFT', line } }), pdfFileName(content));
}));

// The approved quotation as a PDF to keep or send: the newest approved version, or ?revision=N.
router.get('/lead/:id/pdf', wrap(async (req, res) => {
  const lead = await loadLead(req);
  const quotation = quotationOf(lead);
  const wanted = req.query.revision !== undefined ? Number(req.query.revision) : null;
  const version = wanted === null ? quotation.versions.at(-1) : quotation.versions.find((item) => item.revision === wanted);
  if (!version) throw forbidden(`The quotation can be downloaded once it is ${approvalNow(req).off ? 'finalised' : 'approved'}.`);
  const pdf = await renderQuotationPdf({ content: version.content, design: quotationSettingsOf(req.business), assets: await quotationAssets(req.business) });
  return sendPdf(res, pdf, pdfFileName(version.content), 'attachment');
}));

export default router;
