import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { mobileNumber } from '../src/lib/phone.js';
import Business from '../src/models/Business.js';
import Customer from '../src/models/Customer.js';
import Lead from '../src/models/Lead.js';
import MemberPhoto from '../src/models/MemberPhoto.js';
import User from '../src/models/User.js';

// What everyone in a team has: a mobile number and an email ID (both mandatory), and a photo, added in LeadFlow
// or sent by HRMS. Then the team as contacts for Send WhatsApp. Never uses server/.env's database and sends
// nothing: a stand-in takes the messages. Run an isolated local mongod on port 27029.
const database = `leadflow_profile_test_${Date.now()}`;
const password = 'Profile-QA-2026!';
const tokens = {};
const people = {};
let server, whatsapp, base, business, other, lead, hrmsKey;
const sent = []; // what the stand-in for the WhatsApp app was asked to send
const contacts = [];

async function call(path, { as, method = 'GET', body, file, type = 'image/jpeg', token = tokens[as] } = {}) {
  const response = await fetch(`${base}${path}`, {
    method, headers: { 'Content-Type': file ? type : 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: file || (body === undefined ? undefined : JSON.stringify(body)),
  });
  return { status: response.status, ...(await response.json().catch(() => ({}))) };
}
async function ok(path, options, status = 200) {
  const result = await call(path, options);
  assert.equal(result.status, status, `${path}: ${result.message || JSON.stringify(result)}`);
  return result;
}
const member = (firstName, role, extra = {}) => User.create({ firstName, role, email: `${firstName.toLowerCase()}@profile.test`, password, business: business._id, ...extra });
const now = (person) => User.findById(person._id).lean();
const picture = (words, start = [0xff, 0xd8, 0xff, 0xe0]) => Buffer.concat([Buffer.from(start), Buffer.from(words)]);
const shown = async (link) => { const response = await fetch(`${base}/shared/photo/${link}`); return response.ok ? Buffer.from(await response.arrayBuffer()).toString('latin1').slice(4) : response.status; };

function standIn() {
  const answer = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  whatsapp = http.createServer((req, res) => {
    let text = '';
    req.on('data', (part) => { text += part; });
    req.on('end', () => {
      const body = text ? JSON.parse(text) : {};
      if (req.url === '/me') return answer(res, 200, { business: { name: 'WhatsApp QA' }, allowed: { 'contacts:write': true, 'templates:read': true, 'messages:send': true } });
      if (req.url === '/numbers') return answer(res, 200, { numbers: [{ id: 'n1', phone: '+919240000001', name: 'Sales', default: true }] });
      if (req.url.startsWith('/contacts/')) return answer(res, 404, { code: 'CONTACT_NOT_FOUND', message: 'No such contact.' });
      if (req.url === '/contacts') { contacts.push(body); return answer(res, 201, {}); }
      sent.push({ path: req.url, ...body });
      return answer(res, 201, { message: { id: `m${sent.length}`, status: 'queued' } });
    });
  }).listen(0, '127.0.0.1');
  return new Promise((resolve) => { whatsapp.once('listening', resolve); });
}

before(async () => {
  await standIn();
  Object.assign(process.env, { NODE_ENV: 'test', JWT_SECRET: 'local-profile-test-only-signing-key', CLIENT_URL: 'http://localhost:5189', WHATSAPP_API_URL: `http://127.0.0.1:${whatsapp.address().port}` });
  await mongoose.connect(`mongodb://127.0.0.1:27029/${database}`, { serverSelectionTimeoutMS: 5000 });
  const { default: app } = await import('../src/app.js');
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  business = await Business.create({ name: 'Profile QA', slug: database, features: { catalog: true, whatsapp: true } });
  other = await Business.create({ name: 'Other business', slug: `${database}-other` });
  people.owner = await member('Owner', 'business_admin', { phone: '9876500001' });
  people.manager = await member('Manager', 'operational_manager', { phone: '9876500002' });
  people.managerB = await member('ManagerB', 'operational_manager', { phone: '9876500003' });
  people.agent = await member('Agent', 'agent', { phone: '9876500004', reportsTo: people.manager._id });
  people.agentB = await member('AgentB', 'agent', { reportsTo: people.managerB._id }); // from before the number was mandatory
  people.gone = await member('Gone', 'agent', { phone: '9876500006', isActive: false });
  people.stranger = await User.create({ firstName: 'Stranger', role: 'business_admin', email: 'stranger@profile.test', password, phone: '9876500007', business: other._id });
  people.boss = await User.create({ firstName: 'Boss', role: 'super_admin', email: 'boss@profile.test', password });
  for (const name of ['owner', 'manager', 'managerB', 'agent', 'agentB', 'stranger', 'boss']) tokens[name] = (await ok('/auth/login', { method: 'POST', body: { email: people[name].email, password } })).token;

  const customer = await Customer.create({ business: business._id, companyName: 'Sunrise Foods', contactName: 'Ravi Kumar', phone: '9000000001', owner: people.agent._id, createdBy: people.agent._id });
  lead = await Lead.create({ business: business._id, number: 1, title: 'WhatsApp plan', customer: customer._id, stage: business.pipelineStages[0].key, assignedTo: people.agent._id, createdBy: people.agent._id });
  await ok('/whatsapp/connect', { as: 'owner', method: 'POST', body: { apiKey: `wk_${'a'.repeat(48)}` } });
  hrmsKey = (await ok('/hrms/key', { as: 'owner', method: 'POST' }, 201)).secret;
});

after(async () => {
  if (server) await new Promise((resolve) => { server.close(resolve); });
  if (whatsapp) await new Promise((resolve) => { whatsapp.close(resolve); });
  if (mongoose.connection.readyState) {
    assert.equal(mongoose.connection.name, database);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test('A mobile number, the ways people type it', () => {
  for (const typed of ['9876543210', '98765 43210', '098765-43210', '+91 98765 43210', '919876543210', '(+91) 98765.43210'.replace(/[()]/g, '')]) assert.equal(mobileNumber(typed), '9876543210', typed);
  assert.equal(mobileNumber('+1 (415) 555-0100'), '+14155550100');
  assert.equal(mobileNumber('+65 9123 4567'), '+6591234567');
  for (const typed of ['', '   ', '12345', '1234567890', '987654321', '98765432100', '+91 12345', '+9198765432100', '9876543210 / 9123456789', 'ask Ravi', '98765x43210', '+12', null, undefined]) assert.equal(mobileNumber(typed), '', String(typed));
});

test('Nobody is added to a team without a mobile number and an email ID', async () => {
  const add = (patch, as = 'owner') => call('/users', { as, method: 'POST', body: { firstName: 'New', role: 'agent', reportsTo: people.manager._id, email: 'new@profile.test', phone: '98765 11111', password, ...patch } });
  for (const [patch, words] of [[{ phone: undefined }, /mobile number/], [{ phone: '  ' }, /mobile number/], [{ phone: '12345' }, /not a mobile number/], [{ email: '' }, /email ID/], [{ email: 'new' }, /valid email/], [{ firstName: ' ' }, /first name/], [{ email: 'agent@profile.test' }, /already uses/]]) {
    const result = await add(patch);
    assert.equal(result.status, 400, JSON.stringify(patch));
    assert.match(result.message, words);
  }
  assert.equal(await User.countDocuments({ email: 'new@profile.test' }), 0);
  const added = await add({ phone: '+91 98765-11111' }, 'manager');
  assert.deepEqual([added.status, added.user.phone, added.user.email], [201, '9876511111', 'new@profile.test']);
  await User.deleteOne({ _id: added.user._id });

  const create = (admin) => call('/businesses', { as: 'boss', method: 'POST', body: { name: 'Third business', admin: { firstName: 'First', email: 'first@third.test', password, ...admin } } });
  assert.match((await create({})).message, /Business Admin's mobile number/);
  assert.equal((await create({ phone: '040-2345' })).status, 400);
  assert.equal(await Business.countDocuments({ name: 'Third business' }), 0);
  assert.equal((await create({ phone: '9876522222' })).status, 201);
  assert.equal((await User.findOne({ email: 'first@third.test' })).phone, '9876522222');
});

test('A member keeps their number: it can be changed, not emptied', async () => {
  const edit = (person, body, as = 'owner') => call(`/users/${person._id}`, { as, method: 'PATCH', body });
  for (const phone of ['', ' ', '123']) assert.equal((await edit(people.agent, { phone })).status, 400, phone);
  assert.equal((await now(people.agent)).phone, '9876500004');
  assert.equal((await edit(people.agent, { phone: '+91 98765 33333' })).user.phone, '9876533333');
  await edit(people.agent, { phone: '9876500004' });
  // Someone from before can still be moved or switched off without one.
  assert.equal((await edit(people.agentB, { reportsTo: people.managerB._id })).status, 200);
  assert.equal((await edit(people.agentB, { isActive: false })).status, 200);
  assert.equal((await edit(people.agentB, { isActive: true })).status, 200);
});

test('My profile: the mobile number and the email ID, which takes the password', async () => {
  const save = (body, as = 'agentB') => call('/auth/me', { as, method: 'PATCH', body });
  assert.equal((await ok('/auth/me', { as: 'agentB' })).user.phone, '');
  assert.match((await save({ phone: '' })).message, /your mobile number/);
  assert.equal((await save({ phone: '55555' })).status, 400);
  assert.equal((await save({ phone: '98765 00005', email: 'agentb@profile.test' })).user.phone, '9876500005', 'the same email needs no password');

  for (const [body, words] of [[{ email: '' }, /email ID/], [{ email: 'nope' }, /valid email/], [{ email: 'owner@profile.test', currentPassword: password }, /already uses/], [{ email: 'b@profile.test' }, /current password/], [{ email: 'b@profile.test', currentPassword: 'wrong' }, /current password/]]) {
    const result = await save(body);
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.match(result.message, words);
  }
  assert.equal((await now(people.agentB)).email, 'agentb@profile.test');
  await Business.updateOne({ _id: business._id }, { $set: { 'emailOptions.newLeadCc': ['agentb@profile.test'] } });
  assert.equal((await save({ email: ' B@Profile.test ', currentPassword: password })).user.email, 'b@profile.test');
  assert.deepEqual([...(await Business.findById(business._id)).emailOptions.newLeadCc], ['b@profile.test'], 'their copy of new leads follows them');
  await ok('/auth/me', { as: 'agentB' });
  assert.equal((await call('/auth/login', { method: 'POST', body: { email: 'agentb@profile.test', password } })).status, 401);
  assert.equal((await call('/auth/login', { method: 'POST', body: { email: 'b@profile.test', password } })).status, 200);
  assert.equal((await save({ phone: '9876500099', email: 'boss@profile.test' }, 'boss')).user.phone, '9876500099', 'a Super Admin too');
});

test('A photo is added by the person, or by whoever manages them', async () => {
  const mine = await ok('/auth/me/photo', { as: 'agent', method: 'PUT', file: picture('by the agent') });
  assert.match(mine.user.photo, /^[a-f0-9]{32}$/);
  assert.equal(mine.user.photoIsOwn, true);
  assert.equal(await shown(mine.user.photo), 'by the agent');
  assert.equal((await ok('/users', { as: 'owner' })).users.find((user) => user.firstName === 'Agent').photo, mine.user.photo);

  for (const [as, text] of [['manager', 'by their manager'], ['owner', 'by the admin']]) {
    const { user } = await ok(`/users/${people.agent._id}/photo`, { as, method: 'PUT', file: picture(text) });
    assert.equal(await shown(user.photo), text);
    assert.equal(await shown(mine.user.photo), 404, 'the address before it stops');
  }
  for (const [as, status] of [['managerB', 403], ['agentB', 403], ['stranger', 404]]) {
    assert.equal((await call(`/users/${people.agent._id}/photo`, { as, method: 'PUT', file: picture('not allowed') })).status, status, as);
    assert.equal((await call(`/users/${people.agent._id}/photo`, { as, method: 'DELETE' })).status, status, as);
  }
  assert.equal((await call('/auth/me/photo', { method: 'PUT', file: picture('nobody') })).status, 401);
  assert.equal(await shown((await now(people.agent)).photo), 'by the admin');
  const boss = await ok('/auth/me/photo', { as: 'boss', method: 'PUT', file: picture('a Super Admin') });
  assert.equal(await shown(boss.user.photo), 'a Super Admin');

  const gone = await ok('/auth/me/photo', { as: 'agent', method: 'DELETE' });
  assert.deepEqual([gone.user.photo, gone.user.photoIsOwn, await MemberPhoto.countDocuments({ user: people.agent._id })], ['', false, 0]);
  await ok('/auth/me/photo', { as: 'agent', method: 'DELETE' });
});

test('Only a picture of up to 5 MB is taken as a photo', async () => {
  const put = (file, type) => call('/auth/me/photo', { as: 'agent', method: 'PUT', file, type });
  for (const [what, file, type] of [['a page', Buffer.from('<html><script>1</script></html>'), 'image/png'], ['a drawing with code', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml'], ['a PDF', Buffer.from('%PDF-1.7'), 'image/jpeg'], ['words', Buffer.from('{"photo":1}'), 'application/json']]) {
    assert.equal((await put(file, type)).status, 400, what);
  }
  assert.equal((await put(Buffer.concat([picture('big'), Buffer.alloc(5 * 1024 * 1024)]))).status, 413);
  assert.equal((await now(people.agent)).photo, '');
});

test('The photo added here is shown before the one from HRMS, which stays kept under it', async () => {
  const hrms = (path, options) => call(`/hrms${path}`, { token: hrmsKey, ...options });
  const fromHrms = (text, version) => hrms(`/members/${people.agent._id}/photo?version=${version}`, { method: 'PUT', file: picture(text) });
  const known = async () => (await hrms('/members')).members.find((item) => item.name === 'Agent').photo;
  const see = async () => { const { photo, photoIsOwn } = await now(people.agent); return [photo ? await shown(photo) : '', photoIsOwn]; };

  assert.equal((await fromHrms('HRMS one', 'h1')).status, 200);
  assert.deepEqual([await see(), await known()], [['HRMS one', false], 'h1']);
  await ok('/auth/me/photo', { as: 'agent', method: 'PUT', file: picture('their own') });
  assert.deepEqual([await see(), await known()], [['their own', true], 'h1'], 'HRMS has no reason to send its photo again');
  await fromHrms('HRMS two', 'h2');
  assert.deepEqual([await see(), await known()], [['their own', true], 'h2']);
  await ok('/auth/me/photo', { as: 'agent', method: 'DELETE' });
  assert.deepEqual([await see(), await known()], [['HRMS two', false], 'h2'], 'the newest one from HRMS is back');

  await ok(`/users/${people.agent._id}/photo`, { as: 'owner', method: 'PUT', file: picture('added in Team') });
  await hrms(`/members/${people.agent._id}/photo`, { method: 'DELETE' });
  assert.deepEqual([await see(), await known()], [['added in Team', true], '']);
  await fromHrms('HRMS three', 'h3');
  await fetch(`${base}/hrms/members/${people.manager._id}/photo?version=m1`, { method: 'PUT', headers: { Authorization: `Bearer ${hrmsKey}` }, body: picture('the manager') });
  assert.equal((await hrms('/photos', { method: 'DELETE' })).status, 200);
  assert.deepEqual([await see(), await known(), (await now(people.manager)).photo], [['added in Team', true], '', ''], 'disconnected: only the ones from HRMS go');
  assert.equal((await MemberPhoto.findOne({ user: people.agent._id })).data, undefined, 'and nothing of them is kept');
  await ok('/auth/me/photo', { as: 'agent', method: 'DELETE' });
  assert.deepEqual(await see(), ['', false]);

  const leaving = await member('Leaving', 'agent', { phone: '9876500008', reportsTo: people.manager._id });
  const { user } = await ok(`/users/${leaving._id}/photo`, { as: 'owner', method: 'PUT', file: picture('leaving') });
  await ok(`/users/${leaving._id}`, { as: 'owner', method: 'DELETE', body: {} });
  assert.deepEqual([await shown(user.photo), (await now(leaving)).photo, await MemberPhoto.countDocuments({ user: leaving._id })], [404, '', 0]);
});

test('Send WhatsApp: everyone active in the team is a contact, apart from the customer', async () => {
  const list = async (as) => (await ok('/whatsapp/team', { as })).team.map((person) => [person.name, person.roleName, person.phone, person.tie]);
  assert.deepEqual(await list('agent'), [
    ['Manager', 'Operational Manager', '9876500002', 'manager'], ['Owner', 'Business Admin', '9876500001', ''],
    ['ManagerB', 'Operational Manager', '9876500003', ''], ['AgentB', 'Agent', '9876500005', ''],
  ], 'their manager first, not themself, nobody who is switched off, deleted or of another business');
  assert.deepEqual((await list('manager')).map(([name, , , tie]) => `${name} ${tie}`.trim()), ['Agent report', 'Owner', 'ManagerB', 'AgentB']);
  const { user } = await ok('/auth/me/photo', { as: 'manager', method: 'PUT', file: picture('the manager') });
  assert.equal((await ok('/whatsapp/team', { as: 'agent' })).team[0].photo, user.photo);
});

test('A message to a team member goes to their own number and is noted on the lead', async () => {
  const send = (body, as = 'agent') => call(`/whatsapp/lead/${lead._id}/send`, { as, method: 'POST', body: { kind: 'text', text: 'Please call Sunrise Foods', ...body } });
  const toAgent = await send({ teamMember: people.agentB._id });
  assert.deepEqual([toAgent.status, toAgent.to, toAgent.teamMember], [201, '+919876500005', { name: 'AgentB', role: 'Agent' }]);
  assert.deepEqual([sent.at(-1).path, sent.at(-1).to, sent.at(-1).body], ['/messages/text', '+919876500005', 'Please call Sunrise Foods']);
  assert.deepEqual(contacts.at(-1).tags, ['LeadFlow', 'Team']);
  assert.match(toAgent.lead.activities.at(-1).text, /to AgentB \(Agent, \+919876500005\)/);
  const count = sent.length;
  const noNumber = await member('NoNumber', 'agent', { reportsTo: people.manager._id });
  for (const [who, words] of [[noNumber, /no mobile number/], [people.gone, /active in your team/], [people.stranger, /active in your team/], [{ _id: 'nobody' }, /active in your team/]]) {
    const result = await send({ teamMember: String(who._id) });
    assert.equal(result.status, 400);
    assert.match(result.message, words);
  }
  assert.equal(sent.length, count, 'nothing went out');
  assert.equal((await send({})).to, '+919000000001', 'to the customer as before');
  assert.equal((await send({ to: '+65 9123 4567' })).to, '+6591234567');
});
