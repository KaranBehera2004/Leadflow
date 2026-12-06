// npm run db:check — tries the MONGO_URI in server/.env and says plainly whether it works.
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { explainMongoError } from '../src/config/db.js';

dotenv.config();
const uri = process.env.MONGO_URI || '';

if (!uri) {
  console.error('✗ MONGO_URI is empty in server/.env.');
  process.exit(1);
}

const safe = uri.replace(/\/\/([^@/]+)@/, '//•••:•••@');
console.info(`Checking ${safe}`);

try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  const { host, name } = mongoose.connection;
  const collections = await mongoose.connection.db.listCollections().toArray();
  const atlas = /mongodb\.net$/i.test(host);
  console.info(`✓ Connected to database "${name}" on ${host}${atlas ? ' (MongoDB Atlas)' : ''}.`);
  console.info(`  It has ${collections.length} collection(s)${collections.length ? `: ${collections.map((c) => c.name).sort().join(', ')}` : ' — a fresh database; the app creates what it needs on first start'}.`);
  if (!atlas && /^(127\.0\.0\.1|localhost)$/i.test(host)) console.warn('  ! This is a local test database on this computer, not your real one. Put your Atlas connection string in MONGO_URI.');
  if (name === 'test') console.warn('  ! The database name is "test" because the connection string has none. Add one before the "?", e.g. …mongodb.net/flowdesk?retryWrites=true');
  await mongoose.disconnect();
} catch (error) {
  console.error(`✗ Could not connect: ${error.message}`);
  const hint = explainMongoError(error);
  if (hint) console.error(`  → ${hint}`);
  process.exit(1);
}
