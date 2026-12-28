import Platform from '../models/Platform.js';

// Where the internet reaches LeadFlow: Brevo reports there, and mail apps fetch the logo from there.

/** This server's own public address: set by hand, given by Render, or the one the request came in on. '' on someone's own computer. */
export function publicAddress(req) {
  const own = process.env.PUBLIC_API_URL || process.env.RENDER_EXTERNAL_URL || (req ? `${req.protocol}://${req.get('host')}` : '');
  const address = own.replace(/\/$/, '');
  return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(address) ? address : '';
}

/** Run when the server starts: the live one leaves its address in the database. */
export async function rememberAddress() {
  const address = publicAddress();
  if (address) await Platform.updateOne({ key: 'platform' }, { $set: { publicAddress: address } }, { upsert: true });
}

/** This server's address, else the live server's: it has the same database, so it can hand out what is saved here. */
export async function liveAddress(req) {
  return publicAddress(req) || (await Platform.findOne({ key: 'platform' }).select('publicAddress').lean())?.publicAddress || '';
}
