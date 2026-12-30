// "Bank information" and the terms on a quotation: how the customer pays, the account they pay into, and a set of
// terms to start from. The server tidies and checks an account the same way (server/src/lib/payment.js).

export const PAYMENT_FIELDS = [
  { key: 'mode', label: 'Payment mode', max: 60, placeholder: 'e.g. Prepaid', choices: ['Prepaid', 'Postpaid'] },
  { key: 'terms', label: 'Payment terms', max: 300, placeholder: 'e.g. 100% advance payment', choices: ['100% advance payment', '50% advance, the rest before activation', 'Within 15 days of the invoice'] },
  { key: 'validity', label: 'Validity', max: 80, placeholder: 'e.g. 1 Year', choices: ['1 Year', '6 Months', '3 Months', '1 Month'], hint: 'How long the plan runs. The last date of the quotation itself is “Valid for”.' },
];

export const BANK_FIELDS = [
  { key: 'accountName', label: 'Account name', max: 120, wide: true },
  { key: 'bankName', label: 'Bank', max: 120, placeholder: 'e.g. HDFC Bank' },
  { key: 'branch', label: 'Branch', max: 120, placeholder: 'e.g. Hitech City, Hyderabad' },
  { key: 'accountNumber', label: 'Account number', max: 40, code: true, placeholder: 'e.g. 50200012345678' },
  { key: 'ifsc', label: 'IFSC code', max: 20, code: true, placeholder: 'e.g. HDFC0001234' },
  { key: 'accountType', label: 'Account type', max: 40, placeholder: 'e.g. Current account', choices: ['Current account', 'Savings account'] },
  { key: 'upi', label: 'UPI ID', max: 330, code: true, placeholder: 'e.g. name@bank' },
];

const only = (fields, values) => Object.fromEntries(fields.map(({ key }) => [key, values?.[key] || '']));
/** What a business's quotations say about paying: { payment, bank, bankDetails }, with every field filled in. */
export const bankInformationOf = (business) => {
  const { payment, bank, bankDetails } = business.catalogSettings || {};
  return { payment: only(PAYMENT_FIELDS, payment), bank: only(BANK_FIELDS, bank), bankDetails: bankDetails || '' };
};
export const paymentOf = (values) => only(PAYMENT_FIELDS, values);

/** The fields that have something in them, to read: [{ label, value, wide }]. */
export const filledRows = (fields, values) => fields.filter(({ key }) => values?.[key]).map(({ key, label, wide }) => ({ label, value: values[key], wide }));

/** The account as a bank reads it: no spaces in its numbers, capital letters. */
export function cleanBank(bank) {
  const text = (value) => String(value || '').replace(/\s+/g, ' ').trim();
  const out = Object.fromEntries(Object.entries(bank).map(([key, value]) => [key, text(value)]));
  out.accountNumber = out.accountNumber.replace(/[\s-]/g, '').toUpperCase();
  // The fifth character of every IFSC code is a zero, often typed as the letter O.
  out.ifsc = out.ifsc.replace(/\s/g, '').toUpperCase().replace(/^([A-Z]{4})O/, '$10');
  out.upi = out.upi.replace(/\s/g, '');
  return out;
}

const ACCOUNT_NUMBER = /^(?=.{6,34}$)(?:[A-Z]{0,10}\d{4,24}|[A-Z]{2}\d{2}[A-Z0-9]{8,30})$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI = /^[\w.-]{2,256}@[a-z][a-z0-9.-]{1,63}$/i;

/** What is wrong with an account, by field: {} when nothing is. */
export function bankProblems(bank) {
  const { accountNumber, ifsc, upi } = cleanBank(bank);
  const problems = {};
  if (accountNumber && !ACCOUNT_NUMBER.test(accountNumber)) problems.accountNumber = 'Only the number, like 50200012345678.';
  if (ifsc && !IFSC.test(ifsc)) problems.ifsc = 'An IFSC code has 11 characters, like HDFC0001234.';
  if (upi && !UPI.test(upi)) problems.upi = 'A UPI ID looks like name@bank.';
  return problems;
}

/** Terms to start from, matching how the customer pays and where the business is. */
export function readyTerms({ payment, city } = {}) {
  const later = /post|credit|after|later/i.test(payment?.mode || '');
  return [
    'Prices are in Indian Rupees (INR). GST is charged as shown above.',
    later ? 'Payment is due as stated under Bank information.' : 'Payment is due as stated under Bank information. The service starts after the payment is received.',
    'The validity starts on the day the service is activated.',
    'Usage charges, if any, are billed at the rates in this quotation.',
    'The amount paid is not refundable once the service is activated.',
    'Taxes or government charges that change later apply as on the invoice date.',
    city && `Disputes are subject to the courts in ${city}.`,
  ].filter(Boolean).map((line, index) => `${index + 1}. ${line}`).join('\n');
}
