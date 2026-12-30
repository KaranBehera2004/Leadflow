import { DEFAULT_EMAIL_TEMPLATES, EMAIL_PROBLEMS, EMAIL_STATUSES } from '../config/defaults.js';
import { badRequest } from './http.js';

// The words and rules of an email sent from LeadFlow: its addresses, how it looks, and what Brevo's
// reports about it mean. Brevo itself is in lib/brevo.js, the sending in lib/sendEmail.js.

const LABEL = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?';
const ADDRESS = new RegExp(`^[a-z0-9.!#$%&'*+/=?^_\`{|}~-]+@(?:${LABEL}\\.)+(?:[a-z]{2,}|xn--[a-z0-9-]+)$`, 'i');
export const validAddress = (value) => value.length <= 160 && ADDRESS.test(value) && !/\.\.|^\.|\.@/.test(value);

/** Addresses typed in one box (or sent as a list), lower case, each once. "Ravi <ravi@x.in>" works too. */
export function addressList(input, label) {
  const parts = (Array.isArray(input) ? input : String(input ?? '').split(/[,;\n]/)).slice(0, 100).map(String);
  const found = parts.flatMap((part) => (/<([^<>]*)>/.exec(part)?.[1] ?? part).trim().split(/\s+/)).filter(Boolean).map((value) => value.toLowerCase());
  const wrong = found.find((value) => !validAddress(value));
  if (wrong) throw badRequest(`“${wrong.slice(0, 80)}” in ${label} is not an email address.`);
  return [...new Set(found)];
}

// ---------- How it looks ----------

export const escapeHtml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The text with its web links clickable; everything else shown exactly as typed. */
export function withLinks(text) {
  let html = '';
  let at = 0;
  for (const match of text.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"']+/gi)) {
    const url = match[0].replace(/[.,;:!?)\]}]+$/, '');
    html += `${escapeHtml(text.slice(at, match.index))}<a href="${escapeHtml(/^www/i.test(url) ? `https://${url}` : url)}" style="color:#1d4ed8">${escapeHtml(url)}</a>`;
    at = match.index + url.length;
  }
  return html + escapeHtml(text.slice(at));
}
const paragraphs = (text) => text.split(/\n{2,}/).map((part) => `<p style="margin:0 0 16px">${withLinks(part).replace(/\n/g, '<br>')}</p>`).join('');

// The most room a logo takes in an email, in pixels. The picture itself is larger, so it is sharp on phones.
const LOGO_ROOM = { width: 208, height: 56 };
function logoSize(width, height) {
  if (![width, height].every((side) => Number.isInteger(side) && side > 0 && side <= 10000)) return null;
  const scale = Math.min(LOGO_ROOM.width / width, LOGO_ROOM.height / height, 1);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** An uploaded logo (models/EmailLogo.js). The screens always make a PNG of it: client/src/lib/logo.js. */
export function uploadedLogo(data) {
  const size = data.length >= 24 && data.subarray(0, 8).equals(PNG_START) ? logoSize(data.readUInt32BE(16), data.readUInt32BE(20)) : null;
  if (!size) throw badRequest('This picture could not be used. Choose another file of your logo.');
  return { data, ...size };
}

/** A logo at an address on the web. LeadFlow never opens it: the screens say how large it is, and mail apps load it. */
export function linkedLogo({ link, width, height }) {
  let url = null;
  try { url = new URL(String(link)); } catch { /* not an address */ }
  if (url?.protocol !== 'https:' || !/\.[a-z]{2,}$/i.test(url.hostname) || url.username || url.href.length > 500) throw badRequest('Paste the whole web address of the picture. It starts with https://.');
  if (/\.(svg|avif)$/i.test(url.pathname)) throw badRequest('Mail apps do not show SVG pictures. Use the address of a PNG or JPEG.');
  const size = logoSize(width, height);
  if (!size) throw badRequest('No picture opened at this address.');
  return { link: url.href, ...size };
}

/**
 * The email as Brevo sends it: plain like a normal business letter, with the logo on top and a small grey
 * line at the end. logo: { url, width, height, name }; the name shows where a mail app blocks pictures.
 */
export function emailContent({ subject, text, footer, logo }) {
  const body = text.replace(/\r\n?/g, '\n').trim();
  const top = logo ? `<div style="margin:0 0 20px"><img src="${escapeHtml(logo.url)}" width="${logo.width}" height="${logo.height}" alt="${escapeHtml(logo.name)}" style="display:block;border:0;border-radius:6px;font-size:20px;font-weight:bold;color:#1f2937"></div>` : '';
  const line = footer ? `<div style="margin-top:24px;padding-top:12px;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.5;color:#6b7280">${withLinks(footer).replace(/\n/g, '<br>')}</div>` : '';
  return {
    htmlContent: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>`
      + `<body style="margin:0;padding:0"><div style="max-width:640px;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f2937">${top}${paragraphs(body)}${line}</div></body></html>`,
    textContent: footer ? `${body}\n\n--\n${footer}` : body,
  };
}

// ---------- What happened to it ----------

// Brevo names the same event differently in its webhooks (soft_bounce) and its reports (softBounces).
// An opening by a mail app's own proxy says nothing about the person, so it is not in the list.
const STATUS_OF_EVENT = {
  delivered: 'delivered', deferred: 'deferred', opened: 'opened', uniqueopened: 'opened', click: 'clicked', clicks: 'clicked', clicked: 'clicked',
  softbounce: 'soft_bounce', softbounces: 'soft_bounce', hardbounce: 'hard_bounce', hardbounces: 'hard_bounce', invalid: 'invalid', invalidemail: 'invalid',
  blocked: 'blocked', error: 'error', spam: 'spam', complaint: 'spam', unsubscribed: 'unsubscribed',
};
export const statusOfEvent = (event) => STATUS_OF_EVENT[String(event || '').toLowerCase().replace(/[^a-z]/g, '')] || '';
export const rankOf = (status) => EMAIL_STATUSES.indexOf(status);

// Sending takes seconds; one still "sending" long after was cut off (a restart), so it may have gone.
const CUT_OFF = 3 * 60000;
export const stateOf = (email) => (email.state === 'sending' && Date.now() - new Date(email.createdAt).getTime() > CUT_OFF ? 'unsure' : email.state);

/** One word for the whole email: a problem with anyone in it, else the furthest it got with someone in To. */
export function overallStatus(email) {
  const state = stateOf(email);
  if (state !== 'sent') return state;
  const furthest = (list) => list.reduce((best, person) => (rankOf(person.status) > rankOf(best) ? person.status : best), 'sent');
  const problems = email.recipients.filter((person) => EMAIL_PROBLEMS.includes(person.status));
  return furthest(problems.length ? problems : email.recipients.filter((person) => !person.copy));
}

/** Nothing more is expected of this email, so Brevo need not be asked again. */
export const settled = (email) => stateOf(email) === 'sent' && email.recipients.every((person) => rankOf(person.status) >= rankOf('clicked'));

// ---------- The business's choices ----------

export const automaticFooter = (business) => [business.legalName || business.name, business.phone, business.website].filter(Boolean).join(' · ');
export const footerOf = (business) => business.emailOptions?.footer ?? automaticFooter(business);
export const emailTemplatesOf = (business) => (Array.isArray(business.emailTemplates) ? business.emailTemplates : DEFAULT_EMAIL_TEMPLATES)
  .map(({ id, name, subject, body, quotation }) => ({ id, name, subject, body, quotation: Boolean(quotation) }));

/** What everyone in the business may know about its email: where from, replies and templates, never the key. */
export function emailView(business) {
  const connection = business?.email;
  if (!connection?.apiKey) return { connected: false };
  const senders = (connection.senders || []).map(({ email, name }) => ({ email, name: name || '' }));
  return {
    connected: true,
    senders,
    defaultSender: senders.some((sender) => sender.email === connection.defaultSender) ? connection.defaultSender : senders[0]?.email || '',
    replyTo: business.emailOptions?.replyTo || 'person',
    footer: footerOf(business),
    templates: emailTemplatesOf(business),
  };
}
