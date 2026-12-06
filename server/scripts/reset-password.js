// npm run reset-password -- someone@example.com
// Sets a new password for an account in the database named by MONGO_URI in server/.env. For when the
// Super Admin has forgotten theirs (nobody above them can reset it in the app).
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import User from '../src/models/User.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) }); // server/.env, from any folder
const email = String(process.argv[2] || '').trim().toLowerCase();
const uri = process.env.MONGO_URI || '';

if (!email) {
  console.error('Give the account email, e.g.  npm run reset-password -- admin@flowdesk.local');
  process.exit(1);
}
if (!uri) {
  console.error('MONGO_URI is empty in server/.env.');
  process.exit(1);
}

await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
const { name, host } = mongoose.connection;
const user = await User.findOne({ email });
if (!user) {
  const emails = (await User.find({}, 'email role').lean()).map((item) => `${item.email} (${item.role})`);
  console.error(`No account with ${email} in database "${name}" on ${host}.`);
  if (emails.length) console.error(`Accounts there: ${emails.join(', ')}`);
  await mongoose.disconnect();
  process.exit(1);
}

console.info(`Account: ${user.email} (${user.role}) in database "${name}" on ${host}.`);
console.info('The password shows on screen as you type it. Use at least 8 characters.');
// Read answers through the line iterator: it queues lines, so pasted or piped input is not lost.
const ask = readline.createInterface({ input: process.stdin, output: process.stdout });
const lines = ask[Symbol.asyncIterator]();
const prompt = async (text) => {
  ask.setPrompt(text);
  ask.prompt();
  const { value, done } = await lines.next();
  return done ? '' : value;
};
const first = await prompt('New password: ');
const second = await prompt('Type it again: ');
ask.close();

if (first.length < 8) {
  console.error('Not changed: the password needs at least 8 characters.');
  process.exitCode = 1;
} else if (first !== second) {
  console.error('Not changed: the two passwords are different.');
  process.exitCode = 1;
} else {
  user.password = first; // the model hashes it on save
  await user.save();
  console.info(`✓ Password changed. Sign in as ${user.email} with the new password.`);
  if (!user.isActive) console.warn('  ! This account is switched off, so it still cannot sign in until it is switched on again under Team.');
}
await mongoose.disconnect();
