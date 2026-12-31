import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import mongoose from 'mongoose';
import { encryptSecret } from '../src/lib/secrets.js';
import { AGAIN_AFTER } from '../src/lib/sendEmail.js';
import Business from '../src/models/Business.js';
import User from '../src/models/User.js';

// "Forgot password?" end to end against a stand-in Brevo on this computer: nothing real is ever sent.
// This suite never uses server/.env's database. Run an isolated local mongod on port 27029.
const database = `leadflow_password_test_${Date.now()}`;
const password = 'Before-2026!';
const KEYS = { own: `xkeysib-${'a1b2c3d4'.repeat(8)}-OwnTestKey000001`, main: `xkeysib-${'e5f6a7b8'.repeat(8)}-MainTestKey00001` };
const SITE = 'https://leadflow.test';
let server, brevoServer, base, own, main, without;
const people = {};

// ---------- The stand-in Brevo ----------
const mails = []; // { key, ...the email }
let refuse = null; // (mail) => ({ status, body }) for the next ones
const brevo = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    const mail = { key: req.headers['api-key'], ...JSON.parse(raw || '{}') };
    const no = refuse?.(mail);
    if (!no) mails.push(mail);
    res.writeHead(no?.status || 201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(no?.body || { messageId: `<${mails.length}@brevo.test>` }));
  });
});
const listen = (target) => new Promise((resolve) => { const running = target.listen(0, '127.0.0.1', () => resolve(running)); });

// ---------- The API ----------
// place: where a request comes from, as the host's proxy tells it. Each test is a place of its own, so the limits
// for one place never mix.
let place = 0;
async function call(path, body, { method = body === undefined ? 'GET' : 'POST', token, origin = SITE, from = `10.0.0.${place}` } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Forwarded-For': from, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json().catch(() => ({}))) };
}
const signIn = (email, word = password) => call('/auth/login', { email, password: word });
const ask = (email, options) => call('/auth/forgot-password', { email }, options);
// The email that goes out for this request, or null when none does.
async function mailFor(email, options) {
  const before = mails.length;
  const answer = await ask(email, options);
  assert.equal(answer.status, 200, answer.message);
  for (let n = 0; n < 40 && mails.length === before; n += 1) await wait(10);
  return mails[before] || null;
}
const linkIn = (mail) => /href="([^"]+)"/.exec(mail.htmlContent)[1].replace(/&amp;/g, '&');
const tokenIn = (mail) => linkIn(mail).split('#/reset-password/')[1];
const open = (token) => call('/auth/reset-password/check', { token });
const save = (token, word) => call('/auth/reset-password', { token, password: word });

let count = 0;
function person(role, business, extra = {}) {
  count += 1;
  return User.create({ firstName: 'Asha', lastName: 'Rao', role, email: `person${count}@team.test`, password, business: business?._id || null, ...extra });
}
const connected = (key, senders) => ({ apiKey: encryptSecret(key), keyHint: 'x', senders, defaultSender: senders[0].email, connectedAt: new Date() });

before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'local-password-test-only-signing-key-0001';
  process.env.CLIENT_URL = SITE;
  delete process.env.SECRETS_KEY;
  delete process.env.PUBLIC_API_URL;
  delete process.env.RENDER_EXTERNAL_URL;
  AGAIN_AFTER.splice(0, 2, 20, 30);
  brevoServer = await listen(brevo);
  process.env.BREVO_API_URL = `http://127.0.0.1:${brevoServer.address().port}`;
  await mongoose.connect(`mongodb://127.0.0.1:27029/${database}`, { serverSelectionTimeoutMS: 5000 });
  const { default: app } = await import('../src/app.js');
  server = await listen(app);
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  own = await Business.create({ name: 'Own & Co', slug: 'own' });
  main = await Business.create({ name: 'Main', slug: 'main' });
  without = await Business.create({ name: 'Without email', slug: 'without' });
  people.agent = await person('agent', own);
  people.admin = await person('business_admin', own);
  people.other = await person('agent', without);
  people.boss = await person('super_admin', null, { firstName: 'Karan', lastName: '' });
});

after(async () => {
  if (server) await new Promise((resolve) => { server.close(resolve); });
  if (brevoServer) { brevoServer.closeAllConnections(); await new Promise((resolve) => { brevoServer.close(resolve); }); }
  if (mongoose.connection.readyState) {
    assert.equal(mongoose.connection.name, database);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

beforeEach(() => { mails.length = 0; refuse = null; place += 1; });

test('Until some business has connected email, the sign-in page does not offer a link', async () => {
  assert.equal((await call('/auth/setup-status')).passwordReset, false);
  const refused = await ask(people.agent.email);
  assert.equal(refused.status, 409);
  assert.match(refused.message, /Ask your Business Admin/);

  // A key that this server cannot read, or email switched off for the business, does not count.
  await Business.updateOne({ _id: own._id }, { $set: { email: { ...connected(KEYS.own, [{ email: 'info@own.test', name: 'Own' }]), apiKey: 'v1:x:y:z' } } });
  assert.equal((await call('/auth/setup-status')).passwordReset, false);
  await Business.updateOne({ _id: own._id }, { $set: { 'email.apiKey': encryptSecret(KEYS.own), 'features.email': false } });
  assert.equal((await call('/auth/setup-status')).passwordReset, false);
  await Business.updateOne({ _id: own._id }, { $set: { 'features.email': true } });
  assert.equal((await call('/auth/setup-status')).passwordReset, true);
});

test('The answer is the same for every address; only a real account gets the email', async () => {
  const known = await ask(people.agent.email.toUpperCase());
  const unknown = await ask('nobody@team.test');
  assert.deepEqual(known, { status: 200, ok: true });
  assert.deepEqual(unknown, known);
  for (let n = 0; n < 40 && !mails.length; n += 1) await wait(10);
  await wait(60);
  assert.equal(mails.length, 1);
  const [mail] = mails;
  assert.equal(mail.key, KEYS.own);
  assert.deepEqual(mail.sender, { email: 'info@own.test', name: 'Own' });
  assert.deepEqual(mail.to, [{ email: people.agent.email, name: 'Asha Rao' }]);
  assert.equal(mail.subject, 'Set a new password for LeadFlow');
  assert.match(linkIn(mail), new RegExp(`^${SITE}/#/reset-password/${people.agent.id}\\.[\\w-]{43}$`));
  assert.ok(mail.textContent.includes(linkIn(mail)));
  assert.match(mail.textContent, /Hello Asha Rao,[\s\S]*ends in 30 minutes, at \d{1,2}:\d\d [ap]m \(India time\)/);

  for (const wrong of ['', 'asha', 'asha@', { $gt: '' }]) {
    const answer = await ask(wrong);
    assert.equal(answer.status, 400);
    assert.match(answer.message, /email address you sign in with/);
  }
});

test('Only a hash of the link is kept, and no answer of the API carries it', async () => {
  const token = tokenIn(await mailFor(people.agent.email));
  const saved = await User.findById(people.agent._id).select('+resetHash +resetUntil');
  const secret = token.split('.')[1];
  assert.match(saved.resetHash, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(saved.toObject()).includes(secret));
  const left = saved.resetUntil - Date.now();
  assert.ok(left > 29 * 60000 && left <= 30 * 60000, `${left} ms`);
  assert.doesNotMatch(JSON.stringify(saved), /resetHash|resetUntil|sessionVersion|password/);
  const { token: admin } = await signIn(people.admin.email);
  const team = await call('/users', undefined, { token: admin });
  assert.ok(team.users.length >= 2);
  assert.doesNotMatch(JSON.stringify(team), /resetHash|resetUntil|sessionVersion/);
});

test('The link sets a new password once, and signs the person out everywhere', async () => {
  const member = await person('agent', own);
  const early = await signIn(member.email);
  assert.equal((await call('/auth/me', undefined, { token: early.token })).status, 200);
  const token = tokenIn(await mailFor(member.email));
  assert.deepEqual(await open(token), { status: 200, email: member.email });
  assert.deepEqual(await open(token), { status: 200, email: member.email }, 'opening it does not use it up');

  // The rule of the WhatsApp app. A password that does not follow it leaves the link as it was.
  for (const [word, says] of [['', /Type a new password/], ['abc', /at least 8 characters, an uppercase letter, a number and a special/], ['Abcdefg1', /needs a special character/], ['abcdef1!', /needs an uppercase letter/], [`Aa1!${'x'.repeat(61)}`, /up to 64/], [{ $ne: 1 }, /Type a new password/]]) {
    const answer = await save(token, word);
    assert.equal(answer.status, 400);
    assert.match(answer.message, says);
  }
  assert.equal((await signIn(member.email)).status, 200);

  assert.deepEqual(await save(token, 'After-2026!'), { status: 200, email: member.email });
  assert.equal((await signIn(member.email)).status, 401);
  assert.equal((await call('/auth/me', undefined, { token: early.token })).status, 401, 'the sign-in from before has ended');
  const later = await signIn(member.email, 'After-2026!');
  assert.equal(later.status, 200);
  assert.equal((await call('/auth/me', undefined, { token: later.token })).status, 200);

  for (const answer of [await open(token), await save(token, 'Again-2026!')]) {
    assert.equal(answer.status, 410);
    assert.equal(answer.code, 'LINK_ENDED');
  }
  assert.equal((await signIn(member.email, 'After-2026!')).status, 200);
});

test('Of two tries with one link at the same moment, one works', async () => {
  const member = await person('agent', own);
  const token = tokenIn(await mailFor(member.email));
  const answers = await Promise.all([save(token, 'First-2026!'), save(token, 'Second-2026!')]);
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 410]);
  const winner = answers[0].status === 200 ? 'First-2026!' : 'Second-2026!';
  assert.equal((await signIn(member.email, winner)).status, 200);
});

test('A changed, foreign, old or replaced link does not work', async () => {
  const member = await person('agent', own);
  const first = tokenIn(await mailFor(member.email));
  const [id, secret] = first.split('.');
  for (const wrong of [undefined, '', 'x', id, `${id}.`, `${people.admin.id}.${secret}`, `${id}.${'A'.repeat(43)}`, `${first}x`, { $gt: '' }, [first]]) assert.equal((await open(wrong)).status, 410, JSON.stringify(wrong));
  const second = tokenIn(await mailFor(member.email));
  assert.equal((await open(first)).status, 410, 'a newer link ends the older one');
  assert.equal((await open(second)).status, 200);
  await User.updateOne({ _id: member._id }, { $set: { resetUntil: new Date(Date.now() - 1000) } });
  assert.equal((await open(second)).status, 410);
  assert.equal((await save(second, 'After-2026!')).status, 410, 'after 30 minutes');
});

test('A link ends when the Business Admin changes the password or the email, or switches the account off', async () => {
  const { token: admin } = await signIn(people.admin.email);
  const change = async (member, body) => assert.equal((await call(`/users/${member.id}`, { reportsTo: people.manager.id, ...body }, { method: 'PATCH', token: admin })).status, 200);
  people.manager = await person('operational_manager', own);
  for (const body of [{ password: 'By-the-admin-1' }, { email: 'corrected@team.test' }, { isActive: false }]) {
    const member = await person('agent', own, { reportsTo: people.manager._id });
    const token = tokenIn(await mailFor(member.email));
    await change(member, { firstName: 'Renamed' });
    assert.equal((await open(token)).status, 200, 'another change leaves it');
    await change(member, body);
    assert.equal((await open(token)).status, 410, JSON.stringify(body));
    assert.equal((await save(token, 'After-2026!')).status, 410);
    const saved = await User.findById(member._id).select('+resetHash +resetUntil').lean();
    if (!('isActive' in body)) assert.ok(!('resetHash' in saved) && !('resetUntil' in saved));
    else assert.equal(await mailFor(member.email), null, 'and no new one is sent');
  }
});

test('A Super Admin, and people of a business without email, get no link until an address is chosen for everyone', async () => {
  await Business.updateOne({ _id: main._id }, { $set: { email: connected(KEYS.main, [{ email: 'info@main.test', name: 'JustConnect' }, { email: 'sales@main.test', name: '' }]) } });
  assert.equal(await mailFor(people.boss.email), null);
  assert.equal(await mailFor(people.other.email), null);

  const { token: boss } = await signIn(people.boss.email);
  const { token: admin } = await signIn(people.admin.email);
  const page = (token) => call('/platform/password-email', undefined, { token });
  const choose = (chosen, token = boss) => call('/platform/password-email', { chosen }, { method: 'PUT', token });
  assert.equal((await page(admin)).status, 403);
  assert.equal((await choose({ business: main.id, sender: 'info@main.test' }, admin)).status, 403);
  assert.equal((await call('/platform/password-email/test', { chosen: { business: main.id, sender: 'info@main.test' } }, { token: admin })).status, 403);
  const { passwordEmail } = await page(boss);
  assert.equal(passwordEmail.chosen, null);
  assert.deepEqual(passwordEmail.without, ['Without email']);
  assert.deepEqual(passwordEmail.choices, [
    { business: main.id, of: 'Main', email: 'info@main.test', name: 'JustConnect' },
    { business: main.id, of: 'Main', email: 'sales@main.test', name: 'Main' },
    { business: own.id, of: 'Own & Co', email: 'info@own.test', name: 'Own' },
  ]);
  assert.doesNotMatch(JSON.stringify(passwordEmail), /apiKey|xkeysib|v1:/);
  for (const wrong of [{ business: own.id, sender: 'info@main.test' }, { business: without.id, sender: 'x@y.test' }, { business: { $gt: '' }, sender: 'info@main.test' }, 'x']) assert.equal((await choose(wrong)).status, 400);

  // Tried out before it is saved: the same look, but no link that sets a password.
  const test = await call('/platform/password-email/test', { chosen: { business: main.id, sender: 'sales@main.test' } }, { token: boss });
  assert.deepEqual(test, { status: 200, to: people.boss.email });
  assert.equal(mails[0].key, KEYS.main);
  assert.deepEqual(mails[0].sender, { email: 'sales@main.test', name: 'Main' });
  assert.match(mails[0].subject, /^Test:/);
  assert.equal(linkIn(mails[0]), `${SITE}/`);
  assert.equal((await User.findById(people.boss._id).select('+resetHash')).resetHash, undefined);

  const saved = await choose({ business: main.id, sender: 'info@main.test' });
  assert.deepEqual(saved.passwordEmail.chosen, { business: main.id, sender: 'info@main.test' });
  for (const who of ['boss', 'other']) {
    const mail = await mailFor(people[who].email);
    assert.equal(mail.key, KEYS.main);
    assert.equal(mail.sender.email, 'info@main.test');
    assert.equal((await save(tokenIn(mail), 'After-2026!')).status, 200);
    assert.equal((await signIn(people[who].email, 'After-2026!')).status, 200);
  }
  const member = await person('agent', own);
  assert.equal((await mailFor(member.email)).key, KEYS.main, 'chosen for everyone');

  // That business disconnects its email: each one's own account sends again, and the page says so.
  await Business.updateOne({ _id: main._id }, { $set: { email: null } });
  const { token: again } = await signIn(people.boss.email, 'After-2026!');
  const now = (await page(again)).passwordEmail;
  assert.equal(now.chosen, null);
  assert.equal(now.lost, true);
  assert.equal((await mailFor(member.email)).key, KEYS.own);
  assert.equal((await choose(null, again)).passwordEmail.lost, false);
});

test('Brevo refusing or not answering changes nothing on the screen', async () => {
  const member = await person('agent', own);
  refuse = () => ({ status: 401, body: { code: 'unauthorized', message: 'Key not found' } });
  assert.equal(await mailFor(member.email), null);
  // Busy for a moment: tried again by itself.
  let busy = 1;
  refuse = () => { busy -= 1; return busy >= 0 ? { status: 429, body: {} } : null; };
  const mail = await mailFor(member.email);
  assert.equal((await open(tokenIn(mail))).status, 200);
  // A test tells the Super Admin what is wrong.
  const { token: boss } = await signIn(people.boss.email, 'After-2026!');
  refuse = () => ({ status: 402, body: { code: 'not_enough_credits', message: 'Insufficient credits' } });
  const test = await call('/platform/password-email/test', { chosen: { business: own.id, sender: 'info@own.test' } }, { token: boss });
  assert.equal(test.status, 409);
  assert.match(test.message, /no emails left/);
});

test('The link opens where it was asked from, and never on an address someone made up', async () => {
  const siteOf = async (origin) => { const member = await person('agent', own); return linkIn(await mailFor(member.email, { origin })).split('/#/')[0]; };
  assert.equal(await siteOf(SITE), SITE);
  assert.equal(await siteOf('http://localhost:5185'), 'http://localhost:5185', 'on the computer it runs on');
  assert.equal(await siteOf('https://evil.test'), SITE);
  assert.equal(await siteOf('https://leadflow-app-git-main-karanbehera844-7153.vercel.app'), SITE, 'a link that asks for a Vercel login');
  process.env.PUBLIC_API_URL = 'https://api.leadflow.test';
  try {
    assert.equal(await siteOf('http://localhost:5185'), SITE, 'the live server never points at a computer');
  } finally {
    delete process.env.PUBLIC_API_URL;
  }
});

test('One address can be asked for three times in half an hour, whether it has an account or not', async () => {
  const member = await person('agent', own);
  for (const email of [member.email, 'someone@else.test']) {
    for (let n = 0; n < 3; n += 1) assert.equal((await ask(email)).status, 200);
    const answer = await ask(email);
    assert.equal(answer.status, 429);
    assert.match(answer.message, /Look in your inbox and in Spam, or try again in (30|29) minutes\.$/);
    assert.equal((await ask(email, { from: '10.0.1.1' })).status, 429, 'also from somewhere else');
  }
});

test('One place can ask for 30 addresses an hour and try 40 wrong links in 15 minutes', async () => {
  for (let n = 0; n < 30; n += 1) assert.equal((await ask(`many${n}@else.test`)).status, 200);
  assert.equal((await ask('many30@else.test')).status, 429);
  assert.equal((await ask('many30@else.test', { from: '10.0.1.2' })).status, 200, 'others are not held up');

  const member = await person('agent', own);
  const token = tokenIn(await mailFor(member.email, { from: '10.0.1.2' }));
  for (let n = 0; n < 41; n += 1) assert.equal((await open(token)).status, 200, 'a good link is not counted');
  for (let n = 0; n < 40; n += 1) assert.equal((await open('wrong')).status, 410);
  const answer = await open(token);
  assert.equal(answer.status, 429);
  assert.match(answer.message, /Too many tries\. Try again in 1[45] minutes\./);
});

test('Changing the password while signed in works as before, and keeps the person signed in', async () => {
  const member = await person('agent', own);
  const { token } = await signIn(member.email);
  assert.equal((await call('/auth/password', { currentPassword: password, newPassword: 'changed-by-me' }, { token })).status, 200);
  assert.equal((await call('/auth/me', undefined, { token })).status, 200);
  assert.equal((await signIn(member.email, 'changed-by-me')).status, 200);
});
