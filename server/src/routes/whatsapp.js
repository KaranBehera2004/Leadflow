import crypto from 'node:crypto';
import { Router } from 'express';
import { businessUnavailable, protect, requireFeature, workspace } from '../middleware/auth.js';
import { canEditLead, canSeeLead, isOwner } from '../lib/access.js';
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

// Approved templates that can go from the chosen number. for=quotation: the ones with a document
// heading (the PDF goes there); otherwise the rest (a document heading would carry its sample file).
router.get('/templates', wrap(async (req, res) => {
  const { apiKey, number } = connectionOf(req.business);
  const { templates = [] } = await whatsappCall(apiKey, 'GET', '/templates');
  const forQuotation = req.query.for === 'quotation';
  const list = templates
    .filter((template) => !number || !template.numbers?.length || template.numbers.some((phone) => digits(phone) === digits(number.phone)))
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
    .filter((template) => (forQuotation ? template.document : !template.document));
  return res.json({ templates: list, number });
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

const valuesFrom = (raw) => Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {})
  .filter(([key]) => /^\d{1,2}$/.test(key))
  .map(([key, value]) => [key, str(value, 500)]));

// The customer in the WhatsApp app: found by number, else added. An existing customer keeps the name
// the team there gave them.
async function ensureContact(apiKey, to, customer) {
  try {
    await whatsappCall(apiKey, 'GET', `/contacts/${encodeURIComponent(to)}`);
  } catch (error) {
    if (!['CONTACT_NOT_FOUND', 'SCOPE_MISSING', 'PERMISSION_DENIED'].includes(error.extra?.code)) throw error;
    await whatsappCall(apiKey, 'POST', '/contacts', {
      phone: to,
      name: str(customer.contactName || customer.companyName, 120) || undefined,
      company: str(customer.companyName, 120) || undefined,
      email: customer.email || undefined,
      tags: ['LeadFlow'],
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
  const to = customerNumber(body.to || customer.whatsapp || customer.phone);
  if (!to) throw badRequest('Enter the customer’s WhatsApp number: 10 digits, or with the country code (+…).');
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

  await ensureContact(apiKey, to, customer);
  const result = await whatsappCall(apiKey, 'POST', call[0], call[1], { idempotencyKey: `lf-${requestId}-${kind}${kind === 'quotation' && templateId ? '-template' : ''}` });
  const sent = result.message || {};
  // A retry of a send that already went (same request) gets the same message back: note it once.
  const noted = sent.id && lead.activities.some((activity) => activity.type === 'whatsapp' && String(activity.metadata?.messageId || '') === String(sent.id));
  if (!noted) {
    lead.activities.push({ type: 'whatsapp', text: `${text} to ${to}`, actor: req.user._id, metadata: { kind, messageId: sent.id || null, status: sent.status || 'queued', to, from: number?.phone || '' } });
    await lead.save();
  }
  await populateLead(lead);
  return res.status(201).json({ lead, canEdit: true, message: sent, to });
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

