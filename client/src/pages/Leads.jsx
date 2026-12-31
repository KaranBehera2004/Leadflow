import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Kanban, List, Plus, Search, Target, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import {
  count, customerName, followUpState, followUpText, hexToRgba, inr, inrCompact, leadNo, personName, relative,
} from '../lib/format';
import { PRIORITIES } from '../lib/meta';
import { navigate } from '../lib/router';
import {
  Avatar, Badge, Button, EmptyState, IconButton, Notice, PageHeader, PriorityBadge, Segmented, Spinner, StagePill, Tabs, cx,
} from '../components/ui';
import LeadDetail, { DeleteLeadModal, StageMoveModal, TypeBadge, mayDeleteLead } from './LeadDetail';

const PAGE_SIZE = 25;
const BLANK = { type: '', status: 'open', stage: '', priority: '', source: '', assignedTo: '', follow: '', product: '', q: '', sort: 'updated' };
const FILTER_KEYS = Object.keys(BLANK);

function useDebounced(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

const fromQuery = (query) => Object.fromEntries(Object.entries(query || {}).filter(([key]) => FILTER_KEYS.includes(key)));

function productsOf(lead) {
  const names = [...new Set((lead.items || []).filter((item) => item.kind !== 'addon').map((item) => item.productName || item.name))];
  return names;
}

function FollowCell({ lead }) {
  if (lead.status !== 'open') return <span className="muted">—</span>;
  if (!lead.nextFollowUpAt) return <span className="follow-none">Not scheduled</span>;
  const state = followUpState(lead.nextFollowUpAt);
  return <span className={cx('follow-cell', state)}>{followUpText(lead.nextFollowUpAt)}</span>;
}

function LeadRow({ lead, stage, onDelete }) {
  const products = productsOf(lead);
  return (
    <tr className="click-row" onClick={() => navigate(`/leads/${lead._id}`)}>
      <td>
        <div className="lead-cell">
          <span className="lead-no">{leadNo(lead.number)}</span>
          <a href={`#/leads/${lead._id}`} className="lead-title" onClick={(event) => event.stopPropagation()}>{lead.title}</a>
          <div className="lead-tags">
            <TypeBadge type={lead.type} />
            {products.slice(0, 2).map((name) => <span key={name} className="mini-chip">{name}</span>)}
            {products.length > 2 && <span className="mini-chip">+{products.length - 2}</span>}
            {lead.priority === 'hot' && <PriorityBadge priority="hot" />}
          </div>
        </div>
      </td>
      <td>
        <div className="cust-cell">
          <strong>{customerName(lead.customer)}</strong>
          <small>{[lead.customer?.companyName && lead.customer?.contactName, lead.customer?.address?.city].filter(Boolean).join(' · ') || lead.customer?.phone}</small>
        </div>
      </td>
      <td>
        {lead.status === 'lost' ? <Badge tone="danger" dot>Lost</Badge> : <StagePill stage={stage} size="sm" />}
      </td>
      <td className="num strong">{lead.value ? inr(lead.value) : <span className="muted">—</span>}</td>
      <td><FollowCell lead={lead} /></td>
      <td>{lead.assignedTo ? <span className="person-cell"><Avatar name={personName(lead.assignedTo)} photo={lead.assignedTo.photo} size="xs" />{lead.assignedTo.firstName}</span> : <span className="muted">Unassigned</span>}</td>
      <td className="muted nowrap" title={new Date(lead.updatedAt).toLocaleString('en-IN')}>{relative(lead.updatedAt)}</td>
      <td className="lead-actions">
        {onDelete && <IconButton icon={Trash2} size="sm" tone="danger" label={`Delete ${leadNo(lead.number)}`} onClick={(event) => { event.stopPropagation(); onDelete(lead); }} />}
      </td>
    </tr>
  );
}

function Board({ leads, stages, canDrag, onMove }) {
  const [over, setOver] = useState('');
  const dragged = useRef('');
  return (
    <div className="board" role="list" aria-label="Pipeline board">
      {stages.map((stage) => {
        const items = leads.filter((lead) => lead.stage === stage.key);
        const value = items.reduce((total, lead) => total + (lead.value || 0), 0);
        return (
          <section key={stage.key} className={cx('board-col', over === stage.key && 'drop-over', stage.isWon && 'won')} role="listitem"
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setOver(stage.key); }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(''); }}
            onDrop={(event) => { event.preventDefault(); setOver(''); const id = dragged.current || event.dataTransfer.getData('text/plain'); dragged.current = ''; if (id) onMove(id, stage); }}>
            <header className="board-head" style={{ '--stage': stage.color, background: hexToRgba(stage.color, 0.08) }}>
              <span className="board-dot" />
              <strong>{stage.name}</strong>
              <span className="board-count">{items.length}</span>
              <span className="board-value">{inrCompact(value)}</span>
            </header>
            <div className="board-cards">
              {items.map((lead) => {
                const draggable = canDrag(lead);
                return (
                  <article key={lead._id} className={cx('board-card', draggable && 'draggable')} draggable={draggable}
                    onDragStart={(event) => { dragged.current = lead._id; event.dataTransfer.setData('text/plain', lead._id); event.dataTransfer.effectAllowed = 'move'; }}
                    onClick={() => navigate(`/leads/${lead._id}`)}>
                    <div className="bc-top">
                      <span className="lead-no">{leadNo(lead.number)}</span>
                      {lead.priority === 'hot' && <PriorityBadge priority="hot" />}
                    </div>
                    <a className="bc-title" href={`#/leads/${lead._id}`} onClick={(event) => event.stopPropagation()}>{lead.title}</a>
                    <p className="bc-cust">{customerName(lead.customer)}</p>
                    <div className="bc-foot">
                      <strong>{lead.value ? inrCompact(lead.value) : '—'}</strong>
                      {lead.status === 'open' && lead.nextFollowUpAt && <span className={cx('bc-follow', followUpState(lead.nextFollowUpAt))}>{followUpText(lead.nextFollowUpAt)}</span>}
                      {lead.assignedTo && <Avatar name={personName(lead.assignedTo)} photo={lead.assignedTo.photo} size="xs" />}
                    </div>
                  </article>
                );
              })}
              {!items.length && <p className="board-empty">Drop leads here</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export default function Leads() {
  const { business, permissions, user, route, dataVersion, bumpData, openComposer, stageOf } = useApp();
  const toast = useToast();
  const labels = { catalog: business.catalogSettings?.label || 'Products', other: business.catalogSettings?.otherLabel || 'Others' };
  const boardAllowed = business.features.pipeline || user.role === 'super_admin';
  const [filters, setFilters] = useState(() => ({ ...BLANK, ...fromQuery(route.query) }));
  const [view, setView] = useState(() => (boardAllowed && localStorage.getItem('flowdesk_leads_view') === 'board' ? 'board' : 'list'));
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [members, setMembers] = useState([]);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [moving, setMoving] = useState(null); // { lead, stage }: a card dropped on another column, waiting for the OK
  const q = useDebounced(filters.q, 300);
  const queryKey = JSON.stringify(route.query);

  useEffect(() => {
    if (!route.id && Object.keys(fromQuery(route.query)).length) setFilters((current) => ({ ...current, ...fromQuery(route.query) }));
  }, [queryKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (permissions.canAssign) api.users.list().then((result) => setMembers(result.users)).catch(() => {});
  }, [permissions.canAssign]);

  const query = useMemo(() => {
    const base = { ...filters, q };
    if (view === 'board') return { ...base, status: 'active', stage: '', page: 1, limit: 500, sort: 'updated' };
    return { ...base, page, limit: PAGE_SIZE };
  }, [filters, q, view, page]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.leads.list(query)
      .then((result) => { if (!cancelled) { setData(result); setError(''); } })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, dataVersion]);

  const set = (patch) => { setFilters((current) => ({ ...current, ...patch })); setPage(1); };
  const switchView = (next) => { setView(next); localStorage.setItem('flowdesk_leads_view', next); };
  const active = FILTER_KEYS.filter((key) => !['type', 'sort', 'status'].includes(key) && filters[key]).length + (filters.status !== 'open' ? 1 : 0);

  const canDrag = (lead) => permissions.isManager
    || String(lead.createdBy?._id || lead.createdBy) === String(user._id)
    || String(lead.assignedTo?._id || lead.assignedTo) === String(user._id);

  // A dropped card asks first (StageMoveModal), as a click on a lead's stage does.
  const move = (id, stage) => {
    const lead = data.leads.find((item) => item._id === id);
    if (lead && lead.stage !== stage.key) setMoving({ lead, stage });
  };
  const confirmMove = async (body) => {
    const { lead, stage } = moving;
    try {
      await api.leads.update(lead._id, body);
      setData((current) => ({ ...current, leads: current.leads.map((item) => (item._id === lead._id ? { ...item, stage: stage.key, status: stage.isWon ? 'won' : 'open' } : item)) }));
      toast(stage.isWon ? `${leadNo(lead.number)} — order closed` : `${leadNo(lead.number)} moved to ${stage.name}`);
      bumpData();
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { page: _page, limit: _limit, ...rest } = query;
      await api.leads.exportCsv(rest);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setExporting(false);
    }
  };

  const counts = data?.counts || { all: 0, catalog: 0, other: 0 };
  const tabs = [
    { id: '', label: 'All leads', count: counts.all },
    (business.features.catalog || counts.catalog > 0 || user.role === 'super_admin') && { id: 'catalog', label: labels.catalog, count: counts.catalog },
    { id: 'other', label: labels.other, count: counts.other },
  ];
  const memberOptions = members.filter((member) => member.isActive !== false || member._id === filters.assignedTo);

  return (
    <div className="leads-page">
      <PageHeader
        title="Leads"
        subtitle={data ? `${count(data.total)} lead${data.total === 1 ? '' : 's'} · ${inr(data.summary.value)} total value` : 'Loading…'}
        actions={permissions.canExport && <Button variant="secondary" icon={Download} onClick={exportCsv} loading={exporting}>Export</Button>}
      />

      <div className="leads-tabs-row">
        <Tabs tabs={tabs} value={filters.type} onChange={(type) => set({ type })} />
        {boardAllowed && (
          <Segmented size="sm" value={view} onChange={switchView} options={[{ value: 'list', label: 'List', icon: List }, { value: 'board', label: 'Board', icon: Kanban }]} />
        )}
      </div>

      <div className="toolbar">
        <label className="search-box">
          <Search size={16} />
          <input value={filters.q} onChange={(event) => set({ q: event.target.value })} placeholder="Search title, customer, phone, GSTIN or LD number" aria-label="Search leads" />
          {filters.q && <button type="button" onClick={() => set({ q: '' })} aria-label="Clear search"><X size={14} /></button>}
        </label>
        {view === 'list' && (
          <Segmented size="sm" value={filters.status} onChange={(status) => set({ status })}
            options={[{ value: 'open', label: 'Open' }, { value: 'won', label: 'Won' }, { value: 'lost', label: 'Lost' }, { value: '', label: 'All' }]} />
        )}
        <div className="filter-selects">
          {view === 'list' && (
            <select className="filter-select" value={filters.stage} onChange={(event) => set({ stage: event.target.value })} aria-label="Stage">
              <option value="">Any stage</option>
              {business.pipelineStages.map((stage) => <option key={stage.key} value={stage.key}>{stage.name}</option>)}
            </select>
          )}
          {permissions.canAssign && (
            <select className="filter-select" value={filters.assignedTo} onChange={(event) => set({ assignedTo: event.target.value })} aria-label="Owner">
              <option value="">Anyone</option>
              <option value="me">Assigned to me</option>
              <option value="none">Unassigned</option>
              {memberOptions.map((member) => <option key={member._id} value={member._id}>{personName(member)}</option>)}
            </select>
          )}
          <select className="filter-select" value={filters.priority} onChange={(event) => set({ priority: event.target.value })} aria-label="Priority">
            <option value="">Any priority</option>
            {PRIORITIES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
          {business.sources?.length > 0 && (
            <select className="filter-select" value={filters.source} onChange={(event) => set({ source: event.target.value })} aria-label="Source">
              <option value="">Any source</option>
              {business.sources.map((source) => <option key={source} value={source}>{source}</option>)}
            </select>
          )}
          <select className="filter-select" value={filters.follow} onChange={(event) => set({ follow: event.target.value })} aria-label="Follow-up">
            <option value="">Any follow-up</option>
            <option value="overdue">Overdue</option>
            <option value="today">Due today</option>
            <option value="upcoming">Upcoming</option>
            <option value="none">Not scheduled</option>
          </select>
          {view === 'list' && (
            <select className="filter-select" value={filters.sort} onChange={(event) => set({ sort: event.target.value })} aria-label="Sort">
              <option value="updated">Recently updated</option>
              <option value="created">Newest first</option>
              <option value="value">Highest value</option>
              <option value="followup">Next follow-up</option>
              <option value="number">Lead number</option>
            </select>
          )}
        </div>
        {filters.product && (
          <span className="filter-chip">Includes {route.query.productName || 'a product'}<button type="button" onClick={() => set({ product: '' })} aria-label="Remove product filter"><X size={12} /></button></span>
        )}
        {active > 0 && <button type="button" className="link-btn" onClick={() => { setFilters({ ...BLANK, type: filters.type, sort: filters.sort }); setPage(1); }}>Clear filters</button>}
      </div>

      {error && <Notice tone="danger" title="Leads could not load">{error}</Notice>}

      {!data ? <Spinner /> : view === 'board' ? (
        <div className={cx('board-wrap', loading && 'is-loading')}>
          {data.total > data.leads.length && <Notice tone="info">Showing the {data.leads.length} most recently updated leads. Use the filters to narrow the board.</Notice>}
          <Board leads={data.leads} stages={business.pipelineStages} canDrag={canDrag} onMove={move} />
        </div>
      ) : data.leads.length ? (
        <div className={cx('card card-flush table-card', loading && 'is-loading')}>
          <div className="table-scroll">
            <table className="data-table leads-table">
              <thead>
                <tr>
                  <th>Lead</th><th>Customer</th><th>Stage</th><th className="num">Value</th><th>Next follow-up</th><th>Owner</th><th>Updated</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.leads.map((lead) => (
                  <LeadRow key={lead._id} lead={lead} stage={stageOf(lead.stage)} onDelete={mayDeleteLead(user, permissions, lead) ? setDeleting : null} />
                ))}
              </tbody>
            </table>
          </div>
          {data.pages > 1 && (
            <div className="pager">
              <span className="muted">Page {data.page} of {data.pages} · {count(data.total)} leads</span>
              <div className="row-gap">
                <Button variant="secondary" size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="secondary" size="sm" iconRight={ChevronRight} disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="card">
          <EmptyState icon={Target}
            title={active || filters.q || filters.type ? 'No leads match' : 'No leads yet'}
            text={active || filters.q || filters.type ? 'Try other filters, or clear them to see every lead.' : `Create a lead from the ${labels.catalog} cards, or as ${labels.other} for any other requirement.`}
            action={<Button icon={Plus} onClick={() => openComposer()}>New lead</Button>} />
        </div>
      )}

      {route.page === 'leads' && route.id && <LeadDetail id={route.id} onClose={() => navigate('/leads')} onChanged={bumpData} />}
      {deleting && <DeleteLeadModal lead={deleting} onClose={() => setDeleting(null)} onDeleted={bumpData} />}
      {moving && <StageMoveModal stages={business.pipelineStages} lead={moving.lead} target={moving.stage} onClose={() => setMoving(null)} onMove={confirmMove} />}
    </div>
  );
}
