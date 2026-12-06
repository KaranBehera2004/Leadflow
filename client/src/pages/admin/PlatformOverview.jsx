import { useEffect, useState } from 'react';
import { ArrowRight, Building, Database, Plus, Target, Trophy, UsersRound } from 'lucide-react';
import { api } from '../../lib/api';
import { useApp } from '../../lib/context';
import { count, dateLong, inr, inrCompact } from '../../lib/format';
import { SUBSCRIPTION_LABELS } from '../../lib/meta';
import { navigate } from '../../lib/router';
import { BusinessMark } from '../../components/Brand';
import { StatTile } from '../../components/Charts';
import { Badge, Button, Card, EmptyState, Notice, PageHeader, Spinner } from '../../components/ui';

const STATUS_TONES = { trial: 'info', active: 'success', suspended: 'warning', cancelled: 'danger' };

export default function PlatformOverview() {
  const { platform, selectWorkspace } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.platform.overview().then(setData).catch((err) => setError(err.message));
  }, []);

  const header = (
    <PageHeader title="Platform overview" subtitle={`Every business on ${platform.appName}`}
      actions={<Button icon={Plus} onClick={() => navigate('/admin/businesses?new=1')}>New business</Button>} />
  );
  if (error) return <>{header}<Notice tone="danger" title="The overview could not load">{error}</Notice></>;
  if (!data) return <>{header}<Spinner /></>;

  const { metrics, database } = data;
  const open = (id) => selectWorkspace(id);

  return (
    <div className="platform-page">
      {header}
      {database.kind !== 'atlas' && (
        <Notice tone="warning" icon={Database} title={database.kind === 'local' ? 'You are on a local test database' : 'Database is not MongoDB Atlas'}
          action={<Button size="sm" variant="secondary" onClick={() => navigate('/admin/settings?tab=system')}>See how to move</Button>}>
          Data is stored in <span className="mono">{database.name}</span> on <span className="mono">{database.host || 'unknown host'}</span>. For real use, connect a MongoDB Atlas cluster so data is backed up and reachable from anywhere.
        </Notice>
      )}

      <div className="stat-row">
        <StatTile label="Businesses" icon={Building} value={count(metrics.businesses)} note={`${count(metrics.activeBusinesses)} active`} href="#/admin/businesses" />
        <StatTile label="Active users" icon={UsersRound} value={count(metrics.users)} note="Across all businesses" />
        <StatTile label="Open pipeline" icon={Target} value={inrCompact(metrics.openValue)} note={`${count(metrics.openLeads)} open of ${count(metrics.leads)} leads`} />
        <StatTile label="Won this month" icon={Trophy} tone="good" value={inrCompact(metrics.wonMonthValue)} note={`${count(metrics.wonMonth)} orders · ${count(metrics.createdMonth)} new leads`} />
      </div>

      <div className="dash-grid two">
        <Card title="Businesses by pipeline" subtitle="Open value, all time won" flush actions={<a className="card-link" href="#/admin/businesses">All businesses<ArrowRight size={14} /></a>}>
          {data.topBusinesses.length ? (
            <div className="table-scroll">
              <table className="data-table compact">
                <thead><tr><th>Business</th><th className="num">Leads</th><th className="num">Open value</th><th className="num">Won value</th><th aria-label="Open" /></tr></thead>
                <tbody>
                  {data.topBusinesses.map((row) => (
                    <tr key={row._id}>
                      <td><strong>{row.name}</strong></td>
                      <td className="num">{count(row.leads)}<span className="muted"> · {count(row.open)} open</span></td>
                      <td className="num">{inr(row.openValue)}</td>
                      <td className="num">{inr(row.wonValue)}</td>
                      <td className="actions-cell"><Button size="sm" variant="ghost" onClick={() => open(row._id)}>Open</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState compact title="No leads yet" text="Numbers appear once businesses start creating leads." />}
        </Card>

        <Card title="Newest businesses" flush>
          {data.recentBusinesses.length ? (
            <ul className="biz-list">
              {data.recentBusinesses.map((business) => (
                <li key={business._id}>
                  <BusinessMark name={business.name} size="sm" />
                  <span className="biz-main">
                    <strong>{business.name}</strong>
                    <small>Created {dateLong(business.createdAt)} · {business.features?.catalog ? 'Catalog on' : 'No catalog'}</small>
                  </span>
                  <Badge tone={business.isActive ? STATUS_TONES[business.subscriptionStatus] : 'danger'}>{business.isActive ? SUBSCRIPTION_LABELS[business.subscriptionStatus] : 'Switched off'}</Badge>
                  <Button size="sm" variant="ghost" onClick={() => open(business._id)}>Open</Button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact title="No businesses yet" text="Create ImpactVibes from the JustConnect template to start."
              action={<Button size="sm" icon={Plus} onClick={() => navigate('/admin/businesses?new=1')}>New business</Button>} />
          )}
        </Card>
      </div>

      <Card className="db-card">
        <div className="db-row">
          <span className={`db-dot ${database.connected ? 'ok' : 'bad'}`} />
          <div>
            <strong>{database.kind === 'atlas' ? 'MongoDB Atlas' : database.kind === 'local' ? 'Local MongoDB' : 'MongoDB server'}</strong>
            <small>Database <span className="mono">{database.name}</span> on <span className="mono">{database.host}</span> · {database.connected ? 'connected' : 'not connected'}</small>
          </div>
          <a className="card-link" href="#/admin/settings?tab=system">System<ArrowRight size={14} /></a>
        </div>
      </Card>
    </div>
  );
}
