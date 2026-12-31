import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useApp, useConfirm, useToast } from '../../lib/context';
import { count, customerName, dateLong, dateTime, inr, leadNo, personName, relative } from '../../lib/format';
import { ROLE_LABELS } from '../../lib/meta';
import { Timeline } from '../../components/Activity';
import {
  Avatar, Badge, Button, Card, Drawer, EmptyState, IconButton, KeyValue, Notice, PageHeader, Spinner, StatusBadge, cx,
} from '../../components/ui';

// Deleted leads (#/admin/deleted-leads), for the Super Admin only: every lead someone deleted in a
// business, newest first. Restore puts a lead back in its business as it was; Delete permanently
// removes it with its quote, quotation and activity.

const lineAmount = (item) => (Number(item.price) || 0) * (Number(item.qty) || 0) + (Number(item.setupFee) || 0);
const leadsWord = (n) => `${n} lead${n === 1 ? '' : 's'}`;

function DeletedBy({ lead }) {
  const name = personName(lead.deletedBy) || 'Former member';
  return (
    <span className="person-cell">
      <Avatar name={name} photo={lead.deletedBy?.photo} size="xs" />
      <span className="dl-person">
        {name}
        {lead.deletedBy?.role && <small>{ROLE_LABELS[lead.deletedBy.role] || lead.deletedBy.role}</small>}
      </span>
    </span>
  );
}

// One deleted lead in full, read-only, with its two actions.
function DeletedLeadDrawer({ id, onClose, onRestore, onPurge, busy }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    api.deletedLeads.get(id)
      .then((result) => { if (!cancelled) setData(result); })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [id]);

  const lead = data?.lead;
  const stage = lead?.business?.pipelineStages?.find((item) => item.key === lead.stage);
  const header = (
    <div className="ld-head">
      <div className="ld-head-top">
        {lead ? <span className="lead-no">{leadNo(lead.number)}</span> : <span className="muted">Deleted lead</span>}
        {lead && <Badge tone="danger" dot>Deleted</Badge>}
        {lead?.business && <Badge tone="neutral">{lead.business.name}</Badge>}
        <div className="ld-head-actions"><IconButton icon={X} label="Close" onClick={onClose} /></div>
      </div>
      {lead && <h2 className="ld-title">{lead.title}</h2>}
      {lead && <p className="ld-sub">{customerName(lead.customer)}{lead.customer?.contactName && lead.customer.companyName && <span>· {lead.customer.contactName}</span>}</p>}
    </div>
  );
  const footer = lead && (
    <div className="dl-foot">
      <Button variant="ghost" icon={Trash2} className="dl-purge" onClick={() => onPurge([lead])} disabled={busy}>Delete permanently</Button>
      <Button icon={RotateCcw} onClick={() => onRestore([lead])} disabled={busy || !data.canRestore}>Restore to {lead.business?.name || 'its business'}</Button>
    </div>
  );

  let body;
  if (error) body = <Notice tone="danger" title="This lead could not be opened">{error}</Notice>;
  else if (!lead) body = <Spinner />;
  else {
    body = (
      <div className="dl-detail">
        <Notice tone="warning" icon={Trash2} title={`Deleted by ${personName(lead.deletedBy) || 'a former member'}${lead.deletedBy?.role ? ` (${ROLE_LABELS[lead.deletedBy.role]})` : ''}`}>
          {dateTime(lead.deletedAt)}{lead.deleteReason ? ` · “${lead.deleteReason}”` : ' · No reason given'}
        </Notice>
        {!data.canRestore && <Notice tone="danger" title="This lead cannot be restored">{data.restoreBlocker} You can still delete it permanently.</Notice>}
        <Card title="Lead">
          <dl className="kv-grid">
            <KeyValue label="Stage">{lead.status === 'open' ? stage?.name || lead.stage : <StatusBadge status={lead.status} />}</KeyValue>
            <KeyValue label="Value">{inr(lead.value)}{lead.quote?.tax > 0 ? ` · ${inr(lead.quote.total)} with GST` : ''}</KeyValue>
            <KeyValue label="Owner">{personName(lead.assignedTo) || 'Unassigned'}</KeyValue>
            <KeyValue label="Created">{`${dateLong(lead.createdAt)} by ${personName(lead.createdBy) || 'someone'}`}</KeyValue>
            {lead.source && <KeyValue label="Source">{lead.source}</KeyValue>}
            {lead.quotation && <KeyValue label="Quotation">{`Revision ${lead.quotation.revision} · ${lead.quotation.status}`}</KeyValue>}
          </dl>
          {lead.requirement && <p className="prewrap dl-requirement">{lead.requirement}</p>}
        </Card>
        {lead.items.length > 0 && (
          <Card title="Quote" subtitle={`${lead.items.length} line${lead.items.length === 1 ? '' : 's'} · ${inr(lead.quote?.total)} with GST`} flush>
            <ul className="dl-lines">
              {lead.items.map((item) => (
                <li key={item._id}>
                  <span><strong>{item.productName ? `${item.productName} — ${item.name}` : item.name}</strong><small>{item.qty} × {inr(item.price)}{item.unit ? ` / ${item.unit}` : ''}</small></span>
                  <em>{inr(lineAmount(item))}</em>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title="Customer">
          {lead.customer ? (
            <dl className="kv-grid">
              <KeyValue label="Company">{lead.customer.companyName}</KeyValue>
              <KeyValue label="Contact">{lead.customer.contactName}</KeyValue>
              <KeyValue label="Phone">{lead.customer.phone}</KeyValue>
              <KeyValue label="Email">{lead.customer.email}</KeyValue>
              {lead.customer.gstin && <KeyValue label="GSTIN" mono>{lead.customer.gstin}</KeyValue>}
            </dl>
          ) : <p className="muted">This customer was deleted.</p>}
        </Card>
        <Card title="History"><Timeline activities={lead.activities} /></Card>
      </div>
    );
  }
  return <Drawer onClose={onClose} width={760} label={lead ? `${leadNo(lead.number)} ${lead.title}` : 'Deleted lead'} header={header} footer={footer}>{body}</Drawer>;
}

export default function DeletedLeads() {
  const { bumpData } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [business, setBusiness] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState(() => new Set());
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      api.deletedLeads.list({ business: business || undefined, q: query.trim() || undefined, page })
        .then((result) => { if (!cancelled) { setData(result); setError(''); } })
        .catch((err) => { if (!cancelled) setError(err.message); });
    }, query ? 300 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [business, query, page, reload]);

  // Restoring or deleting the last leads of the last page moves back a page.
  useEffect(() => {
    if (data && page > data.pages) setPage(data.pages);
  }, [data, page]);

  // A filter change starts again on page 1 with nothing selected.
  const filterBy = (patch) => {
    if ('business' in patch) setBusiness(patch.business);
    if ('query' in patch) setQuery(patch.query);
    setPage(1);
    setSelected(new Set());
  };

  const done = () => {
    setSelected(new Set());
    setOpen('');
    setReload((value) => value + 1);
    bumpData();
  };

  const restore = async (leads) => {
    setBusy(true);
    try {
      const result = await api.deletedLeads.restore(leads.map((lead) => lead._id));
      if (result.restored) {
        const one = leads.length === 1 ? leads[0] : null;
        toast(one ? `${leadNo(one.number)} is back in ${one.business?.name || 'its business'}` : `${leadsWord(result.restored)} restored`);
      }
      if (result.skipped.length) toast(`${leadsWord(result.skipped.length)} could not be restored: ${result.skipped[0].reason}`, 'error');
      done();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const purge = async (leads) => {
    const one = leads.length === 1 ? leads[0] : null;
    const ok = await confirm({
      title: one ? `Delete ${leadNo(one.number)} permanently?` : `Delete ${leadsWord(leads.length)} permanently?`,
      message: `${one ? 'The lead' : 'These leads'}, with ${one ? 'its' : 'their'} quote, quotation and activity, will be removed for good. This cannot be undone.`,
      confirmLabel: 'Delete permanently',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const result = await api.deletedLeads.purge(leads.map((lead) => lead._id));
      toast(one ? `${leadNo(one.number)} deleted permanently` : `${leadsWord(result.deleted)} deleted permanently`);
      done();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const leads = data?.leads || [];
  const chosen = leads.filter((lead) => selected.has(lead._id));
  const allChosen = leads.length > 0 && chosen.length === leads.length;
  const toggle = (id) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(leads.map((lead) => lead._id)));

  return (
    <div className="deleted-leads-page">
      <PageHeader title="Deleted leads"
        subtitle="Leads deleted by a Business Admin, Admin or Agent in any business. Restore one to put it back as it was, or delete it permanently." />

      <div className="toolbar">
        <select className="filter-select" value={business} onChange={(event) => filterBy({ business: event.target.value })} aria-label="Business">
          <option value="">All businesses{data ? ` (${count(data.all)})` : ''}</option>
          {(data?.businesses || []).map((item) => <option key={item._id} value={item._id}>{item.name} ({count(item.count)})</option>)}
        </select>
        <label className="search-box">
          <Search size={16} />
          <input value={query} onChange={(event) => filterBy({ query: event.target.value })} placeholder="Search lead number, title, customer or reason" aria-label="Search deleted leads" />
          {query && <button type="button" onClick={() => filterBy({ query: '' })} aria-label="Clear search"><X size={14} /></button>}
        </label>
      </div>

      {chosen.length > 0 && (
        <div className="dl-bulk" role="region" aria-label="Selected leads">
          <strong>{leadsWord(chosen.length)} selected</strong>
          <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => restore(chosen)} disabled={busy}>Restore</Button>
          <Button size="sm" variant="danger" icon={Trash2} onClick={() => purge(chosen)} disabled={busy}>Delete permanently</Button>
          <button type="button" className="link-btn" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      <Card flush>
        {error ? (
          <EmptyState icon={Trash2} title="Deleted leads could not load" text={error} />
        ) : !data ? (
          <Spinner />
        ) : !leads.length ? (
          <EmptyState icon={Trash2} title={query || business ? 'Nothing matches' : 'No deleted leads'}
            text={query || business ? 'Try another search or business.' : 'When someone in a business deletes a lead, it waits here for you.'} />
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table deleted-table">
                <thead>
                  <tr>
                    <th className="dl-check"><input type="checkbox" checked={allChosen} onChange={toggleAll} aria-label="Select every lead on this page" /></th>
                    <th>Lead</th><th>Business</th><th>Customer</th><th className="num">Value</th><th>Deleted by</th><th>Deleted</th><th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {leads.map((lead) => (
                    <tr key={lead._id} className={cx('click-row', selected.has(lead._id) && 'is-selected')} onClick={() => setOpen(lead._id)}>
                      <td className="dl-check" onClick={(event) => event.stopPropagation()}>
                        <input type="checkbox" checked={selected.has(lead._id)} onChange={() => toggle(lead._id)} aria-label={`Select ${leadNo(lead.number)}`} />
                      </td>
                      <td>
                        <div className="lead-cell">
                          <span className="lead-no">{leadNo(lead.number)}</span>
                          <span className="lead-title">{lead.title}</span>
                        </div>
                      </td>
                      <td className="nowrap">{lead.business?.name || <span className="muted">Removed business</span>}</td>
                      <td><div className="cust-cell"><strong>{lead.customer ? customerName(lead.customer) : 'Customer deleted'}</strong>{lead.customer?.phone && <small>{lead.customer.phone}</small>}</div></td>
                      <td className="num strong">{lead.value ? inr(lead.value) : <span className="muted">—</span>}</td>
                      <td><DeletedBy lead={lead} /></td>
                      <td className="nowrap">
                        <span title={dateTime(lead.deletedAt)}>{relative(lead.deletedAt)}</span>
                        {lead.deleteReason && <small className="dl-reason" title={lead.deleteReason}>“{lead.deleteReason}”</small>}
                      </td>
                      <td className="dl-actions" onClick={(event) => event.stopPropagation()}>
                        <IconButton icon={RotateCcw} size="sm" label={`Restore ${leadNo(lead.number)}`} onClick={() => restore([lead])} disabled={busy} />
                        <IconButton icon={Trash2} size="sm" tone="danger" label={`Delete ${leadNo(lead.number)} permanently`} onClick={() => purge([lead])} disabled={busy} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.pages > 1 && (
              <div className="pager">
                <span className="muted">Page {data.page} of {data.pages} · {leadsWord(data.total)}</span>
                <div className="row-gap">
                  <Button variant="secondary" size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => { setPage(page - 1); setSelected(new Set()); }}>Previous</Button>
                  <Button variant="secondary" size="sm" iconRight={ChevronRight} disabled={page >= data.pages} onClick={() => { setPage(page + 1); setSelected(new Set()); }}>Next</Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      {open && <DeletedLeadDrawer id={open} onClose={() => setOpen('')} onRestore={restore} onPurge={purge} busy={busy} />}
    </div>
  );
}
