import crypto from 'node:crypto';
import express, { Router } from 'express';
import { protect, requireFeature, workspace } from '../middleware/auth.js';
import { EMAIL_FILE_TYPES, EMAIL_LIMITS, EMAIL_PROBLEMS, EMAIL_REPLY_TO, NEW_LEAD_EMAIL, ROLE_NAMES } from '../config/defaults.js';
import { canEditCustomer, canEditLead, canSeeCustomer, canSeeLead, isOwner, leadScope } from '../lib/access.js';
import { API_KEY, SMTP_KEY, brevoCall, checkSending, emailConnectionOf, emailEvents } from '../lib/brevo.js';
import { pickBooleans, quotationSettingsOf } from '../lib/business.js';
import { assertDiscountApproved } from '../lib/discountApproval.js';
import {
  addressList, automaticFooter, emailTemplatesOf, emailView, footerOf, linkedLogo, overallStatus, rankOf, settled, stateOf, statusOfEvent, uploadedLogo, validAddress,
} from '../lib/email.js';
import { badRequest, forbidden, httpError, isId, notFound, str, wrap } from '../lib/http.js';
import { newLeadCc, newLeadChoice, newLeadTeam } from '../lib/leadEmail.js';
import { leadNumber, newLeadEmail } from '../lib/leadEmailContent.js';
import { PEOPLE, populateLead } from '../lib/leadView.js';
import { liveAddress, siteAddress } from '../lib/publicAddress.js';
import { notFinalYet, pdfFileName, personName, quotationAssets, sampleLead } from '../lib/quotation.js';
import { renderQuotationPdf } from '../lib/quotationPdf.js';
import { computeQuote } from '../lib/quote.js';
import { decryptSecret, encryptSecret, maskSecret } from '../lib/secrets.js';
import { deliver, followDeliveries, hashOf, htmlOf, logoFor } from '../lib/sendEmail.js';
import { joined } from '../lib/words.js';
import Business from '../models/Business.js';
import Customer from '../models/Customer.js';
import EmailLogo from '../models/EmailLogo.js';
import EmailMessage from '../models/EmailMessage.js';
import Lead from '../models/Lead.js';
import User from '../models/User.js';

// Email from LeadFlow (Settings → Email, and Send email on a lead or customer). The business connects its
// own Brevo account with an API key; emails go from the addresses it saved here, and Brevo reports what
// happened to each. Replies go to a normal mailbox, never to LeadFlow. See lib/brevo.js, lib/email.js and
// lib/sendEmail.js; the email about a new lead, which LeadFlow sends by itself, is in lib/leadEmail.js.

const router = Router();
router.use(protect, workspace, requireFeature('email'));
const ownersOnly = (req, res, next) => (isOwner(req.user) ? next() : next(forbidden('Only the Business Admin can change the email connection.')));
const DAY = 86400000;
const megabytes = (bytes) => `${Math.round(bytes / 1048576)} MB`;

// ---------- Settings → Email ----------

// Enough for the screens to find the picture (client/src/lib/api.js logoUrl).
const logoView = (logo) => (logo ? { id: logo._id, link: logo.link } : null);

// For the New lead email card: the Business Admins by name, the Agents who have no Operational Manager yet, and
// everyone who can be picked for CC.
async function newLeadNames(business) {
  const team = await User.find({ business: business._id, isActive: true }).select(`${PEOPLE} email`).sort({ firstName: 1, lastName: 1 }).lean();
  const managers = team.filter((user) => user.role === 'operational_manager').map((user) => String(user._id));
  return {
    admins: team.filter((user) => user.role === 'business_admin').map(personName),
    withoutManager: team.filter((user) => user.role === 'agent' && !managers.includes(String(user.reportsTo))).map(personName),
    people: team.filter((user) => validAddress(user.email)).map((user) => ({ email: user.email, name: personName(user), role: ROLE_NAMES[user.role] || '' })),
  };
}

async function settingsView(req) {
  const { business } = req;
  const logo = business.emailOptions?.logo ? await EmailLogo.findById(business.emailOptions.logo).select('link') : null;
  const options = {
    replyTo: business.emailOptions?.replyTo || 'person',
    footer: business.emailOptions?.footer ?? null,
    automaticFooter: automaticFooter(business),
    templates: emailTemplatesOf(business),
    logo: logoView(logo),
    logoReachable: Boolean(logo?.link || await liveAddress(req)), // mail apps can load it
    newLead: newLeadChoice(business),
    newLeadCc: newLeadCc(business),
    newLeadTeam: await newLeadNames(business),
  };
  const connection = business.email;
  if (!connection?.apiKey) return { connected: false, ...options };
  const by = connection.connectedBy ? await User.findById(connection.connectedBy).select(PEOPLE).lean() : null;
  const { senders, defaultSender } = emailView(business);
  return {
    connected: true,
    ...options,
    senders,
    defaultSender,
    account: connection.account || '',
    keyHint: connection.keyHint,
    readable: Boolean(decryptSecret(connection.apiKey)),
    live: Boolean(connection.webhook?.id),
    connectedAt: connection.connectedAt,
    connectedBy: by ? personName(by) : '',
  };
}

function cleanSender(input) {
  const email = str(input?.email, 200).toLowerCase();
  if (!validAddress(email)) throw badRequest(email ? `“${email.slice(0, 80)}” is not an email address.` : 'Enter the email address your emails come from.');
  return { email, name: str(input?.name, 70) };
}

// The name on the Brevo account. A key limited to sending may not read it, which is fine.
async function accountName(apiKey) {
  try {
    const account = await brevoCall(apiKey, 'GET', '/account', undefined, { timeout: 10000 });
    return str(account.companyName || account.email, 120);
  } catch {
    return '';
  }
}

router.get('/', ownersOnly, wrap(async (req, res) => res.json({ email: await settingsView(req) })));

// Saves the key once Brevo accepts it. With an address: the first one emails come from (connecting);
// without: the addresses already saved stay (a new key for the same business).
router.post('/connect', ownersOnly, wrap(async (req, res) => {
  const { business } = req;
  const apiKey = str(req.body.apiKey, 400).replace(/\s+/g, '');
  if (SMTP_KEY.test(apiKey)) throw badRequest('This is Brevo’s SMTP key. LeadFlow needs the API key: in Brevo, open SMTP & API → API keys & MCP. It starts with xkeysib-.');
  if (!API_KEY.test(apiKey)) throw badRequest('Paste the whole Brevo API key. It starts with xkeysib-.');
  const before = business.email;
  const saved = (before?.senders || []).map(({ email, name }) => ({ email, name }));
  const added = req.body.email !== undefined || !saved.length ? cleanSender(req.body) : null;
  const senders = added ? [added, ...saved.filter((sender) => sender.email !== added.email)].slice(0, EMAIL_LIMITS.senders) : saved;
  const defaultSender = added?.email || (senders.some((sender) => sender.email === before.defaultSender) ? before.defaultSender : senders[0].email);
  await checkSending(apiKey, senders.find((sender) => sender.email === defaultSender));
  const sameKey = Boolean(before?.apiKey) && decryptSecret(before.apiKey) === apiKey;
  business.email = {
    apiKey: encryptSecret(apiKey),
    keyHint: maskSecret(apiKey),
    account: await accountName(apiKey),
    senders,
    defaultSender,
    ...(sameKey ? { webhook: before.webhook } : {}),
    connectedAt: new Date(),
    connectedBy: req.user._id,
  };
  await business.save();
  await followDeliveries(req, { again: true });
  return res.json({ email: await settingsView(req) });
}));

// Tries the saved key again, and puts Brevo's delivery reports right if they were removed there.
router.post('/check', ownersOnly, wrap(async (req, res) => {
  const { apiKey, usual } = emailConnectionOf(req.business);
  await checkSending(apiKey, usual);
  const account = await accountName(apiKey);
  if (account && account !== req.business.email.account) {
    req.business.email.account = account;
    await req.business.save();
  }
  await followDeliveries(req, { again: true });
  return res.json({ email: await settingsView(req) });
}));

// The senders already made in Brevo, to pick from. Empty when the key may not read them.
router.get('/senders', ownersOnly, wrap(async (req, res) => {
  const { apiKey } = emailConnectionOf(req.business);
  try {
    const { senders = [] } = await brevoCall(apiKey, 'GET', '/senders', undefined, { timeout: 10000 });
    return res.json({ senders: senders.filter((sender) => sender.active !== false).map((sender) => ({ email: str(sender.email, 160).toLowerCase(), name: str(sender.name, 70) })) });
  } catch {
    return res.json({ senders: [] });
  }
}));

// Where emails come from, where replies go, the small line under each email, and who hears about a new lead.
router.patch('/', ownersOnly, wrap(async (req, res) => {
  const { business, body } = req;
  if (body.senders !== undefined || body.defaultSender !== undefined) {
    const { apiKey, senders: saved } = emailConnectionOf(business);
    const senders = body.senders === undefined ? saved.map(({ email, name }) => ({ email, name })) : (Array.isArray(body.senders) ? body.senders : []).map(cleanSender);
    if (!senders.length) throw badRequest('Keep at least one address to send from.');
    if (senders.length > EMAIL_LIMITS.senders) throw badRequest(`Save up to ${EMAIL_LIMITS.senders} addresses.`);
    if (new Set(senders.map((sender) => sender.email)).size !== senders.length) throw badRequest('This address is already in the list.');
    for (const sender of senders) if (!saved.some((known) => known.email === sender.email)) await checkSending(apiKey, sender);
    const wanted = str(body.defaultSender ?? business.email.defaultSender, 200).toLowerCase();
    business.email.senders = senders;
    business.email.defaultSender = senders.some((sender) => sender.email === wanted) ? wanted : senders[0].email;
  }
  if (body.replyTo !== undefined) {
    if (!EMAIL_REPLY_TO.includes(body.replyTo)) throw badRequest('Choose where replies go.');
    business.set('emailOptions.replyTo', body.replyTo);
  }
  if (body.footer !== undefined) business.set('emailOptions.footer', body.footer === null ? null : str(body.footer, 500));
  if (body.newLead !== undefined) business.set('emailOptions.newLead', { ...newLeadChoice(business), ...pickBooleans(body.newLead, Object.keys(NEW_LEAD_EMAIL)) });
  if (body.newLeadCc !== undefined) {
    const cc = addressList(body.newLeadCc, 'CC');
    if (cc.length > EMAIL_LIMITS.newLeadCc) throw badRequest(`Add up to ${EMAIL_LIMITS.newLeadCc} people in CC.`);
    business.set('emailOptions.newLeadCc', cc);
  }
  await business.save();
  return res.json({ email: await settingsView(req) });
}));

// How the email about a new lead looks: the newest lead in it, or a made-up one. Nothing is sent.
router.get('/new-lead', ownersOnly, wrap(async (req, res) => {
  const { business, user } = req;
  let lead = await Lead.findOne({ business: business._id }).sort({ createdAt: -1 });
  const sample = !lead;
  if (lead) {
    await populateLead(lead);
  } else {
    const made = sampleLead(business);
    const quote = computeQuote(made.items, made.quote.gstRate);
    lead = { ...made, _id: 'example', type: 'catalog', stage: business.pipelineStages[0]?.key, priority: 'hot', source: 'Website', quote, value: quote.net, assignedTo: user, createdAt: new Date() };
  }
  const creator = lead.createdBy || user;
  const { people, manager } = await newLeadTeam(business, creator, lead);
  const { subject, draw } = newLeadEmail({ business, lead, creator, manager, address: `${siteAddress(req)}/#/leads${sample ? '' : `/${lead._id}?business=${business._id}`}` });
  const name = emailView(business).senders?.[0]?.name || business.name;
  return res.json({
    example: {
      subject,
      html: draw({ logo: await logoFor(req, name, { use: false }), footer: footerOf(business) }),
      to: people.filter((person) => !person.copy).map((person) => person.label),
      cc: people.filter((person) => person.copy).map((person) => person.label),
      number: sample ? '' : leadNumber(lead),
    },
  });
}));

// The logo on top of every email. The one before it goes, unless an email already carries it.
async function changeLogo(business, id) {
  const before = business.emailOptions?.logo;
  business.set('emailOptions.logo', id);
  await business.save();
  if (before) await EmailLogo.deleteOne({ _id: before, used: false });
}
// Sent as a PNG, or as { link, width, height } for a picture already on the web.
router.put('/logo', ownersOnly, express.raw({ type: 'image/png', limit: '1mb' }), wrap(async (req, res) => {
  const picture = req.body?.link === undefined ? uploadedLogo(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)) : linkedLogo(req.body);
  const logo = await EmailLogo.create({ business: req.business._id, ...picture, createdBy: req.user._id });
  await changeLogo(req.business, logo._id);
  return res.json({ email: await settingsView(req) });
}));
router.delete('/logo', ownersOnly, wrap(async (req, res) => {
  await changeLogo(req.business, null);
  return res.json({ email: await settingsView(req) });
}));

// The team's templates. null goes back to the ready ones.
router.put('/templates', ownersOnly, wrap(async (req, res) => {
  const list = req.body.templates;
  if (list !== null && !Array.isArray(list)) throw badRequest('Nothing to save.');
  if (list?.length > EMAIL_LIMITS.templates) throw badRequest(`Save up to ${EMAIL_LIMITS.templates} templates.`);
  const used = new Set();
  req.business.emailTemplates = list === null ? undefined : list.map((item) => {
    const template = { name: str(item?.name, 60), subject: str(item?.subject, 200), body: str(item?.body, 10000), quotation: Boolean(item?.quotation) };
    if (!template.name) throw badRequest('Give the template a name.');
    if (!template.subject || !template.body) throw badRequest(`Write the subject and the message of “${template.name}”.`);
    let id = /^[a-z0-9-]{1,40}$/.test(String(item?.id || '')) ? item.id : '';
    if (!id || used.has(id)) id = crypto.randomUUID();
    used.add(id);
    return { id, ...template };
  });
  await req.business.save();
  return res.json({ email: await settingsView(req) });
}));

router.delete('/', ownersOnly, wrap(async (req, res) => {
  req.business.email = null;
  await req.business.save();
  return res.json({ email: await settingsView(req) });
}));

// ---------- What happened to an email ----------

const PROBLEM_WORDS = {
  soft_bounce: (who) => `did not reach ${who}`,
  hard_bounce: (who) => `did not reach ${who}`,
  invalid: (who) => `could not go to ${who}, as the address is not valid`,
  blocked: (who) => `was not sent to ${who}, as Brevo has this address on its blocked list`,
  error: (who) => `was not sent to ${who}`,
  spam: (who) => `was marked as spam by ${who}`,
};

// The lead's history follows its email: the status on the email's own line, and one more line for each
// address it did not reach. The lead's own "updated" time stays, as nobody worked on it.
async function tellLead(email) {
  if (!email.lead) return;
  const emailId = String(email._id);
  await Lead.updateOne({ _id: email.lead, 'activities.metadata.emailId': emailId }, { $set: { 'activities.$.metadata.status': overallStatus(email) } }, { timestamps: false });
  for (const person of email.recipients) {
    if (person.noted || !EMAIL_PROBLEMS.includes(person.status)) continue;
    const { modifiedCount } = await EmailMessage.updateOne({ _id: email._id, recipients: { $elemMatch: { email: person.email, noted: false } } }, { $set: { 'recipients.$.noted': true } });
    if (!modifiedCount) continue;
    const at = new Date();
    const text = `“${email.subject}” ${PROBLEM_WORDS[person.status](person.email)}${person.reason ? `: ${person.reason}` : ''}`;
    await Lead.updateOne({ _id: email.lead }, { $push: { activities: { type: 'email', text, metadata: { about: emailId, problem: person.status }, createdAt: at, updatedAt: at } } }, { timestamps: false });
  }
}

// reports: [{ address, status, at, reason }]. Brevo may report late or twice, so a status only moves
// forward (EMAIL_STATUSES), and each change is one update that cannot overwrite another's.
async function applyReports(email, reports) {
  const latest = new Map();
  for (const report of reports) {
    if (report.status && rankOf(report.status) > rankOf(latest.get(report.address)?.status)) latest.set(report.address, report);
  }
  let changed = false;
  for (const { address, status, at, reason } of latest.values()) {
    const rank = rankOf(status);
    const { modifiedCount } = await EmailMessage.updateOne(
      { _id: email._id, recipients: { $elemMatch: { email: address, rank: { $lt: rank } } } },
      { $set: { 'recipients.$.status': status, 'recipients.$.rank': rank, 'recipients.$.statusAt': at, 'recipients.$.reason': str(reason, 300) } },
    );
    if (modifiedCount) changed = true;
  }
  if (!changed) return email;
  const fresh = await EmailMessage.findById(email._id);
  if (!fresh) return email;
  await tellLead(fresh);
  return fresh;
}

// Brevo answers only a few of these questions a minute, so each business asks at most ASKS_A_MINUTE.
const ASKS_A_MINUTE = 4;
const asked = new Map();
function mayAsk(businessId) {
  const recent = (asked.get(businessId) || []).filter((time) => Date.now() - time < 60000);
  if (recent.length >= ASKS_A_MINUTE) return false;
  asked.set(businessId, [...recent, Date.now()]);
  return true;
}

// Asks Brevo about one email. An email it never confirmed is looked for by address, subject and time.
async function askBrevo(business, email) {
  if (settled(email) || stateOf(email) === 'sending') return email;
  const { apiKey } = emailConnectionOf(business);
  if (!mayAsk(String(business._id))) throw httpError(429, 'Checked a moment ago. Try again in a minute.', { code: 'RATE_LIMITED' });
  let events;
  if (email.messageId) {
    events = await emailEvents(apiKey, { messageId: email.messageId, limit: '100' });
  } else {
    const started = new Date(email.createdAt).getTime();
    const days = Math.min(90, Math.ceil((Date.now() - started) / DAY) + 1);
    const found = (await emailEvents(apiKey, { email: email.recipients[0].email, days: String(days), limit: '100' }))
      .filter((event) => event.messageId && event.subject === email.subject && new Date(event.date).getTime() > started - 60000)
      .sort((a, b) => new Date(a.date) - new Date(b.date));
    const messageId = found[0]?.messageId;
    if (!messageId || await EmailMessage.exists({ business: business._id, messageId, _id: { $ne: email._id } })) return email;
    events = found.filter((event) => event.messageId === messageId);
    email.set({ state: 'sent', messageId });
    await email.save();
    await tellLead(email);
  }
  return applyReports(email, events.map((event) => ({
    address: String(event.email || '').toLowerCase(), status: statusOfEvent(event.event), at: new Date(event.date), reason: event.reason,
  })));
}

const listView = (email) => ({
  _id: email._id,
  subject: email.subject,
  from: { email: email.from.email, name: email.from.name },
  recipients: email.recipients.map(({ email: address, name, copy, status, statusAt, reason }) => ({ email: address, name, copy, status, statusAt, reason })),
  attachments: email.attachments.map(({ name, size, quotation }) => ({ name, size, quotation })),
  status: overallStatus(email),
  sentAt: email.sentAt || email.createdAt,
  sentBy: personName(email.sentBy),
  lead: email.lead,
  customer: email.customer,
});
async function messageView(email) {
  await email.populate([{ path: 'sentBy', select: PEOPLE }, { path: 'logo', select: 'link' }]);
  return {
    ...listView(email),
    replyTo: { email: email.replyTo.email, name: email.replyTo.name },
    replyMode: email.replyMode,
    text: email.text,
    html: htmlOf(email),
    footer: email.footer,
    logo: logoView(email.logo),
    automatic: Boolean(email.kind), // sent by LeadFlow itself
  };
}

// An email is seen by whoever sees its lead or customer; a test email by the Business Admin.
async function canSeeEmail(req, email) {
  if (email.lead) {
    const lead = await Lead.findOne({ _id: email.lead, business: req.business._id }).select('business assignedTo createdBy discountApproval.requestedBy');
    return Boolean(lead) && canSeeLead(req, lead);
  }
  if (email.customer) {
    const customer = await Customer.findOne({ _id: email.customer, business: req.business._id });
    return Boolean(customer) && canSeeCustomer(req, customer);
  }
  return isOwner(req.user);
}

// check=1 also asks Brevo what happened since. When that fails, the email still shows, with the reason.
router.get('/messages/:id', wrap(async (req, res) => {
  let email = isId(req.params.id) ? await EmailMessage.findOne({ _id: req.params.id, business: req.business._id }) : null;
  if (!email || !(await canSeeEmail(req, email))) throw notFound('This email was not found.');
  let checkProblem = '';
  if (req.query.check === '1') {
    try {
      email = await askBrevo(req.business, email);
    } catch (error) {
      if (!error.statusCode) throw error;
      checkProblem = error.message;
    }
  }
  return res.json({ email: await messageView(email), checkProblem });
}));

// ---------- Sending ----------

// The lead or customer an email is about, for someone who may write to them.
async function recordOf(req) {
  const { kind, id } = req.params;
  if (kind === 'lead') {
    const lead = isId(id) ? await Lead.findOne({ _id: id, business: req.business._id }).select('+discountApproval.snapshot').populate('customer') : null;
    if (!lead || !canSeeLead(req, lead)) throw notFound('Lead not found.');
    if (!canEditLead(req, lead)) throw forbidden('You can send emails only on your own leads.');
    if (!lead.customer) throw badRequest('This lead has no customer to email.');
    return { lead, customer: lead.customer };
  }
  const customer = isId(id) ? await Customer.findOne({ _id: id, business: req.business._id }) : null;
  if (!customer || !(await canSeeCustomer(req, customer))) throw notFound('Customer not found.');
  return { lead: null, customer };
}

function filesFrom(input) {
  const list = Array.isArray(input) ? input : [];
  if (list.length > EMAIL_LIMITS.files) throw badRequest(`Attach up to ${EMAIL_LIMITS.files} files.`);
  return list.map((file) => {
    const given = String(file?.name || '').replace(/[\\/:*?"<>|\p{C}]+/gu, ' ').replace(/\s+/g, ' ').trim();
    const type = /\.([a-z0-9]{1,5})$/i.exec(given)?.[1].toLowerCase() || '';
    if (!EMAIL_FILE_TYPES.includes(type)) throw badRequest(`“${given.slice(0, 80) || 'This file'}” cannot be sent. Use a PDF, Word, Excel, PowerPoint, text, picture or ZIP file.`);
    const name = `${given.slice(0, -type.length - 1).trim().slice(0, 140) || 'file'}.${type}`;
    const data = typeof file.data === 'string' ? file.data : '';
    if (!data || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw badRequest(`“${name}” is empty or could not be read. Attach it again.`);
    const size = Buffer.byteLength(data, 'base64');
    if (size > EMAIL_LIMITS.fileBytes) throw badRequest(`“${name}” is larger than ${megabytes(EMAIL_LIMITS.fileBytes)}.`);
    return { name, data, size, quotation: '' };
  });
}

// The approved quotation as a PDF. Not a draft, nor one waiting for approval or being revised.
async function quotationFile(business, lead) {
  assertDiscountApproved(lead);
  const version = lead.quotation?.status === 'approved' ? lead.quotation.versions?.at(-1) : null;
  if (!version) throw badRequest(notFinalYet(business), { code: 'QUOTATION_NOT_APPROVED' });
  const pdf = await renderQuotationPdf({ content: version.content, design: quotationSettingsOf(business), assets: await quotationAssets(business) });
  return { name: pdfFileName(version.content), data: pdf.toString('base64'), size: pdf.length, quotation: version.content.numberText };
}

function activityText(email) {
  const to = email.recipients.filter((person) => !person.copy).map((person) => person.email);
  const copies = email.recipients.filter((person) => person.copy).map((person) => person.email);
  const quotation = email.attachments.find((file) => file.quotation)?.quotation;
  const others = email.attachments.filter((file) => !file.quotation).length;
  const files = joined([quotation && `quotation ${quotation}`, others && `${others} file${others === 1 ? '' : 's'}`].filter(Boolean));
  return `“${email.subject}” ${email.state === 'unsure' ? 'may have gone' : 'sent'} to ${joined(to)}${copies.length ? `, copy to ${joined(copies)}` : ''}${files ? `, with ${files}` : ''}`.slice(0, 2000);
}

// Files come inside the request, so this one may be large. It is read only after the checks above
// (app.js leaves it unread until here).
const readFiles = express.json({ limit: '15mb' });

router.post('/:kind(lead|customer)/:id/send', readFiles, wrap(async (req, res) => {
  const { business } = req;
  const { lead, customer } = await recordOf(req);
  const body = req.body || {};
  const { senders, usual } = emailConnectionOf(business);
  const wanted = str(body.from, 200).toLowerCase();
  const sender = wanted ? senders.find((item) => item.email === wanted) : usual;
  if (!sender) throw badRequest('Choose one of the From addresses saved in Settings → Email.');

  const to = addressList(body.to, 'To');
  const cc = addressList(body.cc, 'Cc').filter((address) => !to.includes(address));
  if (!to.length) throw badRequest('Enter the email address to send to.');
  if (to.length + cc.length > EMAIL_LIMITS.people) throw badRequest(`One email can go to ${EMAIL_LIMITS.people} people at most.`);
  const name = (address) => (address === customer.email ? customer.contactName || '' : '');
  const people = [...to.map((address) => ({ email: address, name: name(address) })), ...cc.map((address) => ({ email: address, name: name(address), copy: true }))];

  const subject = str(String(body.subject ?? '').replace(/\s+/g, ' '), 200);
  const text = str(body.text, 20000);
  if (!subject) throw badRequest('Write the subject.');
  if (!text) throw badRequest('Write the message.');
  const files = filesFrom(body.files);
  if (body.quotation === true) {
    if (!lead) throw badRequest('A quotation goes from its lead.');
    files.unshift(await quotationFile(business, lead));
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > EMAIL_LIMITS.totalBytes) throw badRequest(`The files together are larger than ${megabytes(EMAIL_LIMITS.totalBytes)}. Send some of them in another email.`);

  const email = await deliver(req, { requestId: body.requestId, lead, customer, sender, people, subject, text, files });

  if (body.saveAddress === true && !customer.email && await canEditCustomer(req, customer)) {
    await Customer.updateOne({ _id: customer._id, email: { $in: ['', null] } }, { $set: { email: to[0], updatedBy: req.user._id } });
  }
  let fresh = null;
  if (lead) {
    // Added with one update, so an edit of the lead in another window is never refused because of it.
    const emailId = String(email._id);
    const at = new Date();
    await Lead.updateOne({ _id: lead._id, 'activities.metadata.emailId': { $ne: emailId } }, {
      $push: { activities: { type: 'email', text: activityText(email), actor: req.user._id, metadata: { emailId, status: overallStatus(email) }, createdAt: at, updatedAt: at } },
    });
    fresh = await Lead.findOne({ _id: lead._id });
    if (fresh) await populateLead(fresh);
  }
  followDeliveries(req).catch(() => {});
  return res.status(201).json({ email: await messageView(email), ...(fresh ? { lead: fresh, canEdit: true } : {}) });
}));

// A test from Settings → Email, to see an email arrive before the team uses it.
router.post('/test', ownersOnly, wrap(async (req, res) => {
  const { senders, usual } = emailConnectionOf(req.business);
  const wanted = str(req.body.from, 200).toLowerCase();
  const sender = wanted ? senders.find((item) => item.email === wanted) : usual;
  if (!sender) throw badRequest('Choose one of the saved From addresses.');
  const to = addressList(req.body.to, 'To');
  if (to.length !== 1) throw badRequest('Enter one email address for the test.');
  const email = await deliver(req, {
    requestId: req.body.requestId,
    sender,
    people: [{ email: to[0], name: '' }],
    subject: `Test email from ${req.business.name}`.slice(0, 200),
    text: `Hello,\n\nThis is a test email from ${req.business.name}, sent from LeadFlow through Brevo.\n\nIf you can read this, your emails are working.\n\nRegards,\n${personName(req.user)}`,
  });
  followDeliveries(req).catch(() => {});
  return res.status(201).json({ email: await messageView(email) });
}));

// Emails sent to one customer: from the customer, and from the leads this person may see.
router.get('/customer/:id', wrap(async (req, res) => {
  const customer = isId(req.params.id) ? await Customer.findOne({ _id: req.params.id, business: req.business._id }) : null;
  if (!customer || !(await canSeeCustomer(req, customer))) throw notFound('Customer not found.');
  const leads = await Lead.find({ ...leadScope(req), customer: customer._id }).select('_id').lean();
  const emails = await EmailMessage.find({ business: req.business._id, customer: customer._id, lead: { $in: [null, ...leads.map((lead) => lead._id)] } })
    .select('-text -html -footer').populate('sentBy', PEOPLE).sort({ createdAt: -1 }).limit(50);
  return res.json({ emails: emails.map(listView) });
}));

// ---------- Brevo's delivery reports ----------
// Brevo posts what happened to each email here: lib/sendEmail.js followDeliveries tells it the address.

const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const emailEventRoutes = Router();
emailEventRoutes.post('/:business/:token', wrap(async (req, res) => {
  const business = isId(req.params.business) ? await Business.findById(req.params.business).select('email.webhook.tokenHash').lean() : null;
  const expected = business?.email?.webhook?.tokenHash || '';
  if (!expected || !sameHash(hashOf(req.params.token), expected)) throw notFound();
  for (const item of (Array.isArray(req.body) ? req.body : [req.body]).slice(0, 500)) {
    const status = statusOfEvent(item?.event);
    if (!status) continue;
    const id = String(item['message-id'] || '').replace(/^<|>$/g, '');
    const ours = /^leadflow:([a-f0-9]{24})$/.exec(String(item['X-Mailin-custom'] || ''))?.[1];
    let email = id ? await EmailMessage.findOne({ business: business._id, messageId: { $in: [id, `<${id}>`] } }) : null;
    if (!email && ours) email = await EmailMessage.findOne({ _id: ours, business: business._id });
    if (!email) continue; // an email of this Brevo account that LeadFlow did not send
    // A report proves that an email Brevo never confirmed did go.
    if (email.state === 'unsure') {
      email.set({ state: 'sent', ...(id && !email.messageId ? { messageId: `<${id}>` } : {}) });
      await email.save();
      await tellLead(email);
    }
    const seconds = Number(item.ts_event) || Number(item.ts) || 0;
    await applyReports(email, [{ address: String(item.email || '').toLowerCase(), status, at: seconds ? new Date(seconds * 1000) : new Date(), reason: item.reason }]);
  }
  return res.json({ received: true });
}));

// ---------- An uploaded logo, for mail apps ----------
// Gmail and the others load it when an email is opened: without signing in, and from another site, which
// the last header allows. A picture never changes, so they may keep it.
export const emailLogoRoutes = Router();
emailLogoRoutes.get('/:file', wrap(async (req, res) => {
  const id = /^([a-f0-9]{24})\.png$/.exec(req.params.file)?.[1];
  const logo = id ? await EmailLogo.findById(id).select('data') : null;
  if (!logo?.data) throw notFound();
  res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'cross-origin' });
  return res.send(logo.data);
}));

export default router;
