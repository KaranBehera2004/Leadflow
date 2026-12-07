import { useEffect, useState } from 'react';
import { ArrowRight, Download, FileText, Palette, Search } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { customerName, inr, personName, relative } from '../lib/format';
import { navigate } from '../lib/router';
import { QUOTATION_STATUS, quotationNumber } from '../lib/quotation';
import { Avatar, Badge, Button, Card, EmptyState, IconButton, PageHeader, Segmented, Spinner } from '../components/ui';

// Quotations (#/quotations): every lead's quotation and where it is. The Business Admin opens on
// the ones waiting for approval; everyone else sees their own, with the ones sent back first.

const TABS = ['pending', 'changes', 'approved', 'draft', 'all'];
const EMPTY = {
  pending: ['Nothing to approve', 'Quotations your team sends for approval show up here.'],
  changes: ['Nothing sent back', 'Quotations the Business Admin returns with a note show up here.'],
  approved: ['No approved quotations yet', 'Approved quotations can be downloaded as a PDF from here.'],
  draft: ['No drafts', 'Quotations being prepared show up here.'],
  all: ['No quotations yet', 'Open a lead after its demo and choose “Create quotation”.'],
};

export default function Quotations() {
  const { business, permissions, dataVersion } = useApp();
  const toast = useToast();
  const isOwner = Boolean(permissions.canApproveQuotations);
  const [tab, setTab] = useState(isOwner ? 'pending' : 'all');
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState('');

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      api.quotations.list({ status: tab === 'all' ? undefined : tab, q: query.trim() || undefined })
        .then((result) => { if (!cancelled) { setData(result); setError(''); } })
        .catch((err) => { if (!cancelled) setError(err.message); });
    }, query ? 300 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [tab, query, dataVersion]);

  const download = async (event, lead) => {
    event.stopPropagation();
    setDownloading(lead._id);
    try { await api.quotations.download(lead._id); } catch (err) { toast(err.message, 'error'); } finally { setDownloading(''); }
  };

  const counts = data?.counts || {};
  const options = TABS.map((key) => ({
    value: key,
    label: key === 'all' ? 'All' : key === 'draft' ? 'Drafts' : QUOTATION_STATUS[key].short || QUOTATION_STATUS[key].label,
    count: counts[key] ?? undefined,
  }));

  return (
    <div className="quotations-page">
      <PageHeader title="Quotations"
        subtitle={isOwner ? 'Approve your team’s quotations, and download approved ones as a PDF.' : 'Your quotations, where they are, and the approved ones to download.'}
        actions={isOwner && <Button variant="secondary" icon={Palette} onClick={() => navigate('/quotation-design')}>Quotation design</Button>} />

      <div className="toolbar">
        <Segmented options={options} value={tab} onChange={setTab} />
        <label className="search-box">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search customer, subject or number" aria-label="Search quotations" />
        </label>
      </div>

      <Card flush>
        {error ? (
          <EmptyState icon={FileText} title="The quotations could not load" text={error} />
        ) : !data ? (
          <Spinner />
        ) : !data.leads.length ? (
          <EmptyState icon={FileText} title={query ? 'Nothing matches that search' : EMPTY[tab][0]} text={query ? 'Try another name or number.' : EMPTY[tab][1]} />
        ) : (
          <div className="table-scroll">
            <table className="data-table quotations-table">
              <thead>
                <tr><th>Quotation</th><th>Customer · subject</th><th className="num">Amount</th><th>Prepared by</th><th>Status</th><th>Updated</th><th aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {data.leads.map((lead) => {
                  const quotation = lead.quotation;
                  const status = QUOTATION_STATUS[quotation.status];
                  const preparer = quotation.createdBy || lead.assignedTo;
                  return (
                    <tr key={lead._id} className={`click-row is-${quotation.status}`} onClick={() => navigate(`/quote/${lead._id}`)}>
                      <td><span className="mono strong">{quotationNumber(business, quotation)}</span></td>
                      <td>
                        <div className="cust-cell">
                          <strong>{customerName(lead.customer)}</strong>
                          <small>{quotation.subject || lead.title}</small>
                        </div>
                      </td>
                      <td className="num strong">{inr(lead.quote?.total || lead.value)}</td>
                      <td><span className="person-cell"><Avatar name={personName(preparer)} size="sm" />{personName(preparer) || '—'}</span></td>
                      <td>
                        <Badge tone={status.tone} dot>{status.label}</Badge>
                        {quotation.status === 'changes' && quotation.reviewNote && <small className="cell-note" title={quotation.reviewNote}>“{quotation.reviewNote}”</small>}
                      </td>
                      <td className="muted" title={quotation.updatedAt}>{relative(quotation.updatedAt)}</td>
                      <td className="row-actions">
                        {quotation.status === 'approved'
                          ? <IconButton icon={Download} size="sm" label="Download the PDF" disabled={downloading === lead._id} onClick={(event) => download(event, lead)} />
                          : <IconButton icon={ArrowRight} size="sm" label={quotation.status === 'pending' && isOwner ? 'Review' : 'Open'} onClick={() => navigate(`/quote/${lead._id}`)} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
