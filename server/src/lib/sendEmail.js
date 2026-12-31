import crypto from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { brevoCall, emailConnectionOf, sendMail } from './brevo.js';
import { emailContent, footerOf, stateOf, validAddress } from './email.js';
import { httpError } from './http.js';
import { liveAddress, publicAddress } from './publicAddress.js';
import { personName } from './quotation.js';
import EmailLogo from '../models/EmailLogo.js';
import EmailMessage from '../models/EmailMessage.js';

// Sends one email through the business's Brevo account and keeps its copy: for the emails people write
// (routes/email.js) and the one LeadFlow sends by itself about a new lead (lib/leadEmail.js).

const DAY = 86400000;

// The business's logo for one email, or null: it has none, or it was uploaded and there is no live server
// yet for mail apps to load it from. use: an email is going to carry it, so it is kept from now on.
export async function logoFor(req, name, { use = true } = {}) {
  const id = req.business.emailOptions?.logo;
  if (!id) return null;
  const address = await liveAddress(req);
  const wanted = { _id: id, ...(address ? {} : { link: { $ne: '' } }) };
  const logo = use
    ? await EmailLogo.findOneAndUpdate(wanted, { $set: { used: true } }, { projection: '-data' })
    : await EmailLogo.findOne(wanted).select('-data');
  return logo && { id, url: logo.link || `${address}/api/v1/shared/email-logo/${id}.png`, width: logo.width, height: logo.height, name };
}

/** How an email looked that is more than plain text, or ''. */
export const htmlOf = (email) => (email.html?.length ? gunzipSync(email.html).toString('utf8') : '');

const REQUEST_ID = /^[A-Za-z0-9_-]{8,60}$/;

/**
 * Keeps a copy, then hands the email to Brevo. The copy comes first and its requestId is unique, so the
 * same window can never send twice. Refused by Brevo: the copy goes and the reason is thrown. No answer
 * from Brevo: it stays as "unsure", as the email may have gone.
 *
 * kind: set on what LeadFlow sends by itself (models/EmailMessage.js). draw: makes its HTML from
 * { logo, footer }, where a plain letter is not enough; text is then the same in words.
 */
export async function deliver(req, { requestId, kind = '', lead = null, customer = null, sender, people, subject, text, draw = null, files = [] }) {
  const { business, user } = req;
  const { apiKey } = emailConnectionOf(business);
  const from = { email: sender.email, name: sender.name || business.name.slice(0, 70) };
  // Where a customer's reply goes is the business's choice; the team always answers the person.
  const replyMode = kind ? 'person' : business.emailOptions?.replyTo || 'person';
  const replyTo = replyMode === 'person' && validAddress(user.email) ? { email: user.email, name: personName(user) } : from;
  const footer = footerOf(business);
  const logo = await logoFor(req, from.name);
  const content = emailContent({ subject, text, footer, logo });
  if (draw) content.htmlContent = draw({ logo, footer });
  const record = {
    business: business._id, kind, lead: lead?._id || null, customer: customer?._id || null,
    requestId: REQUEST_ID.test(String(requestId || '')) ? requestId : crypto.randomUUID(),
    from, replyTo, replyMode, recipients: people, subject, text, html: draw ? gzipSync(content.htmlContent) : null,
    footer, logo: logo?.id || null, sentBy: kind ? null : user._id,
    attachments: files.map(({ name, size, quotation }) => ({ name, size, quotation })),
  };
  let email;
  try {
    email = await EmailMessage.create(record);
  } catch (error) {
    if (error.code !== 11000) throw error;
    const earlier = await EmailMessage.findOne({ business: business._id, requestId: record.requestId });
    if (!earlier || stateOf(earlier) === 'sending') throw httpError(409, 'This email is already being sent. Wait a few seconds.', { code: 'EMAIL_SENDING' });
    return earlier;
  }
  const person = ({ email: address, name }) => ({ email: address, ...(name ? { name: name.slice(0, 70) } : {}) });
  const copies = people.filter((item) => item.copy);
  try {
    const messageId = await sendMail(apiKey, {
      sender: from,
      to: people.filter((item) => !item.copy).map(person),
      ...(copies.length ? { cc: copies.map(person) } : {}),
      replyTo: person(replyTo),
      subject,
      ...content,
      ...(files.length ? { attachment: files.map(({ name, data }) => ({ name, content: data })) } : {}),
      // Brevo repeats this in its reports, which can arrive before its own id is saved here.
      headers: { 'X-Mailin-custom': `leadflow:${email._id}` },
      tags: ['leadflow', ...(kind ? [kind] : [])],
    });
    email.set({ state: 'sent', messageId, sentAt: new Date() });
  } catch (error) {
    if (!error.unsure) {
      await email.deleteOne();
      throw error;
    }
    email.set({ state: 'unsure', sentAt: new Date() });
  }
  await email.save();
  return email;
}

// Brevo was busy or could not be reached, so nothing went out: tried again after these pauses.
export const AGAIN_AFTER = [5000, 30000];
const worthAnotherTry = (error) => !error.unsure && ['RATE_LIMITED', 'EMAIL_UNREACHABLE'].includes(error.extra?.code);

/** For what LeadFlow sends by itself, when nobody is there to press Send again. */
export async function keepTrying(send) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      if (!worthAnotherTry(error) || attempt >= AGAIN_AFTER.length) throw error;
      await wait(AGAIN_AFTER[attempt]);
    }
  }
}

// ---------- Where Brevo reports to ----------
// Brevo posts what happened to each email to an address on this server, once the server has a public one
// (not while LeadFlow runs on someone's own computer: then LeadFlow asks Brevo when an email is opened).
// The address ends in a secret, of which only a hash is kept (routes/email.js emailEventRoutes).

export const hashOf = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const REPORTS = ['delivered', 'deferred', 'softBounce', 'hardBounce', 'invalid', 'blocked', 'spam', 'opened', 'click', 'unsubscribed'];
const beingSet = new Set(); // businesses, so two emails at the same moment do not both tell Brevo

/**
 * Tells Brevo where to report, if it does not know yet. A key that may not do this changes nothing else:
 * it is tried again a day later, or with Check connection (again).
 */
export async function followDeliveries(req, { again = false } = {}) {
  const { business } = req;
  const id = String(business._id);
  const address = publicAddress(req);
  const hook = business.email?.webhook;
  if (!address || !business.email?.apiKey || beingSet.has(id)) return;
  if (!again && (hook?.id || (hook?.triedAt && Date.now() - hook.triedAt.getTime() < DAY))) return;
  beingSet.add(id);
  try {
    const { apiKey } = emailConnectionOf(business);
    const prefix = `${address}/api/v1/shared/email-events/${business._id}/`;
    const { webhooks = [] } = await brevoCall(apiKey, 'GET', '/webhooks?type=transactional').catch((error) => {
      if (error.brevoStatus === 404) return {}; // none yet
      throw error;
    });
    const existing = webhooks.find((item) => String(item.url).startsWith(prefix));
    if (existing && hook?.tokenHash && hashOf(existing.url.slice(prefix.length)) === hook.tokenHash) return;
    const token = crypto.randomBytes(24).toString('base64url');
    const details = { url: prefix + token, description: 'LeadFlow: what happened to sent emails', events: REPORTS };
    let webhook = existing?.id;
    if (existing) await brevoCall(apiKey, 'PUT', `/webhooks/${existing.id}`, details);
    else ({ id: webhook } = await brevoCall(apiKey, 'POST', '/webhooks', { ...details, type: 'transactional' }));
    business.email.webhook = { id: Number(webhook) || null, tokenHash: hashOf(token), triedAt: new Date() };
    await business.save();
  } catch {
    business.email.webhook.triedAt = new Date();
    await business.save();
  } finally {
    beingSet.delete(id);
  }
}
