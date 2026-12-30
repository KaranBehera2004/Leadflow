import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { QUOTATION_TEMPLATES } from '../src/config/defaults.js';
import { quotationSettingsOf } from '../src/lib/business.js';
import { bankProblem, pickBank, pickPayment } from '../src/lib/payment.js';
import { quotationContent, sampleContent } from '../src/lib/quotation.js';
import { renderQuotationPdf } from '../src/lib/quotationPdf.js';
import { migrate } from '../src/migrate.js';
import Business from '../src/models/Business.js';
import Lead from '../src/models/Lead.js';
import User from '../src/models/User.js';

// Quotations: "Bank information" (how the customer pays, and the account they pay into), the terms, and the
// switch for quotation approval.
// Never uses server/.env's database. Run an isolated local mongod on port 27029.
const database = `leadflow_quotation_test_${Date.now()}`;
const password = 'Quotation-QA-2026!';
const PAYMENT = { mode: 'Prepaid', terms: '100% advance payment', validity: '1 Year' };
const BANK = { accountName: 'Just Connect Pvt Ltd', bankName: 'HDFC Bank', accountNumber: '50200012345678', ifsc: 'HDFC0001234', branch: 'Hitech City', accountType: 'Current account', upi: 'justconnect@hdfcbank' };
const NO_BANK = pickBank({});
let server, base, business;
const tokens = {};

async function request(actor, path, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tokens[actor] ? { Authorization: `Bearer ${tokens[actor]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.headers.get('content-type')?.includes('application/pdf')) return { status: response.status, pdf: Buffer.from(await response.arrayBuffer()) };
  return { status: response.status, ...(await response.json().catch(() => ({}))) };
}
async function ok(actor, path, body, method, status = 200) {
  const result = await request(actor, path, body, method);
  assert.equal(result.status, status, `${path}: ${result.message || JSON.stringify(result)}`);
  return result;
}
const settings = async (catalogSettings, actor = 'owner', status = 200) => ok(actor, '/settings', { catalogSettings }, 'PATCH', status);
const isPdf = (pdf) => assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
const pagesOf = (pdf) => Number(pdf.toString('latin1').match(/\/Type \/Pages\s*\/Count (\d+)/)?.[1]);
// A lead of the Agent's (or someone else's) with one line, and its quotation as a draft.
async function quoted(title, actor = 'agent') {
  const { lead } = await ok(actor, '/leads', { title, items: [{ kind: 'custom', name: title, price: 60000, qty: 1, gst: true }], customer: { contactName: 'Ravi Kumar', companyName: 'Sunrise Traders', phone: '9876543210' } }, 'POST', 201);
  await ok(actor, `/quotations/lead/${lead._id}`, {}, 'POST', 201);
  return lead._id;
}
const switchApproval = (approval, actor = 'owner', status = 200) => ok(actor, '/settings', { quotationSettings: { approval } }, 'PATCH', status);
const submit = async (actor, id, status = 200) => (await ok(actor, `/quotations/lead/${id}/submit`, {}, 'POST', status)).lead?.quotation;
const actions = (quotation) => quotation.history.map((event) => event.action);
/** What a lead's quotation says now, worked out as its preview does. */
async function saysNow(id) {
  const lead = await Lead.findById(id).populate('customer');
  return quotationContent({ lead, business: await Business.findById(business._id), quotation: lead.quotation });
}

before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'local-quotation-test-only-signing-key';
  process.env.CLIENT_URL = 'http://localhost:5189';
  await mongoose.connect(`mongodb://127.0.0.1:27029/${database}`, { serverSelectionTimeoutMS: 5000 });
  const { default: app } = await import('../src/app.js');
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  business = await Business.create({ name: 'Just Connect', legalName: 'Just Connect Pvt Ltd', slug: database, address: { city: 'Hyderabad', state: 'Telangana' }, features: { catalog: true } });
  let manager = null;
  for (const [name, role] of [['Owner', 'business_admin'], ['Manager', 'operational_manager'], ['Agent', 'agent']]) {
    const user = await User.create({ firstName: name, role, email: `${name.toLowerCase()}@quotation.test`, password, business: business._id, reportsTo: role === 'agent' ? manager._id : null });
    if (role === 'operational_manager') manager = user;
    tokens[name.toLowerCase()] = (await ok('', '/auth/login', { email: `${name.toLowerCase()}@quotation.test`, password })).token;
  }
});

after(async () => {
  if (server) await new Promise((resolve) => { server.close(resolve); });
  if (mongoose.connection.readyState) {
    assert.equal(mongoose.connection.name, database);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test('A business starts with the three payment lines and no account, also one made before they existed', async () => {
  const { business: view } = await ok('agent', '/settings');
  assert.deepEqual(view.catalogSettings.payment, PAYMENT);
  assert.deepEqual(view.catalogSettings.bank, NO_BANK);

  const old = await Business.create({ name: 'Older', slug: `${database}-older`, catalogSettings: { bankDetails: 'HDFC Bank\nA/c 50200012345678' } });
  await Business.collection.updateOne({ _id: old._id }, { $unset: { 'catalogSettings.payment': '', 'catalogSettings.bank': '' } });
  await migrate();
  const [saved, read] = [await Business.collection.findOne({ _id: old._id }), await Business.findById(old._id)];
  assert.deepEqual(saved.catalogSettings.payment, PAYMENT);
  assert.equal(saved.catalogSettings.bankDetails, 'HDFC Bank\nA/c 50200012345678', 'what was typed before stays');
  assert.deepEqual(pickBank(read.catalogSettings.bank), NO_BANK);

  // Lines a business emptied on purpose do not come back at the next start.
  await Business.updateOne({ _id: old._id }, { $set: { 'catalogSettings.payment': { mode: '', terms: '', validity: '' } } });
  await migrate();
  assert.deepEqual(pickPayment((await Business.findById(old._id)).catalogSettings.payment), { mode: '', terms: '', validity: '' });
});

test('The Business Admin saves the account; its numbers are tidied and a wrong one is refused', async () => {
  const { business: view } = await settings({ payment: { mode: ' Prepaid ', terms: '100% advance\n payment', validity: '1 Year' }, bank: { ...BANK, accountNumber: ' 5020 0012-3456 78', ifsc: 'hdfco001234', upi: ' justconnect@hdfcbank ' } });
  assert.deepEqual(view.catalogSettings.payment, PAYMENT);
  assert.deepEqual(view.catalogSettings.bank, BANK, 'no spaces, capital letters, and the letter O read as the zero it stands for');

  for (const [wrong, words] of [[{ accountNumber: '12345' }, /account number/], [{ accountNumber: 'SAVINGS' }, /account number/], [{ ifsc: 'HDFC1234' }, /IFSC/], [{ ifsc: 'HDFC1001234' }, /IFSC/], [{ upi: 'justconnect' }, /UPI/], [{ upi: 'me@@bank' }, /UPI/]]) {
    const { message } = await settings({ quoteTerms: 'Never saved', bank: { ...BANK, ...wrong } }, 'owner', 400);
    assert.match(message, words);
  }
  await settings({ bank: { ...BANK, accountNumber: '1' } }, 'agent', 403);
  const { catalogSettings } = await Business.findById(business._id);
  assert.deepEqual(pickBank(catalogSettings.bank), BANK);
  assert.equal(catalogSettings.quoteTerms, '', 'nothing of a refused change is saved');

  // Changing one thing leaves the rest.
  const changed = await settings({ quoteTerms: '1. Prices are in INR.' });
  assert.deepEqual([changed.business.catalogSettings.bank, changed.business.catalogSettings.payment], [BANK, PAYMENT]);
});

test('A quotation says the standard payment, or its own; the account is always the business’s', async () => {
  const id = await quoted('WhatsApp API');
  let says = await saysNow(id);
  assert.deepEqual([says.payment, says.bank, says.terms], [PAYMENT, BANK, '1. Prices are in INR.']);

  const own = { mode: 'Postpaid', terms: 'Within 15 days of the invoice', validity: '6 Months' };
  const { lead } = await ok('agent', `/quotations/lead/${id}`, { customPayment: true, payment: own, bank: { accountNumber: '99999999999' }, bankDetails: 'Pay me' }, 'PATCH');
  assert.deepEqual([lead.quotation.customPayment, lead.quotation.payment], [true, own]);
  says = await saysNow(id);
  assert.deepEqual([says.payment, says.bank, says.bankDetails], [own, BANK, ''], 'an Agent cannot put another account on a quotation');
  isPdf((await ok('agent', `/quotations/lead/${id}/preview`, { payment: { ...own, validity: '3 Months' } })).pdf);
  assert.deepEqual((await saysNow(id)).payment, own, 'a preview saves nothing');

  // Switched off, the standard lines are back and its own are kept for later.
  await ok('agent', `/quotations/lead/${id}`, { customPayment: false }, 'PATCH');
  says = await saysNow(id);
  assert.deepEqual(says.payment, PAYMENT);
  assert.deepEqual(pickPayment((await Lead.findById(id)).quotation.payment), own);
});

test('An approved quotation keeps its payment, account and terms when the business changes its own', async () => {
  const id = await quoted('Bulk SMS');
  await ok('agent', `/quotations/lead/${id}/submit`, {});
  const { lead } = await ok('owner', `/quotations/lead/${id}/approve`, {});
  const asApproved = { payment: PAYMENT, bank: BANK, bankDetails: '', terms: '1. Prices are in INR.' };
  assert.deepEqual(lead.quotation.versions[0].says, asApproved);
  assert.equal(lead.quotation.versions[0].content, undefined, 'the rest of the version stays on the server');

  const moved = { ...BANK, bankName: 'ICICI Bank', accountNumber: '000405001234', ifsc: 'ICIC0000004' };
  await settings({ bank: moved, payment: { mode: 'Postpaid', terms: 'Within 15 days of the invoice', validity: '1 Month' }, quoteTerms: '1. New terms.' });
  const later = (await ok('agent', `/leads/${id}`)).lead;
  assert.deepEqual(later.quotation.versions[0].says, asApproved);
  isPdf((await ok('agent', `/quotations/lead/${id}/pdf`)).pdf);

  // The next revision starts with what the business says now.
  await ok('agent', `/quotations/lead/${id}/revise`, {});
  const next = await saysNow(id);
  assert.deepEqual([next.bank, next.payment.mode, next.terms], [moved, 'Postpaid', '1. New terms.']);
  await settings({ bank: BANK, payment: PAYMENT, quoteTerms: '1. Prices are in INR.' });
  // Lists do not carry it.
  const listed = (await ok('agent', '/leads')).leads.find((item) => item._id === id);
  assert.equal(listed.quotation.versions[0].says, undefined);
});

test('The design preview draws half-typed details instead of refusing them', async () => {
  isPdf((await ok('owner', '/quotations/design-preview', { design: { template: 'boxed' }, catalog: { bank: { ...BANK, ifsc: 'HDF', accountNumber: '12' }, payment: { mode: 'Pre' } } })).pdf);
  assert.deepEqual(pickBank((await Business.findById(business._id)).catalogSettings.bank), BANK);
});

test('Every layout draws the box, whatever is filled in', async () => {
  const terms = '1. Prices are in INR.\n2. Payment is due as stated under Bank information, and the service starts after the payment is received in full.\n10. Ten.\n• A point\n\nA plain line';
  const cases = {
    nothing: { payment: {}, bank: {}, bankDetails: '' },
    payment: { payment: PAYMENT, bank: {}, bankDetails: '' },
    onlyValidity: { payment: { validity: '1 Year' }, bank: {} },
    upi: { payment: { mode: 'Prepaid', validity: '1 Year' }, bank: { upi: BANK.upi } },
    everything: { payment: PAYMENT, bank: BANK, bankDetails: 'Cheques in the name of Just Connect Pvt Ltd.' },
    long: { payment: { mode: 'x'.repeat(60), terms: 'word '.repeat(60), validity: 'y'.repeat(80) }, bank: { ...BANK, accountName: 'n'.repeat(120), upi: `${'u'.repeat(250)}@bank` }, bankDetails: 'a\n'.repeat(150) },
  };
  const counts = {};
  await Promise.all(QUOTATION_TEMPLATES.flatMap((template) => Object.entries(cases).map(async ([name, catalog]) => {
    const like = { ...business.toObject(), catalogSettings: { gstRate: 18, quoteTerms: terms, ...catalog } };
    const design = quotationSettingsOf({ quotationSettings: { template, density: template === 'soft' ? 'compact' : 'comfortable' } });
    const pdf = await renderQuotationPdf({ content: sampleContent(like), design });
    isPdf(pdf);
    counts[`${template} ${name}`] = pagesOf(pdf);
    const hidden = await renderQuotationPdf({ content: sampleContent(like), design: { ...design, showBank: false } });
    assert.ok(pagesOf(hidden) <= 2, `${template} ${name}: switched off, even the longest details take no room`);
  })));
  for (const [name, pages] of Object.entries(counts)) assert.ok(name.endsWith('long') ? pages >= 3 && pages <= 7 : pages <= 2, `${name}: ${pages} pages`);
});

test('A version approved before "Bank information" existed still prints its bank details', async () => {
  const id = await quoted('Older quotation');
  await ok('agent', `/quotations/lead/${id}/submit`, {});
  await ok('owner', `/quotations/lead/${id}/approve`, {});
  await Lead.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, {
    $set: { 'quotation.versions.0.content.bankDetails': 'HDFC Bank\nA/c 50200012345678' },
    $unset: { 'quotation.versions.0.content.payment': '', 'quotation.versions.0.content.bank': '' },
  });
  isPdf((await ok('agent', `/quotations/lead/${id}/pdf`)).pdf);
  const { lead } = await ok('agent', `/leads/${id}`);
  assert.deepEqual(lead.quotation.versions[0].says, { bankDetails: 'HDFC Bank\nA/c 50200012345678', terms: '1. Prices are in INR.' });
});

test('Quotation approval is on for Agents from the start; the Business Admin can ask it of everyone', async () => {
  const { business: view, permissions } = await ok('agent', '/settings');
  assert.deepEqual([view.quotationSettings.approval, view.quotationSettings.approvalFor, permissions.quotationNeedsApproval], ['agents', 'agents', true]);
  assert.equal((await ok('manager', '/settings')).permissions.quotationNeedsApproval, false);
  const id = await quoted('Agents only');
  assert.deepEqual((await ok('agent', `/leads/${id}`)).approval, { needed: true, off: false });
  assert.equal((await submit('agent', id)).status, 'pending');
  await submit('agent', id, 400);
  assert.equal((await submit('manager', await quoted('A manager’s own', 'manager'))).status, 'approved');

  await switchApproval('all');
  assert.equal((await ok('manager', '/settings')).permissions.quotationNeedsApproval, true);
  const own = await quoted('Everyone', 'manager');
  assert.deepEqual((await ok('manager', `/leads/${own}`)).approval, { needed: true, off: false });
  assert.equal((await submit('manager', own)).status, 'pending');
  assert.equal((await submit('owner', await quoted('The Business Admin’s own', 'owner'))).status, 'approved');
});

test('Switched off, Agents and Operational Managers finalise their own quotations', async () => {
  const waiting = [await quoted('Sent before'), await quoted('Sent before too'), await quoted('Sent before as well')];
  for (const id of waiting) await submit('agent', id);
  const returned = await quoted('Sent back before');
  await submit('agent', returned);
  await ok('owner', `/quotations/lead/${returned}/changes`, { note: 'Add the discount line.' });

  const { business: view, permissions } = await switchApproval('none');
  assert.deepEqual([view.quotationSettings.approval, view.quotationSettings.approvalFor, permissions.quotationNeedsApproval], ['none', 'all', false]);
  for (const actor of ['agent', 'manager']) {
    assert.equal((await ok(actor, '/settings')).permissions.quotationNeedsApproval, false);
    const id = await quoted(`Finalised by ${actor}`, actor);
    assert.match((await request(actor, `/quotations/lead/${id}/pdf`)).message, /once it is finalised/);
    isPdf((await ok(actor, `/quotations/lead/${id}/preview`, {})).pdf);
    const { lead, approval } = await ok(actor, `/quotations/lead/${id}/submit`, {});
    assert.deepEqual(approval, { needed: false, off: true });
    assert.deepEqual([lead.quotation.status, lead.quotation.submittedBy._id, actions(lead.quotation)], ['approved', lead.quotation.reviewedBy._id, ['created', 'approved']]);
    assert.equal(lead.stage, 'approval_received', 'the lead moves along as after an approval');
    assert(lead.activities.some((item) => /finalised by (Agent|Manager), as quotation approval is switched off$/.test(item.text)));
    isPdf((await ok(actor, `/quotations/lead/${id}/pdf`)).pdf);
  }

  // What was sent before it was switched off: whoever sent it, their manager, or the Business Admin as before.
  const [first, second, third] = waiting;
  let quotation = await submit('agent', first);
  assert.deepEqual([quotation.status, actions(quotation)], ['approved', ['created', 'submitted', 'withdrawn', 'approved']]);
  quotation = await submit('manager', second);
  assert.deepEqual([quotation.status, quotation.submittedBy.firstName, quotation.reviewedBy.firstName], ['approved', 'Manager', 'Manager']);
  await submit('owner', third, 400);
  quotation = (await ok('owner', `/quotations/lead/${third}/approve`, {})).lead.quotation;
  assert.deepEqual([quotation.submittedBy.firstName, quotation.reviewedBy.firstName, actions(quotation)], ['Agent', 'Owner', ['created', 'submitted', 'approved']]);
  assert.equal((await submit('agent', returned)).status, 'approved');
});

test('Switched on again it is for the same people; what was finalised stays final', async () => {
  const id = await quoted('Final while it was off');
  await submit('agent', id);
  const { business: view } = await switchApproval((await ok('owner', '/settings')).business.quotationSettings.approvalFor);
  assert.equal(view.quotationSettings.approval, 'all');
  isPdf((await ok('agent', `/quotations/lead/${id}/pdf`)).pdf);
  await ok('agent', `/quotations/lead/${id}/revise`, {});
  assert.equal((await submit('agent', id)).status, 'pending', 'its next revision waits again');
  await submit('agent', id, 400);
});

test('Only the Business Admin switches it, and saving the design leaves it alone', async () => {
  for (const actor of ['agent', 'manager']) await switchApproval('none', actor, 403);
  const { business: view } = await ok('owner', '/settings', { quotationSettings: { title: 'Estimate', approval: 'sometimes', approvalFor: 'agents' } }, 'PATCH');
  assert.deepEqual([view.quotationSettings.title, view.quotationSettings.approval, view.quotationSettings.approvalFor], ['Estimate', 'all', 'all']);
  // A business from before the switch: whatever it had chosen is what it comes back to.
  await Business.collection.updateOne({ _id: business._id }, { $unset: { 'quotationSettings.approvalFor': '' } });
  assert.equal((await switchApproval('none')).business.quotationSettings.approvalFor, 'all');
  await switchApproval('agents');
  assert.equal((await switchApproval('none')).business.quotationSettings.approvalFor, 'agents');
  await Business.collection.updateOne({ _id: business._id }, { $unset: { 'quotationSettings.approvalFor': '' } });
  assert.equal((await ok('owner', '/settings')).business.quotationSettings.approvalFor, 'agents', 'off since before the switch existed: Agents');
});

test('A discount waits for its own approval, whether quotation approval is on or off', async () => {
  for (const approval of ['none', 'agents']) {
    await switchApproval(approval);
    const items = [{ kind: 'custom', name: 'Discounted', price: 60000, qty: 1, discount: 10 }];
    let { lead } = await ok('agent', '/leads', { title: 'With a discount', items, customer: { contactName: 'Asha', phone: '9876500001' } }, 'POST', 201);
    assert.equal(lead.discountApproval.status, 'pending');
    const start = await request('agent', `/quotations/lead/${lead._id}`, {});
    assert.deepEqual([start.status, start.code], [403, 'DISCOUNT_APPROVAL_REQUIRED']);
    assert.equal((await request('agent', `/discounts/lead/${lead._id}/approve`, {})).status, 403);
    assert.equal((await ok('manager', `/discounts/lead/${lead._id}/approve`, {})).lead.discountApproval.status, 'approved');
    await ok('agent', `/quotations/lead/${lead._id}`, {}, 'POST', 201);
    assert.equal((await submit('agent', lead._id)).status, approval === 'none' ? 'approved' : 'pending');

    // A larger discount on it waits again, and holds the quotation back.
    ({ lead } = await ok('agent', `/leads/${lead._id}`, { items: lead.items.map((item) => ({ _id: item._id, price: item.price, qty: item.qty, discount: 25 })) }, 'PATCH'));
    assert.deepEqual([lead.discountApproval.status, lead.quotation.status], ['pending', 'draft']);
    assert.equal((await request('agent', `/quotations/lead/${lead._id}/submit`, {})).code, 'DISCOUNT_APPROVAL_REQUIRED');
    assert.equal((await request('agent', `/quotations/lead/${lead._id}/pdf`)).code, 'DISCOUNT_APPROVAL_REQUIRED');
  }
});

test('Checks on the account: what passes and what does not', () => {
  for (const bank of [{}, { accountNumber: '123456' }, { accountNumber: 'GB29NWBK60161331926819' }, { accountNumber: 'justc 0001 2345' }, { ifsc: 'SBIN0070905' }, { ifsc: 'KKBK0RTGSMI' }, { upi: '9876543210@ybl' }, { upi: 'shop.name-1@okhdfcbank' }]) assert.equal(bankProblem(pickBank(bank)), '');
  for (const bank of [{ accountNumber: '1234567890123456789012345678901234567890' }, { accountNumber: '50200012345678 HDFC BANK' }, { accountNumber: '5020/0012345' }, { ifsc: 'HDFC00012345' }, { upi: 'a@b' }, { upi: 'name@bank!' }]) assert.notEqual(bankProblem(pickBank(bank)), '', JSON.stringify(bank));
  assert.deepEqual(pickPayment('text'), { mode: '', terms: '', validity: '' });
  assert.deepEqual(pickBank(null), NO_BANK);
});
