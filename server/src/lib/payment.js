import { str } from './http.js';

// "Bank information" on a quotation: how the customer pays (payment), and the account they pay into (bank).
// A business's own are in catalogSettings; a quotation can have payment lines of its own, never an account.

// What each holds, and how long it can be.
export const PAYMENT_LENGTHS = { mode: 60, terms: 300, validity: 80 };
export const BANK_LENGTHS = { accountName: 120, bankName: 120, accountNumber: 40, ifsc: 20, branch: 120, accountType: 40, upi: 330 };

/** Model fields for one of these sets. */
export const textFields = (lengths, defaults = {}) => Object.fromEntries(Object.entries(lengths)
  .map(([key, max]) => [key, { type: String, trim: true, maxlength: max, default: defaults[key] || '' }]));

const oneLine = (value, max) => str(String(value ?? '').replace(/\s+/g, ' '), max);
const pick = (lengths, input) => Object.fromEntries(Object.entries(lengths).map(([key, max]) => [key, oneLine(input?.[key], max)]));

export const pickPayment = (input) => pick(PAYMENT_LENGTHS, input);

/** The account, with its numbers as a bank reads them: no spaces, capital letters. */
export function pickBank(input) {
  const bank = pick(BANK_LENGTHS, input);
  bank.accountNumber = bank.accountNumber.replace(/[\s-]/g, '').toUpperCase();
  // The fifth character of every IFSC code is a zero, often typed as the letter O.
  bank.ifsc = bank.ifsc.replace(/\s/g, '').toUpperCase().replace(/^([A-Z]{4})O/, '$10');
  bank.upi = bank.upi.replace(/\s/g, '');
  return bank;
}

// Digits, sometimes after a few letters (a bank's virtual accounts), or an IBAN from abroad. Not a number with
// the bank's name typed after it.
const ACCOUNT_NUMBER = /^(?=.{6,34}$)(?:[A-Z]{0,10}\d{4,24}|[A-Z]{2}\d{2}[A-Z0-9]{8,30})$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI = /^[\w.-]{2,256}@[a-z][a-z0-9.-]{1,63}$/i;

/** What is wrong with an account (as pickBank gives it), in words, or ''. */
export function bankProblem({ accountNumber, ifsc, upi }) {
  if (accountNumber && !ACCOUNT_NUMBER.test(accountNumber)) return 'Check the account number: only the number, like 50200012345678.';
  if (ifsc && !IFSC.test(ifsc)) return 'Check the IFSC code: 11 characters, like HDFC0001234.';
  if (upi && !UPI.test(upi)) return 'Check the UPI ID: it looks like name@bank.';
  return '';
}
