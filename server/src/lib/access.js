import Lead from '../models/Lead.js';
import { quotationSettingsOf } from './business.js';

// Who may see and change what, inside one business. Business Admin = everything in the business,
// Operational Manager = their reporting team; legacy Admin = all leads/customers; Agent = their own.
// The Business Admin can widen agents' access in Settings → Access rules.

export const isSuper = (user) => user?.role === 'super_admin';
export const isOwner = (user) => ['super_admin', 'business_admin'].includes(user?.role);
export const isManager = (user) => ['super_admin', 'business_admin', 'operational_manager', 'admin'].includes(user?.role);
export const teamIds = (req) => req.teamUserIds || [req.user._id];
const onTeam = (req, id) => teamIds(req).some((member) => sameId(member, id));

const sameId = (a, b) => Boolean(a) && Boolean(b) && String(a?._id || a) === String(b?._id || b);
const rule = (req, key) => req.business?.rules?.[key] === true;

export function leadScope(req) {
  const filter = { business: req.business._id };
  if (req.user.role === 'agent' && !rule(req, 'agentsSeeAllLeads')) filter.$or = [{ assignedTo: req.user._id }, { createdBy: req.user._id }];
  if (req.user.role === 'operational_manager') filter.$or = [
    { assignedTo: { $in: teamIds(req) } }, { createdBy: { $in: teamIds(req) } }, { 'discountApproval.requestedBy': { $in: teamIds(req) } },
  ];
  return filter;
}

const ownsLead = (req, lead) => sameId(lead.assignedTo, req.user._id) || sameId(lead.createdBy, req.user._id);

export function canSeeLead(req, lead) {
  if (!sameId(lead.business, req.business._id)) return false;
  if (req.user.role === 'operational_manager') return onTeam(req, lead.assignedTo) || onTeam(req, lead.createdBy) || onTeam(req, lead.discountApproval?.requestedBy);
  return req.user.role !== 'agent' || rule(req, 'agentsSeeAllLeads') || ownsLead(req, lead);
}

export const canEditLead = (req, lead) => canSeeLead(req, lead) && (req.user.role !== 'agent' || ownsLead(req, lead));

export async function customerScope(req) {
  const filter = { business: req.business._id };
  if ((req.user.role === 'agent' && !rule(req, 'agentsSeeAllCustomers')) || req.user.role === 'operational_manager') {
    const throughLeads = await Lead.distinct('customer', leadScope(req));
    const ids = req.user.role === 'operational_manager' ? teamIds(req) : [req.user._id];
    filter.$or = [{ owner: { $in: ids } }, { createdBy: { $in: ids } }, { _id: { $in: throughLeads } }];
  }
  return filter;
}

async function agentReachesCustomer(req, customer) {
  if (onTeam(req, customer.owner) || onTeam(req, customer.createdBy)) return true;
  return Boolean(await Lead.exists({ ...leadScope(req), customer: customer._id }));
}

export async function canSeeCustomer(req, customer) {
  if (!sameId(customer.business, req.business._id)) return false;
  if (req.user.role === 'operational_manager') return agentReachesCustomer(req, customer);
  if (req.user.role !== 'agent' || rule(req, 'agentsSeeAllCustomers')) return true;
  return agentReachesCustomer(req, customer);
}

export async function canEditCustomer(req, customer) {
  if (!sameId(customer.business, req.business._id)) return false;
  return !['agent', 'operational_manager'].includes(req.user.role) || agentReachesCustomer(req, customer);
}

/** Whether a quotation this person finalises must first be approved by the Business Admin (the switch on the Quotations page). */
export function quotationNeedsApproval(req) {
  const { approval } = quotationSettingsOf(req.business);
  if (approval === 'none' || isOwner(req.user)) return false;
  return approval === 'all' || req.user.role === 'agent';
}

/** The approval as it is right now. It goes with a quotation, as it can be switched while someone has one open. */
export const approvalNow = (req) => ({ needed: quotationNeedsApproval(req), off: quotationSettingsOf(req.business).approval === 'none' });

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
    canReviewDiscounts: isOwner(req.user) || req.user.role === 'operational_manager',
    quotationNeedsApproval: quotationNeedsApproval(req),
  };
}
