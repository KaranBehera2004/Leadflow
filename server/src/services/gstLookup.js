import { findContacts, normalizeTaxpayer } from '../lib/gstin.js';
import { httpError } from '../lib/http.js';
import { decryptSecret } from '../lib/secrets.js';
import GstRecord from '../models/GstRecord.js';

// Business names and addresses for a GSTIN come from a GST data provider, chosen by the Super Admin in
// Platform → GST lookup: GSTINCheck (API key only), Cashfree (needs the server's IP on its allow-list),
// or any provider with a URL that answers in the GST network's format (lgnm, tradeNam, pradr…).
// A contact-only service (API Sathi's gstin-to-contact: { mobile, email, verified }) is fine too:
// then only the mobile numbers and email come back, and the name and address are typed by hand.
const GSTINCHECK_URL = 'https://sheet.gstincheck.co.in/check';

export function providerReady(gst = {}) {
  if (gst.provider === 'gstincheck') return Boolean(decryptSecret(gst.apiKey));
  if (gst.provider === 'cashfree') return Boolean(gst.clientId && decryptSecret(gst.clientSecret));
  if (gst.provider === 'custom') return Boolean(gst.url && (!gst.url.includes('{key}') || decryptSecret(gst.apiKey)));
  return false;
}

function requestFor(gstin, gst) {
  if (gst.provider === 'gstincheck') {
    // GET https://sheet.gstincheck.co.in/check/<API key>/<GSTIN>
    const key = encodeURIComponent(decryptSecret(gst.apiKey));
    return { url: `${GSTINCHECK_URL}/${key}/${encodeURIComponent(gstin)}`, init: { method: 'GET', headers: { Accept: 'application/json' } } };
  }
  if (gst.provider === 'cashfree') {
    const base = gst.environment === 'sandbox' ? 'https://sandbox.cashfree.com' : 'https://api.cashfree.com';
    return {
      url: `${base}/verification/gstin`,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-client-id': gst.clientId, 'x-client-secret': decryptSecret(gst.clientSecret) },
        body: JSON.stringify({ GSTIN: gstin }),
      },
    };
  }
  const key = decryptSecret(gst.apiKey);
  const fill = (template, encode) => String(template || '')
    .replaceAll('{gstin}', encode ? encodeURIComponent(gstin) : gstin)
    .replaceAll('{key}', encode ? encodeURIComponent(key) : key);
  const headers = { Accept: 'application/json' };
  if (gst.headerName) headers[gst.headerName] = fill(gst.headerValue || '{key}', false);
  const init = { method: gst.method === 'POST' ? 'POST' : 'GET', headers };
  if (init.method === 'POST') {
    headers['Content-Type'] = 'application/json';
    init.body = fill(gst.bodyTemplate || '{"gstin":"{gstin}"}', false);
  }
  return { url: fill(gst.url, true), init };
}

// The shape normalizeTaxpayer gives, with only the contacts filled in.
const CONTACT_ONLY = Object.freeze({
  contactOnly: true, legalName: '', tradeName: '', status: '', registeredOn: '', constitution: '', taxpayerType: '',
  natureOfBusiness: [], fullAddress: '', address: { line1: '', line2: '', city: '', district: '', state: '', pincode: '' },
});

export async function fetchTaxpayer(gstin, gst) {
  if (!providerReady(gst)) throw httpError(503, 'GST lookup is not set up yet. The Super Admin can add a provider in Platform → GST lookup.');
  const { url, init } = requestFor(gstin, gst);
  let response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(12000) });
  } catch (error) {
    throw httpError(502, error.name === 'TimeoutError' ? 'The GST service took too long to answer. Please try again.' : 'Could not reach the GST service.');
  }
  const body = await response.text();
  let reply = null;
  try { reply = JSON.parse(body); } catch { reply = null; }
  if (!response.ok) {
    const reason = reply?.message || reply?.error?.message || reply?.error || `status ${response.status}`;
    throw httpError(502, `The GST service refused the request (${String(reason).slice(0, 160)}).`, { raw: reply });
  }
  const data = reply ? normalizeTaxpayer(reply) : null;
  if (data && (data.legalName || data.tradeName)) return { data, raw: reply };
  const contacts = reply && typeof reply === 'object' ? findContacts(reply) : { phones: [], email: '' };
  if (contacts.phones.length || contacts.email) return { data: { ...CONTACT_ONLY, ...contacts }, raw: reply };
  // Some providers answer 200 with their own reason ("Invalid API key", "credits finished"): pass it on.
  const said = typeof reply?.message === 'string' ? reply.message.trim().slice(0, 140) : '';
  if (said) throw httpError(404, `No GST details came back: ${said}`, { raw: reply });
  if (reply?.verified === false) throw httpError(404, 'No mobile number or email is on GST records for this number.', { raw: reply });
  throw httpError(404, 'No GST record was found for this number.', { raw: reply });
}

// Cached answer when fresh enough, otherwise ask the provider and remember the answer.
export async function lookupTaxpayer(gstin, gst) {
  const cacheDays = Number(gst?.cacheDays ?? 30);
  if (cacheDays > 0) {
    const cached = await GstRecord.findOne({ gstin }).lean();
    if (cached && Date.now() - new Date(cached.fetchedAt).getTime() < cacheDays * 86400000) return { data: cached.data, cached: true };
  }
  const { data } = await fetchTaxpayer(gstin, gst);
  await GstRecord.updateOne({ gstin }, { $set: { data, provider: gst.provider, fetchedAt: new Date() } }, { upsert: true });
  return { data, cached: false };
}
