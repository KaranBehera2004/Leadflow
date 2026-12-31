import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { AGAIN_AFTER } from '../src/lib/sendEmail.js';
import { hashOf } from '../src/lib/sendEmail.js';
import Business from '../src/models/Business.js';
import Customer from '../src/models/Customer.js';
import EmailMessage from '../src/models/EmailMessage.js';
import Lead from '../src/models/Lead.js';
import User from '../src/models/User.js';

// The email LeadFlow sends by itself when a lead is added, against a stand-in Brevo on this computer: nothing
// real is ever sent. Never uses server/.env's database. Run an isolated local mongod on port 27029.
const database = `leadflow_new_lead_test_${Date.now()}`;
const password = 'Email-QA-2026!';
const KEY = `xkeysib-${'a1b2c3d4'.repeat(8)}-QaTestKey0000001`;
const APP = 'https://crm.just.test';
let server, brevoServer, base, business, other, customer;
const tokens = {};
const people = {};

// Answers like Brevo. next(mail) can answer instead: { status, body }, or 'silence' to break the connection.
const brevo = { mails: [], next: null };
function standIn(req, res) {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    const answer = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (!req.url.startsWith('/smtp/email')) return answer(404, { code: 'document_not_found', message: 'Not found' });
    const mail = JSON.parse(raw);
    if (mail.headers?.['X-Sib-Sandbox'] === 'drop') return answer(201, { messageId: '<sandbox@brevo.test>' });
    brevo.mails.push(mail);
    const next = brevo.next?.(mail);
    if (next === 'silence') return req.socket.destroy();
    return next ? answer(next.status, next.body) : answer(201, { messageId: `<mail-${brevo.mails.length}-${Date.now()}@brevo.test>` });
  });
}
const listen = (target) => new Promise((resolve) => { const running = target.listen(0, '127.0.0.1', () => resolve(running)); });

async function request(actor, path, body, method = body === undefined ? 'GET' : 'POST', headers = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tokens[actor] ? { Authorization: `Bearer ${tokens[actor]}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json().catch(() => ({}))) };
}
async function ok(actor, path, body, method, status = 200, headers) {
  const result = await request(actor, path, body, method, headers);
  assert.equal(result.status, status, `${path}: ${result.message || JSON.stringify(result)}`);
  return result;
}

const emailLines = async (id) => (await Lead.findById(id)).activities.filter((item) => item.type === 'email');
// Adds a lead and waits for the line its email leaves in the history (none: gives up after a moment).
async function addLead(actor, patch = {}, { headers, line = true } = {}) {
  const before = brevo.mails.length;
  const result = await ok(actor, '/leads', { title: 'WhatsApp API', customerId: customer._id, ...patch }, 'POST', 201, headers);
  let lines = [];
  for (let tries = 0; tries < (line ? 200 : 15); tries += 1) {
    lines = await emailLines(result.lead._id);
    if (lines.length) break;
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
  if (line) assert.equal(lines.length, 1, 'one line in the history');
  return { ...result, line: lines[0], mails: brevo.mails.slice(before) };
}
const to = (mail) => mail.to.map((person) => person.email.split('@')[0]);
const cc = (mail) => (mail.cc || []).map((person) => person.email.split('@')[0]);
const choose = (newLead) => ok('owner', '/email', { newLead }, 'PATCH');

before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'local-email-test-only-signing-key-0001';
  process.env.CLIENT_URL = `https://leadflow-app-git-main-karanbehera844-7153.vercel.app,${APP},http://localhost:5185`;
  delete process.env.SECRETS_KEY;
  delete process.env.PUBLIC_API_URL;
  delete process.env.RENDER_EXTERNAL_URL;
  AGAIN_AFTER.splice(0, 2, 20, 30);
  brevoServer = await listen(http.createServer(standIn));
  process.env.BREVO_API_URL = `http://127.0.0.1:${brevoServer.address().port}`;
  await mongoose.connect(`mongodb://127.0.0.1:27029/${database}`, { serverSelectionTimeoutMS: 5000 });
  const { default: app } = await import('../src/app.js');
  await EmailMessage.createIndexes();
  server = await listen(app);
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  business = await Business.create({ name: 'Just & Connect', legalName: 'Just Connect Pvt Ltd', phone: '9240000000', slug: database, features: { catalog: true }, rules: { agentsSeeAllCustomers: true }, catalogSettings: { label: 'JustConnect' } });
  other = await Business.create({ name: 'Other', slug: `${database}-other` });
  const person = async (firstName, role, extra = {}) => {
    people[firstName.toLowerCase()] = await User.create({ firstName, role, email: `${firstName.toLowerCase()}@team.test`, password, business: business._id, ...extra });
    return people[firstName.toLowerCase()];
  };
  await person('Owner', 'business_admin', { lastName: 'Sharma' });
  await person('Manager', 'operational_manager', { lastName: 'Nair' });
  await person('Agent', 'agent', { lastName: 'Rao', reportsTo: people.manager._id });
  await person('Colleague', 'agent', { reportsTo: people.manager._id });
  await person('Alone', 'agent');
  await person('Super', 'super_admin', { business: null });
  await person('Stranger', 'business_admin', { business: other._id });
  for (const name of Object.keys(people)) tokens[name] = (await ok('', '/auth/login', { email: `${name}@team.test`, password })).token;
  customer = await Customer.create({
    business: business._id, companyName: 'Sunrise <Traders>', contactName: 'Ravi Kumar', designation: 'Owner', phone: '+91 98765 43210', whatsapp: '9000000002', email: 'ravi@customer.test',
    gstin: '36AABCS1234F1Z5', phones: [{ number: '04012345678', label: 'Office' }], address: { line1: 'Plot 12', city: 'Hyderabad', state: 'Telangana', pincode: '500081' }, owner: people.agent._id, createdBy: people.agent._id,
  });
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (brevoServer) { brevoServer.closeAllConnections(); await new Promise((resolve) => brevoServer.close(resolve)); }
  if (mongoose.connection.readyState) {
    assert.equal(mongoose.connection.name, database);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

beforeEach(() => { brevo.next = null; });

test('Before Brevo is connected a lead is saved and nothing is sent or said', async () => {
  const { emailing, line, mails } = await addLead('agent', {}, { line: false });
  assert.deepEqual(emailing, []);
  assert.equal(line, undefined);
  assert.equal(mails.length, 0);
  await ok('owner', '/email/connect', { apiKey: KEY, name: 'JustConnect', email: 'info@just.test' });
});

test('An Agent’s new lead goes to the Agent, their Operational Manager and the Business Admin in one email', async () => {
  const { lead, emailing, line, mails } = await addLead('agent', {
    type: 'catalog', title: 'WhatsApp & Telephony', priority: 'hot', source: 'Website', requirement: 'Needs a chatbot.\nSee www.sunrise.test', note: 'Call after 5 pm',
    nextFollowUpAt: '2026-12-30T05:30:00.000Z', expectedCloseDate: '2027-01-15', followUpNote: 'Ask for the budget',
    items: [{ kind: 'custom', name: 'Growth plan', unit: 'year', qty: 1, price: 60000, gst: true, setupFee: 5000 }, { kind: 'custom', name: 'Agents', unit: 'user', qty: 10, price: 800, discount: 10 }],
  });
  assert.deepEqual(emailing, ['Agent Rao', 'Manager Nair', 'Owner Sharma']);
  assert.equal(mails.length, 1);
  const [mail] = mails;
  assert.deepEqual([to(mail), cc(mail)], [['agent'], ['manager', 'owner']]);
  assert.deepEqual(mail.sender, { email: 'info@just.test', name: 'JustConnect' });
  assert.deepEqual(mail.replyTo, { email: 'agent@team.test', name: 'Agent Rao' });
  assert.deepEqual(mail.tags, ['leadflow', 'new_lead']);
  assert.equal(mail.subject, 'New lead LD-0002: Sunrise <Traders> – WhatsApp & Telephony');

  for (const words of [
    'LD-0002', 'WhatsApp &amp; Telephony', 'Sunrise &lt;Traders&gt; · Ravi Kumar', 'Agent Rao (Agent) created this lead on', '₹72,200', 'Identified', '30 Dec 2026, 11:00\u00a0am', '15 Jan 2027',
    'JustConnect', 'Hot', 'Website', 'Ask for the budget', 'Manager Nair', 'Ravi Kumar, Owner', '+91 98765 43210', '9000000002', 'Office', '04012345678', 'ravi@customer.test', '36AABCS1234F1Z5',
    'Plot 12<br>Hyderabad, Telangana - 500081', 'Growth plan', '1 × ₹60,000 / year · One-time cost ₹5,000', '10 × ₹800 / user · 10% off', '₹7,200', 'GST (18%)', '₹11,700', '₹83,900',
    'Needs a chatbot.<br>See <a href="https://www.sunrise.test"', 'Call after 5 pm', 'a discount that waits for approval', 'Just Connect Pvt Ltd · 9240000000', 'A reply goes to Agent Rao.',
    `href="${APP}/#/leads/${lead._id}?business=${business._id}"`,
  ]) assert(mail.htmlContent.includes(words), `the email says: ${words}`);
  assert(!/<Traders>|<script|undefined|null|NaN|\[object/.test(mail.htmlContent));
  for (const words of ['Sunrise <Traders>', 'Value: ₹72,200', `Open the lead: ${APP}/#/leads/${lead._id}`, 'Address: Plot 12, Hyderabad, Telangana - 500081', 'Total: ₹83,900', 'Call after 5 pm']) assert(mail.textContent.includes(words), `the plain text says: ${words}`);
  assert(!/undefined|null|NaN|\[object/.test(mail.textContent));

  assert.equal(line.text, 'New lead email sent to Agent Rao (Agent), Manager Nair (Operational Manager) and Owner Sharma (Business Admin).');
  assert.equal(line.actor, undefined);
  assert.equal(line.metadata.status, 'sent');
});

test('Whoever sees the lead can open the email as it looked; it is not among the customer’s emails', async () => {
  const lead = await Lead.findOne({ business: business._id, number: 2 });
  const { emailId } = (await emailLines(lead._id))[0].metadata;
  for (const actor of ['agent', 'manager', 'owner']) {
    const { email } = await ok(actor, `/email/messages/${emailId}`);
    assert.equal(email.automatic, true);
    assert.equal(email.sentBy, '');
    assert.equal(email.html, brevo.mails[0].htmlContent);
    assert.deepEqual(email.recipients.map((person) => [person.name, person.copy]), [['Agent Rao', false], ['Manager Nair', true], ['Owner Sharma', true]]);
  }
  assert.equal((await request('colleague', `/email/messages/${emailId}`)).status, 404);
  assert.equal((await request('stranger', `/email/messages/${emailId}`)).status, 404);
  assert.deepEqual((await ok('owner', `/email/customer/${customer._id}`)).emails, []);
  // The lead itself opened as before for everyone: the email changed nothing on it.
  await ok('agent', `/leads/${lead._id}`, { priority: 'cold' }, 'PATCH');
});

test('Everyone involved gets it once, whoever adds the lead', async () => {
  const given = async (actor, assignedTo, headers) => {
    const { mails, line } = await addLead(actor, { assignedTo: assignedTo && people[assignedTo]._id }, { headers });
    assert.equal(mails.length, 1);
    return [to(mails[0]), cc(mails[0]), line.text];
  };
  // The Business Admin gives a lead to an Agent: the Agent and their manager hear about it too.
  let [direct, copies, text] = await given('owner', 'agent');
  assert.deepEqual([direct, copies], [['owner', 'agent'], ['manager']]);
  assert.match(brevo.mails.at(-1).textContent, /Owner Sharma \(Business Admin\) created this lead on .*\. It is assigned to Agent Rao \(Agent\)\./);
  [direct, copies] = await given('manager', 'colleague');
  assert.deepEqual([direct, copies], [['manager', 'colleague'], ['owner']]);
  [direct, copies] = await given('manager');
  assert.deepEqual([direct, copies], [['manager'], ['owner']]);
  [direct, copies, text] = await given('alone');
  assert.deepEqual([direct, copies], [['alone'], ['owner']]);
  assert.equal(text, 'New lead email sent to Alone (Agent) and Owner Sharma (Business Admin).');
  // The Super Admin only for what they add themselves.
  [direct, copies] = await given('super', undefined, { 'X-Business-Id': String(business._id) });
  assert.deepEqual([direct, copies], [['super'], ['owner']]);
  assert.match(brevo.mails.at(-1).textContent, /It is not assigned to anyone yet\./);

  await User.create({ firstName: 'Second', role: 'business_admin', email: 'second@team.test', password, business: business._id });
  await User.create({ firstName: 'Gone', role: 'business_admin', email: 'gone@team.test', password, business: business._id, isActive: false });
  [direct, copies] = await given('agent');
  assert.deepEqual([direct, copies], [['agent'], ['manager', 'owner', 'second']]);
  await User.deleteOne({ email: 'second@team.test' });
});

test('The Business Admin chooses who gets it', async () => {
  assert.equal((await request('agent', '/email', { newLead: { agent: false } }, 'PATCH')).status, 403);
  const { newLead, newLeadTeam } = (await ok('owner', '/email')).email;
  assert.deepEqual(newLead, { agent: true, manager: true, admins: true });
  assert.deepEqual([newLeadTeam.admins, newLeadTeam.withoutManager], [['Owner Sharma'], ['Alone']]);

  assert.deepEqual((await choose({ agent: false, extra: true, manager: 'yes' })).email.newLead, { agent: false, manager: true, admins: true });
  let { mails } = await addLead('agent');
  assert.deepEqual([to(mails[0]), cc(mails[0])], [['manager', 'owner'], []]);
  // A Business Admin who adds a lead is still a Business Admin.
  ({ mails } = await addLead('owner'));
  assert.deepEqual([to(mails[0]), cc(mails[0])], [['owner'], []]);
  await choose({ admins: false });
  const none = await addLead('alone', {}, { line: false });
  assert.deepEqual([none.emailing, none.mails.length, none.line], [[], 0, undefined]);
  await choose({ agent: true, manager: false });
  ({ mails } = await addLead('agent'));
  assert.deepEqual([to(mails[0]), cc(mails[0])], [['agent'], []]);

  // A business that never chose has everyone on.
  await Business.collection.updateOne({ _id: business._id }, { $unset: { 'emailOptions.newLead': 1 } });
  ({ mails } = await addLead('agent'));
  assert.deepEqual([to(mails[0]), cc(mails[0])], [['agent'], ['manager', 'owner']]);

  // Emails switched off by the Super Admin: this one stops too.
  await Business.updateOne({ _id: business._id }, { $set: { 'features.email': false } });
  const off = await addLead('agent', {}, { line: false });
  assert.deepEqual([off.emailing, off.mails.length, off.line], [[], 0, undefined]);
  await Business.updateOne({ _id: business._id }, { $set: { 'features.email': true } });
});

test('Anyone the Business Admin puts in CC gets a copy too', async () => {
  const save = (newLeadCc, status = 200) => ok('owner', '/email', { newLeadCc }, 'PATCH', status);
  const { email } = await ok('owner', '/email');
  assert.deepEqual(email.newLeadCc, []);
  assert.deepEqual(email.newLeadTeam.people.find((person) => person.name === 'Manager Nair'), { email: 'manager@team.test', name: 'Manager Nair', role: 'Operational Manager' });
  assert(!email.newLeadTeam.people.some((person) => /stranger|super|gone/.test(person.email)), 'only the business’s own active team');
  assert.equal((await request('agent', '/email', { newLeadCc: ['x@out.test'] }, 'PATCH')).status, 403);

  // Tidied: small letters, each once; from a list or from one text.
  assert.deepEqual((await save([' CFO@Out.test ', 'cfo@out.test', 'colleague@team.test', 'owner@team.test'])).email.newLeadCc, ['cfo@out.test', 'colleague@team.test', 'owner@team.test']);
  let { emailing, line, mails } = await addLead('agent');
  assert.equal(mails.length, 1);
  assert.deepEqual([to(mails[0]), cc(mails[0])], [['agent'], ['manager', 'owner', 'cfo', 'colleague']], 'the Business Admin gets it once');
  assert.deepEqual(mails[0].cc.slice(-2), [{ email: 'cfo@out.test' }, { email: 'colleague@team.test', name: 'Colleague' }]);
  assert.deepEqual(emailing, ['Agent Rao', 'Manager Nair', 'Owner Sharma', 'cfo@out.test', 'Colleague']);
  assert.equal(line.text, 'New lead email sent to Agent Rao (Agent), Manager Nair (Operational Manager), Owner Sharma (Business Admin), cfo@out.test and Colleague (Agent).');
  const { example } = await ok('owner', '/email/new-lead');
  assert.deepEqual(example.cc.slice(-2), ['cfo@out.test', 'Colleague (Agent)']);
  // Being in CC gives nobody a way into the lead.
  assert.equal((await request('colleague', `/email/messages/${line.metadata.emailId}`)).status, 404);

  assert.match((await save(['ok@out.test', 'half@typed'], 400)).message, /“half@typed” in CC is not an email address/);
  assert.match((await save(Array.from({ length: 11 }, (_, index) => `p${index}@out.test`), 400)).message, /up to 10 people in CC/);
  assert.equal((await ok('owner', '/email')).email.newLeadCc.length, 3, 'a refused list changes nothing');

  // With every switch off it goes to them alone.
  await choose({ agent: false, manager: false, admins: false });
  await save('a@out.test, b@out.test;c@out.test');
  ({ line, mails } = await addLead('agent'));
  assert.deepEqual([to(mails[0]), cc(mails[0])], [['a', 'b', 'c'], []]);
  assert.equal(line.text, 'New lead email sent to a@out.test, b@out.test and c@out.test.');
  assert.deepEqual((await save([])).email.newLeadCc, []);
  assert.equal((await addLead('agent', {}, { line: false })).mails.length, 0);
  await choose({ agent: true, manager: true, admins: true });
});

test('Someone of the team in CC keeps their copy under a new email, and loses it when they leave', async () => {
  const listed = async () => (await ok('owner', '/email')).email.newLeadCc;
  const { user } = await ok('owner', '/users', { firstName: 'Helper', role: 'agent', reportsTo: people.manager._id, email: 'helper@team.test', phone: '9876500000', password }, 'POST', 201);
  await ok('owner', '/email', { newLeadCc: ['helper@team.test', 'cfo@out.test'] }, 'PATCH');
  await ok('owner', `/users/${user._id}`, { firstName: 'Helping' }, 'PATCH');
  assert.deepEqual(await listed(), ['helper@team.test', 'cfo@out.test']);
  await ok('owner', `/users/${user._id}`, { email: 'helping@team.test' }, 'PATCH');
  assert.deepEqual(await listed(), ['helping@team.test', 'cfo@out.test']);
  await ok('owner', `/users/${user._id}`, { isActive: false }, 'PATCH');
  assert.deepEqual(await listed(), ['cfo@out.test']);
  await ok('owner', `/users/${user._id}`, { isActive: true }, 'PATCH');
  await ok('owner', '/email', { newLeadCc: ['helping@team.test', 'cfo@out.test'] }, 'PATCH');
  await ok('owner', `/users/${user._id}`, {}, 'DELETE');
  assert.deepEqual(await listed(), ['cfo@out.test']);
  await ok('owner', '/email', { newLeadCc: [] }, 'PATCH');
});

test('The lead is saved whatever Brevo says, and its history tells why the email did not go', async () => {
  brevo.next = () => ({ status: 402, body: { code: 'not_enough_credits', message: 'Insufficient credits' } });
  const { lead, line, mails } = await addLead('agent', { customerId: undefined, customer: { contactName: 'New Person', phone: '9876500000' } });
  assert.equal(mails.length, 1);
  assert.match(line.text, /^The new lead email could not be sent\. Your Brevo account has no emails left for now/);
  assert.equal(line.metadata.problem, 'error');
  assert.equal(await EmailMessage.countDocuments({ lead: lead._id }), 0);
  assert(await Customer.exists({ business: business._id, contactName: 'New Person' }), 'the new customer stays');
});

test('A busy Brevo is tried again; one that broke off may have sent it, so it is not', async () => {
  let refusals = 2;
  brevo.next = () => { refusals -= 1; return refusals >= 0 ? { status: 429, body: {} } : null; };
  let { line, mails } = await addLead('agent');
  assert.equal(mails.length, 3);
  assert.match(line.text, /^New lead email sent to/);

  brevo.next = () => ({ status: 429, body: {} });
  ({ line, mails } = await addLead('agent'));
  assert.equal(mails.length, 3);
  assert.match(line.text, /^The new lead email could not be sent\. Brevo is getting too many requests/);

  brevo.next = () => 'silence';
  ({ line, mails } = await addLead('agent'));
  assert.equal(mails.length, 1);
  assert.match(line.text, /^New lead email may have gone to Agent Rao \(Agent\)/);
  assert.equal(line.metadata.status, 'unsure');
});

test('Someone whose sign-in email is not a real address is left out and named', async () => {
  await User.updateOne({ _id: people.manager._id }, { $set: { email: 'manager@team..test' } });
  let { line, mails } = await addLead('agent');
  assert.deepEqual([to(mails[0]), cc(mails[0])], [['agent'], ['owner']]);
  assert.match(line.text, /and Owner Sharma \(Business Admin\)\. It did not go to Manager Nair \(Operational Manager\): the email in Team is not a real address\.$/);
  await choose({ agent: false, admins: false, manager: true });
  ({ line, mails } = await addLead('agent'));
  assert.equal(mails.length, 0);
  assert.match(line.text, /^The new lead email went to nobody\. It did not go to Manager Nair/);
  assert.equal(line.metadata.problem, 'invalid');
  await User.updateOne({ _id: people.manager._id }, { $set: { email: 'manager@team.test' } });
  await choose({ agent: true, admins: true });
});

test('The button opens the lead on a site everyone can open', async () => {
  const button = async (origin) => /href="([^"]+)\/#\/leads\//.exec((await addLead('agent', {}, { headers: origin ? { Origin: origin } : {} })).mails[0].htmlContent)[1];
  assert.equal(await button(APP), APP);
  // Vercel's links to a branch ask for a Vercel login, and localhost is only this computer.
  assert.equal(await button('https://leadflow-app-git-main-karanbehera844-7153.vercel.app'), APP);
  assert.equal(await button('http://localhost:5185'), APP);
  process.env.CLIENT_URL = 'https://leadflow-app-git-main-karanbehera844-7153.vercel.app,http://localhost:5185';
  assert.equal(await button('http://localhost:5185'), 'https://leadflow-app-livid.vercel.app');
});

test('The Business Admin sees an example without anything being sent, also before the first lead', async () => {
  const before = brevo.mails.length;
  assert.equal((await request('agent', '/email/new-lead')).status, 403);
  let { example } = await ok('owner', '/email/new-lead');
  const newest = await Lead.findOne({ business: business._id }).sort({ createdAt: -1 });
  assert.equal(example.number, `LD-${String(newest.number).padStart(4, '0')}`);
  assert(example.html.includes(example.number) && example.html.includes('Open the lead'));
  assert.deepEqual([example.to, example.cc], [['Agent Rao (Agent)'], ['Manager Nair (Operational Manager)', 'Owner Sharma (Business Admin)']]);

  ({ example } = await ok('stranger', '/email/new-lead'));
  assert.equal(example.number, '');
  assert(example.html.includes('Sample Customer Pvt Ltd') && example.html.includes('Free') === false);
  assert.match(example.subject, /^New lead LD-0001: Sample Customer Pvt Ltd – WhatsApp Business API/);
  assert(!/undefined|null|NaN|\[object/.test(example.html));
  assert.equal(brevo.mails.length, before);
});

test('When it does not reach someone of the team, the lead says so', async () => {
  const lead = await Lead.findOne({ business: business._id, number: 2 });
  const [sent, ...others] = await emailLines(lead._id);
  const { messageId } = await EmailMessage.findById(sent.metadata.emailId);
  await Business.updateOne({ _id: business._id }, { $set: { 'email.webhook.tokenHash': hashOf('report-token') } });
  await ok('', `/shared/email-events/${business._id}/report-token`, { event: 'hard_bounce', email: 'manager@team.test', 'message-id': messageId, reason: 'no such user', ts_event: Math.floor(Date.now() / 1000) });
  const lines = (await emailLines(lead._id)).slice(1 + others.length);
  assert.equal(lines.length, 1);
  assert.match(lines[0].text, /did not reach manager@team\.test: no such user$/);
});
