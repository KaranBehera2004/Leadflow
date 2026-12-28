import crypto from 'node:crypto';
import { httpError } from './http.js';
import { decryptSecret } from './secrets.js';

// Talks to the JustConnect WhatsApp app through its business API (/api/v1, an API key made there in
// Integrations → API keys). LeadFlow keeps no WhatsApp data of its own: it adds the customer there and
// sends; the chat and the replies live in that app's Inbox.
//
// WHATSAPP_API_URL points at another copy of that API (tests use a stand-in on this computer).

export const API_KEY = /^wk_[a-f0-9]{48}$/;
const base = () => (process.env.WHATSAPP_API_URL || 'https://api-chat.justconnect.biz/api/v1').replace(/\/$/, '');

// LeadFlow's own answer for a refusal from the WhatsApp app. Never 401: the screens would take that
// as the person's own session ending.
function refusal(status, data) {
  const code = typeof data?.code === 'string' ? data.code : '';
  const message = typeof data?.message === 'string' && data.message ? data.message : '';
  if (['API_KEY_INVALID', 'API_KEY_REQUIRED', 'API_KEY_OWNER_UNAVAILABLE'].includes(code) || status === 401) {
    return httpError(409, 'The WhatsApp connection no longer works: its key was revoked, or the Admin who made it lost access. The Business Admin can connect again in Settings → WhatsApp.', { code: 'WHATSAPP_KEY_INVALID' });
  }
  if (code === 'WINDOW_CLOSED') {
    return httpError(409, 'This customer has not messaged your WhatsApp number in the last 24 hours, so WhatsApp allows only an approved template.', { code });
  }
  if (code === 'SCOPE_MISSING' || code === 'PERMISSION_DENIED' || code === 'FEATURE_DISABLED' || code === 'NUMBER_NOT_ALLOWED') {
    return httpError(409, `${message || 'The WhatsApp key may not do this.'} The Business Admin can connect a key with more permissions in Settings → WhatsApp.`, { code });
  }
  if (status === 429) return httpError(429, 'Too many WhatsApp messages in one minute. Wait a moment and try again.', { code: code || 'RATE_LIMITED' });
  if (status >= 500) return httpError(502, 'The WhatsApp service did not answer properly. Try again in a minute.', { code: code || 'WHATSAPP_UNAVAILABLE' });
  return httpError(status === 402 ? 402 : 409, message || 'WhatsApp refused this message.', code ? { code } : {});
}

/** One call to the WhatsApp app's API with the business's key (plain, not encrypted). */
export async function whatsappCall(apiKey, method, path, body, { idempotencyKey, fetchImpl = fetch } = {}) {
  let response;
  try {
    response = await fetchImpl(base() + path, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw httpError(502, 'The WhatsApp service could not be reached. Try again in a minute.', { code: 'WHATSAPP_UNREACHABLE' });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw refusal(response.status, data);
  return data;
}

/** The business's key, or a clear refusal when WhatsApp is not connected. */
export function connectionOf(business) {
  const connection = business.whatsapp;
  const apiKey = connection?.apiKey ? decryptSecret(connection.apiKey) : '';
  if (!apiKey) throw httpError(409, 'WhatsApp is not connected for this business. The Business Admin connects it in Settings → WhatsApp.', { code: 'WHATSAPP_NOT_CONNECTED' });
  const number = connection.numbers.find((item) => item.id === connection.numberId) || connection.numbers[0] || null;
  return { apiKey, number };
}

// ---------- WhatsApp calls ----------
// A call started from LeadFlow is followed and ended with a key signed for the person, the record and
// the number called, so nobody else can follow or end it, and the number in the lead's note is the one called.
const callSecret = () => crypto.createHash('sha256').update(`whatsapp-call:${process.env.SECRETS_KEY || process.env.JWT_SECRET || ''}`).digest();
const callPayload = ({ callId, business, kind, recordId, user, to }) => ['call', callId, business, kind, recordId, user, to].map(String).join(':');
export const callKey = (call) => crypto.createHmac('sha256', callSecret()).update(callPayload(call)).digest('base64url').slice(0, 32);
export function callKeyValid(call, given) {
  const value = String(given || '');
  return /^[A-Za-z0-9_-]{32}$/.test(value) && crypto.timingSafeEqual(Buffer.from(value), Buffer.from(callKey(call)));
}

// ---------- Approved quotation PDFs by link ----------
// A template's document heading must be a public https link, which WhatsApp fetches when it sends.
// The link names one approved revision and stops working after LINK_DAYS (or once the lead is deleted).

const LINK_DAYS = 7;
const linkKey = () => crypto.createHash('sha256').update(`quotation-link:${process.env.SECRETS_KEY || process.env.JWT_SECRET || ''}`).digest();
const signature = (payload) => crypto.createHmac('sha256', linkKey()).update(payload).digest('base64url').slice(0, 32);

export function quotationLinkToken(leadId, revision, now = Date.now()) {
  const expires = Math.floor(now / 1000) + LINK_DAYS * 86400;
  const payload = `${leadId}.${revision}.${expires}`;
  return `${payload}.${signature(payload)}`;
}

/** { leadId, revision } from a valid, unexpired token; null otherwise. */
export function readQuotationLinkToken(token, now = Date.now()) {
  const match = /^([a-f0-9]{24})\.(\d{1,4})\.(\d{10})\.([A-Za-z0-9_-]{32})$/.exec(String(token || ''));
  if (!match) return null;
  const [, leadId, revision, expires, given] = match;
  const expected = signature(`${leadId}.${revision}.${expires}`);
  if (!crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;
  if (Number(expires) * 1000 < now) return null;
  return { leadId, revision: Number(revision) };
}
