import { AlertTriangle, Ban, CheckCheck, Clock3, Eye, HelpCircle, MailX, MousePointerClick, Send } from 'lucide-react';
import { fieldValue } from './templateFields';

// Email on the screens: whether it is connected, the words for what happened to an email, and the
// {blanks} of its templates. Emails go through the business's own Brevo account (Settings → Email;
// server routes/email.js).

/** Whether this business can send emails now: the feature is on and Brevo is connected. */
export const emailReady = (business, permissions) => Boolean(
  (business?.features?.email || permissions?.role === 'super_admin') && business?.email?.connected,
);

// The same limits as the server's EMAIL_LIMITS and EMAIL_FILE_TYPES (config/defaults.js).
export const MAX_PEOPLE = 10;
export const MAX_NEW_LEAD_CC = 10;
export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
export const FILE_TYPES = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'txt', 'rtf', 'odt', 'ods', 'jpg', 'jpeg', 'png', 'gif', 'zip', 'ics'];

/** What happened to an email, or to one person's copy of it. */
export const EMAIL_STATUS = {
  sending: { label: 'Sending', tone: 'neutral', icon: Clock3, text: 'It is on its way to Brevo.' },
  unsure: { label: 'Not confirmed', tone: 'warning', icon: HelpCircle, text: 'Brevo did not answer in time, so it may or may not have gone.' },
  sent: { label: 'Sent', tone: 'neutral', icon: Send, text: 'Brevo has it. Delivery is not reported yet.' },
  deferred: { label: 'Delayed', tone: 'warning', icon: Clock3, text: 'The other mail server asked to wait. Brevo keeps trying.' },
  soft_bounce: { label: 'Not delivered', tone: 'danger', icon: MailX, text: 'The mailbox did not take it for now. It may be full.' },
  delivered: { label: 'Delivered', tone: 'info', icon: CheckCheck, text: 'It reached the mailbox.' },
  opened: { label: 'Opened', tone: 'success', icon: Eye, text: 'They opened it.' },
  clicked: { label: 'Link clicked', tone: 'success', icon: MousePointerClick, text: 'They opened it and clicked a link.' },
  unsubscribed: { label: 'Unsubscribed', tone: 'warning', icon: Ban, text: 'They asked not to get more emails.' },
  hard_bounce: { label: 'Not delivered', tone: 'danger', icon: MailX, text: 'This address does not exist or takes no email. Check it with the customer.' },
  invalid: { label: 'Wrong address', tone: 'danger', icon: MailX, text: 'This is not a working email address.' },
  blocked: { label: 'Blocked', tone: 'danger', icon: Ban, text: 'Brevo did not send it, because an earlier email to this address failed. You can unblock it in Brevo.' },
  error: { label: 'Not sent', tone: 'danger', icon: AlertTriangle, text: 'Brevo could not send it. Check that the From address is added in Brevo.' },
  spam: { label: 'Marked as spam', tone: 'danger', icon: AlertTriangle, text: 'They marked it as spam. Do not email this address again.' },
};
export const emailStatus = (status) => EMAIL_STATUS[status] || EMAIL_STATUS.sent;
/** Brevo may still report more, so it is worth asking again. */
export const mayChange = (status) => ['sending', 'unsure', 'sent', 'deferred', 'soft_bounce', 'delivered', 'opened'].includes(status);

export const showSender = (sender) => (sender?.name ? `${sender.name} <${sender.email}>` : sender?.email || '');
export const fileSize = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const ADDRESS = /^[^\s@<>(),;:"]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
/** The addresses in one box, separated by commas or spaces, and the first one that is not an address. */
export function readAddresses(value) {
  const parts = String(value || '').split(/[,;\n]/).flatMap((part) => (/<([^<>]*)>/.exec(part)?.[1] ?? part).trim().split(/\s+/)).filter(Boolean);
  return { list: [...new Set(parts.map((part) => part.toLowerCase()))], wrong: parts.find((part) => !ADDRESS.test(part)) || '' };
}

// Mail services whose addresses no other service may send from: the email is changed on the way or
// goes to spam.
const FREE_MAIL = /@(gmail|googlemail|yahoo|ymail|rocketmail|outlook|hotmail|live|msn|icloud|me|aol|rediffmail|protonmail|proton|zoho)\.[a-z.]+$/i;
export const isFreeMail = (address) => FREE_MAIL.test(String(address || '').trim());

// ---------- Templates ----------

/** The {blanks} a template can use; each fills from the lead (lib/templateFields.js). */
export const BLANKS = [
  { key: 'contact', label: 'Customer’s name', field: 'customerName' },
  { key: 'customer', label: 'Customer’s company', field: 'companyName' },
  { key: 'requirement', label: 'Requirement (lead title)', field: 'requirement' },
  { key: 'quotation', label: 'Quotation number', field: 'quotationNumber' },
  { key: 'total', label: 'Quotation total', field: 'totalAmount' },
  { key: 'validity', label: 'Quotation valid till', field: 'validityDate' },
  { key: 'me', label: 'Sender’s name', field: 'senderName' },
  { key: 'my_phone', label: 'Sender’s phone', field: 'senderPhone' },
  { key: 'business', label: 'Business name', field: 'businessName' },
];
const BLANK = new RegExp(`\\{(${BLANKS.map((blank) => blank.key).join('|')})\\}`, 'g');

/** Fills a template. A line that holds only empty blanks goes; any other empty blank stays, to be typed. */
export function fillTemplate(text, context) {
  const values = Object.fromEntries(BLANKS.map(({ key, field }) => [key, fieldValue(field, context)]));
  return String(text || '').split('\n').flatMap((line) => {
    const filled = line.replace(BLANK, (blank, key) => values[key] || blank);
    return line.trim() && !line.replace(BLANK, (blank, key) => (values[key] ? 'x' : '')).trim() ? [] : [filled];
  }).join('\n');
}
/** The blanks nobody has filled yet: {requirement}… */
export const openBlanks = (...texts) => [...new Set(texts.flatMap((text) => String(text || '').match(BLANK) || []))];

/** What the message box starts with: a greeting and the person's sign-off. */
export const STARTER = 'Dear {contact},\n\n\n\nRegards,\n{me}\n{my_phone}\n{business}';
