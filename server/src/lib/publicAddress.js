import Platform from '../models/Platform.js';

// Where the internet reaches LeadFlow: its server (Brevo reports there, and mail apps fetch the logo from
// there) and its screens (which sites may call the API, and where the button in an email goes).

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

// Which sites may call the API. CLIENT_URL lists them (comma-separated; a trailing "/" or capitals
// are fine). Every Vercel address of the LeadFlow project (production, branch and per-deployment
// links) and a screen running on this computer are allowed as well, so opening the app from another
// of its links never shows "The server is not reachable". Sign-in uses a bearer token, not cookies,
// so allowing a site does not let it act for anyone.
const cleanOrigin = (origin) => String(origin || '').trim().replace(/\/+$/, '').toLowerCase();
const listedSites = () => (process.env.CLIENT_URL || 'https://leadflow-app-git-main-karanbehera844-7153.vercel.app').split(',').map(cleanOrigin).filter(Boolean);
const PROJECT_SITES = /^https:\/\/leadflow[a-z0-9-]*-karanbehera844-7153\.vercel\.app$/;
const THIS_COMPUTER = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
export const originAllowed = (origin) => {
  const site = cleanOrigin(origin);
  return !site || listedSites().includes(site) || PROJECT_SITES.test(site) || THIS_COMPUTER.test(site);
};

// Where everyone can open the app. Vercel's links to a branch or to one deployment (PROJECT_SITES) ask for
// a Vercel login first, so an email never points at those, nor at someone's own computer.
const HOME = 'https://leadflow-app-livid.vercel.app';
const opensForAll = (site) => site.startsWith('https://') && originAllowed(site) && !PROJECT_SITES.test(site);

/** The address of the screens, for a button in an email: the site this request came from, else one in CLIENT_URL. */
export const siteAddress = (req) => [cleanOrigin(req.get('origin')), ...listedSites()].find(opensForAll) || HOME;

/**
 * Where the link of "Forgot password?" opens: the screens it was asked from. When LeadFlow runs on someone's own
 * computer that is there too, so it can be tried out; the live server never sends anyone to such an address.
 */
export function askedFrom(req) {
  const origin = cleanOrigin(req.get('origin'));
  return THIS_COMPUTER.test(origin) && !publicAddress(req) ? origin : siteAddress(req);
}
