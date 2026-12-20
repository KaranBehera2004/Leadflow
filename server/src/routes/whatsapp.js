import crypto from 'node:crypto';
import { Router } from 'express';
import { businessUnavailable, protect, requireFeature, workspace } from '../middleware/auth.js';
import { TEMPLATE_FIELD_KEYS, WHATSAPP_TEAM_ROLES } from '../config/defaults.js';
import { canEditLead, canSeeLead, isManager, isOwner } from '../lib/access.js';
import { quotationSettingsOf } from '../lib/business.js';
import { badRequest, forbidden, isId, notFound, str, wrap } from '../lib/http.js';
import { PEOPLE, populateLead } from '../lib/leadView.js';
import { assertDiscountApproved } from '../lib/discountApproval.js';
import { pdfFileName, personName, quotationAssets } from '../lib/quotation.js';
import { renderQuotationPdf } from '../lib/quotationPdf.js';
import { encryptSecret } from '../lib/secrets.js';
import { API_KEY, connectionOf, quotationLinkToken, readQuotationLinkToken, whatsappCall } from '../lib/whatsapp.js';
import Business from '../models/Business.js';
import Lead from '../models/Lead.js';
import User from '../models/User.js';

// WhatsApp from LeadFlow (Settings → WhatsApp, and Send WhatsApp on a lead). The business connects its
// JustConnect WhatsApp account with an API key; messages go from the number chosen here and the
// customer's replies arrive in that app's Inbox. See lib/whatsapp.js.

const router = Router();
router.use(protect, workspace, requireFeature('whatsapp'));
const ownersOnly = (req, res, next) => (isOwner(req.user) ? next() : next(forbidden('Only the Business Admin can change the WhatsApp connection.')));
const managersOnly = (req, res, next) => (isManager(req.user) ? next() : next(forbidden('Only the Business Admin and managers can save template fields for the team.')));
const ROLE_NAMES = { business_admin: 'Business Admin', operational_manager: 'Operational Manager' };

// What a key must be allowed to do for LeadFlow, with the words the WhatsApp app uses for it.
const NEEDED = [['contacts:write', 'Add and update customers'], ['templates:read', 'Read templates'], ['messages:send', 'Send messages']];
const digits = (value) => String(value || '').replace(/\D/g, '');
// A template's blanks: key is what the WhatsApp app takes (counted from 0), fills is what the text shows ({{1}}).
const blanksOf = (list) => (Array.isArray(list) ? list : [])
  .filter((blank) => /^\d{1,2}$/.test(String(blank?.key)))
  .map((blank) => ({ key: String(blank.key), fills: str(blank.fills, 10) || `{{${Number(blank.key) + 1}}}` }));

async function connectionView(business) {
  const connection = business.whatsapp;
  if (!connection?.apiKey) return { connected: false };
  const by = connection.connectedBy ? await User.findById(connection.connectedBy).select(PEOPLE).lean() : null;
  return {
    connected: true,
    account: connection.account,
    keyPrefix: connection.keyPrefix,
    numbers: connection.numbers,
    numberId: connection.numberId,
    connectedAt: connection.connectedAt,
    connectedBy: by ? personName(by) : '',
  };
}

// Asks the WhatsApp app what this key is: its business, permissions and numbers.
async function inspectKey(apiKey) {
  const me = await whatsappCall(apiKey, 'GET', '/me');
  const missing = NEEDED.filter(([scope]) => me.allowed?.[scope] !== true).map(([, label]) => label);
  if (missing.length) {
    throw badRequest(`This key may not: ${missing.join(', ')}. In the WhatsApp app, open Integrations → API keys and make a key with these ticked.`, { code: 'WHATSAPP_KEY_SCOPES' });
  }
  const { numbers = [] } = await whatsappCall(apiKey, 'GET', '/numbers');
  if (!numbers.length) throw badRequest('This key has no WhatsApp number to send from. Connect a number in the WhatsApp app, or make a key that may use one.', { code: 'WHATSAPP_NO_NUMBER' });
  return {
    account: str(me.business?.name, 120),
    numbers: numbers.map((number) => ({ id: String(number.id), phone: str(number.phone, 20), name: str(number.name, 80) })),
    usual: numbers.find((number) => number.default)?.id,
  };
}

function connect(business, apiKey, found, actor) {
  const kept = found.numbers.find((number) => number.id === business.whatsapp?.numberId);
  business.whatsapp = {
    apiKey: encryptSecret(apiKey),
    keyPrefix: apiKey.slice(0, 11),
    account: found.account,
    numbers: found.numbers,
    numberId: kept?.id || (found.usual && String(found.usual)) || found.numbers[0].id,
    connectedAt: business.whatsapp?.connectedAt && kept ? business.whatsapp.connectedAt : new Date(),
    connectedBy: business.whatsapp?.connectedBy && kept ? business.whatsapp.connectedBy : actor,
  };
}

router.get('/', ownersOnly, wrap(async (req, res) => res.json({ connection: await connectionView(req.business) })));

router.post('/connect', ownersOnly, wrap(async (req, res) => {
  const apiKey = str(req.body.apiKey, 80);
  if (!API_KEY.test(apiKey)) throw badRequest('Paste the whole key: it starts with wk_ and is 51 characters long.');
  connect(req.business, apiKey, await inspectKey(apiKey), req.user._id);
  await req.business.save();
  return res.json({ connection: await connectionView(req.business) });
}));

// Checks the saved key again and refreshes its numbers (Test again).
router.post('/check', ownersOnly, wrap(async (req, res) => {
  const { apiKey } = connectionOf(req.business);
  connect(req.business, apiKey, await inspectKey(apiKey), req.user._id);
  await req.business.save();
  return res.json({ connection: await connectionView(req.business) });
}));

router.patch('/', ownersOnly, wrap(async (req, res) => {
  connectionOf(req.business);
  const numberId = str(req.body.numberId, 40);
  if (!req.business.whatsapp.numbers.some((number) => number.id === numberId)) throw badRequest('Choose one of the numbers this key may use.');
  req.business.whatsapp.numberId = numberId;
  await req.business.save();
  return res.json({ connection: await connectionView(req.business) });
}));

router.delete('/', ownersOnly, wrap(async (req, res) => {
  req.business.whatsapp = null;
  await req.business.save();
  return res.json({ connection: { connected: false } });
}));

// Approved templates that can go from the chosen number, each with the fields the team saved for its
// blanks. for=quotation: only those with a Document heading (the quotation PDF goes there); otherwise
// all, a Document one marked `document` (it can go only with an approved quotation).
router.get('/templates', wrap(async (req, res) => {
  const { apiKey, number } = connectionOf(req.business);
  const { templates = [] } = await whatsappCall(apiKey, 'GET', '/templates');
  const forQuotation = req.query.for === 'quotation';
  // A template belongs to one WhatsApp account, so only that account's numbers can send it. The app
  // lists, for each template, which of this key's numbers can: an empty list means none of them can
  // (a template of another account, e.g. another business's, or the number's account before it moved).
  // Only an older app leaves `numbers` out; then every template is offered.
  const fromNumber = (template) => !number || !Array.isArray(template.numbers) || template.numbers.some((phone) => digits(phone) === digits(number.phone));
  const list = templates
    .filter(fromNumber)
    .map((template) => {
      const document = Boolean(template.header?.needsMedia && template.header.mediaType === 'DOC');
      const buttonValue = (template.buttons || []).some((button) => button.needsValue);
      return {
        templateId: template.templateId,
        name: template.name,
        language: template.language,
        category: template.category,
        body: template.body,
        blanks: blanksOf(template.parameterValues),
        headerText: template.header?.format === 'TEXT' ? template.header.text || '' : '',
        headerBlanks: blanksOf(template.header?.headerParameterValues),
        document,
        unavailable: buttonValue ? 'Has a button that needs a value. Send it from the WhatsApp app.' : '',
      };
    })
    .filter((template) => (forQuotation ? template.document : true))
    .map((template) => {
      const saved = (req.business.whatsappTemplateFields || []).find((item) => item.templateId === template.templateId);
      return { ...template, fields: saved ? { blanks: saved.blanks || {}, headerBlanks: saved.headerBlanks || {}, savedAt: saved.savedAt } : null };
    });
  return res.json({ templates: list, number });
}));

// Saves where a template's blanks take their values from, for everyone in the business.
const cleanFields = (raw) => Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {})
  .filter(([key, value]) => /^\d{1,2}$/.test(key) && TEMPLATE_FIELD_KEYS.includes(value?.field))
  .slice(0, 30)
  .map(([key, value]) => [key, value.field === 'custom' ? { field: 'custom', text: str(value.text, 200) } : { field: value.field }]));
router.put('/templates/:templateId/fields', managersOnly, wrap(async (req, res) => {
  const templateId = str(req.params.templateId, 120);
  if (!templateId) throw badRequest('Choose a template.');
  const entry = { templateId, name: str(req.body.name, 120), blanks: cleanFields(req.body.blanks), headerBlanks: cleanFields(req.body.headerBlanks), savedBy: req.user._id, savedAt: new Date() };
  const list = (req.business.whatsappTemplateFields || []).filter((item) => item.templateId !== templateId);
  req.business.whatsappTemplateFields = [entry, ...list].slice(0, 200);
  await req.business.save();
  return res.json({ fields: { blanks: entry.blanks, headerBlanks: entry.headerBlanks, savedAt: entry.savedAt } });
}));

// The people a member can message on WhatsApp from a lead: the one they report to first, then the
// Business Admin and the Operational Managers. Someone without a mobile number is listed, unusable.
router.get('/team', wrap(async (req, res) => {
  const people = await User.find({ business: req.business._id, isActive: true, role: { $in: WHATSAPP_TEAM_ROLES }, _id: { $ne: req.user._id } })
    .select('firstName lastName role phone').lean();
  const mine = String(req.user.reportsTo || '');
  const rank = (person) => (String(person._id) === mine ? 0 : person.role === 'business_admin' ? 1 : 2);
  people.sort((a, b) => rank(a) - rank(b) || personName(a).localeCompare(personName(b)));
  return res.json({
    team: people.map((person) => ({ _id: person._id, name: personName(person), role: person.role, roleName: ROLE_NAMES[person.role] || person.role, phone: person.phone || '', mine: String(person._id) === mine })),
  });
}));

// ---------- Sending from a lead ----------

// The customer's number with its country code (+…), as the WhatsApp app takes it: one written with +
// keeps its code; 10 digits (or 0 and 10 digits) are Indian; 11–15 digits already start with the code.
function customerNumber(value) {
  const raw = String(value || '').trim();
  const plain = digits(raw);
  if (raw.startsWith('+')) return plain.length >= 8 && plain.length <= 15 ? `+${plain}` : '';
  const national = plain.replace(/^0(?=\d{10}$)/, '');
  if (national.length === 10) return `+91${national}`;
  return plain.length >= 11 && plain.length <= 15 ? `+${plain}` : '';
}

// A template value as WhatsApp takes it: one line, no tabs, never more than 4 spaces in a row.
const oneLine = (value) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {5,}/g, '    ');
const valuesFrom = (raw) => Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {})
  .filter(([key]) => /^\d{1,2}$/.test(key))
  .map(([key, value]) => [key, str(oneLine(value), 500)]));

// The person in the WhatsApp app: found by number, else added. An existing contact keeps the name
// the team there gave them. person: { contactName, companyName, email, tags }.
async function ensureContact(apiKey, to, person) {
  try {
    await whatsappCall(apiKey, 'GET', `/contacts/${encodeURIComponent(to)}`);
  } catch (error) {
    if (!['CONTACT_NOT_FOUND', 'SCOPE_MISSING', 'PERMISSION_DENIED'].includes(error.extra?.code)) throw error;
    await whatsappCall(apiKey, 'POST', '/contacts', {
      phone: to,
      name: str(person.contactName || person.companyName, 120) || undefined,
      company: str(person.companyName, 120) || undefined,
      email: person.email || undefined,
      tags: person.tags || ['LeadFlow'],
    });
  }
}

router.post('/lead/:id/send', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Lead not found.');
  const lead = await Lead.findOne({ _id: req.params.id, business: req.business._id }).select('+discountApproval.snapshot').populate('customer');
  if (!lead || !canSeeLead(req, lead)) throw notFound('Lead not found.');
  if (!canEditLead(req, lead)) throw forbidden('You can send WhatsApp messages only on your own leads.');
  const body = req.body || {};
  const kind = ['text', 'template', 'quotation'].includes(body.kind) ? body.kind : null;
  if (!kind) throw badRequest('Choose what to send.');
  const customer = lead.customer;
  if (!customer) throw badRequest('This lead has no customer to message.');
  // To a team member (their Business Admin or Operational Manager), or to the customer.
  let member = null;
  if (body.teamMember) {
    member = isId(body.teamMember)
      ? await User.findOne({ _id: body.teamMember, business: req.business._id, isActive: true, role: { $in: WHATSAPP_TEAM_ROLES } }).select('firstName lastName role phone email')
      : null;
    if (!member) throw badRequest('Choose the Business Admin or an Operational Manager of this business.');
    if (!customerNumber(member.phone)) throw badRequest(`${personName(member)} has no mobile number saved. Add it in Team, then try again.`);
  }
  const to = customerNumber(member ? member.phone : body.to || customer.whatsapp || customer.phone);
  if (!to) throw badRequest('Enter the customer’s WhatsApp number: 10 digits, or with the country code (+…).');
  const toText = member ? `${personName(member)} (${ROLE_NAMES[member.role] || member.role}, ${to})` : to;
  const requestId = /^[A-Za-z0-9_-]{8,60}$/.test(String(body.requestId || '')) ? body.requestId : crypto.randomUUID().replace(/-/g, '');
  const { apiKey, number } = connectionOf(req.business);
  const from = number?.id;
  const templateId = str(body.templateId, 120);
  const templateName = str(body.templateName, 120) || templateId;
  const template = () => ({ templateId, parameterValues: valuesFrom(body.values), headerParameterValues: valuesFrom(body.headerValues) });

  let call;
  let text;
  if (kind === 'text') {
    const message = str(body.text, 4000);
    if (!message) throw badRequest('Write the message.');
    call = ['/messages/text', { to, from, body: message }];
    text = `WhatsApp message sent: “${message.length > 300 ? `${message.slice(0, 297)}…` : message}”`;
  } else if (kind === 'template') {
    if (!templateId) throw badRequest('Choose a template.');
    call = ['/messages/template', { to, from, template: template() }];
    text = `WhatsApp template “${templateName}” sent`;
  } else {
    assertDiscountApproved(lead);
    // Only an approved quotation goes: not a draft, nor one waiting for approval or being revised.
    const version = lead.quotation?.status === 'approved' ? lead.quotation.versions?.at(-1) : null;
    if (!version) throw badRequest('Only an approved quotation can be sent. Send it for approval first.', { code: 'QUOTATION_NOT_APPROVED' });
    const content = version.content;
    const fileName = pdfFileName(content);
    if (templateId) {
      const origin = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
      const url = `${origin}/api/v1/shared/quotations/${quotationLinkToken(String(lead._id), version.revision)}`;
      call = ['/messages/template', { to, from, template: { ...template(), media: { type: 'DOC', url, fileName } } }];
      text = `Quotation ${content.numberText} sent on WhatsApp (template “${templateName}”)`;
    } else {
      const pdf = await renderQuotationPdf({ content, design: quotationSettingsOf(req.business), assets: await quotationAssets(req.business) });
      call = ['/messages/media', { to, from, file: { data: pdf.toString('base64'), mimeType: 'application/pdf', fileName }, caption: str(body.caption, 1000) }];
      text = `Quotation ${content.numberText} sent on WhatsApp`;
    }
  }

  await ensureContact(apiKey, to, member
    ? { contactName: personName(member), companyName: req.business.name, email: member.email, tags: ['LeadFlow', 'Team'] }
    : customer);
  const result = await whatsappCall(apiKey, 'POST', call[0], call[1], { idempotencyKey: `lf-${requestId}-${kind}${kind === 'quotation' && templateId ? '-template' : ''}` });
  const sent = result.message || {};
  // A retry of a send that already went (same request) gets the same message back: note it once.
  const noted = sent.id && lead.activities.some((activity) => activity.type === 'whatsapp' && String(activity.metadata?.messageId || '') === String(sent.id));
  if (!noted) {
    lead.activities.push({
      type: 'whatsapp', text: `${text} to ${toText}`, actor: req.user._id,
      metadata: { kind, messageId: sent.id || null, status: sent.status || 'queued', to, from: number?.phone || '', ...(member ? { teamMember: member._id } : {}) },
    });
    await lead.save();
  }
  await populateLead(lead);
  return res.status(201).json({ lead, canEdit: true, message: sent, to, ...(member ? { teamMember: { name: personName(member), role: ROLE_NAMES[member.role] || member.role } } : {}) });
}));

export default router;

// ---------- The public quotation link (no sign-in) ----------
// What WhatsApp fetches for a template's document heading: one approved revision, for a few days.
export const sharedRoutes = Router();
sharedRoutes.get('/quotations/:token', wrap(async (req, res) => {
  const found = readQuotationLinkToken(req.params.token);
  const lead = found ? await Lead.findById(found.leadId).select('+discountApproval.snapshot') : null;
  const version = lead?.quotation?.versions?.find((item) => item.revision === found.revision);
  const business = version ? await Business.findById(lead.business) : null;
  if (!version || !business || businessUnavailable(business)) throw notFound('This quotation link is not valid or has expired.');
  assertDiscountApproved(lead);
  const pdf = await renderQuotationPdf({ content: version.content, design: quotationSettingsOf(business), assets: await quotationAssets(business) });
  const name = pdfFileName(version.content);
  const ascii = name.replace(/[^\x20-\x7e]/g, '').replace(/"/g, '') || 'quotation.pdf';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  return res.send(pdf);
}));

