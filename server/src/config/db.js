import mongoose from 'mongoose';

// Plain-language hints for the errors people hit when moving to MongoDB Atlas.
export function explainMongoError(error) {
  const text = `${error?.name || ''} ${error?.message || ''} ${error?.code || ''}`;
  if (/querySrv|ENOTFOUND|EREFUSED|ESERVFAIL/i.test(text)) {
    return 'The database address could not be looked up. Check the cluster name in MONGO_URI. If it is right, your network may block "mongodb+srv" look-ups: try another network or DNS (for example 8.8.8.8), or use Atlas → Connect → Drivers → the older "standard connection string".';
  }
  if (/bad auth|Authentication failed|auth.*fail/i.test(text)) {
    return 'MongoDB refused the username or password in MONGO_URI. Check the database user in Atlas → Database Access, and if the password has symbols like @ # % / : write them URL-encoded (for example @ becomes %40).';
  }
  if (/ECONNREFUSED/i.test(text) && /127\.0\.0\.1|localhost/i.test(text)) {
    return 'No MongoDB is running on this computer. Use your MongoDB Atlas connection string in MONGO_URI instead.';
  }
  if (/Server selection timed out|ETIMEDOUT|whitelist|not authorized to access|IP/i.test(text)) {
    return 'MongoDB did not answer in time. In Atlas → Network Access, allow this computer\'s IP address (or the hosting server\'s), and check the cluster is not paused.';
  }
  if (/Invalid scheme|URI must|Invalid connection string/i.test(text)) {
    return 'MONGO_URI is not a valid connection string. It should start with mongodb+srv:// (Atlas) or mongodb://';
  }
  return '';
}

export async function connectDatabase() {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('MONGO_URI is missing. Put your MongoDB Atlas connection string in server/.env (see README → Real MongoDB).');
  mongoose.set('strictQuery', true);
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  } catch (error) {
    const hint = explainMongoError(error);
    throw new Error(hint ? `${error.message}\n  → ${hint}` : error.message);
  }
  const { host, name } = mongoose.connection;
  const where = /mongodb\.net$/i.test(host) ? 'MongoDB Atlas' : /^(127\.0\.0\.1|localhost)$/i.test(host) ? 'a MongoDB on this computer' : host;
  console.info(`MongoDB connected: database "${name}" on ${where}`);
  if (/^(127\.0\.0\.1|localhost)$/i.test(host)) console.warn('  Note: this is a local test database. For real use put your MongoDB Atlas connection string in MONGO_URI.');
}
