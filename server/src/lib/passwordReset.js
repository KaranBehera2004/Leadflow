import { createHash, randomBytes } from 'node:crypto';
import { sendMail, sendsEmail } from './brevo.js';
import { badRequest, httpError } from './http.js';
import { passwordEmail } from './passwordEmailContent.js';
import { passwordProblem } from './passwordRule.js';
import { personName } from './quotation.js';
import { decryptSecret } from './secrets.js';
import { keepTrying } from './sendEmail.js';
import { clock } from './words.js';
import Business from '../models/Business.js';
import { getPlatform } from '../models/Platform.js';
import User from '../models/User.js';

// "Forgot password?" on the sign-in page, the same way as in the WhatsApp app. The person types their email; when an
// account has it, a private link goes to that address and to nowhere else. The page says the same words either way, so
// it never tells who has an account.
//
// The link has 32 random bytes, and only a hash of them is kept, on the account. It works once, ends after
// RESET_MINUTES, and ends earlier when a newer one is sent or the password or email changes (models/User.js). The new
// password signs the person out everywhere; signing in with it comes after.

export const RESET_MINUTES = 30;
const MINUTE = 60000;
const hashOf = (secret) => createHash('sha256').update(secret).digest('hex');

// ---------- Who sends it ----------

// A business's account as these emails use it, or null when it cannot send: not connected, switched off, or a key that
// this server cannot read. address: one of its From addresses; without it, its usual one.
function accountOf(business, address = '') {
  if (!sendsEmail(business)) return null;
  const apiKey = decryptSecret(business.email.apiKey);
  const senders = business.email.senders || [];
  const from = [address, business.email.defaultSender].map((email) => senders.find((sender) => sender.email === email)).find(Boolean) || senders[0];
  return apiKey && from ? { apiKey, from: { email: from.email, name: from.name || business.name.slice(0, 70) } } : null;
}
const businessById = (id) => (id ? Business.findById(id).select('name features.email email').lean() : null);

// The account the Super Admin chose for everyone, else the one of the person's own business. It never goes through
// another business's account by itself: whoever can open that Brevo account can read the link, and the link sets a
// password. So a Super Admin gets one only once an address is chosen (Platform settings → Password emails).
async function accountFor(user, platform) {
  const { business, sender } = platform.passwordEmail || {};
  return accountOf(await businessById(business), sender) || accountOf(await businessById(user.business));
}

/** Whether the sign-in page offers the link: some account can send it from this server. */
export async function linksCanGo() {
  const connected = Business.find({ 'features.email': true, 'email.apiKey': { $gt: '' } }).select('name features.email email').lean().cursor();
  for await (const business of connected) if (accountOf(business)) return true;
  return false;
}

// ---------- The link ----------

// At most this many in an hour in all, so nobody can use up a day's emails (Brevo's free plan has 300).
const AN_HOUR = 60;
const sent = { hour: 0, count: 0 };
function oneMore() {
  const hour = Math.floor(Date.now() / (60 * MINUTE));
  if (sent.hour !== hour) Object.assign(sent, { hour, count: 0 });
  sent.count += 1;
  return sent.count <= AN_HOUR;
}

const send = (account, user, content) => keepTrying(() => sendMail(account.apiKey, {
  sender: account.from,
  to: [{ email: user.email, name: personName(user).slice(0, 70) }],
  ...content,
  tags: ['leadflow', 'password'],
}));

/**
 * Makes a link for the account with this email and sends it; site: the address of the screens it opens on. Runs after
 * the answer has gone. Returns why nothing was sent, for the server's own log, or ''.
 */
export async function sendResetLink(email, site) {
  const user = await User.findOne({ email, isActive: true, deletedAt: null }).select('firstName lastName email business');
  if (!user) return 'no active account has that email address';
  const platform = await getPlatform();
  const account = await accountFor(user, platform);
  if (!account) return 'no email account is chosen for this person (Platform settings → Password emails)';
  if (!oneMore()) return `more than ${AN_HOUR} links were asked for in this hour`;
  const secret = randomBytes(32).toString('base64url');
  const until = new Date(Date.now() + RESET_MINUTES * MINUTE);
  await User.updateOne({ _id: user._id }, { $set: { resetHash: hashOf(secret), resetUntil: until } }, { timestamps: false });
  await send(account, user, passwordEmail({
    brand: platform.appName, accent: platform.accent, name: personName(user), email: user.email,
    link: `${site}/#/reset-password/${user._id}.${secret}`, minutes: RESET_MINUTES, until: clock(until),
  }));
  return '';
}

// The account a link is for, as long as the link works.
function linkFilter(token) {
  const [, id, secret] = /^([a-f0-9]{24})\.([\w-]{43})$/.exec(typeof token === 'string' ? token : '') || [];
  if (!id) throw ended();
  return { _id: id, resetHash: hashOf(secret), resetUntil: { $gt: new Date() }, isActive: true, deletedAt: null };
}
const ended = () => httpError(410, 'This link has ended or was already used. Ask for a new one on the sign-in page.', { code: 'LINK_ENDED' });

/** Whose password this link sets: { email }. */
export async function openResetLink(token) {
  const user = await User.findOne(linkFilter(token)).select('email');
  if (!user) throw ended();
  return { email: user.email };
}

/** Saves the new password. The link is taken in the same update, so of two tries with one link only one works. */
export async function finishReset(token, password) {
  const { email } = await openResetLink(token);
  const problem = passwordProblem(password);
  if (problem) throw badRequest(problem);
  const { modifiedCount } = await User.updateOne(linkFilter(token), {
    $set: { password: await User.hashPassword(password) },
    $unset: { resetHash: 1, resetUntil: 1 },
    $inc: { sessionVersion: 1 },
  });
  if (!modifiedCount) throw ended();
  return { email };
}

// ---------- Platform settings → Password emails ----------

/** The addresses to choose from, the one chosen, and who gets no link as it is now. */
export async function passwordEmailView(platform) {
  const businesses = await Business.find().select('name isActive features.email email').sort({ name: 1 }).lean();
  const ready = businesses.filter((business) => accountOf(business));
  const { business, sender } = platform.passwordEmail || {};
  const chosen = ready.find((item) => String(item._id) === String(business));
  return {
    chosen: chosen ? { business: String(chosen._id), sender: accountOf(chosen, sender).from.email } : null,
    lost: Boolean(business) && !chosen, // it was chosen, and cannot send any more
    choices: ready.flatMap((item) => item.email.senders.map(({ email, name }) => ({ business: String(item._id), of: item.name, email, name: name || item.name }))),
    without: businesses.filter((item) => item.isActive && !ready.includes(item)).map((item) => item.name),
  };
}

// The account behind a choice the Super Admin made on the screen.
async function chosenAccount({ business, sender }) {
  const { choices } = await passwordEmailView({});
  const choice = choices.find((item) => item.business === String(business) && item.email === String(sender));
  if (!choice) throw badRequest('Choose one of the addresses in the list.');
  return { choice, account: accountOf(await businessById(choice.business), choice.email) };
}

/** Saves the choice; null: each business's own account again. */
export async function choosePasswordEmail(platform, chosen) {
  const { choice } = chosen ? await chosenAccount(chosen) : {};
  platform.set('passwordEmail', { business: choice?.business || null, sender: choice?.email || '' });
  await platform.save();
}

/** Sends the Super Admin the email as it looks, from the address on the screen. Brevo's refusal is thrown as it is. */
export async function testPasswordEmail(platform, user, chosen, site) {
  const { account } = await chosenAccount(chosen || {});
  await sendMail(account.apiKey, {
    sender: account.from,
    to: [{ email: user.email, name: personName(user).slice(0, 70) }],
    ...passwordEmail({ brand: platform.appName, accent: platform.accent, name: personName(user), email: user.email, link: `${site}/`, minutes: RESET_MINUTES, test: true }),
    tags: ['leadflow', 'password'],
  });
}
