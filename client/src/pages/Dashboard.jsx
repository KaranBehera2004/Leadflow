import { useEffect, useMemo, useState } from 'react';
import {
  AlarmClock, ArrowRight, BadgeIndianRupee, CalendarCheck2, CalendarClock, ChevronRight, FileCheck2, FileClock, FilePenLine, Percent, Phone,
  Plus, Tag, Target, Trophy, UserX, UsersRound,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { count, customerName, followUpState, followUpText, greeting, inr, inrCompact, leadNo, personName, relative } from '../lib/format';
import { ROLE_LABELS } from '../lib/meta';
import { approvalOff } from '../lib/quotation';
import { BarList, ChartCard, ChartLegend, GroupedColumns } from '../components/Charts';
import { Avatar, Button, Card, EmptyState, Notice, PageHeader, Segmented, Spinner, StagePill, cx } from '../components/ui';
import WhatsAppCall from '../components/WhatsAppCall';
import { whatsappReady } from '../components/WhatsAppSend';

// The period buttons, and how each one names the span just before it.
const PERIODS = [
  { value: 'today', label: 'Today', previous: 'Yesterday', trend: 'The last 7 days, by day' },
  { value: 'week', label: '7 days', previous: 'Previous 7 days', trend: 'The last 7 days, by day' },
  { value: 'month', label: 'This month', previous: 'Last month, same days', trend: 'This month, by day' },
  { value: 'year', label: 'This year', previous: 'Last year, same days', trend: 'This year, by month' },
];
const PERIOD_KEY = 'leadflow.dashboardPeriod';
const TEAM_TABS = [
  { value: 'all', label: 'Everyone', roles: null },
  { value: 'agents', label: 'Agents', roles: ['agent'] },
  { value: 'managers', label: 'Operational managers', roles: ['operational_manager'] },
  { value: 'admins', label: 'Admins', roles: ['business_admin', 'admin'] },
];

const todayText = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'short' });
const dayLong = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const monthShort = new Intl.DateTimeFormat('en-IN', { month: 'short' });
const monthLong = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });

const plural = (value, word, many = `${word}s`) => `${count(value)} ${value === 1 ? word : many}`;
const percent = (value) => (value === null || value === undefined ? '—' : `${value}%`);

function readPeriod() {
  try {
    const saved = localStorage.getItem(PERIOD_KEY);
    return PERIODS.some((period) => period.value === saved) ? saved : 'month';
  } catch {
    return 'month';
  }
}

// One trend bucket's labels: the axis shows a short one, the tooltip and table a long one.
function bucketLabels(bucket, period) {
  if (bucket.unit === 'month') {
    const date = new Date(`${bucket.key}-01T00:00:00`);
    return { short: monthShort.format(date), label: monthLong.format(date) };
  }
  const date = new Date(`${bucket.key}T00:00:00`);
  return { short: period === 'month' ? String(date.getDate()) : weekday.format(date), label: dayLong.format(date) };
}

// A headline number with what it is made of, and the same figure for the period before.
function Kpi({ label, icon: Icon, value, sub, previous, tone, href }) {
  const Tag = href ? 'a' : 'div';
  return (
    <Tag className={cx('kpi', tone && `kpi-${tone}`, href && 'kpi-link')} href={href}>
      <span className="kpi-top">
        <span className="kpi-icon" aria-hidden="true"><Icon size={17} /></span>
        <span className="kpi-label">{label}</span>
      </span>
      <strong className="kpi-value">{value}</strong>
      {sub && <span className="kpi-sub">{sub}</span>}
      {previous && <span className="kpi-prev">{previous}</span>}
    </Tag>
  );
}

function RoleLine({ member }) {
  if (!member.role) return <small>Leads with no owner</small>;
  return <small>{ROLE_LABELS[member.role] || member.role}{member.reportsTo ? ` · reports to ${member.reportsTo}` : ''}</small>;
}

function TeamTable({ team, roles }) {
  const [tab, setTab] = useState('all');
  const tabs = TEAM_TABS.filter((entry) => !entry.roles || entry.roles.some((role) => roles[role]));
  const current = TEAM_TABS.find((entry) => entry.value === tab) || TEAM_TABS[0];
  const rows = current.roles ? team.filter((member) => current.roles.includes(member.role)) : team;
  const people = (entry) => (entry.roles ? entry.roles.reduce((total, role) => total + (roles[role] || 0), 0) : Object.values(roles).reduce((a, b) => a + b, 0));
  return (
    <>
      {tabs.length > 2 && (
        <div className="dash-team-tabs">
          <Segmented size="sm" value={current.value} onChange={setTab} options={tabs.map((entry) => ({ value: entry.value, label: entry.label, count: people(entry) }))} />
        </div>
      )}
      <div className="table-scroll">
        <table className="data-table compact dash-team-table">
          <thead>
            <tr>
              <th>Person</th>
              <th className="num">Open leads</th>
              <th className="num">Pipeline value</th>
              <th className="num">New leads</th>
              <th className="num">Orders won</th>
              <th className="num">Win rate</th>
              <th className="num">Overdue</th>
              <th>Last sign-in</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((member) => (
              <tr key={member._id || 'none'}>
                <td>
                  <span className="dash-person">
                    {member._id ? <Avatar name={member.name} photo={member.photo} size="sm" /> : <span className="dash-person-none" aria-hidden="true"><UserX size={14} /></span>}
                    <span><strong>{member.name}</strong><RoleLine member={member} /></span>
                  </span>
                </td>
                <td className="num">{count(member.open)}</td>
                <td className="num">{inr(member.openValue)}</td>
                <td className="num">{count(member.created)}</td>
                <td className="num">{member.won ? <><b>{inr(member.wonValue)}</b><span className="muted"> · {member.won}</span></> : <span className="muted">—</span>}</td>
                <td className="num">{percent(member.winRate)}</td>
                <td className="num">{member.overdue ? <span className="dash-overdue">{count(member.overdue)}</span> : <span className="muted">0</span>}</td>
                <td className="muted">{member._id ? (member.lastLoginAt ? relative(member.lastLoginAt) : 'Never') : ''}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="muted">Nobody in this group yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function Dashboard() {
  const { user, business, permissions, openComposer, stageOf, dataVersion, bumpData } = useApp();
  // The phone button calls on WhatsApp from this browser when WhatsApp is connected (components/WhatsAppCall.jsx).
  const [calling, setCalling] = useState(null);
  const canCall = whatsappReady(business, permissions);
  const [period, setPeriod] = useState(readPeriod);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.dashboard(period)
      .then((result) => { if (!cancelled) { setData(result); setError(''); } })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [period, dataVersion]);

  const choosePeriod = (value) => {
    setPeriod(value);
    try { localStorage.setItem(PERIOD_KEY, value); } catch { /* private window: not remembered */ }
  };

  const periodInfo = PERIODS.find((entry) => entry.value === period) || PERIODS[2];
  const features = business.features || {};
  const manager = Boolean(permissions?.isManager);
  const role = user.role;
  const scopeText = role === 'agent' ? 'Your leads, orders and follow-ups' : role === 'operational_manager' ? 'You and your team' : `How ${business.name} is doing`;

  const trend = useMemo(() => (data?.trend || []).map((bucket) => ({
    key: bucket.key,
    ...bucketLabels(bucket, period),
    values: [bucket.created, bucket.won],
    wonValue: bucket.wonValue,
    detail: bucket.wonValue ? [`Won value: ${inr(bucket.wonValue)}`] : [],
  })), [data, period]);

  const header = (
    <PageHeader
      title={`${greeting()}, ${user.firstName}`}
      subtitle={`${todayText.format(new Date())} · ${scopeText}`}
      actions={<Segmented value={period} onChange={choosePeriod} options={PERIODS.map(({ value, label }) => ({ value, label }))} className="dash-period" />}
    />
  );
  if (error && !data) return <div className="dashboard">{header}<Notice tone="danger" title="The dashboard could not load">{error}</Notice></div>;
  if (!data) return <div className="dashboard">{header}<Spinner /></div>;

  const m = data.metrics;
  const q = m.quotations;
  const approver = Boolean(permissions?.canApproveQuotations);
  const noApproval = approvalOff(business);
  const openStages = business.pipelineStages.filter((stage) => !stage.isWon && !stage.isLost);
  const stageRows = openStages.map((stage) => {
    const row = data.byStage.find((item) => item.stage === stage.key) || { count: 0, value: 0 };
    return { key: stage.key, label: stage.name, value: row.count, money: row.value, valueLabel: `${count(row.count)} · ${inrCompact(row.value)}`, swatch: stage.color, detail: [`${inr(row.value)} in this stage`] };
  });
  const series = [
    { key: 'created', label: 'New leads', color: 'var(--series-1)', total: count(trend.reduce((total, item) => total + item.values[0], 0)) },
    { key: 'won', label: 'Orders won', color: 'var(--series-2)', total: count(trend.reduce((total, item) => total + item.values[1], 0)) },
  ];
  const trendEmpty = trend.every((item) => !item.values[0] && !item.values[1]);
  const attention = [
    features.catalog && (!noApproval || q.pending > 0) && { key: 'pending', icon: FileClock, label: approver ? 'Quotations to approve' : 'Quotations waiting for approval', count: q.pending, href: '#/quotations', tone: approver ? 'warn' : '' },
    features.catalog && (!noApproval || q.changes > 0) && { key: 'changes', icon: FilePenLine, label: 'Quotations sent back for changes', count: q.changes, href: '#/quotations', tone: 'warn' },
    features.catalog && { key: 'approved', icon: FileCheck2, label: `${noApproval ? 'Finalised' : 'Approved'} quotations, ready to send`, count: q.approved, href: '#/quotations', tone: 'good' },
    { key: 'discounts', icon: Tag, label: 'Discount requests pending', count: m.discountsPending, href: '#/discounts', tone: 'warn' },
    features.followUps && { key: 'overdue', icon: AlarmClock, label: 'Follow-ups overdue', count: m.overdue, href: '#/followups', tone: 'bad' },
    features.followUps && { key: 'today', icon: CalendarClock, label: 'Follow-ups due today', count: m.dueToday, href: '#/followups', tone: 'warn' },
    manager && { key: 'unassigned', icon: UserX, label: 'Open leads with no owner', count: m.unassigned, href: '#/leads', tone: 'warn' },
  ].filter(Boolean);
  const showManagers = manager && role !== 'operational_manager' && data.managers.length > 0;
  const teamSize = Object.values(data.roles || {}).reduce((a, b) => a + b, 0);

  return (
    <div className={cx('dashboard', loading && 'is-loading')}>
      {header}
      {error && <Notice tone="danger" title="The latest figures could not load">{error}</Notice>}

      <div className="kpi-row">
        <Kpi label="New leads" icon={Target} value={count(m.created)}
          sub={`${count(m.leads)} lead${m.leads === 1 ? '' : 's'} in total`}
          previous={`${periodInfo.previous}: ${count(m.createdPrev)}`} href="#/leads" />
        <Kpi label="Orders won" icon={Trophy} tone="good" value={inrCompact(m.wonValue)}
          sub={`${plural(m.won, 'order')}${m.won ? ` · average ${inrCompact(m.averageOrder)}` : ''}`}
          previous={`${periodInfo.previous}: ${inrCompact(m.wonPrevValue)} · ${plural(m.wonPrev, 'order')}`} />
        <Kpi label="Open pipeline" icon={BadgeIndianRupee} value={inrCompact(m.openValue)}
          sub={`${plural(m.openCount, 'open lead')}`}
          previous={manager ? `${count(m.unassigned)} with no owner` : 'Leads not yet won or lost'} href="#/leads" />
        <Kpi label="Win rate" icon={Percent} value={percent(m.winRate)}
          sub={`${count(m.won)} won · ${count(m.lost)} lost`}
          previous={m.won + m.lost ? `Of leads closed ${periodInfo.label === 'Today' ? 'today' : `in ${periodInfo.label.toLowerCase()}`}` : 'No leads closed in this period'} />
      </div>

      <div className="dash-grid dash-grid-main">
        <ChartCard
          title="Leads and orders"
          subtitle={periodInfo.trend}
          className="dash-trend"
          table={{ columns: [trend[0]?.key?.length === 7 ? 'Month' : 'Day', 'New leads', 'Orders won', 'Won value'], rows: trend.map((item) => [item.label, count(item.values[0]), count(item.values[1]), inr(item.wonValue)]) }}
        >
          <ChartLegend series={series} />
          {trendEmpty
            ? <p className="chart-empty pad">No new leads or orders in this period yet.</p>
            : <GroupedColumns data={trend} series={series} label="New leads and orders won over time" height={210} />}
        </ChartCard>

        <ChartCard
          title="Pipeline by stage"
          subtitle={`${inr(m.openValue)} in ${plural(m.openCount, 'open lead')}`}
          className="dash-pipeline"
          table={{ columns: ['Stage', 'Leads', 'Value'], rows: stageRows.map((row) => [row.label, count(row.value), inr(row.money)]) }}
          actions={<a className="card-link" href="#/leads">Leads<ArrowRight size={14} /></a>}
        >
          <BarList rows={stageRows} label="Open leads by stage" emptyText="No open leads yet. Create one to see your pipeline." />
          <dl className="pipeline-foot">
            <div><dt title="Average value of an open lead">Average lead</dt><dd>{m.openCount ? inrCompact(m.openValue / m.openCount) : '—'}</dd></div>
            <div><dt title="Follow-ups overdue">Overdue</dt><dd className={cx(m.overdue > 0 && 'dash-overdue')}>{count(m.overdue)}</dd></div>
            <div><dt>{manager ? 'No owner' : 'Due today'}</dt><dd>{count(manager ? m.unassigned : m.dueToday)}</dd></div>
          </dl>
        </ChartCard>
      </div>

      {manager && data.team.length > 0 && (
        <Card
          title={role === 'operational_manager' ? 'Your team' : 'Team performance'}
          subtitle={`${plural(teamSize, 'person', 'people')} · new leads, orders and win rate for ${periodInfo.label.toLowerCase()}`}
          className="dash-team" flush
          actions={permissions?.canManageTeam && <a className="card-link" href="#/team">Manage team<ArrowRight size={14} /></a>}
        >
          <TeamTable team={data.team} roles={data.roles || {}} />
        </Card>
      )}

      {showManagers && (
        <section className="dash-section">
          <div className="dash-section-head">
            <h2>Operational managers</h2>
            <p>Each manager with the agents who report to them</p>
          </div>
          <div className="om-grid">
            {data.managers.map((lead) => (
              <article key={lead._id} className="om-card">
                <header>
                  <Avatar name={lead.name} photo={lead.photo} />
                  <span>
                    <strong>{lead.name}</strong>
                    <small>{lead.agents.length ? `Team of ${plural(lead.agents.length, 'agent')}` : 'No agents yet'}</small>
                  </span>
                </header>
                <dl>
                  <div><dt>Pipeline</dt><dd>{inrCompact(lead.openValue)}<small>{plural(lead.open, 'open lead')}</small></dd></div>
                  <div><dt>Orders won</dt><dd>{inrCompact(lead.wonValue)}<small>{plural(lead.won, 'order')}</small></dd></div>
                  <div><dt>New leads</dt><dd>{count(lead.created)}<small>Win rate {percent(lead.winRate)}</small></dd></div>
                  <div><dt>Overdue</dt><dd className={cx(lead.overdue > 0 && 'dash-overdue')}>{count(lead.overdue)}<small>follow-ups</small></dd></div>
                </dl>
                {lead.agents.length > 0 && <p className="om-agents" title={lead.agents.join(', ')}><UsersRound size={13} aria-hidden="true" /><span>{lead.agents.join(', ')}</span></p>}
              </article>
            ))}
          </div>
        </section>
      )}

      <div className="dash-grid dash-grid-two">
        <Card title="Needs attention" subtitle="Waiting on someone right now" className="dash-attention" flush>
          <ul className="attention-list">
            {attention.map((item) => (
              <li key={item.key}>
                <a href={item.href} className={cx(item.count > 0 && item.tone && `attention-${item.tone}`)}>
                  <span className="attention-icon" aria-hidden="true"><item.icon size={16} /></span>
                  <span className="attention-label">{item.label}</span>
                  <b className="attention-count">{count(item.count)}</b>
                  <ChevronRight size={15} className="attention-go" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Follow-ups" subtitle="Overdue and due today" className="dash-follow" flush
          actions={features.followUps && <a className="card-link" href="#/followups">See all<ArrowRight size={14} /></a>}>
          {data.followUps.length ? (
            <ul className="follow-mini">
              {data.followUps.map((lead) => {
                const state = followUpState(lead.nextFollowUpAt);
                return (
                  <li key={lead._id}>
                    <a href={`#/leads/${lead._id}`}>
                      <span className={cx('follow-when', state)}>{state === 'overdue' ? 'Overdue' : 'Today'}<small>{followUpText(lead.nextFollowUpAt)}</small></span>
                      <span className="follow-what">
                        <strong>{customerName(lead.customer)}</strong>
                        <small>{lead.followUpNote || lead.title}{manager && lead.assignedTo ? ` · ${personName(lead.assignedTo)}` : ''}</small>
                      </span>
                      <StagePill stage={stageOf(lead.stage)} size="sm" />
                    </a>
                    {lead.customer?.phone && (canCall
                      ? <button type="button" className="icon-btn icon-btn-sm" onClick={() => setCalling(lead)} aria-label={`Call ${customerName(lead.customer)} on WhatsApp`} title="WhatsApp call"><Phone size={15} /></button>
                      : <a className="icon-btn icon-btn-sm" href={`tel:${lead.customer.phone}`} aria-label={`Call ${customerName(lead.customer)}`} title="Call"><Phone size={15} /></a>)}
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState compact icon={CalendarCheck2} title="You're all caught up" text="No follow-ups are overdue or due today." />}
        </Card>
      </div>

      <div className="dash-grid dash-grid-two">
        <Card title="Recent orders" subtitle="Leads marked as won" className="dash-orders" flush
          actions={<a className="card-link" href="#/leads">Leads<ArrowRight size={14} /></a>}>
          {data.recentOrders.length ? (
            <ul className="recent-list">
              {data.recentOrders.map((lead) => (
                <li key={lead._id}>
                  <a href={`#/leads/${lead._id}`}>
                    <span className="order-mark" aria-hidden="true"><Trophy size={14} /></span>
                    <span className="recent-main">
                      <strong>{customerName(lead.customer)}</strong>
                      <small>{lead.title} · {relative(lead.closedAt)}{lead.assignedTo ? ` · ${personName(lead.assignedTo)}` : ''}</small>
                    </span>
                    <span className="recent-value">{lead.value ? inr(lead.value) : '—'}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact icon={Trophy} title="No orders yet" text="Leads you mark as won show here." />}
        </Card>
        <Card title="Recent leads" className="dash-recent" flush actions={<a className="card-link" href="#/leads">All leads<ArrowRight size={14} /></a>}>
          {data.recent.length ? (
            <ul className="recent-list">
              {data.recent.map((lead) => (
                <li key={lead._id}>
                  <a href={`#/leads/${lead._id}`}>
                    <span className="lead-no">{leadNo(lead.number)}</span>
                    <span className="recent-main">
                      <strong>{lead.title}</strong>
                      <small>{customerName(lead.customer)} · {relative(lead.createdAt)}{manager && lead.assignedTo ? ` · ${personName(lead.assignedTo)}` : ''}</small>
                    </span>
                    <StagePill stage={stageOf(lead.stage)} size="sm" />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact title="No leads yet" text="Leads you create appear here." action={<Button size="sm" icon={Plus} onClick={() => openComposer()}>New lead</Button>} />
          )}
        </Card>
      </div>

      <div className="dash-grid dash-grid-two">
        <ChartCard title="Lead sources" subtitle={`New leads by where they came from · ${periodInfo.label.toLowerCase()}`} className="dash-sources"
          table={{ columns: ['Source', 'Leads', 'Won', 'Value'], rows: data.sources.map((row) => [row.source, count(row.leads), count(row.won), inr(row.value)]) }}>
          <BarList
            label="New leads by source"
            rows={data.sources.map((row) => ({ key: row.source, label: row.source, value: row.leads, valueLabel: plural(row.leads, 'lead'), detail: [`${plural(row.won, 'order')} won`, `${inr(row.value)} quoted`] }))}
            emptyText="No new leads in this period."
          />
        </ChartCard>
        {features.catalog && (
          <ChartCard title="Most quoted products" subtitle={`Leads that include each product · ${periodInfo.label.toLowerCase()}`} className="dash-products"
            table={{ columns: ['Product', 'Leads', 'Quoted value'], rows: data.products.map((row) => [row.name, count(row.leads), inr(row.value)]) }}>
            <BarList
              label="Most quoted products"
              rows={data.products.map((row) => ({ key: row.name, label: row.name, value: row.leads, valueLabel: plural(row.leads, 'lead'), detail: [`${inr(row.value)} quoted`] }))}
              emptyText="No products quoted in this period."
            />
          </ChartCard>
        )}
      </div>

      {role === 'agent' && !data.recent.length && (
        <Card className="dash-welcome">
          <div className="welcome-row">
            <span className="empty-icon"><Target size={20} /></span>
            <div>
              <h2>Create your first lead</h2>
              <p>Choose {business.catalogSettings?.label || 'Products'} to quote from the product cards, or {business.catalogSettings?.otherLabel || 'Others'} for any other requirement. Add the customer once — enter their GST number to fill the business details.</p>
            </div>
            <Button icon={Plus} onClick={() => openComposer()}>New lead</Button>
          </div>
        </Card>
      )}
      {calling && (
        <WhatsAppCall kind="lead" id={calling._id} customer={calling.customer} to={calling.customer?.whatsapp || calling.customer?.phone}
          onClose={() => setCalling(null)} onEnded={() => bumpData?.()} />
      )}
    </div>
  );
}
