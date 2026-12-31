// The rule for a password chosen through "Forgot password?", the same as in the WhatsApp app. The server
// has the same file (server/src/lib/passwordRule.js) and checks it again: change both together.

export const PASSWORD_MAX = 64;
export const PASSWORD_RULE = `8 to ${PASSWORD_MAX} characters, with an uppercase letter, a lowercase letter, a number and a special character (for example ! @ # $ %).`;

const NEEDS = [
  [/.{8}/s, 'at least 8 characters'],
  [/[A-Z]/, 'an uppercase letter'],
  [/[a-z]/, 'a lowercase letter'],
  [/[0-9]/, 'a number'],
  [/[^A-Za-z0-9\s]/, 'a special character (for example ! @ # $ %)'],
];

/** What this password still needs, in words, or '' when it follows the rule. */
export function passwordProblem(password) {
  const text = typeof password === 'string' ? password : '';
  if (!text) return 'Type a new password.';
  if (text.length > PASSWORD_MAX) return `Use a password of up to ${PASSWORD_MAX} characters.`;
  const missing = NEEDS.filter(([test]) => !test.test(text)).map(([, words]) => words);
  if (!missing.length) return '';
  return `The password needs ${missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}` : missing[0]}.`;
}
