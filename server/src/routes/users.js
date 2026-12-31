import { Router } from 'express';
import { BUSINESS_ROLES } from '../config/defaults.js';
import { protect, workspace } from '../middleware/auth.js';
import { isManager, teamIds } from '../lib/access.js';
import { resolveOwner } from '../lib/customers.js';
import { badRequest, forbidden, isId, notFound, str, wrap } from '../lib/http.js';
import { changeNewLeadCc } from '../lib/leadEmail.js';
import { mobileFrom, signInEmail } from '../lib/members.js';
import { photoBody, pictureOf, removeOwnPhoto, removePhotosOf, saveOwnPhoto } from '../lib/photos.js';
import { personName } from '../lib/quotation.js';
import Customer from '../models/Customer.js';
import Lead from '../models/Lead.js';
import User from '../models/User.js';

const router = Router();
router.use(protect, workspace);

// Business Admins manage every role; Operational Managers manage only their own Agents.
const rolesManagedBy = (user) => (['super_admin', 'business_admin'].includes(user.role) ? BUSINESS_ROLES : ['admin', 'operational_manager'].includes(user.role) ? ['agent'] : []);

// The member named in the address, if the signed-in person may change or delete them.
async function manageableMember(req, verb) {
  if (!isId(req.params.id)) throw notFound('Team member not found.');
  const user = await User.findOne({ _id: req.params.id, business: req.business._id, deletedAt: null });
  if (!user) throw notFound('Team member not found.');
  if (req.user.role === 'operational_manager' && String(user.reportsTo) !== String(req.user._id)) throw forbidden('You can manage only your own team members.');
  if (!rolesManagedBy(req.user).includes(user.role)) throw forbidden(req.user.role === 'admin' ? `Admins can ${verb} Agents only.` : `You cannot ${verb} this team member.`);
  return user;
}

// Agents / Employees who report to this manager (inactive ones too; deleted ones are gone from the team).
const reportsOf = (req, user) => (user.role === 'operational_manager'
  ? User.countDocuments({ business: req.business._id, reportsTo: user._id, role: 'agent', deletedAt: null })
  : Promise.resolve(0));

async function reportingManager(req, role, requested, current = null) {
  if (role !== 'agent') return null;
  const id = req.user.role === 'operational_manager' ? req.user._id : requested === undefined ? current : requested;
  if (!id) throw badRequest('Choose an Operational Manager for this Agent / Employee. Add a manager first.');
  if (!isId(id) || !(await User.exists({ _id: id, business: req.business._id, role: 'operational_manager', isActive: true }))) {
    throw badRequest('Choose an active Operational Manager from this business.');
  }
  return id;
}

async function memberStats(businessId) {
  const rows = await Lead.aggregate([
    { $match: { business: businessId, assignedTo: { $ne: null } } },
    {
      $group: {
        _id: '$assignedTo',
        open: { $sum: { $cond: [{ $eq: ['$status', 'open'] }, 1, 0] } },
        openValue: { $sum: { $cond: [{ $eq: ['$status', 'open'] }, '$value', 0] } },
        won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
        wonValue: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, '$value', 0] } },
      },
    },
  ]);
  return Object.fromEntries(rows.map((row) => [String(row._id), { open: row.open, openValue: row.openValue, won: row.won, wonValue: row.wonValue }]));
}

router.get('/', wrap(async (req, res) => {
  // Agents only get names and photos, for showing who owns what.
  if (!isManager(req.user)) {
    const users = await User.find({ business: req.business._id, isActive: true }).select('firstName lastName role photo').sort({ firstName: 1 });
    return res.json({ users });
  }
  const [users, stats] = await Promise.all([
    User.find({ business: req.business._id, deletedAt: null, ...(req.user.role === 'operational_manager' ? { _id: { $in: teamIds(req) } } : {}) }).sort({ isActive: -1, firstName: 1, lastName: 1 }),
    memberStats(req.business._id),
  ]);
  return res.json({
    users: users.map((user) => ({ ...user.toJSON(), stats: stats[String(user._id)] || { open: 0, openValue: 0, won: 0, wonValue: 0 } })),
    limit: req.business.limits?.users,
    activeCount: await User.countDocuments({ business: req.business._id, isActive: true }),
    managers: await User.find({ business: req.business._id, role: 'operational_manager', isActive: true,
      ...(req.user.role === 'operational_manager' ? { _id: req.user._id } : {}) }).select('firstName lastName role photo'),
    manageableRoles: rolesManagedBy(req.user),
  });
}));

router.post('/', wrap(async (req, res) => {
  const role = req.body.role || 'agent';
  if (!rolesManagedBy(req.user).includes(role)) throw forbidden(req.user.role === 'admin' ? 'Admins can add Agents only.' : 'You cannot add team members.');
  const firstName = str(req.body.firstName, 60);
  const password = String(req.body.password || '');
  if (!firstName) throw badRequest('Enter the first name.');
  const email = await signInEmail(req.body.email);
  const phone = mobileFrom(req.body.phone);
  if (password.length < 8) throw badRequest('Use a password of at least 8 characters.');
  const active = await User.countDocuments({ business: req.business._id, isActive: true });
  if (active >= (req.business.limits?.users || 25)) throw badRequest(`This business has reached its limit of ${req.business.limits.users} active users. The Super Admin can raise it.`);
  const reportsTo = await reportingManager(req, role, req.body.reportsTo);
  const user = await User.create({ firstName, lastName: str(req.body.lastName, 60), email, phone, password, role, reportsTo, business: req.business._id });
  return res.status(201).json({ user });
}));

router.patch('/:id', wrap(async (req, res) => {
  const user = await manageableMember(req, 'change');
  const { email: emailBefore, isActive: activeBefore } = user;
  const manageable = rolesManagedBy(req.user);
  const self = String(user._id) === String(req.user._id);
  const { firstName, lastName, phone, role, isActive, password } = req.body;
  if (req.body.reportsTo && (role ?? user.role) !== 'agent') throw badRequest('Only Agents / Employees can be assigned to an Operational Manager.');
  if (user.role === 'operational_manager' && (isActive === false || (role !== undefined && role !== 'operational_manager'))
    && await reportsOf(req, user)) {
    throw badRequest('Move this manager\'s members to another Operational Manager before deactivating or changing their role.');
  }

  if (firstName !== undefined) {
    if (!str(firstName)) throw badRequest('The first name cannot be empty.');
    user.firstName = str(firstName, 60);
  }
  if (lastName !== undefined) user.lastName = str(lastName, 60);
  // The sign-in email. Sessions already open stay signed in; the next sign-in uses the new email.
  if (req.body.email !== undefined) user.email = await signInEmail(req.body.email, user);
  if (phone !== undefined) user.phone = mobileFrom(phone);
  if (role !== undefined && role !== user.role) {
    if (self) throw badRequest('You cannot change your own role.');
    if (!manageable.includes(role)) throw forbidden('You cannot give that role.');
  }
  if (isActive === false && self) throw badRequest('You cannot deactivate your own account.');

  const losesAdmin = user.role === 'business_admin' && user.isActive && ((role !== undefined && role !== 'business_admin') || isActive === false);
  if (losesAdmin && !(await User.exists({ business: req.business._id, role: 'business_admin', isActive: true, _id: { $ne: user._id } }))) {
    throw badRequest('A business needs at least one active Business Admin. Add another one first.');
  }
  if (isActive === true && !user.isActive) {
    const active = await User.countDocuments({ business: req.business._id, isActive: true });
    if (active >= (req.business.limits?.users || 25)) throw badRequest(`This business has reached its limit of ${req.business.limits.users} active users.`);
  }
  // Existing unassigned Agents may keep working until their Business Admin assigns a manager.
  if (req.body.reportsTo !== undefined || (role !== undefined && role !== user.role) || user.reportsTo || req.user.role === 'operational_manager') {
    if (req.user.role === 'operational_manager' && req.body.reportsTo && String(req.body.reportsTo) !== String(req.user._id)) throw forbidden('Only the Business Admin can transfer members between managers.');
    user.reportsTo = await reportingManager(req, role ?? user.role, req.body.reportsTo, user.reportsTo);
  }
  if (role !== undefined) user.role = role;
  if (typeof isActive === 'boolean') user.isActive = isActive;
  if (password) {
    if (String(password).length < 8) throw badRequest('Use a password of at least 8 characters.');
    user.password = password;
  }
  await user.save();
  const switchedOff = activeBefore && !user.isActive;
  if (switchedOff || user.email !== emailBefore) await changeNewLeadCc(req.business, emailBefore, switchedOff ? '' : user.email);
  return res.json({ user });
}));

// Their photo, sent as the file itself. They can add or change it in My profile too (routes/auth.js).
router.put('/:id/photo', photoBody, wrap(async (req, res) => {
  const user = await manageableMember(req, 'change');
  await saveOwnPhoto(user, pictureOf(req));
  return res.json({ user: await User.findById(user._id) });
}));

router.delete('/:id/photo', wrap(async (req, res) => {
  const user = await manageableMember(req, 'change');
  await removeOwnPhoto(user);
  return res.json({ user: await User.findById(user._id) });
}));

// What deleting this member hands over: their open leads, their customers, and (a manager) their team.
router.get('/:id/handover', wrap(async (req, res) => {
  const user = await manageableMember(req, 'delete');
  const [openLeads, customers, agents] = await Promise.all([
    Lead.countDocuments({ business: req.business._id, assignedTo: user._id, status: 'open' }),
    Customer.countDocuments({ business: req.business._id, owner: user._id }),
    reportsOf(req, user),
  ]);
  return res.json({ openLeads, customers, agents });
}));

// Deletes a member from the team. Their open leads and customers move to `moveTo` (an active member,
// or nobody when empty), and a manager's Agents / Employees to `moveTeamTo`. The account cannot sign
// in again, its seat and email are free for someone new, and past lead history keeps the name.
router.delete('/:id', wrap(async (req, res) => {
  const user = await manageableMember(req, 'delete');
  const body = req.body || {};
  if (String(user._id) === String(req.user._id)) throw badRequest('You cannot delete your own account.');
  if (user.role === 'business_admin' && user.isActive
    && !(await User.exists({ business: req.business._id, role: 'business_admin', isActive: true, _id: { $ne: user._id } }))) {
    throw badRequest('A business needs at least one active Business Admin. Add another one first.');
  }

  let moveTo = null;
  if (body.moveTo) {
    if (String(body.moveTo) === String(user._id)) throw badRequest('Choose someone else to take over their leads.');
    moveTo = await resolveOwner(req, body.moveTo);
  }
  const agents = await reportsOf(req, user);
  let moveTeamTo = null;
  if (agents) {
    const others = `${user.firstName}'s ${agents === 1 ? 'team member' : `${agents} team members`}`;
    if (!body.moveTeamTo) throw badRequest(`Choose the Operational Manager who takes over ${others}.`);
    if (String(body.moveTeamTo) === String(user._id)) throw badRequest(`Choose another Operational Manager for ${others}.`);
    moveTeamTo = await reportingManager(req, 'agent', body.moveTeamTo);
  }

  const business = req.business._id;
  const name = personName(user);
  const taker = moveTo ? await User.findById(moveTo).select('firstName lastName').lean() : null;
  const now = new Date();
  const [leads, customers] = await Promise.all([
    Lead.updateMany({ business, assignedTo: user._id, status: 'open' }, {
      $set: { assignedTo: moveTo },
      $push: { activities: {
        type: 'assignment',
        text: taker ? `Assigned to ${personName(taker)}, as ${name} was deleted from the team` : `Unassigned, as ${name} was deleted from the team`,
        actor: req.user._id, createdAt: now, updatedAt: now,
      } },
    }),
    Customer.updateMany({ business, owner: user._id }, { $set: { owner: moveTo } }),
  ]);
  // Deleted Agents move too, so the new manager still sees their closed leads.
  if (moveTeamTo) await User.updateMany({ business, reportsTo: user._id, role: 'agent' }, { $set: { reportsTo: moveTeamTo } });

  Object.assign(user, {
    deletedAt: now, deletedBy: req.user._id, deletedEmail: user.email, email: `deleted.${user._id}@removed.invalid`, isActive: false,
  });
  await user.save();
  await removePhotosOf(user);
  await changeNewLeadCc(req.business, user.deletedEmail);
  return res.json({ moved: { leads: leads.modifiedCount, customers: customers.modifiedCount, agents }, to: taker ? personName(taker) : '' });
}));

export default router;
