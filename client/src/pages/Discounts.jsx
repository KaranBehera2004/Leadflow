import { useEffect, useState } from 'react';
import { ArrowRight, RefreshCw, Tag } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { inr, leadNo } from '../lib/format';
import { navigate } from '../lib/router';
import { DiscountApproval } from '../components/DiscountApproval';
import { QuoteEditor } from '../components/QuoteEditor';
import { Button, EmptyState, Notice, PageHeader, Spinner, Tabs } from '../components/ui';

export default function Discounts() {
  const { permissions, dataVersion } = useApp();
  const [status, setStatus] = useState('pending');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.discounts.list({ status }).then((result) => { setData(result); setError(''); }).catch((err) => setError(err.message));
  useEffect(() => {
    let current = true;
    const refresh = () => api.discounts.list({ status }).then((result) => { if (current) { setData(result); setError(''); } }).catch((err) => { if (current) setError(err.message); });
    setData(null); refresh();
    const timer = setInterval(refresh, 30000);
    return () => { current = false; clearInterval(timer); };
  }, [status, dataVersion]);
  return <div className="discounts-page">
    <PageHeader title="Discount approvals" subtitle={permissions.canReviewDiscounts ? 'Review team discounts before they proceed to quotation.' : 'Track your discount requests and approval decisions.'}
      actions={<Button variant="secondary" icon={RefreshCw} onClick={load}>Refresh</Button>} />
    <Tabs value={status} onChange={setStatus} tabs={['pending', 'approved', 'rejected'].map((key) => ({ id: key, label: key[0].toUpperCase() + key.slice(1), count: data?.counts?.[key] || 0 }))} />
    {error && <Notice tone="danger" title="Could not load discount requests">{error}</Notice>}
    {!data ? !error && <Spinner /> : data.leads.length ? <div className="discount-request-list">
      {data.leads.map((lead) => <article className="card discount-request" key={lead._id}>
        <div className="discount-request-head"><div><small className="muted">{leadNo(lead.number)}</small><h3>{lead.title}</h3><p className="muted small">Proposed total: {inr(lead.quote?.total)} including GST</p></div>
          <Button variant="secondary" size="sm" iconRight={ArrowRight} onClick={() => navigate(`/leads/${lead._id}`)}>Open lead</Button></div>
        <DiscountApproval lead={lead} canEdit={permissions.isManager || permissions.role === 'agent'} onSaved={load} />
        <details className="discount-pricing"><summary>View proposed pricing and discounts</summary><QuoteEditor items={lead.items} discount={lead.discount} gstRate={lead.quote?.gstRate} readOnly /></details>
      </article>)}
      {data.leads.length === 300 && <p className="muted small">Showing the latest 300 requests.</p>}
    </div> : <div className="card"><EmptyState icon={Tag} title={`No ${status} discount requests`} text="Discount requests will appear here when pricing is saved on a lead." /></div>}
  </div>;
}
