import { Router } from 'express';
import { allowRoles, protect, requireFeature, workspace } from '../middleware/auth.js';
import { customerScope, isManager, leadScope } from '../lib/access.js';
import { dateOrNull, monthStart, wrap } from '../lib/http.js';
import Business from '../models/Business.js';
import Customer from '../models/Customer.js';
import Lead from '../models/Lead.js';
import User from '../models/User.js';
import { databaseInfo } from './platform.js';

const router = Router();
const PEOPLE = 'firstName lastName role photo';
const DAY = 86400000;
const sum = (expression) => ({ $sum: expression });
const when = (condition, then, otherwise = 0) => ({ $cond: [condition, then, otherwise] });
const is = (field, value) => ({ $eq: [`$${field}`, value] });
const personName = (user) => [user?.firstName, user?.lastName].filter(Boolean).join(' ');

async function namesFor(ids) {
  const users = await User.find({ _id: { $in: ids.filter(Boolean) } }).select(PEOPLE).lean();
  return Object.fromEntries(users.map((user) => [String(user._id), { name: personName(user), role: user.role, photo: user.photo || '' }]));
}

// "+05:30" from Date#getTimezoneOffset's -330, for grouping by the client's months.
function offsetString(tz) {
  const total = -(Number(tz) || 0);
  const abs = Math.abs(total);
  return `${total >= 0 ? '+' : '-'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

// ---- Business dashboard ----
// Everything the dashboard shows, for one period (today, the last 7 days, this month or this year,
// in the person's time zone) and the same span just before it. An Agent sees their own leads, an
// Operational Manager their team's, the Business Admin and Admins everyone's (lib/access.js leadScope).
// Managers also get each member's numbers and each Operational Manager's team totals.
const PERIODS = ['today', 'week', 'month', 'year'];
const ROLE_ORDER = ['business_admin', 'admin', 'operational_manager', 'agent'];

/** The period's start and end, the span before it, and the trend's buckets (days, or months for a year). */
function periodOf(period, tz, now = new Date()) {
  const offset = Number.isFinite(Number(tz)) ? Number(tz) : 0;
  const local = new Date(now.getTime() - offset * 60000);
  const [Y, M, D] = [local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()];
  const at = (y, m, d) => new Date(Date.UTC(y, m, d) + offset * 60000);
  const todayStart = at(Y, M, D);
  const end = new Date(todayStart.getTime() + DAY);
  const elapsed = now.getTime();
  let start;
  let prevStart;
  let prevEnd;
  if (period === 'today') {
    start = todayStart;
    prevStart = new Date(start.getTime() - DAY);
    prevEnd = start;
  } else if (period === 'week') {
    start = at(Y, M, D - 6);
    prevStart = new Date(start.getTime() - 7 * DAY);
    prevEnd = start;
  } else if (period === 'year') {
    start = at(Y, 0, 1);
    prevStart = at(Y - 1, 0, 1);
    prevEnd = new Date(prevStart.getTime() + (elapsed - start.getTime()));
  } else {
    start = at(Y, M, 1);
    prevStart = at(Y, M - 1, 1);
    prevEnd = new Date(Math.min(prevStart.getTime() + (elapsed - start.getTime()), start.getTime()));
  }
  // The trend: 7 days for today and the week, the month's days so far, or the year's months so far.
  let buckets;
  if (period === 'year') {
    buckets = Array.from({ length: M + 1 }, (_, month) => ({ key: `${Y}-${String(month + 1).padStart(2, '0')}`, unit: 'month' }));
  } else {
    const first = period === 'month' ? at(Y, M, 1) : at(Y, M, D - 6);
    const days = Math.round((todayStart.getTime() - first.getTime()) / DAY) + 1;
    buckets = Array.from({ length: days }, (_, index) => {
      const day = new Date(first.getTime() + index * DAY - offset * 60000);
      return { key: day.toISOString().slice(0, 10), unit: 'day' };
    });
  }
  const trendStart = period === 'year' ? at(Y, 0, 1) : period === 'month' ? at(Y, M, 1) : at(Y, M, D - 6);
  return { start, end, prevStart, prevEnd, buckets, trendStart, todayStart, timezone: offsetString(tz) };
}

router.get('/', protect, workspace, wrap(async (req, res) => {
  const { business } = req;
  const scope = leadScope(req);
  const period = PERIODS.includes(req.query.period) ? req.query.period : 'month';
  const { start, end, prevStart, prevEnd, buckets, trendStart, todayStart, timezone } = periodOf(period, req.query.tz);
  const inPeriod = { $gte: start, $lt: end };
  const inPrevious = { $gte: prevStart, $lt: prevEnd };
  const match = (extra) => ({ ...scope, ...extra });
  const manager = isManager(req.user);
  const between = (field, range) => ({ $and: [{ $gte: [`$${field}`, range.$gte] }, { $lt: [`$${field}`, range.$lt] }] });
  const wonIn = (range) => ({ $and: [is('status', 'won'), between('closedAt', range)] });
  const lostIn = (range) => ({ $and: [is('status', 'lost'), between('closedAt', range)] });
  const format = buckets[0]?.unit === 'month' ? '%Y-%m' : '%Y-%m-%d';

  const [totals, byStage, followUps, recent, recentOrders, sourceRows, productRows, customers, newCustomers, trendCreated, trendWon, memberRows] = await Promise.all([
    Lead.aggregate([
      { $match: scope },
      {
        $group: {
          _id: null,
          all: sum(1),
          open: sum(when(is('status', 'open'), 1)),
          openValue: sum(when(is('status', 'open'), '$value')),
          created: sum(when(between('createdAt', inPeriod), 1)),
          createdPrev: sum(when(between('createdAt', inPrevious), 1)),
          won: sum(when(wonIn(inPeriod), 1)),
          wonValue: sum(when(wonIn(inPeriod), '$value')),
          wonPrev: sum(when(wonIn(inPrevious), 1)),
          wonPrevValue: sum(when(wonIn(inPrevious), '$value')),
          lost: sum(when(lostIn(inPeriod), 1)),
          overdue: sum(when({ $and: [is('status', 'open'), { $lt: ['$nextFollowUpAt', todayStart] }, { $gt: ['$nextFollowUpAt', null] }] }, 1)),
          dueToday: sum(when({ $and: [is('status', 'open'), between('nextFollowUpAt', { $gte: todayStart, $lt: new Date(todayStart.getTime() + DAY) })] }, 1)),
          unassigned: sum(when({ $and: [is('status', 'open'), { $eq: [{ $ifNull: ['$assignedTo', null] }, null] }] }, 1)),
          quoteDraft: sum(when(is('quotation.status', 'draft'), 1)),
          quotePending: sum(when(is('quotation.status', 'pending'), 1)),
          quoteChanges: sum(when(is('quotation.status', 'changes'), 1)),
          quoteApproved: sum(when(is('quotation.status', 'approved'), 1)),
          discountsPending: sum(when(is('discountApproval.status', 'pending'), 1)),
        },
      },
    ]),
    Lead.aggregate([{ $match: match({ status: 'open' }) }, { $group: { _id: '$stage', count: sum(1), value: sum('$value') } }]),
    Lead.find(match({ status: 'open', nextFollowUpAt: { $lt: end } }))
      .select('number title nextFollowUpAt followUpNote stage priority customer assignedTo value')
      .populate('customer', 'companyName contactName phone').populate('assignedTo', PEOPLE)
      .sort({ nextFollowUpAt: 1 }).limit(6),
    Lead.find(scope).select('number title type stage status value createdAt customer assignedTo')
      .populate('customer', 'companyName contactName').populate('assignedTo', PEOPLE)
      .sort({ createdAt: -1 }).limit(6),
    Lead.find(match({ status: 'won' })).select('number title stage value closedAt customer assignedTo quotation.number quotation.revision')
      .populate('customer', 'companyName contactName').populate('assignedTo', PEOPLE)
      .sort({ closedAt: -1 }).limit(6),
    Lead.aggregate([
      { $match: match({ createdAt: inPeriod }) },
      { $group: { _id: '$source', leads: sum(1), won: sum(when(is('status', 'won'), 1)), value: sum('$value') } },
      { $sort: { leads: -1 } },
      { $limit: 8 },
    ]),
    business.features.catalog ? Lead.aggregate([
      { $match: match({ createdAt: inPeriod }) },
      { $unwind: '$items' },
      { $match: { 'items.kind': 'plan' } },
      { $group: { _id: '$items.productName', leads: { $addToSet: '$_id' }, value: sum({ $multiply: ['$items.price', '$items.qty'] }) } },
      { $project: { leads: { $size: '$leads' }, value: 1 } },
      { $sort: { leads: -1, value: -1 } },
      { $limit: 6 },
    ]) : [],
    customerScope(req).then((filter) => Customer.countDocuments(filter)),
    customerScope(req).then((filter) => Customer.countDocuments({ ...filter, createdAt: inPeriod })),
    Lead.aggregate([
      { $match: match({ createdAt: { $gte: trendStart, $lt: end } }) },
      { $group: { _id: { $dateToString: { format, date: '$createdAt', timezone } }, count: sum(1) } },
    ]),
    Lead.aggregate([
      { $match: match({ status: 'won', closedAt: { $gte: trendStart, $lt: end } }) },
      { $group: { _id: { $dateToString: { format, date: '$closedAt', timezone } }, count: sum(1), value: sum('$value') } },
    ]),
    // Each member's numbers, by the person the lead is assigned to.
    manager ? Lead.aggregate([
      { $match: scope },
      {
        $group: {
          _id: '$assignedTo',
          open: sum(when(is('status', 'open'), 1)),
          openValue: sum(when(is('status', 'open'), '$value')),
          created: sum(when(between('createdAt', inPeriod), 1)),
          won: sum(when(wonIn(inPeriod), 1)),
          wonValue: sum(when(wonIn(inPeriod), '$value')),
          lost: sum(when(lostIn(inPeriod), 1)),
          overdue: sum(when({ $and: [is('status', 'open'), { $lt: ['$nextFollowUpAt', todayStart] }, { $gt: ['$nextFollowUpAt', null] }] }, 1)),
          quotesPending: sum(when(is('quotation.status', 'pending'), 1)),
        },
      },
    ]) : [],
  ]);

  const t = totals[0] || {};
  const createdByKey = Object.fromEntries(trendCreated.map((row) => [row._id, row.count]));
  const wonByKey = Object.fromEntries(trendWon.map((row) => [row._id, row]));

  // The team: everyone the person may see (an Operational Manager: themself and their agents).
  let team = [];
  let managers = [];
  let roles = {};
  if (manager) {
    const people = await User.find({
      business: business._id,
      isActive: true,
      ...(req.user.role === 'operational_manager' ? { _id: { $in: req.teamUserIds || [req.user._id] } } : {}),
    }).select('firstName lastName role photo reportsTo lastLoginAt phone').lean();
    const rows = Object.fromEntries(memberRows.map((row) => [String(row._id), row]));
    const names = Object.fromEntries(people.map((person) => [String(person._id), personName(person)]));
    const blank = { open: 0, openValue: 0, created: 0, won: 0, wonValue: 0, lost: 0, overdue: 0, quotesPending: 0 };
    team = people.map((person) => {
      const row = { ...blank, ...(rows[String(person._id)] || {}) };
      return {
        _id: person._id,
        name: personName(person),
        photo: person.photo || '',
        role: person.role,
        reportsTo: person.reportsTo ? names[String(person.reportsTo)] || '' : '',
        reportsToId: person.reportsTo || null,
        lastLoginAt: person.lastLoginAt || null,
        open: row.open, openValue: row.openValue, created: row.created, won: row.won, wonValue: row.wonValue, lost: row.lost,
        overdue: row.overdue, quotesPending: row.quotesPending,
        winRate: row.won + row.lost ? Math.round((row.won / (row.won + row.lost)) * 100) : null,
      };
    }).sort((a, b) => b.wonValue - a.wonValue || b.openValue - a.openValue || ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name));
    const unassigned = rows.null;
    if (unassigned && (unassigned.open || unassigned.won)) {
      team.push({ _id: null, name: 'Unassigned', role: '', reportsTo: '', open: unassigned.open, openValue: unassigned.openValue, created: unassigned.created, won: unassigned.won, wonValue: unassigned.wonValue, lost: unassigned.lost, overdue: unassigned.overdue, quotesPending: unassigned.quotesPending, winRate: null });
    }
    roles = people.reduce((count, person) => ({ ...count, [person.role]: (count[person.role] || 0) + 1 }), {});
    // Each Operational Manager with the agents reporting to them, added up.
    managers = team.filter((member) => member.role === 'operational_manager').map((lead) => {
      const members = team.filter((member) => member._id && (String(member._id) === String(lead._id) || String(member.reportsToId || '') === String(lead._id)));
      const add = (key) => members.reduce((total, member) => total + (member[key] || 0), 0);
      const won = add('won');
      const lost = add('lost');
      return {
        _id: lead._id, name: lead.name, photo: lead.photo,
        agents: members.filter((member) => String(member._id) !== String(lead._id)).map((member) => member.name),
        open: add('open'), openValue: add('openValue'), created: add('created'), won, wonValue: add('wonValue'), overdue: add('overdue'),
        winRate: won + lost ? Math.round((won / (won + lost)) * 100) : null,
      };
    });
  }

  return res.json({
    period,
    range: { start, end, prevStart, prevEnd },
    metrics: {
      leads: t.all || 0,
      created: t.created || 0,
      createdPrev: t.createdPrev || 0,
      openCount: t.open || 0,
      openValue: t.openValue || 0,
      won: t.won || 0,
      wonValue: t.wonValue || 0,
      wonPrev: t.wonPrev || 0,
      wonPrevValue: t.wonPrevValue || 0,
      lost: t.lost || 0,
      winRate: (t.won || 0) + (t.lost || 0) ? Math.round(((t.won || 0) / ((t.won || 0) + (t.lost || 0))) * 100) : null,
      averageOrder: t.won ? Math.round((t.wonValue || 0) / t.won) : 0,
      overdue: t.overdue || 0,
      dueToday: t.dueToday || 0,
      unassigned: t.unassigned || 0,
      customers,
      newCustomers,
      quotations: { draft: t.quoteDraft || 0, pending: t.quotePending || 0, changes: t.quoteChanges || 0, approved: t.quoteApproved || 0 },
      discountsPending: t.discountsPending || 0,
    },
    trend: buckets.map((bucket) => ({ key: bucket.key, unit: bucket.unit, created: createdByKey[bucket.key] || 0, won: wonByKey[bucket.key]?.count || 0, wonValue: wonByKey[bucket.key]?.value || 0 })),
    byStage: byStage.map((row) => ({ stage: row._id, count: row.count, value: row.value })),
    followUps,
    recent,
    recentOrders,
    sources: sourceRows.map((row) => ({ source: row._id || 'Not set', leads: row.leads, won: row.won, value: row.value })),
    products: productRows.map((row) => ({ name: row._id || 'Other', leads: row.leads, value: row.value })),
    team,
    managers,
    roles,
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
      photo: row._id ? names[String(row._id)]?.photo || '' : '',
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
