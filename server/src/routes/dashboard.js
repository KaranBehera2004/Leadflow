import { Router } from 'express';
import { allowRoles, protect, requireFeature, workspace } from '../middleware/auth.js';
import { customerScope, isManager, leadScope } from '../lib/access.js';
import { dateOrNull, dayRange, monthStart, wrap } from '../lib/http.js';
import Business from '../models/Business.js';
import Customer from '../models/Customer.js';
import Lead from '../models/Lead.js';
import User from '../models/User.js';
import { databaseInfo } from './platform.js';

const router = Router();
const PEOPLE = 'firstName lastName role';
const DAY = 86400000;
const sum = (expression) => ({ $sum: expression });
const when = (condition, then, otherwise = 0) => ({ $cond: [condition, then, otherwise] });
const is = (field, value) => ({ $eq: [`$${field}`, value] });
const personName = (user) => [user?.firstName, user?.lastName].filter(Boolean).join(' ');

async function namesFor(ids) {
  const users = await User.find({ _id: { $in: ids.filter(Boolean) } }).select(PEOPLE).lean();
  return Object.fromEntries(users.map((user) => [String(user._id), { name: personName(user), role: user.role }]));
}

// "+05:30" from Date#getTimezoneOffset's -330, for grouping by the client's months.
function offsetString(tz) {
  const total = -(Number(tz) || 0);
  const abs = Math.abs(total);
  return `${total >= 0 ? '+' : '-'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

// ---- Business dashboard (an Agent sees their own numbers) ----
router.get('/', protect, workspace, wrap(async (req, res) => {
  const { business } = req;
  const scope = leadScope(req);
  const { start, end } = dayRange(req.query.tz);
  const month = monthStart(req.query.tz);
  const since90 = new Date(Date.now() - 90 * DAY);
  const match = (extra) => ({ ...scope, ...extra });

  const [open, byStage, wonMonth, closed90, overdue, dueToday, followUps, recent, teamRows, productRows, customers] = await Promise.all([
    Lead.aggregate([{ $match: match({ status: 'open' }) }, { $group: { _id: null, count: sum(1), value: sum('$value') } }]),
    Lead.aggregate([{ $match: match({ status: 'open' }) }, { $group: { _id: '$stage', count: sum(1), value: sum('$value') } }]),
    Lead.aggregate([{ $match: match({ status: 'won', closedAt: { $gte: month } }) }, { $group: { _id: null, count: sum(1), value: sum('$value') } }]),
    Lead.aggregate([{ $match: match({ status: { $in: ['won', 'lost'] }, closedAt: { $gte: since90 } }) }, { $group: { _id: '$status', count: sum(1) } }]),
    Lead.countDocuments(match({ status: 'open', nextFollowUpAt: { $lt: start } })),
    Lead.countDocuments(match({ status: 'open', nextFollowUpAt: { $gte: start, $lt: end } })),
    Lead.find(match({ status: 'open', nextFollowUpAt: { $lt: end } }))
      .select('number title nextFollowUpAt followUpNote stage priority customer assignedTo value')
      .populate('customer', 'companyName contactName phone').populate('assignedTo', PEOPLE)
      .sort({ nextFollowUpAt: 1 }).limit(7),
    Lead.find(scope).select('number title type stage status value createdAt customer assignedTo')
      .populate('customer', 'companyName contactName').populate('assignedTo', PEOPLE)
      .sort({ createdAt: -1 }).limit(6),
    isManager(req.user) ? Lead.aggregate([
      { $match: scope },
      {
        $group: {
          _id: '$assignedTo',
          open: sum(when(is('status', 'open'), 1)),
          openValue: sum(when(is('status', 'open'), '$value')),
          wonMonth: sum(when({ $and: [is('status', 'won'), { $gte: ['$closedAt', month] }] }, 1)),
          wonMonthValue: sum(when({ $and: [is('status', 'won'), { $gte: ['$closedAt', month] }] }, '$value')),
        },
      },
      { $sort: { wonMonthValue: -1, openValue: -1 } },
      { $limit: 8 },
    ]) : [],
    business.features.catalog ? Lead.aggregate([
      { $match: match({ createdAt: { $gte: since90 } }) },
      { $unwind: '$items' },
      { $match: { 'items.kind': 'plan' } },
      { $group: { _id: '$items.productName', leads: { $addToSet: '$_id' }, value: sum({ $multiply: ['$items.price', '$items.qty'] }) } },
      { $project: { leads: { $size: '$leads' }, value: 1 } },
      { $sort: { leads: -1, value: -1 } },
      { $limit: 6 },
    ]) : [],
    customerScope(req).then((filter) => Customer.countDocuments(filter)),
  ]);

  const won90 = closed90.find((row) => row._id === 'won')?.count || 0;
  const lost90 = closed90.find((row) => row._id === 'lost')?.count || 0;
  const names = await namesFor(teamRows.map((row) => row._id));
  return res.json({
    metrics: {
      openCount: open[0]?.count || 0,
      openValue: open[0]?.value || 0,
      wonMonthCount: wonMonth[0]?.count || 0,
      wonMonthValue: wonMonth[0]?.value || 0,
      winRate: won90 + lost90 ? Math.round((won90 / (won90 + lost90)) * 100) : null,
      closed90: won90 + lost90,
      overdue,
      dueToday,
      customers,
    },
    byStage: byStage.map((row) => ({ stage: row._id, count: row.count, value: row.value })),
    followUps,
    recent,
    team: teamRows.map((row) => ({ user: row._id, name: row._id ? names[String(row._id)]?.name || 'Former member' : 'Unassigned', ...row, _id: undefined })),
    products: productRows.map((row) => ({ name: row._id || 'Other', leads: row.leads, value: row.value })),
  });
}));

// ---- Reports for a date range ----
router.get('/reports', protect, workspace, requireFeature('reports'), wrap(async (req, res) => {
  const { business } = req;
  const scope = leadScope(req);
  const from = dateOrNull(req.query.from);
  const to = dateOrNull(req.query.to);
  const range = { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) };
  const created = Object.keys(range).length ? { createdAt: range } : {};
  const closed = Object.keys(range).length ? { closedAt: range } : {};
  const timezone = offsetString(req.query.tz);

  // The last six months, ending with the range's last month (or this one).
  const offset = Number(req.query.tz) || 0;
  const anchor = new Date((to ? to.getTime() - 1 : Date.now()) - offset * 60000);
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() - (5 - index), 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  });
  const [firstYear, firstMonth] = months[0].split('-').map(Number);
  const trendStart = new Date(Date.UTC(firstYear, firstMonth - 1, 1) + offset * 60000);

  const [createdRows, wonRows, lostRows, stageRows, agentRows, sourceRows, productRows, reasonRows, trendCreated, trendWon] = await Promise.all([
    Lead.aggregate([{ $match: { ...scope, ...created } }, { $group: { _id: null, count: sum(1), value: sum('$value') } }]),
    Lead.aggregate([{ $match: { ...scope, status: 'won', ...closed } }, { $group: { _id: null, count: sum(1), value: sum('$value') } }]),
    Lead.aggregate([{ $match: { ...scope, status: 'lost', ...closed } }, { $group: { _id: null, count: sum(1), value: sum('$value') } }]),
    Lead.aggregate([{ $match: { ...scope, ...created } }, { $group: { _id: { stage: '$stage', status: '$status' }, count: sum(1), value: sum('$value') } }]),
    Lead.aggregate([
      { $match: { ...scope, ...created } },
      {
        $group: {
          _id: '$assignedTo',
          leads: sum(1),
          value: sum('$value'),
          open: sum(when(is('status', 'open'), 1)),
          won: sum(when(is('status', 'won'), 1)),
          wonValue: sum(when(is('status', 'won'), '$value')),
          lost: sum(when(is('status', 'lost'), 1)),
        },
      },
      { $sort: { wonValue: -1, leads: -1 } },
    ]),
    Lead.aggregate([
      { $match: { ...scope, ...created } },
      { $group: { _id: '$source', leads: sum(1), won: sum(when(is('status', 'won'), 1)), wonValue: sum(when(is('status', 'won'), '$value')) } },
      { $sort: { leads: -1 } },
    ]),
    business.features.catalog ? Lead.aggregate([
      { $match: { ...scope, ...created } },
      { $unwind: '$items' },
      { $match: { 'items.kind': 'plan' } },
      {
        $group: {
          _id: '$items.productName',
          leads: { $addToSet: '$_id' },
          wonLeads: { $addToSet: when(is('status', 'won'), '$_id', null) },
          quoted: sum({ $multiply: ['$items.price', '$items.qty'] }),
          wonValue: sum(when(is('status', 'won'), { $multiply: ['$items.price', '$items.qty'] })),
        },
      },
      { $project: { leads: { $size: '$leads' }, won: { $size: { $setDifference: ['$wonLeads', [null]] } }, quoted: 1, wonValue: 1 } },
      { $sort: { leads: -1, quoted: -1 } },
    ]) : [],
    Lead.aggregate([{ $match: { ...scope, status: 'lost', ...closed } }, { $group: { _id: '$lostReason', count: sum(1) } }, { $sort: { count: -1 } }]),
    Lead.aggregate([
      { $match: { ...scope, createdAt: { $gte: trendStart } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone } }, count: sum(1) } },
    ]),
    Lead.aggregate([
      { $match: { ...scope, status: 'won', closedAt: { $gte: trendStart } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$closedAt', timezone } }, count: sum(1), value: sum('$value') } },
    ]),
  ]);

  // Funnel: how many leads got at least as far as each stage (a lost lead counts up to where it stopped).
  const stages = [...business.pipelineStages].sort((a, b) => a.order - b.order);
  const position = Object.fromEntries(stages.map((stage, index) => [stage.key, index]));
  const funnel = stages.map((stage, index) => ({
    stage: stage.key,
    name: stage.name,
    color: stage.color,
    reached: stageRows.filter((row) => (position[row._id.stage] ?? -1) >= index).reduce((total, row) => total + row.count, 0),
    current: stageRows.filter((row) => row._id.stage === stage.key && row._id.status === 'open').reduce((total, row) => total + row.count, 0),
  }));

  const names = await namesFor(agentRows.map((row) => row._id));
  const createdByMonth = Object.fromEntries(trendCreated.map((row) => [row._id, row.count]));
  const wonByMonth = Object.fromEntries(trendWon.map((row) => [row._id, row]));
  const won = wonRows[0]?.count || 0;
  const lost = lostRows[0]?.count || 0;

  return res.json({
    totals: {
      created: createdRows[0]?.count || 0,
      createdValue: createdRows[0]?.value || 0,
      won,
      wonValue: wonRows[0]?.value || 0,
      lost,
      lostValue: lostRows[0]?.value || 0,
      winRate: won + lost ? Math.round((won / (won + lost)) * 100) : null,
      averageDeal: won ? Math.round((wonRows[0]?.value || 0) / won) : 0,
    },
    funnel,
    agents: agentRows.map((row) => ({
      user: row._id,
      name: row._id ? names[String(row._id)]?.name || 'Former member' : 'Unassigned',
      role: row._id ? names[String(row._id)]?.role || '' : '',
      leads: row.leads, value: row.value, open: row.open, won: row.won, wonValue: row.wonValue, lost: row.lost,
      winRate: row.won + row.lost ? Math.round((row.won / (row.won + row.lost)) * 100) : null,
    })),
    sources: sourceRows.map((row) => ({ source: row._id || 'Not set', leads: row.leads, won: row.won, wonValue: row.wonValue })),
    products: productRows.map((row) => ({ name: row._id || 'Other', leads: row.leads, won: row.won, quoted: row.quoted, wonValue: row.wonValue })),
    lostReasons: reasonRows.map((row) => ({ reason: row._id || 'Not given', count: row.count })),
    trend: months.map((key) => ({ month: key, created: createdByMonth[key] || 0, won: wonByMonth[key]?.count || 0, wonValue: wonByMonth[key]?.value || 0 })),
  });
}));

// ---- Platform overview for the Super Admin ----
router.get('/platform', protect, allowRoles('super_admin'), wrap(async (req, res) => {
  const month = monthStart(req.query.tz);
  const [businesses, activeBusinesses, users, leadRows, customers, recentBusinesses, topRows] = await Promise.all([
    Business.countDocuments(),
    Business.countDocuments({ isActive: true, subscriptionStatus: { $nin: ['suspended', 'cancelled'] } }),
    User.countDocuments({ isActive: true, role: { $ne: 'super_admin' } }),
    Lead.aggregate([{
      $group: {
        _id: null,
        total: sum(1),
        open: sum(when(is('status', 'open'), 1)),
        openValue: sum(when(is('status', 'open'), '$value')),
        wonMonth: sum(when({ $and: [is('status', 'won'), { $gte: ['$closedAt', month] }] }, 1)),
        wonMonthValue: sum(when({ $and: [is('status', 'won'), { $gte: ['$closedAt', month] }] }, '$value')),
        createdMonth: sum(when({ $gte: ['$createdAt', month] }, 1)),
      },
    }]),
    Customer.estimatedDocumentCount(),
    Business.find().sort({ createdAt: -1 }).limit(5).select('name plan subscriptionStatus isActive createdAt features.catalog'),
    Lead.aggregate([
      { $group: { _id: '$business', leads: sum(1), open: sum(when(is('status', 'open'), 1)), openValue: sum(when(is('status', 'open'), '$value')), wonValue: sum(when(is('status', 'won'), '$value')) } },
      { $sort: { openValue: -1, leads: -1 } },
      { $limit: 6 },
    ]),
  ]);
  const topBusinesses = await Business.find({ _id: { $in: topRows.map((row) => row._id) } }).select('name').lean();
  const businessNames = Object.fromEntries(topBusinesses.map((business) => [String(business._id), business.name]));
  const totals = leadRows[0] || {};
  return res.json({
    metrics: {
      businesses, activeBusinesses, users, customers,
      leads: totals.total || 0,
      openLeads: totals.open || 0,
      openValue: totals.openValue || 0,
      wonMonth: totals.wonMonth || 0,
      wonMonthValue: totals.wonMonthValue || 0,
      createdMonth: totals.createdMonth || 0,
    },
    recentBusinesses,
    topBusinesses: topRows.map((row) => ({ _id: row._id, name: businessNames[String(row._id)] || 'Removed business', leads: row.leads, open: row.open, openValue: row.openValue, wonValue: row.wonValue })),
    database: databaseInfo(),
  });
}));

export default router;
