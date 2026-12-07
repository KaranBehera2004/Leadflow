import Lead from '../models/Lead.js';
import { quotationSettingsOf } from './business.js';

// Who may see and change what, inside one business. Business Admin = everything in the business,
// Admin = all leads and customers plus agents, Agent = their own leads and customers.
// The Business Admin can widen agents' access in Settings → Access rules.

export const isSuper = (user) => user?.role === 'super_admin';
export const isOwner = (user) => ['super_admin', 'business_admin'].includes(user?.role);
export const isManager = (user) => ['super_admin', 'business_admin', 'admin'].includes(user?.role);

const sameId = (a, b) => Boolean(a) && Boolean(b) && String(a?._id || a) === String(b?._id || b);
const rule = (req, key) => req.business?.rules?.[key] === true;

export function leadScope(req) {
  const filter = { business: req.business._id };
  if (req.user.role === 'agent' && !rule(req, 'agentsSeeAllLeads')) filter.$or = [{ assignedTo: req.user._id }, { createdBy: req.user._id }];
  return filter;
}

const ownsLead = (req, lead) => sameId(lead.assignedTo, req.user._id) || sameId(lead.createdBy, req.user._id);

export function canSeeLead(req, lead) {
  if (!sameId(lead.business, req.business._id)) return false;
  return req.user.role !== 'agent' || rule(req, 'agentsSeeAllLeads') || ownsLead(req, lead);
}

export const canEditLead = (req, lead) => canSeeLead(req, lead) && (req.user.role !== 'agent' || ownsLead(req, lead));

export async function customerScope(req) {
  const filter = { business: req.business._id };
  if (req.user.role === 'agent' && !rule(req, 'agentsSeeAllCustomers')) {
    const throughLeads = await Lead.distinct('customer', leadScope(req));
    filter.$or = [{ owner: req.user._id }, { createdBy: req.user._id }, { _id: { $in: throughLeads } }];
  }
  return filter;
}

async function agentReachesCustomer(req, customer) {
  if (sameId(customer.owner, req.user._id) || sameId(customer.createdBy, req.user._id)) return true;
  return Boolean(await Lead.exists({ ...leadScope(req), customer: customer._id }));
}

export async function canSeeCustomer(req, customer) {
  if (!sameId(customer.business, req.business._id)) return false;
  if (req.user.role !== 'agent' || rule(req, 'agentsSeeAllCustomers')) return true;
  return agentReachesCustomer(req, customer);
}

export async function canEditCustomer(req, customer) {
  if (!sameId(customer.business, req.business._id)) return false;
  return req.user.role !== 'agent' || agentReachesCustomer(req, customer);
}

/** Whether a quotation this person finalises must first be approved by the Business Admin (Quotation design → Approval). */
export function quotationNeedsApproval(req) {
  const { approval } = quotationSettingsOf(req.business);
  if (approval === 'none' || isOwner(req.user)) return false;
  return approval === 'all' || req.user.role === 'agent';
}

export const canEditPrices = (req) => isManager(req.user) || req.business?.rules?.agentsEditPrices !== false;
export const canExport = (req) => isSuper(req.user) || (req.business?.features?.export === true && (isManager(req.user) || rule(req, 'agentsExport')));
// Deleting a lead hides it from the business and hands it to the Super Admin (Deleted leads). The
// Business Admin may delete any lead; Admins any lead and Agents their own, unless the Business Admin
// has switched that off (rule teamDeletesLeads).
export const canDeleteLeads = (req) => isOwner(req.user) || req.business?.rules?.teamDeletesLeads !== false;
export const canDeleteLead = (req, lead) => canDeleteLeads(req) && canEditLead(req, lead);

// What the signed-in person may do here, so the screens can hide what the server would refuse.
export function permissionsFor(req) {
  return {
    role: req.user.role,
    isOwner: isOwner(req.user),
    isManager: isManager(req.user),
    canEditPrices: canEditPrices(req),
    canExport: canExport(req),
    canDeleteLeads: canDeleteLeads(req),
    canManageCatalog: isOwner(req.user),
    canManageSettings: isOwner(req.user),
    canManageTeam: isManager(req.user),
    canAssign: isManager(req.user),
    canApproveQuotations: isOwner(req.user),
    quotationNeedsApproval: quotationNeedsApproval(req),
  };
}
