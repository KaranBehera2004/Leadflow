import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import Business from '../src/models/Business.js';
import { rememberAddress } from '../src/lib/publicAddress.js';
import Customer from '../src/models/Customer.js';
import EmailLogo from '../src/models/EmailLogo.js';
import EmailMessage from '../src/models/EmailMessage.js';
import Lead from '../src/models/Lead.js';
import User from '../src/models/User.js';

// Email through Brevo, end to end against a stand-in Brevo on this computer: nothing real is ever sent.
// This suite never uses server/.env's database. Run an isolated local mongod on port 27029.
const database = `leadflow_email_test_${Date.now()}`;
const password = 'Email-QA-2026!';
const KEY = `xkeysib-${'a1b2c3d4'.repeat(8)}-QaTestKey0000001`;
const DAY = 86400000;
let server, brevoServer, base, business, other, agent, colleague, customer, lead;
const tokens = {};

// ---------- The stand-in Brevo ----------
const brevo = { calls: [], events: [], webhooks: [], next: null, count: 0 };
const NAMED = { '/smtp/email': 'send', '/smtp/statistics/events': 'events', '/webhooks': 'webhooks', '/account': 'account', '/senders': 'senders' };
function answer(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(data === undefined ? '' : JSON.stringify(data));
}
function standIn(req, res) {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    const url = new URL(req.url, 'http://brevo.test');
    const body = raw ? JSON.parse(raw) : undefined;
    const call = { name: NAMED[url.pathname] || url.pathname, method: req.method, query: Object.fromEntries(url.searchParams), key: req.headers['api-key'], body };
    brevo.calls.push(call);
    if (brevo.next) {
      const next = brevo.next(call);
      if (next === 'silence') return req.socket.destroy();
      if (next) return answer(res, next.status, next.body);
    }
    if (call.key !== KEY) return answer(res, 401, { code: 'unauthorized', message: 'Key not found' });
    if (call.name === 'send') {
      if (body.headers?.['X-Sib-Sandbox'] === 'drop') return answer(res, 201, { messageId: '<sandbox@brevo.test>' });
      brevo.count += 1;
      return answer(res, 201, { messageId: `<mail-${brevo.count}@smtp-relay.brevo.test>` });
    }
    if (call.name === 'events') return answer(res, 200, brevo.events.length ? { events: brevo.events } : {});
    if (call.name === 'account') return answer(res, 403, { code: 'permission_denied', message: 'Key may not read this' });
    if (call.name === 'senders') return answer(res, 200, { senders: [{ id: 1, name: 'JustConnect', email: 'info@just.test', active: true }, { id: 2, name: 'Old', email: 'old@just.test', active: false }] });
    if (call.name === 'webhooks' && req.method === 'GET') return brevo.webhooks.length ? answer(res, 200, { webhooks: brevo.webhooks }) : answer(res, 404, { code: 'document_not_found', message: 'Webhook not found' });
    if (call.name === 'webhooks') { brevo.webhooks.push({ id: 71, ...body }); return answer(res, 201, { id: 71 }); }
    if (call.name.startsWith('/webhooks/')) { Object.assign(brevo.webhooks[0], body); return answer(res, 204); }
    return answer(res, 404, { code: 'document_not_found', message: 'Not found' });
  });
}
const sends = () => brevo.calls.filter((call) => call.name === 'send' && !call.body.headers?.['X-Sib-Sandbox']);
const listen = (target) => new Promise((resolve) => { const running = target.listen(0, '127.0.0.1', () => resolve(running)); });

// ---------- The API ----------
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
const send = (patch = {}, actor = 'agent') => request(actor, `/email/lead/${lead._id}/send`, { to: 'ravi@customer.test', subject: 'Hello', text: 'Dear Ravi,\n\nSee https://just.test/plans.\n\nRegards', ...patch });
const activity = async (wanted = () => true) => (await Lead.findById(lead._id)).activities.filter((item) => item.type === 'email' && wanted(item));

before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'local-email-test-only-signing-key-0001';
  delete process.env.SECRETS_KEY;
  delete process.env.PUBLIC_API_URL;
  delete process.env.RENDER_EXTERNAL_URL;
  brevoServer = await listen(http.createServer(standIn));
  process.env.BREVO_API_URL = `http://127.0.0.1:${brevoServer.address().port}`;
  await mongoose.connect(`mongodb://127.0.0.1:27029/${database}`, { serverSelectionTimeoutMS: 5000 });
  const { default: app } = await import('../src/app.js');
  await EmailMessage.createIndexes();
  server = await listen(app);
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  business = await Business.create({ name: 'Just & Connect', legalName: 'Just Connect Pvt Ltd', phone: '9240000000', website: 'https://just.test', slug: database, features: { catalog: true }, quotationSettings: { approval: 'none' } });
  other = await Business.create({ name: 'Other', slug: `${database}-other` });
  const person = (firstName, role, at, extra = {}) => User.create({ firstName, role, email: `${firstName.toLowerCase()}@team.test`, password, business: at._id, phone: '9000000001', ...extra });
  await person('Owner', 'business_admin', business);
  const manager = await person('Manager', 'operational_manager', business);
  agent = await person('Agent', 'agent', business, { reportsTo: manager._id });
  colleague = await person('Colleague', 'agent', business, { reportsTo: manager._id });
  await person('Stranger', 'business_admin', other);
  for (const name of ['owner', 'agent', 'colleague', 'stranger']) tokens[name] = (await ok('', '/auth/login', { email: `${name}@team.test`, password })).token;
  customer = await Customer.create({ business: business._id, contactName: 'Ravi Kumar', companyName: 'Customer Pvt Ltd', phone: '9876543210', email: 'ravi@customer.test', owner: agent._id, createdBy: agent._id });
  lead = await Lead.create({ business: business._id, number: 1, title: 'WhatsApp API', customer: customer._id, stage: 'identified', assignedTo: agent._id, createdBy: agent._id });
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

beforeEach(() => { brevo.next = null; brevo.events = []; brevo.calls.length = 0; });

test('Nothing can be sent before the Business Admin connects a key, and only they can', async () => {
  assert.deepEqual((await ok('agent', '/settings')).business.email, { connected: false });
  const refused = await send();
  assert.equal(refused.status, 409);
  assert.equal(refused.code, 'EMAIL_NOT_CONNECTED');
  assert.equal((await request('agent', '/email')).status, 403);
  assert.equal((await request('agent', '/email/connect', { apiKey: KEY, email: 'info@just.test' })).status, 403);
  assert.equal((await request('agent', '/email/test', { to: 'a@b.test' })).status, 403);
  assert.equal((await ok('owner', '/email')).email.connected, false);
});

test('Connecting checks the key with Brevo and says what is wrong in plain words', async () => {
  const connect = (patch) => request('owner', '/email/connect', { apiKey: KEY, name: 'JustConnect', email: 'info@just.test', ...patch });
  assert.match((await connect({ apiKey: `xsmtpsib-${'a'.repeat(60)}` })).message, /SMTP key/);
  assert.match((await connect({ apiKey: 'hello' })).message, /starts with xkeysib-/);
  assert.match((await connect({ email: 'not an address' })).message, /is not an email address/);
  assert.equal(brevo.calls.length, 0);
  const invalid = await connect({ apiKey: KEY.replace('a1', 'zz') });
  assert.equal(invalid.status, 409);
  assert.equal(invalid.code, 'EMAIL_KEY_INVALID');
  const says = async (status, body) => { brevo.next = () => ({ status, body }); const result = await connect(); assert.equal(result.status, status === 429 ? 429 : 409); return result; };
  assert.equal((await says(403, { code: 'permission_denied', message: 'Forbidden' })).code, 'EMAIL_KEY_SCOPES');
  const blocked = await says(401, { code: 'unauthorized', message: 'We have detected you are using an unrecognised IP address 203.0.113.9. If you performed this action…' });
  assert.equal(blocked.code, 'EMAIL_IP_BLOCKED');
  assert.match(blocked.message, /\(203\.0\.113\.9\)/);
  assert.equal((await says(403, { code: 'permission_denied', message: 'Unable to send email. Your SMTP account is not yet activated.' })).code, 'EMAIL_NOT_ACTIVE');
  assert.equal((await says(402, { code: 'not_enough_credits', message: 'Insufficient credits' })).code, 'EMAIL_LIMIT');
  assert.equal((await says(400, { code: 'invalid_parameter', message: 'Sending has been rejected because the sender you used x@y is not valid. Validate your sender' })).code, 'EMAIL_SENDER_INVALID');
  assert.equal((await says(429, {})).code, 'RATE_LIMITED');
  brevo.next = () => 'silence';
  assert.equal((await connect()).code, 'EMAIL_UNREACHABLE');
  assert.equal((await ok('owner', '/email')).email.connected, false);

  brevo.next = null;
  const { email } = await connect().then((result) => { assert.equal(result.status, 200, result.message); return result; });
  assert.equal(email.connected, true);
  assert.equal(email.readable, true);
  assert.equal(email.live, false); // this computer has no public address for reports
  assert.deepEqual(email.senders, [{ email: 'info@just.test', name: 'JustConnect' }]);
  assert.equal(email.keyHint, `•••• ${KEY.slice(-4)}`);
  assert(!brevo.calls.some((call) => call.name === 'webhooks'));
  // The key is stored encrypted, and no answer ever carries it or the secret of the report address.
  const stored = await Business.findById(business._id).lean();
  assert(!JSON.stringify(stored).includes(KEY));
  for (const [actor, path] of [['owner', '/email'], ['owner', '/settings'], ['agent', '/settings']]) {
    const text = JSON.stringify(await ok(actor, path));
    assert(!text.includes(KEY) && !text.includes(stored.email.apiKey) && !text.includes('tokenHash') && !text.includes('apiKey'), path);
  }
  const everyone = (await ok('agent', '/settings')).business.email;
  assert.equal(everyone.connected, true);
  assert.equal(everyone.defaultSender, 'info@just.test');
  assert.equal(everyone.footer, 'Just Connect Pvt Ltd · 9240000000 · https://just.test');
  assert.equal(everyone.templates.length, 5);
});

test('Senders, replies, footer and templates are the business’s own', async () => {
  const { senders } = await ok('owner', '/email/senders');
  assert.deepEqual(senders, [{ email: 'info@just.test', name: 'JustConnect' }]);
  const two = [{ email: 'info@just.test', name: 'JustConnect' }, { email: 'Sales@Just.test', name: 'JustConnect Sales' }];
  let { email } = await ok('owner', '/email', { senders: two, defaultSender: 'sales@just.test' }, 'PATCH');
  assert.equal(email.senders[1].email, 'sales@just.test');
  assert.equal(email.defaultSender, 'sales@just.test');
  assert.equal(brevo.calls.filter((call) => call.name === 'send').length, 1); // only the new one is checked
  assert.match((await request('owner', '/email', { senders: [] }, 'PATCH')).message, /at least one/);
  assert.match((await request('owner', '/email', { senders: [two[0], two[0]] }, 'PATCH')).message, /already in the list/);
  assert.equal((await request('owner', '/email', { replyTo: 'nobody' }, 'PATCH')).status, 400);
  assert.equal((await request('agent', '/email', { replyTo: 'from' }, 'PATCH')).status, 403);
  ({ email } = await ok('owner', '/email', { defaultSender: 'info@just.test', replyTo: 'from', footer: '' }, 'PATCH'));
  assert.equal(email.defaultSender, 'info@just.test');
  assert.equal(email.senders.length, 2);
  assert.equal(email.footer, '');
  assert.equal((await ok('agent', '/settings')).business.email.footer, '');
  ({ email } = await ok('owner', '/email', { replyTo: 'person', footer: null }, 'PATCH'));
  assert.equal(email.footer, null);

  assert.match((await request('owner', '/email/templates', { templates: [{ name: 'A' }] }, 'PUT')).message, /subject and the message/);
  ({ email } = await ok('owner', '/email/templates', { templates: [{ id: 'one', name: 'One', subject: 'S', body: 'B' }, { id: 'one', name: 'Two', subject: 'S', body: 'B', quotation: true }] }, 'PUT'));
  assert.equal(email.templates.length, 2);
  assert.equal(email.templates[0].id, 'one');
  assert.notEqual(email.templates[1].id, 'one');
  ({ email } = await ok('owner', '/email/templates', { templates: [] }, 'PUT'));
  assert.equal(email.templates.length, 0);
  ({ email } = await ok('owner', '/email/templates', { templates: null }, 'PUT'));
  assert.equal(email.templates.length, 5);
});

test('An email from a lead goes once, from the chosen address, and is kept in the lead’s history', async () => {
  const requestId = 'window-0000000001';
  const first = await send({ requestId, from: 'sales@just.test', to: 'Ravi <RAVI@customer.test>, boss@customer.test', cc: 'ravi@customer.test; copy@customer.test', subject: 'Plans &\n <b>prices</b>' });
  assert.equal(first.status, 201, first.message);
  assert.equal(sends().length, 1);
  const mail = sends()[0].body;
  assert.deepEqual(mail.sender, { email: 'sales@just.test', name: 'JustConnect Sales' });
  assert.deepEqual(mail.to, [{ email: 'ravi@customer.test', name: 'Ravi Kumar' }, { email: 'boss@customer.test' }]);
  assert.deepEqual(mail.cc, [{ email: 'copy@customer.test' }]);
  assert.deepEqual(mail.replyTo, { email: 'agent@team.test', name: 'Agent' });
  assert.equal(mail.subject, 'Plans & <b>prices</b>');
  assert(mail.htmlContent.includes('<title>Plans &amp; &lt;b&gt;prices&lt;/b&gt;</title>'));
  assert(mail.htmlContent.includes('<a href="https://just.test/plans" style="color:#1d4ed8">https://just.test/plans</a>.'));
  assert(mail.htmlContent.includes('Just Connect Pvt Ltd · 9240000000'));
  assert(mail.textContent.endsWith('--\nJust Connect Pvt Ltd · 9240000000 · https://just.test'));
  assert.equal(mail.headers['X-Mailin-custom'], `leadflow:${first.email._id}`);
  assert.equal(mail.attachment, undefined);
  assert.equal(first.email.status, 'sent');
  assert.equal(first.email.sentBy, 'Agent');
  // Pressing Send again in the same window returns the same email and sends nothing.
  const again = await send({ requestId });
  assert.equal(again.status, 201);
  assert.equal(again.email._id, first.email._id);
  assert.equal(sends().length, 1);
  const lines = await activity();
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, '“Plans & <b>prices</b>” sent to ravi@customer.test and boss@customer.test, copy to copy@customer.test');
  assert.equal(String(lines[0].actor), String(agent._id));
  assert(lines[0].createdAt instanceof Date);
  assert.equal(first.lead.activities.at(-1).metadata.emailId, first.email._id);
});

test('Two presses at the same moment still send one email', async () => {
  const requestId = 'window-0000000002';
  const results = await Promise.all([send({ requestId }), send({ requestId }), send({ requestId })]);
  assert.equal(sends().length, 1);
  assert(results.some((result) => result.status === 201));
  assert(results.every((result) => result.status === 201 || result.code === 'EMAIL_SENDING'));
  assert.equal(await EmailMessage.countDocuments({ requestId }), 1);
  assert.equal((await activity((item) => item.text.startsWith('“Hello”'))).length, 1);
});

test('Wrong input is refused before Brevo is asked', async () => {
  const wrong = async (patch, words) => { const result = await send(patch); assert.equal(result.status, 400, JSON.stringify(patch)); assert.match(result.message, words); };
  await wrong({ to: '' }, /address to send to/);
  await wrong({ to: 'ravi@' }, /“ravi@” in To is not an email address/);
  await wrong({ cc: 'x@y' }, /in Cc/);
  await wrong({ to: Array.from({ length: 11 }, (_, n) => `p${n}@customer.test`) }, /10 people/);
  await wrong({ subject: '  ' }, /subject/);
  await wrong({ text: '' }, /message/);
  await wrong({ from: 'someone@else.test' }, /From addresses/);
  await wrong({ files: [{ name: 'run.exe', data: 'AAAA' }] }, /cannot be sent/);
  await wrong({ files: [{ name: 'a.pdf', data: 'not base64!' }] }, /could not be read/);
  await wrong({ files: [{ name: 'a.pdf', data: '' }] }, /empty/);
  await wrong({ files: Array.from({ length: 6 }, () => ({ name: 'a.pdf', data: 'AAAA' })) }, /up to 5 files/);
  await wrong({ files: [{ name: 'big.pdf', data: Buffer.alloc(4 * 1024 * 1024 + 3).toString('base64') }] }, /larger than 4 MB/);
  await wrong({ files: ['a', 'b', 'c'].map((name) => ({ name: `${name}.pdf`, data: Buffer.alloc(3.6 * 1024 * 1024).toString('base64') })) }, /together/);
  await wrong({ quotation: true }, /Finalise the quotation before you send it/);
  await Business.updateOne({ _id: business._id }, { $set: { 'quotationSettings.approval': 'agents' } });
  await wrong({ quotation: true }, /Only an approved quotation can be sent/);
  await Business.updateOne({ _id: business._id }, { $set: { 'quotationSettings.approval': 'none' } });
  assert.equal(sends().length, 0);
  const huge = await send({ files: [{ name: 'a.pdf', data: 'A'.repeat(16 * 1024 * 1024) }] });
  assert.equal(huge.status, 413);
  assert.match(huge.message, /too large/);
  // Without signing in, a large request is turned away before it is read.
  assert.equal((await request('', `/email/lead/${lead._id}/send`, { to: 'a@b.test' })).status, 401);
});

test('Files and the approved quotation go along', async () => {
  await Lead.updateOne({ _id: lead._id }, { $set: { items: [{ kind: 'custom', name: 'WhatsApp plan', price: 1000, qty: 1 }], 'quote.total': 1180 } });
  await ok('agent', `/quotations/lead/${lead._id}`, {}, 'POST', 201);
  assert.equal((await send({ quotation: true })).code, 'QUOTATION_NOT_APPROVED');
  await ok('agent', `/quotations/lead/${lead._id}/submit`, {});
  const result = await send({ quotation: true, subject: 'Quotation', files: [{ name: 'Price: list?.PDF', data: Buffer.from('hello').toString('base64') }] });
  assert.equal(result.status, 201, result.message);
  const { attachment } = sends()[0].body;
  assert.equal(attachment.length, 2);
  assert.equal(attachment[0].name, 'QT-0001 - Customer Pvt Ltd.pdf');
  assert.equal(Buffer.from(attachment[0].content, 'base64').subarray(0, 5).toString(), '%PDF-');
  assert.deepEqual(attachment[1], { name: 'Price list.pdf', content: Buffer.from('hello').toString('base64') });
  assert.equal((await activity()).at(-1).text, '“Quotation” sent to ravi@customer.test, with quotation QT-0001 and 1 file');
  assert.equal(result.email.attachments[0].quotation, 'QT-0001');
  assert(result.email.attachments[0].size > 1000);
});

test('People send only on leads and customers they work on', async () => {
  assert.equal((await send({}, 'colleague')).status, 404);
  assert.equal((await send({}, 'stranger')).status, 404);
  await Business.updateOne({ _id: business._id }, { $set: { 'rules.agentsSeeAllLeads': true } });
  assert.equal((await send({}, 'colleague')).status, 403);
  await Business.updateOne({ _id: business._id }, { $set: { 'rules.agentsSeeAllLeads': false } });
  const { email } = await send({ subject: 'Private' });
  assert.equal((await request('colleague', `/email/messages/${email._id}`)).status, 404);
  assert.equal((await request('stranger', `/email/messages/${email._id}`)).status, 404);
  assert.equal((await ok('owner', `/email/messages/${email._id}`)).email.text, 'Dear Ravi,\n\nSee https://just.test/plans.\n\nRegards');
  await Business.updateOne({ _id: business._id }, { $set: { 'features.email': false } });
  assert.equal((await send()).code, 'FEATURE_OFF');
  await Business.updateOne({ _id: business._id }, { $set: { 'features.email': true } });
});

test('A refusal from Brevo is shown and leaves nothing behind; a retry in the same window works', async () => {
  const requestId = 'window-0000000003';
  const before = await activity();
  brevo.next = (call) => (call.name === 'send' ? { status: 402, body: { code: 'not_enough_credits', message: 'Insufficient credits' } } : null);
  const refused = await send({ requestId, subject: 'Refused' });
  assert.equal(refused.status, 409);
  assert.equal(refused.code, 'EMAIL_LIMIT');
  assert.equal(await EmailMessage.countDocuments({ requestId }), 0);
  assert.equal((await activity()).length, before.length);
  brevo.next = null;
  assert.equal((await send({ requestId, subject: 'Refused' })).status, 201);
});

test('No answer from Brevo is kept as not confirmed, never sent twice, and settled once Brevo knows it', async () => {
  const requestId = 'window-0000000004';
  brevo.next = (call) => (call.name === 'send' ? 'silence' : null);
  const unsure = await send({ requestId, subject: 'Lost answer' });
  assert.equal(unsure.status, 201);
  assert.equal(unsure.email.status, 'unsure');
  assert.match((await activity()).at(-1).text, /“Lost answer” may have gone to/);
  const tries = sends().length;
  brevo.next = null;
  assert.equal((await send({ requestId, subject: 'Lost answer' })).email.status, 'unsure');
  assert.equal(sends().length, tries);
  const now = new Date().toISOString();
  brevo.events = [
    { email: 'ravi@customer.test', event: 'delivered', date: now, messageId: '<late@brevo.test>', subject: 'Lost answer' },
    { email: 'ravi@customer.test', event: 'requests', date: now, messageId: '<late@brevo.test>', subject: 'Lost answer' },
    { email: 'ravi@customer.test', event: 'hardBounces', date: now, messageId: '<else@brevo.test>', subject: 'Something else' },
    { email: 'ravi@customer.test', event: 'opened', date: new Date(Date.now() - DAY).toISOString(), messageId: '<old@brevo.test>', subject: 'Lost answer' },
  ];
  const checked = await ok('agent', `/email/messages/${unsure.email._id}?check=1`);
  assert.equal(checked.checkProblem, '');
  assert.equal(checked.email.status, 'delivered');
  assert.equal((await EmailMessage.findById(unsure.email._id)).messageId, '<late@brevo.test>');
  assert.equal((await activity((item) => item.metadata?.emailId === unsure.email._id))[0].metadata.status, 'delivered');
});

test('A test email goes to the address typed, and only the Business Admin can open it', async () => {
  const { email } = await ok('owner', '/email/test', { to: 'me@gmail.test', from: 'sales@just.test' }, 'POST', 201);
  assert.equal(sends()[0].body.to[0].email, 'me@gmail.test');
  assert.equal(sends()[0].body.sender.email, 'sales@just.test');
  assert.equal(email.lead, null);
  assert.equal((await request('agent', `/email/messages/${email._id}`)).status, 404);
  assert.match((await request('owner', '/email/test', { to: 'a@b.test, c@d.test' })).message, /one email address/);
});

test('A customer without an email can be written to, and the address is saved when asked', async () => {
  const plain = await Customer.create({ business: business._id, contactName: 'No Mail', phone: '9876500000', owner: agent._id, createdBy: agent._id });
  await ok('agent', `/email/customer/${plain._id}/send`, { to: 'new@customer.test', subject: 'Hi', text: 'Hello' }, 'POST', 201);
  assert.equal((await Customer.findById(plain._id)).email, '');
  await ok('agent', `/email/customer/${plain._id}/send`, { to: 'new@customer.test', subject: 'Hi', text: 'Hello', saveAddress: true }, 'POST', 201);
  assert.equal((await Customer.findById(plain._id)).email, 'new@customer.test');
  assert.equal((await request('agent', `/email/customer/${plain._id}/send`, { to: 'new@customer.test', subject: 'Hi', text: 'Hello', quotation: true })).status, 400);
  assert.equal((await ok('agent', `/email/customer/${plain._id}`)).emails.length, 2);
  assert.equal((await request('colleague', `/email/customer/${plain._id}`)).status, 404);
  await ok('owner', `/customers/${plain._id}`, undefined, 'DELETE', 204);
  assert.equal(await EmailMessage.countDocuments({ customer: plain._id }), 0);
});

test('Brevo’s reports move an email forward only, and a failed address is written in the lead’s history', async () => {
  // A server with a public address asks Brevo for reports; the address holds a secret.
  process.env.PUBLIC_API_URL = 'https://leadflow.example.com/';
  const { email: settings } = await ok('owner', '/email/check', {}, 'POST');
  delete process.env.PUBLIC_API_URL;
  assert.equal(settings.live, true);
  assert.equal(brevo.webhooks.length, 1);
  const hook = brevo.webhooks[0];
  assert.equal(hook.type, 'transactional');
  assert(hook.url.startsWith(`https://leadflow.example.com/api/v1/shared/email-events/${business._id}/`));
  const path = hook.url.slice('https://leadflow.example.com/api/v1'.length);
  const saved = await Business.findById(business._id).lean();
  assert(!JSON.stringify(saved).includes(path.split('/').at(-1)));

  const { email } = await send({ subject: 'Tracked', to: 'ravi@customer.test', cc: 'gone@customer.test' });
  const updated = (await Lead.findById(lead._id)).updatedAt.getTime();
  const report = (event, address, extra = {}) => ({ event, email: address, 'message-id': `<mail-${brevo.count}@smtp-relay.brevo.test>`, ts_event: 1766700000, ...extra });
  const post = (body, to = path) => request('', to, body);
  const now = async () => (await ok('agent', `/email/messages/${email._id}`)).email;
  assert.equal((await post(report('delivered', 'ravi@customer.test'), `${path.slice(0, -3)}abc`)).status, 404);
  assert.equal((await now()).status, 'sent');
  await post(report('opened', 'ravi@customer.test'));
  assert.equal((await now()).status, 'opened');
  await post(report('delivered', 'RAVI@customer.test')); // late: it does not go back
  await post(report('proxy_open', 'ravi@customer.test'));
  assert.equal((await now()).status, 'opened');
  await post([report('soft_bounce', 'gone@customer.test', { reason: 'mailbox full' }), report('hard_bounce', 'gone@customer.test', { reason: 'no such user' }), report('hard_bounce', 'gone@customer.test', { reason: 'no such user' })]);
  const last = await now();
  assert.equal(last.status, 'hard_bounce');
  assert.deepEqual(last.recipients.map((item) => item.status), ['opened', 'hard_bounce']);
  assert.equal(last.recipients[1].reason, 'no such user');
  assert.equal(new Date(last.recipients[0].statusAt).getTime(), 1766700000000);
  const lines = await activity((item) => item.metadata?.about === email._id);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, '“Tracked” did not reach gone@customer.test: mailbox full');
  assert.equal((await activity((item) => item.metadata?.emailId === email._id))[0].metadata.status, 'hard_bounce');
  assert.equal((await Lead.findById(lead._id)).updatedAt.getTime(), updated);
  // Unknown emails, other events and odd bodies are accepted and ignored, so Brevo does not keep retrying.
  assert.equal((await post(report('delivered', 'x@y.test', { 'message-id': '<not-ours@x>' }))).status, 200);
  assert.equal((await post([null, 'x', {}, { event: 'unknown' }])).status, 200);
  assert.equal((await post(report('delivered', 'x@y.test'), path.replace(String(business._id), String(other._id)))).status, 404);
  // Checking again keeps the same address and makes no second one.
  process.env.PUBLIC_API_URL = 'https://leadflow.example.com';
  brevo.calls.length = 0;
  await ok('owner', '/email/check', {}, 'POST');
  assert(!brevo.calls.some((call) => call.name.startsWith('webhooks') && call.method !== 'GET'));
  assert.equal((await post(report('click', 'ravi@customer.test'))).status, 200);
  // Changed in Brevo: put right, on the same webhook.
  brevo.webhooks[0].url += 'x';
  await ok('owner', '/email/check', {}, 'POST');
  delete process.env.PUBLIC_API_URL;
  assert.equal(brevo.webhooks.length, 1);
  assert.equal((await post(report('delivered', 'ravi@customer.test'))).status, 404);
  assert.equal((await post(report('delivered', 'ravi@customer.test'), brevo.webhooks[0].url.slice('https://leadflow.example.com/api/v1'.length))).status, 200);
});

test('Asking Brevo about emails is limited to a few times a minute', async () => {
  const { email } = await send({ subject: 'Asked often' });
  let limited = 0;
  for (let n = 0; n < 6; n += 1) if ((await ok('agent', `/email/messages/${email._id}?check=1`)).checkProblem) limited += 1;
  assert(limited >= 2);
  assert(brevo.calls.filter((call) => call.name === 'events').length <= 4);
});

test('A lead edited in another window still saves after an email went', async () => {
  const open = await Lead.findById(lead._id);
  assert.equal((await send({ subject: 'Meanwhile' })).status, 201);
  open.activities.push({ type: 'note', text: 'Written meanwhile' });
  await open.save();
  const saved = await Lead.findById(lead._id);
  assert(saved.activities.some((item) => item.text === 'Written meanwhile'));
  assert(saved.activities.some((item) => item.text.startsWith('“Meanwhile”')));
});

// A PNG as far as the server looks at it: the start of the file says how large it is. mark: tells two apart.
function png(width, height, mark = 0) {
  const data = Buffer.alloc(40, mark);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).copy(data);
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
}
async function upload(actor, data, type = 'image/png') {
  const response = await fetch(`${base}/email/logo`, { method: 'PUT', headers: { 'Content-Type': type, Authorization: `Bearer ${tokens[actor]}` }, body: data });
  return { status: response.status, ...(await response.json()) };
}

const lastHtml = () => sends().at(-1).body.htmlContent;
const testEmail = async () => (await ok('owner', '/email/test', { to: 'me@gmail.test', from: 'info@just.test' }, 'POST', 201)).email;

test('A logo on the business’s website goes on top of every email, from any server', async () => {
  const use = (body, actor = 'owner') => request(actor, '/email/logo', body, 'PUT');
  const picture = { link: 'https://www.just.test/logo-light.png', width: 1323, height: 216 };
  assert.equal((await ok('owner', '/email')).email.logo, null);
  assert.equal((await testEmail()).logo, null);
  assert(!lastHtml().includes('<img'));
  assert.equal((await use(picture, 'agent')).status, 403);
  for (const link of ['', 'logo.png', 'http://www.just.test/logo.png', 'https://localhost/logo.png', 'https://10.0.0.5/logo.png', 'https://me:pass@just.test/logo.png', 'data:image/png;base64,AAAA', `https://just.test/${'a'.repeat(500)}.png`]) {
    const refused = await use({ ...picture, link });
    assert.equal(refused.status, 400, link);
    assert.match(refused.message, /whole web address/);
  }
  assert.match((await use({ ...picture, link: 'https://just.test/Logo.SVG?v=2' })).message, /do not show SVG/);
  for (const size of [{ width: 0 }, { height: 12.5 }, { width: '1323' }, { height: undefined }]) assert.match((await use({ ...picture, ...size })).message, /No picture opened/);

  const { email } = await ok('owner', '/email/logo', { ...picture, link: 'https://www.just.test/logo light.png?a=1&b="2"' }, 'PUT');
  assert.equal(email.logo.link, 'https://www.just.test/logo%20light.png?a=1&b=%222%22');
  assert.equal(email.logoReachable, true);
  const sent = await send({ subject: 'With the website’s logo' });
  assert.equal(sent.status, 201, sent.message);
  assert(lastHtml().includes('<img src="https://www.just.test/logo%20light.png?a=1&amp;b=%222%22" width="208" height="34" alt="JustConnect" '));
  assert(lastHtml().indexOf('<img') < lastHtml().indexOf('Dear Ravi'));
  assert(!sends().at(-1).body.textContent.includes('logo'));
  assert.deepEqual(sent.email.logo, email.logo);
  assert.equal((await fetch(`${base}/shared/email-logo/${email.logo.id}.png`)).status, 404); // it is not kept here
  assert.equal((await Business.findById(other._id)).emailOptions.logo, null);
  await ok('owner', '/email/logo', undefined, 'DELETE');
  assert.equal((await testEmail()).logo, null);
  assert.deepEqual((await ok('agent', `/email/messages/${sent.email._id}`)).email.logo, email.logo);
  await EmailLogo.deleteMany({});
});

test('An uploaded logo goes on emails once there is a live server to load it from', async () => {
  assert.equal((await upload('agent', png(624, 120))).status, 403);
  for (const [data, type] of [[Buffer.from('<svg/>'), 'image/png'], [png(0, 120), 'image/png'], [png(20000, 120), 'image/png'], [Buffer.alloc(0), 'image/png'], [png(624, 120), 'image/jpeg']]) {
    const refused = await upload('owner', data, type);
    assert.equal(refused.status, 400);
    assert.match(refused.message, /Choose another file/);
  }
  assert.equal((await upload('owner', Buffer.concat([png(624, 120), Buffer.alloc(1024 * 1024)]))).status, 413);
  assert.equal(await EmailLogo.countDocuments(), 0);

  // Saved, but no mail app could load it from this computer: the email goes without it.
  const first = await upload('owner', png(624, 120, 1));
  assert.equal(first.status, 200, first.message);
  assert.equal(first.email.logo.link, '');
  assert.equal(first.email.logoReachable, false);
  assert.equal((await testEmail()).logo, null);
  assert(!lastHtml().includes('<img'));

  // A logo no email carried yet is not kept when another takes its place.
  const second = await upload('owner', png(300, 300, 2));
  assert.deepEqual((await EmailLogo.find().lean()).map((logo) => [String(logo._id), logo.width, logo.height, logo.used]), [[second.email.logo.id, 56, 56, false]]);
  const { logo } = (await upload('owner', png(624, 120, 3))).email;

  // The live server leaves its address in the database, so emails sent from this computer carry the logo too.
  await rememberAddress();
  assert.equal((await ok('owner', '/email')).email.logoReachable, false);
  process.env.PUBLIC_API_URL = 'https://leadflow.example.com/';
  await rememberAddress();
  delete process.env.PUBLIC_API_URL;
  assert.equal((await ok('owner', '/email')).email.logoReachable, true);
  assert.deepEqual((await testEmail()).logo, logo);
  const picture = `/shared/email-logo/${logo.id}.png`;
  assert(lastHtml().includes(`<img src="https://leadflow.example.com/api/v1${picture}" width="208" height="40" alt="JustConnect" `));

  // Anyone may load the picture, on any site; nothing else opens this way.
  const open = await fetch(`${base}${picture}`);
  assert.equal(open.status, 200);
  assert.equal(open.headers.get('content-type'), 'image/png');
  assert.equal(open.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.match(open.headers.get('cache-control'), /public, max-age=31536000/);
  assert(Buffer.from(await open.arrayBuffer()).equals(png(624, 120, 3)));
  for (const wrong of [picture.replace('.png', ''), picture.replace(logo.id, second.email.logo.id), '/shared/email-logo/x.png']) assert.equal((await fetch(`${base}${wrong}`)).status, 404);

  // Removed: new emails go without it, and the ones already sent still show it.
  assert.equal((await request('agent', '/email/logo', undefined, 'DELETE')).status, 403);
  assert.equal((await ok('owner', '/email/logo', undefined, 'DELETE')).email.logo, null);
  assert.equal((await testEmail()).logo, null);
  assert.equal((await fetch(`${base}${picture}`)).status, 200);
});

test('A lead deleted for good takes its emails along', async () => {
  const root = await User.create({ firstName: 'Root', role: 'super_admin', email: 'root@team.test', password });
  tokens.root = (await ok('', '/auth/login', { email: root.email, password })).token;
  assert((await EmailMessage.countDocuments({ lead: lead._id })) > 0);
  await Lead.updateOne({ _id: lead._id }, { $set: { deletedAt: new Date() } });
  await ok('root', '/deleted-leads/purge', { ids: [String(lead._id)] });
  assert.equal(await EmailMessage.countDocuments({ lead: lead._id }), 0);
});

test('Disconnecting removes the key and keeps the templates and choices', async () => {
  await ok('owner', '/email', { footer: 'Own line' }, 'PATCH');
  const { email } = await ok('owner', '/email', undefined, 'DELETE');
  assert.equal(email.connected, false);
  assert.equal(email.footer, 'Own line');
  assert.equal((await Business.findById(business._id).lean()).email, null);
  assert.deepEqual((await ok('owner', '/settings')).business.email, { connected: false });
  assert.equal(colleague.role, 'agent');
});
