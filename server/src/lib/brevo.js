import { httpError } from './http.js';
import { decryptSecret } from './secrets.js';

// Talks to Brevo (brevo.com), which sends LeadFlow's emails, with the business's own API key
// (Settings → Email). It uses Brevo's web API and not SMTP: hosts such as Render block the mail ports.
//
// BREVO_API_URL points at another copy of that API (tests use a stand-in on this computer).

export const API_KEY = /^xkeysib-[\w-]{20,300}$/;
export const SMTP_KEY = /^xsmtpsib-/i;
const base = () => (process.env.BREVO_API_URL || 'https://api.brevo.com/v3').replace(/\/$/, '');

// Failures where the request never reached Brevo, so nothing was sent.
const NEVER_ARRIVED = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'];

const problem = (message, code) => httpError(409, message, { code });

// LeadFlow's own answer for a refusal from Brevo. Never 401 (the screens would take that as the person's
// own session ending) and never 5xx (middleware/errors.js hides the words of those).
function refusal(status, data) {
  const code = String(data?.code || '').toLowerCase();
  const message = String(data?.message || '').trim();
  const says = `${code} ${message}`.toLowerCase();
  if (/unrecogni[sz]ed ip/.test(says)) {
    const ip = /ip address\s+([0-9a-f.:]+)/i.exec(message)?.[1]?.replace(/[.:]+$/, '');
    return problem(`Brevo blocked LeadFlow’s server${ip ? ` (${ip})` : ''}. In Brevo, open Security → Authorized IPs and switch off blocking for API keys, then try again.`, 'EMAIL_IP_BLOCKED');
  }
  if (/under.validation|not (yet )?(been )?activated|suspended|activation/.test(says)) {
    return problem('Brevo has not switched on sending for this account yet. Complete your profile in Brevo, or ask Brevo support to activate transactional emails.', 'EMAIL_NOT_ACTIVE');
  }
  if (status === 402 || /not_enough_credits|insufficient credit|credits/.test(says)) {
    return problem('Your Brevo account has no emails left for now. The free plan allows 300 a day: try again tomorrow, or add credits in Brevo.', 'EMAIL_LIMIT');
  }
  if (status === 401 || /key not found|invalid api.?key/.test(says)) {
    return problem('Brevo does not accept this API key. It may have been deleted. The Business Admin can paste a new one in Settings → Email.', 'EMAIL_KEY_INVALID');
  }
  if (status === 403) {
    return problem('This Brevo key may not send emails. In Brevo, edit the key, or make a new one, with Transactional email set to All.', 'EMAIL_KEY_SCOPES');
  }
  if (status === 429) return httpError(429, 'Brevo is getting too many requests. Wait a minute and try again.', { code: 'RATE_LIMITED' });
  if (/sender/.test(says) && /not valid|invalid|not verified|validate|unverified|authenticate/.test(says)) {
    return problem('Brevo does not accept this From address. Add it in Brevo under Senders, on a domain that shows Authenticated, then try again.', 'EMAIL_SENDER_INVALID');
  }
  return problem(message ? `Brevo refused this email: ${message.slice(0, 300)}` : 'Brevo refused this email.', 'EMAIL_REFUSED');
}

/**
 * One call to Brevo with the business's key (plain, not encrypted). An error has `unsure` set when Brevo
 * may have done what was asked without LeadFlow hearing so: an email may have gone.
 */
export async function brevoCall(apiKey, method, path, body, { timeout = 30000 } = {}) {
  let response;
  let data;
  try {
    response = await fetch(base() + path, {
      method,
      headers: { Accept: 'application/json', 'api-key': apiKey, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    const text = await response.text();
    try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  } catch (cause) {
    const error = problem('Brevo could not be reached. Check the internet connection and try again in a minute.', 'EMAIL_UNREACHABLE');
    error.unsure = !NEVER_ARRIVED.includes(cause?.cause?.code || cause?.code);
    throw error;
  }
  if (response.ok) return data;
  if (response.status >= 500) {
    const error = problem('Brevo is not answering properly right now. Try again in a minute.', 'EMAIL_UNREACHABLE');
    error.unsure = true;
    throw error;
  }
  const error = refusal(response.status, data);
  error.brevoStatus = response.status;
  throw error;
}

/** Sends one email (Brevo's own field names). Returns the id Brevo gave it. */
export async function sendMail(apiKey, mail) {
  const sent = await brevoCall(apiKey, 'POST', '/smtp/email', mail, { timeout: 60000 });
  return String(sent.messageId || sent.messageIds?.[0] || '');
}

/** Asks Brevo whether this key may send from this address. Its sandbox checks the email and drops it. */
export async function checkSending(apiKey, sender) {
  await brevoCall(apiKey, 'POST', '/smtp/email', {
    sender: { email: sender.email, name: sender.name || sender.email },
    to: [{ email: sender.email }],
    subject: 'LeadFlow connection check',
    textContent: 'LeadFlow checked its connection. This email is not delivered.',
    headers: { 'X-Sib-Sandbox': 'drop' },
  });
}

/** What Brevo reports about emails already sent: [{ email, event, date, messageId, reason, subject }]. */
export async function emailEvents(apiKey, query) {
  const { events } = await brevoCall(apiKey, 'GET', `/smtp/statistics/events?${new URLSearchParams(query)}`, undefined, { timeout: 15000 });
  return Array.isArray(events) ? events : [];
}

/** Whether LeadFlow may send emails by itself for this business: the feature is on, and Brevo is connected. */
export const sendsEmail = (business) => business?.features?.email === true && Boolean(business.email?.apiKey);

/** The business's key and the addresses it sends from, or a clear refusal when email is not connected. */
export function emailConnectionOf(business) {
  const connection = business.email;
  if (!connection?.apiKey) throw problem('Email is not connected for this business. The Business Admin connects it in Settings → Email.', 'EMAIL_NOT_CONNECTED');
  const apiKey = decryptSecret(connection.apiKey);
  if (!apiKey) throw problem('The saved Brevo key cannot be read on this server. The Business Admin needs to paste it again in Settings → Email.', 'EMAIL_KEY_UNREADABLE');
  const senders = connection.senders || [];
  return { apiKey, senders, usual: senders.find((sender) => sender.email === connection.defaultSender) || senders[0] || null };
}
