import { useEffect, useMemo, useState } from 'react';
import { BadgeIndianRupee, CircleSlash, Percent, Target, Trophy } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { count, inr, inrCompact } from '../lib/format';
import { ROLE_LABELS } from '../lib/meta';
import { BarList, ChartCard, ColumnChart, StatTile } from '../components/Charts';
import { Avatar, Card, Notice, PageHeader, Segmented, Spinner, cx } from '../components/ui';

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

function rangeFor(preset, custom) {
  const now = new Date();
  if (preset === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1) };
  if (preset === 'last_month') return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1) };
  if (preset === '90') return { from: new Date(startOfDay(now).getTime() - 89 * 86400000) };
  if (preset === 'fy') return { from: new Date(now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1, 3, 1) };
  if (preset === 'custom') {
    return {
      from: custom.from ? new Date(`${custom.from}T00:00`) : undefined,
      to: custom.to ? new Date(new Date(`${custom.to}T00:00`).getTime() + 86400000) : undefined,
    };
  }
  return {};
}

const monthLabel = (key, style = 'short') => {
  const [year, month] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', style === 'short' ? { month: 'short' } : { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
};
const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '—');

export default function Reports() {
  const { business, permissions } = useApp();
  const [preset, setPreset] = useState('month');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.reports({ from: range.from?.toISOString(), to: range.to?.toISOString() })
      .then((result) => { if (!cancelled) { setData(result); setError(''); } })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [range]);

  const presets = [
    { value: 'month', label: 'This month' },
    { value: 'last_month', label: 'Last month' },
    { value: '90', label: '90 days' },
    { value: 'fy', label: 'This FY' },
    { value: 'all', label: 'All time' },
    { value: 'custom', label: 'Custom' },
  ];

  const header = (
    <PageHeader title="Reports" subtitle={permissions.isManager ? `${business.name} · leads created and orders closed in the period` : 'Your leads and orders in the period'}
      actions={<Segmented size="sm" value={preset} onChange={setPreset} options={presets} />}>
      {preset === 'custom' && (
        <div className="range-inputs">
          <label>From<input type="date" className="input" value={custom.from} max={custom.to || undefined} onChange={(event) => setCustom({ ...custom, from: event.target.value })} /></label>
          <label>To<input type="date" className="input" value={custom.to} min={custom.from || undefined} onChange={(event) => setCustom({ ...custom, to: event.target.value })} /></label>
        </div>
      )}
    </PageHeader>
  );

  if (error) return <>{header}<Notice tone="danger" title="Reports could not load">{error}</Notice></>;
  if (!data) return <>{header}<Spinner /></>;

  const { totals } = data;
  const created = totals.created;
  const funnelRows = data.funnel.map((row, index) => ({
    key: row.stage,
    label: row.name,
    value: row.reached,
    valueLabel: count(row.reached),
    swatch: row.color,
    detail: [
      `${pct(row.reached, created)} of leads created`,
      index > 0 ? `${pct(row.reached, data.funnel[index - 1].reached)} moved on from ${data.funnel[index - 1].name}` : 'Every lead starts here',
      `${count(row.current)} open in this stage now`,
    ],
  }));
  const createdTrend = data.trend.map((row) => ({ key: row.month, label: monthLabel(row.month, 'long'), short: monthLabel(row.month), value: row.created, valueLabel: count(row.created) }));
  const wonTrend = data.trend.map((row) => ({
    key: row.month, label: monthLabel(row.month, 'long'), short: monthLabel(row.month), value: row.wonValue, valueLabel: inrCompact(row.wonValue), detail: [`${count(row.won)} order${row.won === 1 ? '' : 's'}`],
  }));

  return (
    <div className={cx('reports-page', loading && 'is-loading')}>
      {header}

      <div className="stat-row five">
        <StatTile label="Leads created" icon={Target} value={count(created)} note={`${inrCompact(totals.createdValue)} in value`} />
        <StatTile label="Orders won" icon={Trophy} tone="good" value={inrCompact(totals.wonValue)} note={`${count(totals.won)} order${totals.won === 1 ? '' : 's'} closed`} />
        <StatTile label="Win rate" icon={Percent} value={totals.winRate === null ? '—' : `${totals.winRate}%`} note={totals.won + totals.lost ? `${count(totals.won)} won of ${count(totals.won + totals.lost)} closed` : 'No closed leads'} />
        <StatTile label="Average order" icon={BadgeIndianRupee} value={totals.averageDeal ? inrCompact(totals.averageDeal) : '—'} note="Won value ÷ orders" />
        <StatTile label="Lost" icon={CircleSlash} tone={totals.lost ? 'alert' : undefined} value={count(totals.lost)} note={totals.lost ? `${inrCompact(totals.lostValue)} not won` : 'Nothing lost'} />
      </div>

      <div className="reports-grid">
        <ChartCard title="Stage funnel" subtitle="Leads created in the period that reached each stage" className="span-2"
          table={{ columns: ['Stage', 'Reached', '% of created', 'Open here now'], rows: data.funnel.map((row) => [row.name, count(row.reached), pct(row.reached, created), count(row.current)]) }}>
          <BarList rows={funnelRows} label="Stage funnel" emptyText="No leads were created in this period." />
        </ChartCard>

        <ChartCard title="Leads created" subtitle="Last six months" table={{ columns: ['Month', 'Leads'], rows: createdTrend.map((row) => [row.label, row.valueLabel]) }}>
          <ColumnChart data={createdTrend} label="Leads created per month" />
        </ChartCard>
        <ChartCard title="Won value" subtitle="Orders closed per month, before GST" table={{ columns: ['Month', 'Orders', 'Won value'], rows: data.trend.map((row) => [monthLabel(row.month, 'long'), count(row.won), inr(row.wonValue)]) }}>
          <ColumnChart data={wonTrend} formatTick={inrCompact} integer={false} label="Won value per month" />
        </ChartCard>

        <Card title={permissions.isManager ? 'Team performance' : 'Your performance'} subtitle="Leads created in the period, by owner" className="span-2" flush>
          {data.agents.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Person</th><th className="num">Leads</th><th className="num">Open</th><th className="num">Won</th><th className="num">Lost</th><th className="num">Win rate</th><th className="num">Won value</th><th className="num">Pipeline value</th></tr></thead>
                <tbody>
                  {data.agents.map((row) => (
                    <tr key={row.user || 'none'}>
                      <td><span className="person-cell"><Avatar name={row.name} photo={row.photo} size="sm" /><span>{row.name}{row.role && <small className="muted"> · {ROLE_LABELS[row.role] || row.role}</small>}</span></span></td>
                      <td className="num">{count(row.leads)}</td>
                      <td className="num">{count(row.open)}</td>
                      <td className="num">{count(row.won)}</td>
                      <td className="num">{count(row.lost)}</td>
                      <td className="num">{row.winRate === null ? '—' : `${row.winRate}%`}</td>
                      <td className="num strong">{inr(row.wonValue)}</td>
                      <td className="num">{inr(row.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="chart-empty pad">No leads were created in this period.</p>}
        </Card>

        <div className="reports-triple span-2">
          {business.features.catalog && (
            <ChartCard title="Products" subtitle="Leads quoting each product" table={{ columns: ['Product', 'Leads', 'Won', 'Quoted', 'Won value'], rows: data.products.map((row) => [row.name, count(row.leads), count(row.won), inr(row.quoted), inr(row.wonValue)]) }}>
              <BarList label="Leads by product" emptyText="No quotes in this period."
                rows={data.products.map((row) => ({ key: row.name, label: row.name, value: row.leads, valueLabel: count(row.leads), detail: [`${count(row.won)} won · ${inr(row.wonValue)}`, `${inr(row.quoted)} quoted`] }))} />
            </ChartCard>
          )}

          <ChartCard title="Lead sources" subtitle="Where leads came from" table={{ columns: ['Source', 'Leads', 'Won', 'Won value'], rows: data.sources.map((row) => [row.source, count(row.leads), count(row.won), inr(row.wonValue)]) }}>
            <BarList label="Leads by source" emptyText="No leads in this period."
              rows={data.sources.map((row) => ({ key: row.source, label: row.source, value: row.leads, valueLabel: count(row.leads), detail: [`${count(row.won)} won · ${pct(row.won, row.leads)}`, `${inr(row.wonValue)} won value`] }))} />
          </ChartCard>

          <ChartCard title="Why leads were lost" subtitle="Lost in the period" table={{ columns: ['Reason', 'Leads'], rows: data.lostReasons.map((row) => [row.reason, count(row.count)]) }}>
            <BarList label="Lost reasons" emptyText="No leads were lost in this period."
              rows={data.lostReasons.map((row) => ({ key: row.reason, label: row.reason, value: row.count, valueLabel: count(row.count), detail: [`${pct(row.count, totals.lost)} of lost leads`] }))} />
          </ChartCard>
        </div>
      </div>
    </div>
  );
}
