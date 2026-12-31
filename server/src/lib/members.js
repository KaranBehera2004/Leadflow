import { badRequest, str } from './http.js';
import { mobileNumber, mobileProblem } from './phone.js';
import User from '../models/User.js';

// What everyone in LeadFlow must have, wherever it is typed (Team, My profile, a new business's first admin).

const EMAIL = /^\S+@\S+\.\S+$/;

export function mobileFrom(value, missing) {
  const problem = mobileProblem(value, missing);
  if (problem) throw badRequest(problem);
  return mobileNumber(value);
}

/** The email ID someone signs in with, free to use. user: who changes it, on a change. */
export async function signInEmail(value, user) {
  const email = str(value, 160).toLowerCase();
  if (!email) throw badRequest('Enter the email ID.');
  if (!EMAIL.test(email)) throw badRequest('Enter a valid email address.');
  if (email !== user?.email && await User.exists({ email, _id: { $ne: user?._id } })) throw badRequest('Another account already uses this email address.');
  return email;
}
