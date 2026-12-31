// The rule for a team member’s mobile number. The screens have the same file (client/src/lib/phone.js) and
// the server checks it again: change both together.

export const MOBILE_HINT = '10 digits for India, or the number with its country code (+…).';

/** The number as it is kept: 10 digits for India, + and the country code for others. '' when it is not a mobile number. */
export function mobileNumber(value) {
  const typed = String(value ?? '').trim();
  const digits = typed.replace(/\D/g, '');
  if (/[a-z]/i.test(typed)) return '';
  if (typed.startsWith('+') && !digits.startsWith('91')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : '';
  const indian = digits.replace(/^(?:91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(indian) ? indian : '';
}

/** What is wrong with a number someone typed, in words, or '' when it is right. */
export const mobileProblem = (value, missing = 'Enter the mobile number.') => (!String(value ?? '').trim() ? missing
  : mobileNumber(value) ? '' : `This is not a mobile number. Enter ${MOBILE_HINT}`);
