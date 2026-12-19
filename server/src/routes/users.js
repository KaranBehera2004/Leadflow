import { Router } from 'express';
import { BUSINESS_ROLES } from '../config/defaults.js';
import { protect, workspace } from '../middleware/auth.js';
import { isManager, teamIds } from '../lib/access.js';
import { badRequest, forbidden, isId, notFound, str, wrap } from '../lib/http.js';
import Lead from '../models/Lead.js';
import User from '../models/User.js';

const router = Router();
router.use(protect, workspace);

// Business Admins manage every role; Operational Managers manage only their own Agents.
const rolesManagedBy = (user) => (['super_admin', 'business_admin'].includes(user.role) ? BUSINESS_ROLES : ['admin', 'operational_manager'].includes(user.role) ? ['agent'] : []);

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
  // Agents only get names, for showing who owns what.
  if (!isManager(req.user)) {
    const users = await User.find({ business: req.business._id, isActive: true }).select('firstName lastName role').sort({ firstName: 1 });
    return res.json({ users });
  }
  const [users, stats] = await Promise.all([
    User.find({ business: req.business._id, ...(req.user.role === 'operational_manager' ? { _id: { $in: teamIds(req) } } : {}) }).sort({ isActive: -1, firstName: 1, lastName: 1 }),
    memberStats(req.business._id),
  ]);
  return res.json({
    users: users.map((user) => ({ ...user.toJSON(), stats: stats[String(user._id)] || { open: 0, openValue: 0, won: 0, wonValue: 0 } })),
    limit: req.business.limits?.users,
    activeCount: await User.countDocuments({ business: req.business._id, isActive: true }),
    managers: await User.find({ business: req.business._id, role: 'operational_manager', isActive: true,
      ...(req.user.role === 'operational_manager' ? { _id: req.user._id } : {}) }).select('firstName lastName role'),
    manageableRoles: rolesManagedBy(req.user),
  });
}));

router.post('/', wrap(async (req, res) => {
  const role = req.body.role || 'agent';
  if (!rolesManagedBy(req.user).includes(role)) throw forbidden(req.user.role === 'admin' ? 'Admins can add Agents only.' : 'You cannot add team members.');
  const firstName = str(req.body.firstName, 60);
  const email = str(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || '');
  if (!firstName || !email) throw badRequest('Enter a name and an email address.');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw badRequest('Enter a valid email address.');
  if (password.length < 8) throw badRequest('Use a password of at least 8 characters.');
  const active = await User.countDocuments({ business: req.business._id, isActive: true });
  if (active >= (req.business.limits?.users || 25)) throw badRequest(`This business has reached its limit of ${req.business.limits.users} active users. The Super Admin can raise it.`);
  if (await User.exists({ email })) throw badRequest('Another account already uses this email address.');
  const reportsTo = await reportingManager(req, role, req.body.reportsTo);
  const user = await User.create({ firstName, lastName: str(req.body.lastName, 60), email, phone: str(req.body.phone, 20), password, role, reportsTo, business: req.business._id });
  return res.status(201).json({ user });
}));

router.patch('/:id', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw notFound('Team member not found.');
  const user = await User.findOne({ _id: req.params.id, business: req.business._id });
  if (!user) throw notFound('Team member not found.');
  if (req.user.role === 'operational_manager' && String(user.reportsTo) !== String(req.user._id)) throw forbidden('You can manage only your own team members.');
  const manageable = rolesManagedBy(req.user);
  if (!manageable.includes(user.role)) throw forbidden(req.user.role === 'admin' ? 'Admins can change Agents only.' : 'You cannot change this team member.');
  const self = String(user._id) === String(req.user._id);
  const { firstName, lastName, phone, role, isActive, password } = req.body;
  if (req.body.reportsTo && (role ?? user.role) !== 'agent') throw badRequest('Only Agents / Employees can be assigned to an Operational Manager.');
  if (user.role === 'operational_manager' && (isActive === false || (role !== undefined && role !== 'operational_manager'))
    && await User.exists({ business: req.business._id, reportsTo: user._id, role: 'agent' })) {
    throw badRequest('Move this manager\'s members to another Operational Manager before deactivating or changing their role.');
  }

  if (firstName !== undefined) {
    if (!str(firstName)) throw badRequest('The first name cannot be empty.');
    user.firstName = str(firstName, 60);
  }
  if (lastName !== undefined) user.lastName = str(lastName, 60);
  if (phone !== undefined) user.phone = str(phone, 20);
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
  return res.json({ user });
}));

export default router;
