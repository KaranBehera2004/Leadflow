import { setTimeout as wait } from 'node:timers/promises';
import { NEW_LEAD_EMAIL } from '../config/defaults.js';
import { emailConnectionOf } from './brevo.js';
import { overallStatus, validAddress } from './email.js';
import { newLeadEmail, withRole } from './leadEmailContent.js';
import { siteAddress } from './publicAddress.js';
import { personName } from './quotation.js';
import { deliver, followDeliveries } from './sendEmail.js';
import { joined } from './words.js';
import Lead from '../models/Lead.js';
import User from '../models/User.js';

// The email LeadFlow sends by itself when a lead is added: to who created it (and who it is assigned to), their
// Operational Manager, the Business Admins and anyone put in CC, all in one email. It goes through the business's own Brevo
// account after the lead is saved, so adding a lead never waits for it and never fails with it; how it went
// is a line in the lead's history. What it says is in lib/leadEmailContent.js.

/** Who the business wants to get it (Settings → Email): { agent, manager, admins }. */
export function newLeadChoice(business) {
  const saved = business.emailOptions?.newLead;
  return Object.fromEntries(Object.entries(NEW_LEAD_EMAIL).map(([key, usual]) => [key, saved?.[key] ?? usual]));
}

/** The addresses that get a copy of every new lead's email, besides the people above: up to EMAIL_LIMITS.newLeadCc. */
export const newLeadCc = (business) => [...(business.emailOptions?.newLeadCc || [])];

/** Someone of the team got a new sign-in email, or left (`to` empty): their copy follows them, or stops. */
export async function changeNewLeadCc(business, from, to = '') {
  const cc = newLeadCc(business);
  if (!cc.includes(from)) return;
  business.set('emailOptions.newLeadCc', [...new Set(cc.map((address) => (address === from ? to : address)).filter(Boolean))]);
  await business.save();
}

/**
 * The people of one new lead: { people, wrong, manager }. people: who the email goes to, each once, at their
 * sign-in email or the address given for CC; copy: in Cc. wrong: who was left out, as that is not a real address.
 * manager: the name of the Operational Manager. lead: with its owner filled in.
 */
export async function newLeadTeam(business, creator, lead) {
  const makers = [creator, lead.assignedTo].filter(Boolean);
  const cc = newLeadCc(business);
  const users = await User.find({
    isActive: true,
    $or: [
      { _id: { $in: [...makers.map((user) => user._id), ...makers.map((user) => user.reportsTo).filter(Boolean)] } },
      { business: business._id, role: 'business_admin' },
      { business: business._id, email: { $in: cc } }, // someone of the team in CC goes by their name
    ],
  }).select('firstName lastName role email').sort({ createdAt: 1 });
  const find = (id) => users.find((user) => String(user._id) === String(id));
  const isAdmin = (user) => user.role === 'business_admin';
  const managers = makers.map((user) => find(user.reportsTo)).filter((user) => user && !isAdmin(user));
  const choice = newLeadChoice(business);
  const direct = choice.agent ? makers.map((user) => find(user._id)).filter(Boolean) : [];
  const everyone = [...direct, ...(choice.manager ? managers : []), ...(choice.admins ? users.filter(isAdmin) : [])];
  const chosen = everyone.filter((user, index) => everyone.findIndex((other) => other.id === user.id) === index);
  const people = chosen.filter((user) => validAddress(user.email))
    .map((user) => ({ email: user.email, name: personName(user), label: withRole(user), copy: !direct.includes(user) }));
  for (const email of cc.filter((address) => !people.some((person) => person.email === address))) {
    const user = users.find((member) => member.email === email);
    people.push({ email, name: user ? personName(user) : '', label: user ? withRole(user) : email, copy: true });
  }
  if (people.every((person) => person.copy)) people.forEach((person) => { person.copy = false; });
  // The lead belongs to its owner's manager; the creator's, where nobody or a Business Admin has the lead.
  return { people, wrong: chosen.filter((user) => !validAddress(user.email)).map(withRole), manager: personName(managers.at(-1)) };
}

/** Whether this business sends the email at all: emails are on for it, and its Brevo account is connected. */
const sends = (business) => business.features?.email === true && Boolean(business.email?.apiKey);

/** Who the email about this lead is going to, or null for nobody. A problem here never touches the lead. */
export async function newLeadPeople(req, lead) {
  if (!sends(req.business)) return null;
  try {
    const team = await newLeadTeam(req.business, req.user, lead);
    return team.people.length || team.wrong.length ? team : null;
  } catch (error) {
    console.error('New lead email:', error.message);
    return null;
  }
}

// Brevo was busy or could not be reached, so nothing went out: tried again after these pauses.
export const AGAIN_AFTER = [5000, 30000];
const worthAnotherTry = (error) => !error.unsure && ['RATE_LIMITED', 'EMAIL_UNREACHABLE'].includes(error.extra?.code);

async function send(req, lead, team) {
  const { usual } = emailConnectionOf(req.business);
  const address = `${siteAddress(req)}/#/leads/${lead._id}?business=${req.business._id}`;
  const { subject, text, draw } = newLeadEmail({ business: req.business, lead, creator: req.user, manager: team.manager, address });
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await deliver(req, { requestId: `newlead-${lead._id}`, kind: 'new_lead', lead, sender: usual, people: team.people, subject, text, draw });
    } catch (error) {
      if (!worthAnotherTry(error) || attempt >= AGAIN_AFTER.length) throw error;
      await wait(AGAIN_AFTER[attempt]);
    }
  }
}

/** Sends the email and writes in the lead's history how it went. Runs after the lead is saved and answered. */
export async function emailNewLead(req, lead, team) {
  const leftOut = team.wrong.length ? ` It did not go to ${joined(team.wrong)}: the email in Team is not a real address.` : '';
  let line;
  try {
    if (!team.people.length) {
      line = { text: `The new lead email went to nobody.${leftOut}`, metadata: { problem: 'invalid' } };
    } else {
      const email = await send(req, lead, team);
      const labels = joined(team.people.map((person) => person.label));
      line = { text: `New lead email ${email.state === 'unsure' ? 'may have gone' : 'sent'} to ${labels}.${leftOut}`, metadata: { emailId: String(email._id), status: overallStatus(email) } };
    }
  } catch (error) {
    if (!error.statusCode) console.error('New lead email:', error);
    line = { text: `The new lead email could not be sent. ${error.statusCode ? error.message : 'Something went wrong on the server.'}`, metadata: { problem: 'error' } };
  }
  const at = new Date();
  // One update of its own, so the person who is already editing the lead is never told that it changed.
  await Lead.updateOne({ _id: lead._id }, { $push: { activities: { type: 'email', ...line, text: line.text.slice(0, 2000), createdAt: at, updatedAt: at } } }, { timestamps: false });
  if (line.metadata.emailId) await followDeliveries(req);
}
