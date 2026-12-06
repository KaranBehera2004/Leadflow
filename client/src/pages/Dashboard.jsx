import { useEffect, useState } from 'react';
import { AlarmClock, ArrowRight, CalendarCheck2, Percent, Phone, Plus, Target, Trophy } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { count, customerName, followUpState, followUpText, greeting, inr, inrCompact, leadNo, relative } from '../lib/format';
import { BarList, ChartCard, StatTile } from '../components/Charts';
import { Avatar, Button, Card, EmptyState, Notice, PageHeader, Spinner, StagePill, cx } from '../components/ui';

const today = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

export default function Dashboard() {
  const { user, business, permissions, openComposer, stageOf, dataVersion } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.dashboard().then((result) => { if (!cancelled) setData(result); }).catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [dataVersion]);

  const isAgent = user.role === 'agent';
  const header = (
    <PageHeader
      title={`${greeting()}, ${user.firstName}`}
      subtitle={`${today.format(new Date())} · ${isAgent ? 'Your leads and follow-ups' : `How ${business.name} is doing`}`}
    />
  );
  if (error) return <>{header}<Notice tone="danger" title="The dashboard could not load">{error}</Notice></>;
  if (!data) return <>{header}<Spinner /></>;

  const { metrics } = data;
  const openStages = business.pipelineStages.filter((stage) => !stage.isWon);
  const stageRows = openStages.map((stage) => {
    const row = data.byStage.find((item) => item.stage === stage.key) || { count: 0, value: 0 };
    return { key: stage.key, label: stage.name, value: row.count, valueLabel: `${count(row.count)} · ${inrCompact(row.value)}`, swatch: stage.color, detail: [`${inr(row.value)} in this stage`] };
  });
  const due = metrics.overdue + metrics.dueToday;

  return (
    <div className="dashboard">
      {header}

      <div className="stat-row">
        <StatTile label="Open pipeline" icon={Target} value={inrCompact(metrics.openValue)} note={`${count(metrics.openCount)} open lead${metrics.openCount === 1 ? '' : 's'}`} href="#/leads" />
        <StatTile label="Won this month" icon={Trophy} tone="good" value={inrCompact(metrics.wonMonthValue)} note={`${count(metrics.wonMonthCount)} order${metrics.wonMonthCount === 1 ? '' : 's'} closed`} />
        <StatTile label="Win rate · 90 days" icon={Percent} value={metrics.winRate === null ? '—' : `${metrics.winRate}%`} note={metrics.closed90 ? `of ${count(metrics.closed90)} closed leads` : 'No closed leads yet'} />
        <StatTile label="Follow-ups due" icon={AlarmClock} tone={metrics.overdue ? 'alert' : undefined} value={count(due)}
          note={metrics.overdue ? `${count(metrics.overdue)} overdue · ${count(metrics.dueToday)} today` : `${count(metrics.dueToday)} today`} href={business.features.followUps ? '#/followups' : undefined} />
      </div>

      <div className="dash-grid">
        <ChartCard
          title="Pipeline by stage"
          subtitle="Open leads in each stage · count and value"
          className="dash-pipeline"
          table={{ columns: ['Stage', 'Leads', 'Value'], rows: stageRows.map((row) => [row.label, count(row.value), inr(data.byStage.find((item) => item.stage === row.key)?.value || 0)]) }}
          actions={<a className="card-link" href="#/leads">All leads<ArrowRight size={14} /></a>}
        >
          <BarList rows={stageRows} label="Open leads by stage" emptyText="No open leads yet. Create the first one to see your pipeline." />
        </ChartCard>

        <Card title="Follow-ups" subtitle="Overdue and due today" className="dash-follow" flush
          actions={business.features.followUps && <a className="card-link" href="#/followups">See all<ArrowRight size={14} /></a>}>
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
                        <small>{lead.followUpNote || lead.title}</small>
                      </span>
                      <StagePill stage={stageOf(lead.stage)} size="sm" />
                    </a>
                    {lead.customer?.phone && <a className="icon-btn icon-btn-sm" href={`tel:${lead.customer.phone}`} aria-label={`Call ${customerName(lead.customer)}`} title="Call"><Phone size={15} /></a>}
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState compact icon={CalendarCheck2} title="You're all caught up" text="No follow-ups are overdue or due today." />}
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
                      <small>{customerName(lead.customer)} · {relative(lead.createdAt)}</small>
                    </span>
                    <StagePill stage={stageOf(lead.stage)} size="sm" />
                    <span className="recent-value">{lead.value ? inr(lead.value) : '—'}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact title="No leads yet" text="Leads you create appear here." action={<Button size="sm" icon={Plus} onClick={() => openComposer()}>New lead</Button>} />
          )}
        </Card>

        {permissions.isManager && (
          <Card title="Team this month" subtitle="Open pipeline and orders closed" className="dash-team" flush
            actions={permissions.canManageTeam && <a className="card-link" href="#/team">Team<ArrowRight size={14} /></a>}>
            {data.team.length ? (
              <div className="table-scroll">
                <table className="data-table compact">
                  <thead><tr><th>Person</th><th className="num">Open</th><th className="num">Open value</th><th className="num">Won this month</th></tr></thead>
                  <tbody>
                    {data.team.map((row) => (
                      <tr key={row.user || 'none'}>
                        <td><span className="person-cell"><Avatar name={row.name} size="sm" />{row.name}</span></td>
                        <td className="num">{count(row.open)}</td>
                        <td className="num">{inr(row.openValue)}</td>
                        <td className="num">{row.wonMonth ? <>{inr(row.wonMonthValue)} <span className="muted">· {row.wonMonth}</span></> : <span className="muted">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState compact title="No team activity yet" />}
          </Card>
        )}

        {business.features.catalog && (
          <ChartCard title="Most quoted products" subtitle="Leads that include each product · last 90 days" className="dash-products"
            table={{ columns: ['Product', 'Leads', 'Quoted value'], rows: data.products.map((row) => [row.name, count(row.leads), inr(row.value)]) }}>
            <BarList
              label="Most quoted products"
              rows={data.products.map((row) => ({ key: row.name, label: row.name, value: row.leads, valueLabel: `${count(row.leads)} lead${row.leads === 1 ? '' : 's'}`, detail: [`${inr(row.value)} quoted`] }))}
              emptyText="No quotes in the last 90 days."
            />
          </ChartCard>
        )}
      </div>

      {isAgent && !data.recent.length && (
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
    </div>
  );
}
