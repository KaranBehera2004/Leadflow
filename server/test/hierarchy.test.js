import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import Business from '../src/models/Business.js';
import User from '../src/models/User.js';
import Product from '../src/models/Product.js';
import Lead from '../src/models/Lead.js';

// This suite never uses server/.env's database. Run an isolated local mongod on port 27029.
const database = `leadflow_hierarchy_test_${Date.now()}`;
const password = 'Hierarchy-QA-2026!';
let server, base, business, otherBusiness, owner, manager, managerB, agent, agentB, product, lead;
const tokens = {};

async function request(actor, path, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(`${base}${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(tokens[actor] ? { Authorization: `Bearer ${tokens[actor]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, ...data };
}
async function ok(actor, path, body, method, status = 200) {
  const result = await request(actor, path, body, method);
  assert.equal(result.status, status, `${path}: ${result.message || JSON.stringify(result)}`);
  return result;
}
const memberBody = (firstName, role, reportsTo) => ({ firstName, role, reportsTo, email: `${firstName.toLowerCase()}@hierarchy.test`, phone: '9876500000', password });
const line = (patch = {}) => ({ kind: 'plan', product: String(product._id), planRef: String(product.plans[0]._id), qty: 1, price: 5000, gst: true, ...patch });
const leadBody = (items, patch = {}) => ({ type: 'catalog', items, customer: { contactName: 'QA Customer', companyName: 'QA Company', phone: '9876543210' }, ...patch });
const savedItems = (record, patch = {}) => record.items.map((item) => ({ _id: item._id, price: item.price, qty: item.qty, gst: item.gst, discount: item.discount, discountKind: item.discountKind, rates: item.rates, ...patch }));

before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'local-hierarchy-test-only-signing-key';
  process.env.CLIENT_URL = 'http://localhost:5189';
  await mongoose.connect(`mongodb://127.0.0.1:27029/${database}`, { serverSelectionTimeoutMS: 5000 });
  const { default: app } = await import('../src/app.js');
  server = app.listen(process.env.KEEP_HIERARCHY_QA === '1' ? 5059 : 0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  business = await Business.create({ name: 'Hierarchy QA', slug: database, features: { catalog: true }, quotationSettings: { approval: 'none' } });
  otherBusiness = await Business.create({ name: 'Other business', slug: `${database}-other` });
  owner = await User.create({ ...memberBody('Owner', 'business_admin'), business: business._id });
  const login = await ok('', '/auth/login', { email: owner.email, password });
  tokens.owner = login.token;
  product = await Product.create({ business: business._id, name: 'WhatsApp (WABA)', plans: [{ name: 'Monthly', price: 5000, gst: true, unit: 'month', lines: [
    { label: 'Balance / wallet', value: '2500', type: 'price' },
    { label: 'Marketing message', value: '1', unit: 'message', type: 'price' },
    { label: 'Utility message', value: '0.2', unit: 'message', type: 'price' },
    { label: 'Calling (incoming)', value: '0.2', unit: 'min', type: 'price' },
    { label: 'Calling (outgoing)', value: '0.5', unit: 'min', type: 'price' },
  ] }] });
});

after(async () => {
  if (process.env.KEEP_HIERARCHY_QA === '1') {
    console.log(`QA fixture retained at ${base}; database ${database}`);
    console.log('Dummy QA accounts: owner@hierarchy.test, manager@hierarchy.test, agent@hierarchy.test');
    return;
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState) {
    assert.equal(mongoose.connection.name, database);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test('Business Admin creates multiple managers and agents with working email/password logins', async () => {
  manager = (await ok('owner', '/users', memberBody('Manager', 'operational_manager'), 'POST', 201)).user;
  managerB = (await ok('owner', '/users', memberBody('ManagerB', 'operational_manager'), 'POST', 201)).user;
  agent = (await ok('owner', '/users', memberBody('Agent', 'agent', manager._id), 'POST', 201)).user;
  agentB = (await ok('owner', '/users', memberBody('AgentB', 'agent', managerB._id), 'POST', 201)).user;
  for (const [key, user] of Object.entries({ manager, managerB, agent, agentB })) {
    const result = await ok('', '/auth/login', { email: user.email, password });
    tokens[key] = result.token;
    assert.equal(result.user.role, user.role);
    assert.equal(result.user.password, undefined);
    assert.equal(user.password, undefined);
  }
  assert.equal((await request('owner', '/users', memberBody('NoManager', 'agent'))).status, 400);
  const outsider = await User.create({ ...memberBody('Outsider', 'operational_manager'), business: otherBusiness._id });
  assert.equal((await request('owner', '/users', memberBody('InvalidTeam', 'agent', String(outsider._id)))).status, 400);
});

test('Managers add only their own agents and cannot elevate roles, edit peers or transfer staff', async () => {
  const created = await ok('manager', '/users', memberBody('Staff', 'agent'), 'POST', 201);
  assert.equal(created.user.reportsTo, manager._id);
  assert.equal((await request('manager', '/users', memberBody('Elevated', 'business_admin'))).status, 403);
  assert.equal((await request('manager', `/users/${agentB._id}`, { firstName: 'Changed' }, 'PATCH')).status, 403);
  assert.equal((await request('manager', `/users/${agent._id}`, { reportsTo: managerB._id }, 'PATCH')).status, 403);
  const team = await ok('manager', '/users');
  assert(team.users.some((member) => member._id === agent._id));
  assert(!team.users.some((member) => member._id === agentB._id));
  assert.deepEqual(team.manageableRoles, ['agent']);
});

test('Employee leads reach their manager and Business Admin, with team isolation across leads/customers/reports', async () => {
  lead = (await ok('agent', '/leads', leadBody([line()]), 'POST', 201)).lead;
  assert.equal(lead.discountApproval.status, 'not_required');
  assert.equal((await ok('manager', '/leads')).total, 1);
  assert.equal((await ok('owner', '/leads')).total, 1);
  assert.equal((await ok('managerB', '/leads')).total, 0);
  assert.equal((await request('managerB', `/leads/${lead._id}`)).status, 404);
  assert.equal((await ok('manager', '/customers')).total, 1);
  assert.equal((await ok('managerB', '/customers')).total, 0);
  assert.equal((await request('managerB', `/customers/${lead.customer._id}`)).status, 404);
  assert.equal((await ok('manager', '/dashboard')).metrics.openCount, 1);
  assert.equal((await ok('managerB', '/dashboard/reports')).totals.created, 0);
  assert.equal((await ok('manager', '/dashboard/reports')).totals.created, 1);
  const otherDashboard = await ok('managerB', '/dashboard');
  assert.equal(otherDashboard.metrics.openCount, 0);
  // The dashboard lists the manager's own team (even with no leads), never another team's people.
  assert.deepEqual(otherDashboard.team.map((person) => String(person._id)).sort(), [String(managerB._id), String(agentB._id)].sort());
  assert.equal(otherDashboard.team.reduce((total, person) => total + person.open, 0), 0);
  assert.equal((await request('manager', '/leads', leadBody([line()], { assignedTo: agentB._id }))).status, 400);
});

test('Line discounts queue approval and block quotation and later pipeline stages even when quotation approvals are off', async () => {
  lead = (await ok('agent', `/leads/${lead._id}`, { items: savedItems(lead, { discount: 10 }) }, 'PATCH')).lead;
  assert.equal(lead.discountApproval.status, 'pending');
  assert.equal(lead.quote.total, 5310);
  assert.equal(lead.discountApproval.snapshot, undefined);
  assert.equal((await ok('manager', '/discounts?status=pending')).leads.length, 1);
  assert.equal((await ok('owner', '/discounts/summary')).pending, 1);
  assert.equal((await ok('managerB', '/discounts/summary')).pending, 0);
  assert.equal((await request('agent', `/quotations/lead/${lead._id}`, {})).status, 403);
  assert.equal((await request('agent', `/leads/${lead._id}`, { stage: 'quotation' }, 'PATCH')).status, 403);
  assert.equal((await request('agent', `/leads/${lead._id}`, { status: 'won' }, 'PATCH')).status, 403);
  assert.equal((await request('agent', `/discounts/lead/${lead._id}/approve`, {})).status, 403);
  assert.equal((await request('managerB', `/discounts/lead/${lead._id}/approve`, {})).status, 404);
});

test('Rejection requires a reason, keeps quotation blocked, and supports resubmission and manager approval', async () => {
  assert.equal((await request('manager', `/discounts/lead/${lead._id}/reject`, {})).status, 400);
  lead = (await ok('manager', `/discounts/lead/${lead._id}/reject`, { note: 'Limit this offer to 5%.' })).lead;
  assert.equal(lead.discountApproval.status, 'rejected');
  assert.equal(lead.discountApproval.reviewNote, 'Limit this offer to 5%.');
  assert.equal((await request('agent', `/quotations/lead/${lead._id}`, {})).status, 403);
  lead = (await ok('agent', `/discounts/lead/${lead._id}/submit`, {})).lead;
  lead = (await ok('manager', `/discounts/lead/${lead._id}/approve`, { note: 'Approved for this customer.' })).lead;
  assert.equal(lead.discountApproval.status, 'approved');
  assert.equal(lead.discountApproval.reviewedBy._id, manager._id);
  const quotation = await ok('agent', `/quotations/lead/${lead._id}`, {}, 'POST', 201);
  assert.equal(quotation.lead.quotation.status, 'draft');
  const finalised = await ok('agent', `/quotations/lead/${lead._id}/submit`, {});
  assert.equal(finalised.lead.quotation.status, 'approved');
});

test('Pricing changes invalidate approval and approved quotations; identical pricing preserves discount approval', async () => {
  lead = (await ok('agent', `/leads/${lead._id}`, { items: savedItems(lead) }, 'PATCH')).lead;
  assert.equal(lead.discountApproval.status, 'approved');
  lead = (await ok('agent', `/leads/${lead._id}`, { items: savedItems(lead, { qty: 2 }) }, 'PATCH')).lead;
  assert.equal(lead.discountApproval.status, 'pending');
  assert.equal(lead.quotation.status, 'draft');
  assert.equal((await request('agent', `/quotations/lead/${lead._id}/submit`, {})).status, 403);
  assert.equal((await request('agent', `/quotations/lead/${lead._id}/pdf`)).status, 403);
  assert.equal((await request('agent', `/quotations/lead/${lead._id}/preview`, {})).status, 403);
});

test('Plan rate discounts use server catalog values and cannot trust client-supplied card prices', async () => {
  const result = await ok('agent', '/leads', leadBody([line({ rates: [
    { value: '0', listValue: '99999', discount: 10, discountKind: 'percent' },
    { value: '999', listValue: '99999', discount: 0.15, discountKind: 'amount' },
  ] })]), 'POST', 201);
  assert.equal(result.lead.items[0].rates[0].value, '2250');
  assert.equal(result.lead.items[0].rates[1].value, '0.85');
  assert.equal(result.lead.items[0].rates[1].listValue, '1');
  assert.equal(result.lead.discountApproval.status, 'pending');
  assert.equal(result.lead.quote.total, 5900); // Usage rates don't reduce the monthly rental.
  assert(result.lead.items[0].details.some((detail) => detail.includes('0.85')));
});

test('Total discounts, direct price reductions, and manager requests all require the correct higher authority', async () => {
  const total = (await ok('agent', '/leads', leadBody([line()], { discount: { kind: 'amount', value: 500, label: 'Festive offer' } }), 'POST', 201)).lead;
  assert.equal(total.discountApproval.status, 'pending');
  assert.equal(total.quote.total, 5310);
  const direct = (await ok('agent', '/leads', leadBody([line({ price: 4500 })]), 'POST', 201)).lead;
  assert.equal(direct.discountApproval.status, 'pending');
  const own = (await ok('manager', '/leads', leadBody([line({ discount: 5 })]), 'POST', 201)).lead;
  assert.equal(own.discountApproval.status, 'pending');
  assert.equal((await request('manager', `/discounts/lead/${own._id}/approve`, {})).status, 403);
  assert.equal((await request('managerB', `/discounts/lead/${own._id}/approve`, {})).status, 404);
  assert.equal((await ok('owner', `/discounts/lead/${own._id}/approve`, {})).lead.discountApproval.status, 'approved');
  const ownerLead = (await ok('owner', '/leads', leadBody([line({ discount: 5 })]), 'POST', 201)).lead;
  assert.equal(ownerLead.discountApproval.status, 'approved');
  assert.equal(ownerLead.discountApproval.reviewedBy._id, String(owner._id));
});

test('Final customer rates retain their exact values, require approval, and stay separate from plan rental', async () => {
  let record = (await ok('agent', '/leads', leadBody([line({ rates: [
    { value: '2500', discount: 0 },
    { value: '0.95', discount: 0 },
    { value: '0.195', discount: 0 },
    { value: '0.19', discount: 0 },
    { value: '0.45', discount: 0 },
  ] })]), 'POST', 201)).lead;
  assert.equal(record.items[0].rates[1].value, '0.95');
  assert.equal(record.items[0].rates[2].value, '0.195');
  assert(record.items[0].details.some((detail) => detail.includes('₹0.195 / message')));
  assert.equal(record.quote.total, 5900);
  assert.equal(record.discountApproval.status, 'pending');
  assert.equal((await request('agent', `/quotations/lead/${record._id}`, {})).status, 403);
  record = (await ok('manager', `/discounts/lead/${record._id}/approve`, {})).lead;
  await ok('agent', `/quotations/lead/${record._id}`, {}, 'POST', 201);
  await ok('agent', `/quotations/lead/${record._id}/submit`, {});
  const approved = await Lead.findById(record._id);
  assert(approved.quotation.versions.at(-1).content.items[0].details.some((detail) => detail.includes('₹0.195 / message')));
  for (const invalid of ['-0.5', 'not-a-rate']) {
    assert.equal((await request('agent', `/leads/${record._id}`, { items: savedItems(record, { rates: [{ value: '2500', discount: 0 }, { value: invalid, discount: 0 }] }) }, 'PATCH')).status, 400);
  }
  record = (await ok('agent', `/leads/${record._id}`, { items: savedItems(record, { rates: record.items[0].rates.map((rate) => ({ value: rate.listValue, discount: 0 })) }) }, 'PATCH')).lead;
  assert.equal(record.items[0].rates[1].value, '1');
  assert.equal(record.discountApproval.status, 'not_required');
});

test('Pending requests follow employee transfers and managers with staff cannot be deactivated', async () => {
  assert.equal((await request('owner', `/users/${manager._id}`, { isActive: false }, 'PATCH')).status, 400);
  await ok('owner', `/users/${agent._id}`, { reportsTo: managerB._id }, 'PATCH');
  assert.equal((await request('manager', `/discounts/lead/${lead._id}/approve`, {})).status, 404);
  assert.equal((await ok('managerB', `/discounts/lead/${lead._id}/approve`, {})).lead.discountApproval.status, 'approved');
  await ok('owner', `/users/${agent._id}`, { reportsTo: manager._id }, 'PATCH');
});

test('Existing unassigned agents fall back to Business Admin approval, and removing all discounts clears the gate', async () => {
  const legacy = await User.create({ ...memberBody('Legacy', 'agent'), business: business._id });
  tokens.legacy = (await ok('', '/auth/login', { email: legacy.email, password })).token;
  let record = (await ok('legacy', '/leads', leadBody([line({ discount: 10 })]), 'POST', 201)).lead;
  assert.equal(record.discountApproval.status, 'pending');
  assert.equal((await request('manager', `/discounts/lead/${record._id}/approve`, {})).status, 404);
  record = (await ok('owner', `/discounts/lead/${record._id}/approve`, {})).lead;
  assert.equal(record.discountApproval.status, 'approved');
  record = (await ok('legacy', `/leads/${record._id}`, { items: savedItems(record, { discount: 0 }) }, 'PATCH')).lead;
  assert.equal(record.discountApproval.status, 'not_required');
  assert.equal((await request('legacy', `/quotations/lead/${record._id}`, {})).status, 201);
});

test('Concurrent stale saves cannot authorise changed pricing', async () => {
  const a = await Lead.findById(lead._id).select('+discountApproval.snapshot');
  const b = await Lead.findById(lead._id).select('+discountApproval.snapshot');
  a.title = 'First saved title';
  await a.save();
  b.discountApproval.status = 'approved';
  await assert.rejects(b.save(), { name: 'VersionError' });
});

test('Assigning an existing agent preserves their account and leads, uses no seat, and routes pending requests to the manager', async () => {
  const existing = await User.create({ ...memberBody('ExistingAgent', 'agent'), business: business._id });
  tokens.existing = (await ok('', '/auth/login', { email: existing.email, password })).token;
  const record = (await ok('existing', '/leads', leadBody([line({ discount: 5 })]), 'POST', 201)).lead;
  const beforeAccount = await User.findById(existing._id).select('+password').lean();
  const memberCount = await User.countDocuments({ business: business._id });
  const activeCount = await User.countDocuments({ business: business._id, isActive: true });
  await Business.updateOne({ _id: business._id }, { $set: { 'limits.users': activeCount } });
  assert.equal((await request('owner', '/users', memberBody('OverSeatLimit', 'agent', manager._id))).status, 400);
  assert.equal((await request('manager', `/users/${existing._id}`, { reportsTo: manager._id }, 'PATCH')).status, 403);
  assert.equal((await request('manager', `/leads/${record._id}`)).status, 404);
  const result = await ok('owner', `/users/${existing._id}`, { reportsTo: manager._id }, 'PATCH');
  assert.equal(result.user._id, String(existing._id));
  assert.equal(result.user.reportsTo, manager._id);
  assert.equal(result.user.email, beforeAccount.email);
  assert.equal((await User.findById(existing._id).select('+password')).password, beforeAccount.password);
  assert.equal(await User.countDocuments({ business: business._id }), memberCount);
  assert.equal((await ok('', '/auth/login', { email: existing.email, password })).user._id, String(existing._id));
  const visible = (await ok('manager', `/leads/${record._id}`)).lead;
  assert.equal(visible.number, record.number);
  assert.equal(visible.discountApproval.status, 'pending');
  assert.equal((await ok('manager', `/discounts/lead/${record._id}/approve`, {})).lead.discountApproval.status, 'approved');
  const outsider = await User.create({ ...memberBody('ForeignAgent', 'agent'), business: otherBusiness._id });
  assert.equal((await request('owner', `/users/${outsider._id}`, { reportsTo: manager._id }, 'PATCH')).status, 404);
  assert.equal((await request('owner', `/users/${owner._id}`, { reportsTo: manager._id }, 'PATCH')).status, 400);
  await Business.updateOne({ _id: business._id }, { $set: { 'limits.users': 25 } });
});
