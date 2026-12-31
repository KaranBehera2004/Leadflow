import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import Business from '../src/models/Business.js';
import Customer from '../src/models/Customer.js';
import Lead from '../src/models/Lead.js';
import MemberPhoto from '../src/models/MemberPhoto.js';
import User from '../src/models/User.js';

// What HRMS reads with its key (Settings → HRMS, src/routes/hrms.js), and the profile photos it sends. Never uses server/.env's database.
// Run an isolated local mongod on port 27029.
const database = `leadflow_hrms_test_${Date.now()}`;
const password = 'Hrms-QA-2026!';
const TZ = -330; // India, as a browser there gives it
let server, base, business, other, key, otherKey;
const tokens = {};
const people = {};
const leads = {};

async function call(path, { token, method = 'GET', body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json().catch(() => ({}))) };
}
async function read(path, token = key) {
  const result = await call(`/hrms${path}${path.includes('?') ? '&' : '?'}tz=${TZ}`, { token });
  assert.equal(result.status, 200, `${path}: ${result.message}`);
  return result;
}
const daysFromNow = (days) => new Date(Date.now() + days * 86400000);
const member = (firstName, role, extra = {}) => User.create({ firstName, role, email: `${firstName.toLowerCase()}@hrms.test`, password, business: business._id, ...extra });

before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'local-hrms-test-only-signing-key';
  process.env.CLIENT_URL = 'http://localhost:5189';
  await mongoose.connect(`mongodb://127.0.0.1:27029/${database}`, { serverSelectionTimeoutMS: 5000 });
  const { default: app } = await import('../src/app.js');
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;

  business = await Business.create({ name: 'Hrms QA', slug: database, features: { catalog: true } });
  other = await Business.create({ name: 'Other business', slug: `${database}-other`, features: { catalog: true } });
  people.owner = await member('Owner', 'business_admin');
  people.manager = await member('Manager', 'operational_manager');
  people.asha = await member('Asha', 'agent', { lastName: 'Rao', phone: '9876500001', reportsTo: people.manager._id, lastLoginAt: new Date() });
  people.bala = await member('Bala', 'agent', { reportsTo: people.manager._id });
  people.stranger = await User.create({ firstName: 'Stranger', role: 'business_admin', email: 'stranger@hrms.test', password, business: other._id });
  for (const name of ['owner', 'manager', 'asha', 'stranger']) {
    tokens[name] = (await call('/auth/login', { method: 'POST', body: { email: people[name].email, password } })).token;
    assert.ok(tokens[name], `${name} signs in`);
  }

  const customer = (companyName, extra) => Customer.create({ business: business._id, companyName, contactName: `${companyName} contact`, phone: '9000000001', owner: people.asha._id, createdBy: people.asha._id, address: { city: 'Pune' }, ...extra });
  const [alpha, beta, gamma] = [await customer('Alpha Foods'), await customer('Beta Tools', { owner: people.bala._id, createdBy: people.bala._id }), await customer('Gamma Travels', { owner: null, createdBy: people.owner._id })];
  let number = 0;
  const lead = (title, extra) => { number += 1; return Lead.create({ business: business._id, number, title, customer: alpha._id, stage: 'new', assignedTo: people.asha._id, createdBy: people.asha._id, value: 1000, ...extra }); };
  const stage = (index) => business.pipelineStages[index].key;
  leads.late = await lead('Late follow-up', { stage: stage(0), nextFollowUpAt: daysFromNow(-3), followUpNote: 'Call again', activities: [
    { type: 'note', text: 'Asha wrote this', actor: people.asha._id }, { type: 'note', text: 'Bala wrote this', actor: people.bala._id }] });
  leads.today = await lead('Follow up today', { stage: stage(0), customer: gamma._id, nextFollowUpAt: new Date(), value: 2500, createdBy: people.owner._id });
  leads.next = await lead('Follow up next week', { stage: stage(1), nextFollowUpAt: daysFromNow(7), value: 500, quote: { net: 500, tax: 90, total: 590 },
    items: [{ kind: 'custom', name: 'Setup', price: 250, qty: 2, gst: true }], quotation: { number: 7, status: 'approved', subject: 'Offer', createdBy: people.asha._id } });
  leads.won = await lead('Won order', { status: 'won', stage: business.pipelineStages.find((item) => item.isWon).key, closedAt: new Date(), value: 9000 });
  leads.lost = await lead('Lost order', { status: 'lost', lostReason: 'Price', closedAt: new Date(), value: 700, stage: stage(0) });
  leads.passed = await lead('Added by Asha, with Bala now', { assignedTo: people.bala._id, customer: beta._id, stage: stage(0), quotation: { number: 8, status: 'pending', createdBy: people.bala._id } });
  leads.nobody = await lead('Nobody has it', { assignedTo: null, createdBy: people.owner._id, stage: stage(0) });
  leads.deleted = await lead('Deleted', { stage: stage(0), deletedAt: new Date(), nextFollowUpAt: daysFromNow(-1) });
  const foreign = await Customer.create({ business: other._id, contactName: 'Foreign', phone: '9000000009', createdBy: people.stranger._id });
  leads.foreign = await Lead.create({ business: other._id, number: 1, title: 'Foreign lead', customer: foreign._id, stage: 'new', assignedTo: people.stranger._id, createdBy: people.stranger._id });
});

after(async () => {
  if (server) await new Promise((resolve) => { server.close(resolve); });
  if (mongoose.connection.readyState) {
    assert.equal(mongoose.connection.name, database);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test('Only the Business Admin makes the key; it is shown once and only a hash is kept', async () => {
  for (const name of ['manager', 'asha']) {
    for (const method of ['GET', 'POST', 'DELETE']) assert.equal((await call('/hrms/key', { token: tokens[name], method })).status, 403, `${name} ${method}`);
  }
  assert.equal((await call('/hrms/key')).status, 401);
  assert.deepEqual((await call('/hrms/key', { token: tokens.owner })).key, { made: false });
  const made = await call('/hrms/key', { token: tokens.owner, method: 'POST' });
  assert.equal(made.status, 201);
  assert.match(made.secret, /^lf_hr_[a-f0-9]{48}$/);
  key = made.secret;
  const shown = await call('/hrms/key', { token: tokens.owner });
  assert.equal(shown.key.made, true);
  assert.equal(shown.key.createdBy, 'Owner');
  assert.equal(shown.key.lastUsedAt, null);
  assert.ok(key.startsWith(shown.key.hint) && shown.key.hint.length < 16);
  const stored = JSON.stringify(await Business.findById(business._id).select('+hrms.keyHash').lean());
  assert.ok(!stored.includes(key), 'the key itself is not stored');
  otherKey = (await call('/hrms/key', { token: tokens.stranger, method: 'POST' })).secret;
});

test('No other answer of LeadFlow gives the key or its hash away', async () => {
  const superAdmin = await User.create({ firstName: 'Super', role: 'super_admin', email: 'super@hrms.test', password });
  const token = (await call('/auth/login', { method: 'POST', body: { email: superAdmin.email, password } })).token;
  for (const [path, who] of [['/settings', tokens.owner], ['/settings', tokens.asha], ['/auth/me', tokens.owner], ['/businesses', token], [`/businesses/${business._id}`, token], ['/hrms/key', tokens.owner]]) {
    const answer = JSON.stringify(await call(path, { token: who }));
    assert.ok(!answer.includes('keyHash') && !answer.includes(key), path);
  }
});

test('Saving the business keeps the key working', async () => {
  assert.equal((await call('/settings', { token: tokens.owner, method: 'PATCH', body: { profile: { phone: '9811111111' } } })).status, 200);
  const loaded = await Business.findById(business._id);
  loaded.industry = 'Software';
  await loaded.save();
  assert.equal((await read('/me')).business.name, 'Hrms QA');
});

test('The key opens the HRMS addresses and nothing else, and changes no lead', async () => {
  for (const path of ['/leads', '/customers', '/settings', '/users', '/dashboard', '/quotations', '/auth/me', '/hrms/key']) assert.equal((await call(path, { token: key })).status, 401, path);
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) assert.equal((await call(`/hrms/members/${people.asha._id}/leads/${leads.won._id}`, { token: key, method })).status, 400, method);
  for (const token of [undefined, tokens.owner, 'lf_hr_', `lf_hr_${'0'.repeat(48)}`, `${key}0`]) assert.equal((await call('/hrms/members', { token })).status, 401);
  assert.equal((await call('/hrms/nothing-here', { token: key })).status, 404);
  assert.ok((await call('/hrms/key', { token: tokens.owner })).key.lastUsedAt, 'last used is noted');
});

test('Members: everyone in this business only, with what is needed to match them', async () => {
  const { members, unassigned } = await read('/members');
  assert.deepEqual(members.map((item) => item.name).sort(), ['Asha Rao', 'Bala', 'Manager', 'Owner']);
  const asha = members.find((item) => item.name === 'Asha Rao');
  assert.deepEqual([asha.email, asha.phone, asha.roleName, asha.manager, asha.isActive, asha.leads, asha.open], ['asha@hrms.test', '9876500001', 'Agent', 'Manager', true, 5, 3]);
  assert.deepEqual(unassigned, { leads: 1, open: 1 });
  assert.ok(!JSON.stringify(members).includes('password'));
});

test('One person: their numbers, without deleted leads', async () => {
  const { member: who, team, totals, stages, sections } = await read(`/members/${people.asha._id}`);
  assert.equal(who.name, 'Asha Rao');
  assert.deepEqual(team, []);
  assert.deepEqual(sections, { customers: true, quotations: true, followUps: true });
  assert.deepEqual([totals.leads, totals.open, totals.openValue, totals.won, totals.wonValue, totals.lost, totals.winRate], [5, 3, 4000, 1, 9000, 1, 50]);
  assert.deepEqual([totals.wonThisMonth, totals.wonValueThisMonth], [1, 9000]);
  assert.deepEqual([totals.overdue, totals.today, totals.upcoming], [1, 1, 1]);
  assert.deepEqual([totals.added, totals.addedThisMonth], [5, 5]);
  assert.deepEqual(totals.quotations, { all: 1, draft: 0, pending: 0, approved: 1, changes: 0 });
  assert.equal(totals.customers, 2, 'Alpha is theirs, Gamma through a lead');
  assert.deepEqual(stages.slice(0, 2).map((item) => [item.count, item.value]), [[2, 3500], [1, 500]]);
  assert.deepEqual((await read(`/members/${people.manager._id}`)).team, ['Asha Rao', 'Bala']);
  const { totals: none } = await read(`/members/${people.manager._id}`);
  assert.deepEqual([none.leads, none.winRate, none.quotations.all, none.customers], [0, null, 0, 0]);
});

test('Leads: filters, search, pages', async () => {
  const titles = async (query) => (await read(`/members/${people.asha._id}/leads${query}`)).rows.map((row) => row.title).sort();
  assert.deepEqual(await titles(''), ['Follow up next week', 'Follow up today', 'Late follow-up', 'Lost order', 'Won order']);
  assert.deepEqual(await titles('?status=won'), ['Won order']);
  assert.deepEqual(await titles('?status=lost'), ['Lost order']);
  assert.deepEqual(await titles('?show=added&status=open'), ['Added by Asha, with Bala now', 'Follow up next week', 'Late follow-up']);
  assert.deepEqual(await titles('?q=gamma'), ['Follow up today']);
  assert.deepEqual(await titles(`?q=LD-000${leads.won.number}`), ['Won order']);
  assert.deepEqual(await titles('?q=.*'), [], 'the search is plain text');
  const first = await read(`/members/${people.asha._id}/leads?limit=2`);
  const last = await read(`/members/${people.asha._id}/leads?limit=2&page=3`);
  assert.deepEqual([first.total, first.pages, first.rows.length, last.rows.length], [5, 3, 2, 1]);
  const [won] = (await read(`/members/${people.asha._id}/leads?status=won`)).rows;
  assert.deepEqual([won.number, won.customer.name, won.customer.city, won.value, won.owner, won.addedBy], ['LD-0004', 'Alpha Foods', 'Pune', 9000, 'Asha Rao', 'Asha Rao']);
});

test('Follow-ups, quotations, customers and activity', async () => {
  const due = (await read(`/members/${people.asha._id}/follow-ups`)).rows;
  assert.deepEqual(due.map((row) => [row.title, row.due]), [['Late follow-up', 'overdue'], ['Follow up today', 'today'], ['Follow up next week', 'upcoming']]);
  const quotations = await read(`/members/${people.asha._id}/quotations`);
  assert.deepEqual(quotations.rows.map((row) => [row.number, row.subject, row.status, row.total, row.madeBy, row.customer]), [['QT-0007', 'Offer', 'approved', 590, 'Asha Rao', 'Alpha Foods']]);
  const customers = await read(`/members/${people.asha._id}/customers`);
  assert.deepEqual(customers.rows.map((row) => row.name).sort(), ['Alpha Foods', 'Gamma Travels']);
  const alpha = customers.rows.find((row) => row.name === 'Alpha Foods');
  assert.deepEqual([alpha.leads, alpha.open, alpha.won, alpha.wonValue, alpha.owner], [4, 2, 1, 9000, 'Asha Rao']);
  assert.deepEqual((await read(`/members/${people.asha._id}/customers?q=gam`)).rows.map((row) => row.name), ['Gamma Travels']);
  const activity = await read(`/members/${people.asha._id}/activity`);
  assert.deepEqual([activity.total, activity.rows[0].text, activity.rows[0].lead.number, activity.rows[0].customer], [1, 'Asha wrote this', 'LD-0001', 'Alpha Foods']);
});

test('One lead in full, only for whoever it concerns', async () => {
  const { lead } = await read(`/members/${people.asha._id}/leads/${leads.next._id}`);
  assert.deepEqual(lead.items.map((item) => [item.name, item.qty, item.amount]), [['Setup', 2, 500]]);
  assert.deepEqual([lead.quote.total, lead.quotation.number, lead.customer.address], [590, 'QT-0007', 'Pune']);
  const late = (await read(`/members/${people.asha._id}/leads/${leads.late._id}`)).lead;
  assert.deepEqual(late.history.map((item) => item.by).sort(), ['Asha Rao', 'Bala']);
  assert.equal((await read(`/members/${people.bala._id}/leads/${leads.late._id}`)).lead.title, 'Late follow-up', 'Bala wrote a note on it');
  const status = async (id, lead) => (await call(`/hrms/members/${id}/leads/${lead}`, { token: key })).status;
  assert.equal(await status(people.bala._id, leads.won._id), 404);
  assert.equal(await status(people.asha._id, leads.deleted._id), 404);
  assert.equal(await status(people.asha._id, leads.nobody._id), 404);
  assert.equal(await status(people.asha._id, 'not-an-id'), 404);
});

test('One business never reaches another', async () => {
  assert.equal((await call(`/hrms/members/${people.stranger._id}`, { token: key })).status, 404);
  assert.equal((await call(`/hrms/members/${people.asha._id}`, { token: otherKey })).status, 404);
  assert.equal((await call(`/hrms/members/${people.asha._id}/leads/${leads.foreign._id}`, { token: key })).status, 404);
  assert.deepEqual((await read('/members', otherKey)).members.map((item) => item.name), ['Stranger']);
});

// ---------- Profile photos ----------

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('a photo of Asha')]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('another photo')]);
const sendPhoto = async (person, body, { version = 'v1', token = key, type = 'application/octet-stream' } = {}) => {
  const response = await fetch(`${base}/hrms/members/${person._id || person}/photo?version=${version}`, {
    method: 'PUT', headers: { 'Content-Type': type, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body,
  });
  return { status: response.status, ...(await response.json().catch(() => ({}))) };
};
const versions = async () => Object.fromEntries((await read('/members')).members.map((item) => [item.name, item.photo]));
const linkOf = async (person) => (await User.findById(person._id)).photo;
const shown = (link) => fetch(`${base}/shared/photo/${link}`);

test('A photo from HRMS comes with the person wherever they are shown', async () => {
  assert.deepEqual(await versions(), { 'Asha Rao': '', Bala: '', Manager: '', Owner: '' });
  const changed = (await User.findById(people.asha._id)).updatedAt;
  assert.deepEqual(await sendPhoto(people.asha, JPEG), { status: 200, photo: 'v1' });
  assert.equal((await sendPhoto(people.manager, PNG, { version: 'm1', type: 'image/png' })).status, 200);
  assert.deepEqual(await versions(), { 'Asha Rao': 'v1', Bala: '', Manager: 'm1', Owner: '' });
  const [asha, manager] = [await linkOf(people.asha), await linkOf(people.manager)];
  assert.match(asha, /^[a-f0-9]{32}$/);
  assert.notEqual(asha, manager);
  assert.deepEqual((await User.findById(people.asha._id)).updatedAt, changed, 'the person themself is not marked as changed');

  const get = async (path, who = 'owner') => { const result = await call(path, { token: tokens[who] }); assert.equal(result.status, 200, `${path}: ${result.message}`); return result; };
  assert.equal((await get('/auth/me', 'asha')).user.photo, asha);
  assert.equal((await get('/auth/me')).user.photo, '');
  const team = (await get('/users'));
  assert.deepEqual(team.users.map((user) => [user.firstName, user.photo]).sort(), [['Asha', asha], ['Bala', ''], ['Manager', manager], ['Owner', '']]);
  assert.equal(team.managers[0].photo, manager);
  assert.ok((await get('/users', 'asha')).users.some((user) => user.photo === asha));
  assert.equal((await get('/leads')).leads.find((lead) => lead.title === 'Won order').assignedTo.photo, asha);
  assert.equal((await get(`/leads/${leads.won._id}`)).lead.assignedTo.photo, asha);
  assert.equal((await get('/customers')).customers.find((customer) => customer.companyName === 'Alpha Foods').owner.photo, asha);
  assert.equal((await get('/quotations')).leads.find((lead) => lead.quotation.number === 7).quotation.createdBy.photo, asha);
  const dashboard = await get('/dashboard');
  assert.deepEqual([dashboard.team.find((row) => row.name === 'Asha Rao').photo, dashboard.managers[0].photo], [asha, manager]);
  assert.equal((await get('/dashboard/reports')).agents.find((row) => row.name === 'Asha Rao').photo, asha);
  assert.deepEqual([(await get('/hrms/key')).key.photos, (await get('/hrms/key')).key.people], [2, 4]);
});

test('A page shows it without signing in, from an address that cannot be guessed', async () => {
  const response = await shown(await linkOf(people.asha));
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), JPEG);
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.equal(response.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.match(response.headers.get('cache-control'), /^private, max-age=31536000/);
  const { _id } = await MemberPhoto.findOne({ user: people.asha._id });
  for (const link of ['0'.repeat(32), String(_id), String(people.asha._id), 'x', '%24ne']) assert.equal((await shown(link)).status, 404, link);
  const listed = await fetch(`${base}/shared/photo/`);
  assert.equal(listed.status, 404);
});

test('A new photo takes its place under a new address', async () => {
  const before = await linkOf(people.asha);
  assert.equal((await sendPhoto(people.asha, PNG, { version: 'v2' })).photo, 'v2');
  const after = await linkOf(people.asha);
  assert.notEqual(after, before);
  assert.equal((await shown(before)).status, 404);
  assert.equal((await shown(after)).headers.get('content-type'), 'image/png');
  assert.equal(await MemberPhoto.countDocuments({ user: people.asha._id }), 1);
});

test('Only pictures up to 5 MB, only with the key, and only for its own business', async () => {
  const asha = await linkOf(people.asha);
  for (const [what, body, options] of [
    ['a page', Buffer.from('<html><script>1</script></html>'), { type: 'image/png' }], ['a drawing with code', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), { type: 'image/svg+xml' }],
    ['a PDF', Buffer.from('%PDF-1.7'), {}], ['nothing', Buffer.alloc(0), {}], ['words', JSON.stringify({ photo: 'x' }), { type: 'application/json' }], ['no version', JPEG, { version: '' }],
  ]) assert.equal((await sendPhoto(people.asha, body, options)).status, 400, what);
  assert.equal((await sendPhoto(people.asha, Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]))).status, 413);
  for (const token of [null, tokens.owner, tokens.asha]) assert.equal((await sendPhoto(people.asha, JPEG, { token })).status, 401);
  assert.equal((await sendPhoto(people.asha, JPEG, { token: otherKey })).status, 404, 'another business');
  assert.equal((await sendPhoto('nobody', JPEG)).status, 404);
  assert.equal(await linkOf(people.asha), asha, 'the photo stays as it was');
});

test('Photos go when HRMS takes them back, and with a person who is deleted', async () => {
  assert.equal((await call(`/hrms/members/${people.manager._id}/photo`, { token: key, method: 'DELETE' })).status, 200);
  assert.deepEqual([await linkOf(people.manager), (await versions()).Manager, (await versions())['Asha Rao']], ['', '', 'v2']);
  const leaving = await member('Leaving', 'agent', { reportsTo: people.manager._id });
  await sendPhoto(leaving, JPEG);
  const link = await linkOf(leaving);
  assert.equal((await call(`/users/${leaving._id}`, { token: tokens.owner, method: 'DELETE', body: {} })).status, 200);
  assert.deepEqual([(await shown(link)).status, await linkOf(leaving)], [404, '']);

  await sendPhoto(people.stranger, JPEG, { token: otherKey });
  assert.equal((await call('/hrms/photos', { token: key, method: 'DELETE' })).status, 200);
  assert.deepEqual([await MemberPhoto.countDocuments({ business: business._id }), await linkOf(people.asha)], [0, '']);
  assert.equal((await shown(await linkOf(people.stranger))).status, 200, 'the other business keeps its photos');
});

test('A paused business, a new key and a removed key', async () => {
  await sendPhoto(people.asha, JPEG);
  await Business.updateOne({ _id: business._id }, { $set: { subscriptionStatus: 'suspended' } });
  assert.equal((await call('/hrms/me', { token: key })).status, 403);
  await Business.updateOne({ _id: business._id }, { $set: { subscriptionStatus: 'active' } });
  const renewed = (await call('/hrms/key', { token: tokens.owner, method: 'POST' })).secret;
  assert.equal((await call('/hrms/me', { token: key })).status, 401, 'the key before it stops');
  assert.equal((await call('/hrms/me', { token: renewed })).status, 200);
  assert.ok(await linkOf(people.asha), 'a new key keeps the photos');
  assert.deepEqual((await call('/hrms/key', { token: tokens.owner, method: 'DELETE' })).key, { made: false });
  assert.equal((await call('/hrms/me', { token: renewed })).status, 401);
  assert.deepEqual([await linkOf(people.asha), await MemberPhoto.countDocuments({ business: business._id })], ['', 0], 'without a key the photos go');
  assert.ok(await linkOf(people.stranger));
  assert.equal((await call('/hrms/me', { token: otherKey })).status, 200, 'the other business keeps its key');
});
