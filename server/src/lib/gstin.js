// GSTIN checks that need no outside service: format, check digit, state and PAN.
// client/src/lib/gstin.js is a copy of this file — change both together.

export const GST_STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '25': 'Daman and Diu', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra',
  '28': 'Andhra Pradesh (before 2014)', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala',
  '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh',
  '38': 'Ladakh', '97': 'Other Territory', '99': 'Centre Jurisdiction',
};

export const INDIAN_STATES = [...new Set(Object.entries(GST_STATES)
  .filter(([code]) => !['25', '28', '97', '99'].includes(code))
  .map(([, name]) => name))].sort();

// The 4th character of a PAN says what kind of holder it is.
const PAN_HOLDERS = {
  P: 'Individual / Proprietorship', C: 'Company', H: 'Hindu Undivided Family', F: 'Firm / LLP',
  A: 'Association of Persons', T: 'Trust', B: 'Body of Individuals', L: 'Local Authority',
  J: 'Artificial Juridical Person', G: 'Government',
};

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const cleanGstin = (value = '') => String(value).toUpperCase().replace(/[^0-9A-Z]/g, '');

export function gstinCheckDigit(first14) {
  let sum = 0;
  for (let index = 0; index < 14; index += 1) {
    const product = CHARS.indexOf(first14[index]) * (index % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}

export function inspectGstin(value) {
  const gstin = cleanGstin(value);
  const result = { gstin, valid: false, complete: gstin.length === 15, message: '' };
  if (!gstin) return { ...result, message: 'Enter a GST number.' };
  if (gstin.length !== 15) return { ...result, message: `A GSTIN has 15 characters — this has ${gstin.length}.` };
  if (!/^\d{2}[A-Z0-9]{10}[0-9A-Z]{3}$/.test(gstin)) return { ...result, message: 'This does not look like a GSTIN.' };
  const stateCode = gstin.slice(0, 2);
  const state = GST_STATES[stateCode];
  if (!state) return { ...result, message: `State code ${stateCode} does not exist.` };
  if (gstinCheckDigit(gstin.slice(0, 14)) !== gstin[14]) return { ...result, stateCode, state, message: 'The last character does not match — please check the number for a typo.' };
  const pan = gstin.slice(2, 12);
  const panValid = /^[A-Z]{5}\d{4}[A-Z]$/.test(pan);
  return {
    ...result,
    valid: true,
    stateCode,
    state,
    pan: panValid ? pan : '',
    holderType: panValid ? PAN_HOLDERS[pan[3]] || '' : '',
    registrationNumber: gstin[12],
    message: 'Valid GSTIN',
  };
}

// Providers answer in one of two shapes: the GST network's own (lgnm, tradeNam, pradr.addr…), used by
// most GSPs, or Cashfree's (legal_name_of_business, principal_place_split_address…). Find the record
// wherever it sits in the reply and turn it into one shape.
const NAME_KEYS = ['lgnm', 'tradeNam', 'legal_name_of_business', 'trade_name_of_business', 'legalName', 'tradeName', 'legal_name', 'trade_name'];

function findTaxpayer(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 6) return null;
  if (!Array.isArray(node) && NAME_KEYS.some((key) => typeof node[key] === 'string' && node[key].trim())) return node;
  for (const value of Object.values(node)) {
    const found = findTaxpayer(value, depth + 1);
    if (found) return found;
  }
  return null;
}

const textOf = (value) => (value === undefined || value === null ? '' : String(value).trim());

function isoDate(value) {
  const raw = textOf(value);
  const dmy = raw.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : raw;
}

// Some paid services also send the phone numbers and email registered with GST. They can sit
// anywhere in the reply (data.mobile, contact_details.principal.mobile…), so look everywhere.
// Masked values (98XXXXXX10, ab***@x.com) are left out.
const PHONE_KEYS = new Set(['mobile', 'mobile_number', 'mobilenumber', 'mobile_no', 'mobileno', 'mob', 'mb', 'phone', 'phone_number', 'phonenumber', 'contact_number', 'contactnumber', 'mobiles', 'mobile_numbers', 'phones', 'phone_numbers']);
const EMAIL_KEYS = new Set(['email', 'email_id', 'emailid', 'email_address', 'emailaddress', 'em', 'emails', 'email_ids']);

function cleanPhone(value) {
  const raw = textOf(value);
  if (!raw || /[x*•]/i.test(raw)) return '';
  let number = raw.replace(/\D/g, '');
  if (number.length === 12 && number.startsWith('91')) number = number.slice(2);
  if (number.length === 11 && number.startsWith('0')) number = number.slice(1);
  return number.length >= 10 && number.length <= 13 ? number : '';
}

function cleanEmail(value) {
  const raw = textOf(value).toLowerCase();
  return /^[^\s@*]+@[^\s@*]+\.[a-z]{2,}$/.test(raw) ? raw : '';
}

/** Phone numbers (up to 5) and the first email anywhere in a provider's reply. */
export function findContacts(reply) {
  const phones = [];
  const emails = [];
  const take = (list, clean, value) => {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item && typeof item === 'object') continue;
      for (const piece of String(item ?? '').split(/[,;/]|\s+or\s+/)) {
        const cleaned = clean(piece);
        if (cleaned && !list.includes(cleaned)) list.push(cleaned);
      }
    }
  };
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    for (const [key, value] of Object.entries(node)) {
      const name = key.toLowerCase();
      if (PHONE_KEYS.has(name)) take(phones, cleanPhone, value);
      else if (EMAIL_KEYS.has(name)) take(emails, cleanEmail, value);
      if (value && typeof value === 'object') walk(value, depth + 1);
    }
  };
  walk(reply, 0);
  return { phones: phones.slice(0, 5), email: emails[0] || '' };
}

export function normalizeTaxpayer(reply) {
  const record = findTaxpayer(reply);
  if (!record) return null;
  const pick = (...keys) => {
    for (const key of keys) {
      const value = key.split('.').reduce((node, part) => node?.[part], record);
      if (textOf(value)) return textOf(value);
    }
    return '';
  };
  const addr = record.pradr?.addr || record.principal_place_split_address || record.principalPlaceOfBusiness?.address || {};
  const part = (...keys) => keys.map((key) => textOf(addr[key])).find(Boolean) || '';
  const fullAddress = pick('pradr.adr', 'principal_place_address', 'principal_address.address', 'address');
  const line1 = [part('flno', 'flat_number'), part('bno', 'building_number'), part('bnm', 'building_name')].filter(Boolean).join(', ');
  const street = part('st', 'street');
  const locality = part('loc', 'location', 'locality');
  const district = part('dst', 'district');
  const city = part('city') || locality || district;
  const nature = record.nba || record.nature_of_business_activities || record.nature_of_business || [];
  return {
    legalName: pick('lgnm', 'legal_name_of_business', 'legalName', 'legal_name'),
    tradeName: pick('tradeNam', 'trade_name_of_business', 'tradeName', 'trade_name'),
    status: pick('sts', 'gst_in_status', 'gstin_status', 'status'),
    registeredOn: isoDate(pick('rgdt', 'date_of_registration', 'registration_date', 'registrationDate')),
    constitution: pick('ctb', 'constitution_of_business', 'constitution'),
    taxpayerType: pick('dty', 'taxpayer_type', 'taxpayerType'),
    natureOfBusiness: (Array.isArray(nature) ? nature : [nature]).map(textOf).filter(Boolean),
    fullAddress,
    ...findContacts(reply),
    address: {
      line1: line1 || (!street && !locality ? fullAddress : ''),
      line2: [street, locality !== city ? locality : ''].filter(Boolean).join(', '),
      city,
      district,
      state: part('stcd', 'state'),
      pincode: part('pncd', 'pincode'),
    },
  };
}
