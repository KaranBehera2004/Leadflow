import { pickAddress } from './business.js';
import { cleanGstin, inspectGstin } from './gstin.js';
import { badRequest, cleanList, httpError, str } from './http.js';
import { canSeeCustomer, isManager, teamIds } from './access.js';
import Customer from '../models/Customer.js';
import User from '../models/User.js';

const TEXT_FIELDS = {
  companyName: 160, contactName: 120, designation: 80, phone: 20, altPhone: 20, whatsapp: 20, email: 160, website: 200,
  industry: 80, legalName: 200, tradeName: 200, pan: 10, constitution: 80, gstStatus: 40, gstRegisteredOn: 20,
  taxpayerType: 60, source: 60, notes: 4000,
};

const validPhone = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
};
const lastTen = (value) => String(value || '').replace(/\D/g, '').slice(-10);

export const MAX_BUSINESS_NUMBERS = 10;

// The business's other numbers: empty rows dropped, the same number kept once.
function cleanNumbers(list) {
  const out = [];
  for (const entry of Array.isArray(list) ? list : []) {
    const number = str(entry?.number, 20);
    if (!number) continue;
    const label = str(entry?.label, 40);
    if (!validPhone(number)) throw badRequest(`Enter a valid number${label ? ` for “${label}”` : ''} under Business numbers, or remove it.`);
    if (!out.some((item) => lastTen(item.number) === lastTen(number))) out.push({ number, label });
  }
  if (out.length > MAX_BUSINESS_NUMBERS) throw badRequest(`Add up to ${MAX_BUSINESS_NUMBERS} business numbers.`);
  return out;
}

// partial = an edit, where only the fields sent are checked.
export function cleanCustomer(input = {}, { partial = false } = {}) {
  const out = {};
  for (const [key, max] of Object.entries(TEXT_FIELDS)) if (input[key] !== undefined) out[key] = str(input[key], max);
  if (out.email !== undefined) out.email = out.email.toLowerCase();
  if (out.pan !== undefined) out.pan = out.pan.toUpperCase();
  if (input.gstin !== undefined) {
    const raw = cleanGstin(input.gstin);
    if (raw) {
      const check = inspectGstin(raw);
      if (!check.valid) throw badRequest(`GST number: ${check.message}`);
      out.gstin = check.gstin;
      if (!out.pan && check.pan && !partial) out.pan = check.pan;
    } else {
      out.gstin = '';
    }
  }
  if (input.phones !== undefined) out.phones = cleanNumbers(input.phones);
  if (input.natureOfBusiness !== undefined) out.natureOfBusiness = cleanList(input.natureOfBusiness, { max: 10, length: 80 });
  if (input.address !== undefined) out.address = pickAddress(input.address);
  if (input.type !== undefined) out.type = input.type === 'customer' ? 'customer' : 'prospect';
  if (input.gstSource !== undefined) out.gstSource = ['provider', 'customer', 'manual'].includes(input.gstSource) ? input.gstSource : '';

  if ((!partial || out.contactName !== undefined) && !out.contactName) throw badRequest('Enter the contact person\'s name.');
  if ((!partial || out.phone !== undefined) && !validPhone(out.phone)) throw badRequest('Enter a valid mobile number.');
  if (out.altPhone && !validPhone(out.altPhone)) throw badRequest('Enter a valid alternate number, or leave it empty.');
  if (out.whatsapp && !validPhone(out.whatsapp)) throw badRequest('Enter a valid WhatsApp number, or leave it empty.');
  if (out.email && !/^\S+@\S+\.\S+$/.test(out.email)) throw badRequest('Enter a valid email address, or leave it empty.');
  if (out.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(out.pan)) throw badRequest('Enter a valid PAN (like ABCDE1234F), or leave it empty.');
  return out;
}

// Managers may hand a record to any active team member; agents always own what they create.
// The Super Admin is not a member of the business, so what it creates without an owner stays unassigned.
export async function resolveOwner(req, requested) {
  if (requested && isManager(req.user)) {
    if (req.user.role === 'operational_manager' && !teamIds(req).some((id) => String(id) === String(requested))) throw badRequest('Choose a member of your own team.');
    const member = await User.findOne({ _id: requested, business: req.business._id, isActive: true }).select('_id');
    if (!member) throw badRequest('Choose an active member of this business.');
    return member._id;
  }
  return req.user.role === 'super_admin' ? null : req.user._id;
}

export async function duplicateGstinError(req, gstin, exceptId) {
  if (!gstin) return null;
  const existing = await Customer.findOne({ business: req.business._id, gstin, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }).populate('owner createdBy', 'firstName lastName');
  if (!existing) return null;
  const visible = await canSeeCustomer(req, existing);
  const ownerUser = existing.owner || existing.createdBy;
  const owner = [ownerUser?.firstName, ownerUser?.lastName].filter(Boolean).join(' ');
  return httpError(409, `GSTIN ${gstin} is already saved for ${existing.displayName}${visible ? '' : ` (owned by ${owner || 'another team member'})`}.`, {
    existingCustomer: { _id: visible ? existing._id : null, name: existing.displayName, owner, visible },
  });
}

export async function createCustomer(req, input, ownerId) {
  const data = cleanCustomer(input);
  const duplicate = await duplicateGstinError(req, data.gstin);
  if (duplicate) throw duplicate;
  return Customer.create({ ...data, business: req.business._id, owner: ownerId, createdBy: req.user._id, updatedBy: req.user._id });
}
