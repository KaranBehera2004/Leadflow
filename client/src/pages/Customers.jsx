import { useEffect, useState } from 'react';
import {
  Building2, ChevronLeft, ChevronRight, FileText, Mail, MapPin, MessageCircle, Pencil, Phone, Plus, Search, Trash2, UsersRound, X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useConfirm, useToast } from '../lib/context';
import { emailReady } from '../lib/email';
import { count, customerName, dateLong, districtOf, inr, leadNo, personName, relative } from '../lib/format';
import { navigate } from '../lib/router';
import EmailSend from '../components/EmailSend';
import { CustomerEmails } from '../components/EmailView';
import { CustomerForm, customerPayload, customerProblems, customerToForm, emptyCustomer } from '../components/CustomerForm';
import WhatsAppCall from '../components/WhatsAppCall';
import { whatsappReady } from '../components/WhatsAppSend';
import {
  Avatar, Badge, Button, Card, Drawer, EmptyState, IconButton, KeyValue, Menu, Modal, Notice, PageHeader, Segmented, Spinner, StagePill, StatusBadge, Tabs,
} from '../components/ui';

const PAGE_SIZE = 25;
const waLink = (phone) => `https://wa.me/${String(phone || '').replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}`;

function useDebounced(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function CustomerModal({ customer, members, onClose, onSaved }) {
  const { business, permissions } = useApp();
  const toast = useToast();
  const isNew = !customer;
  const [form, setForm] = useState(() => (customer ? customerToForm(customer) : emptyCustomer()));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const problem = customerProblems(form);
    if (problem) { setError(problem); return; }
    setSaving(true);
    setError('');
    try {
      const payload = customerPayload(form, { includeOwner: permissions.canAssign });
      const result = isNew ? await api.customers.create(payload) : await api.customers.update(customer._id, payload);
      toast(isNew ? `${customerName(result.customer)} added` : 'Customer saved');
      onSaved(result.customer);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal title={isNew ? 'Add customer' : `Edit ${customerName(customer)}`} subtitle={isNew ? 'Enter the GST number first — it fills most of the form.' : undefined} size="lg" onClose={onClose}
      footer={(
        <>
          {error && <span className="composer-error" role="alert">{error}</span>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>{isNew ? 'Add customer' : 'Save changes'}</Button>
        </>
      )}>
      <CustomerForm value={form} onChange={(value) => { setForm(value); setError(''); }} members={members} canAssign={permissions.canAssign} sources={business.sources || []}
        onUseExisting={(id) => { onClose(); navigate(`/customers/${id}`); }} />
    </Modal>
  );
}

function CustomerDrawer({ id, members, onClose, onChanged }) {
  const { business, permissions, openComposer, stageOf } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('details');
  const [editing, setEditing] = useState(false);
  // The numbers call on WhatsApp from this browser when WhatsApp is connected (components/WhatsAppCall.jsx).
  const [calling, setCalling] = useState('');
  const canCall = whatsappReady(business, permissions);
  // Emails go through the business's Brevo account when it is connected, else the person's own mail app.
  const canEmail = emailReady(business, permissions);
  const [writing, setWriting] = useState(false);
  const [emailsSent, setEmailsSent] = useState(0);
  const dial = (number, label = number) => (canCall
    ? <button type="button" className="contact-call" onClick={() => setCalling(number)} title={`WhatsApp call ${number}`}>{label}</button>
    : <a href={`tel:${number}`}>{label}</a>);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    api.customers.get(id).then((result) => { if (!cancelled) setData(result); }).catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [id]);

  const remove = async () => {
    const ok = await confirm({ title: `Delete ${customerName(data.customer)}?`, message: 'The customer and their details will be deleted. Customers with leads cannot be deleted.', confirmLabel: 'Delete customer', danger: true });
    if (!ok) return;
    try {
      await api.customers.remove(id);
      toast('Customer deleted');
      onChanged();
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const customer = data?.customer;
  const address = customer?.address || {};
  const leads = data?.leads || [];
  const open = leads.filter((lead) => lead.status === 'open');
  const wonValue = leads.filter((lead) => lead.status === 'won').reduce((total, lead) => total + (lead.value || 0), 0);

  const header = (
    <div className="ld-head">
      <div className="ld-head-top">
        {customer ? <Badge tone={customer.type === 'customer' ? 'success' : 'neutral'}>{customer.type === 'customer' ? 'Customer' : 'Prospect'}</Badge> : <span className="muted">Customer</span>}
        {customer?.gstStatus && <Badge tone={/active/i.test(customer.gstStatus) ? 'success' : 'warning'}>GST {customer.gstStatus.toLowerCase()}</Badge>}
        <div className="ld-head-actions">
          {customer && <Button size="sm" icon={Plus} onClick={() => openComposer({ customer })}>New lead</Button>}
          {customer && (data.canEdit || permissions.isOwner) && (
            <Menu label="Customer actions" items={[
              data.canEdit && { label: 'Edit customer', icon: Pencil, onClick: () => setEditing(true) },
              permissions.isOwner && { divider: true },
              permissions.isOwner && { label: 'Delete customer', icon: Trash2, danger: true, onClick: remove },
            ].filter(Boolean)} />
          )}
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
      </div>
      {customer && (
        <>
          <h2 className="ld-title">{customerName(customer)}</h2>
          <p className="ld-sub">{[customer.contactName, customer.designation].filter(Boolean).join(' · ')}{customer.address?.city ? ` · ${customer.address.city}` : ''}</p>
        </>
      )}
    </div>
  );

  return (
    <Drawer onClose={onClose} width={860} header={header} label={customer ? customerName(customer) : 'Customer'}>
      {error ? <Notice tone="danger" title="This customer could not be opened">{error}</Notice> : !data ? <Spinner /> : (
        <>
          <div className="mini-stats">
            <div><span>Leads</span><strong>{count(leads.length)}</strong></div>
            <div><span>Open</span><strong>{count(open.length)}</strong></div>
            <div><span>Open value</span><strong>{inr(open.reduce((total, lead) => total + (lead.value || 0), 0))}</strong></div>
            <div><span>Won</span><strong>{inr(wonValue)}</strong></div>
          </div>
          <div className="quick-contact">
            {customer.phone && (canCall
              ? <Button size="sm" variant="secondary" icon={Phone} onClick={() => setCalling(customer.whatsapp || customer.phone)}>Call</Button>
              : <a className="btn btn-secondary btn-sm" href={`tel:${customer.phone}`}><Phone size={14} /><span>Call</span></a>)}
            {customer.phone && <a className="btn btn-secondary btn-sm" href={waLink(customer.whatsapp || customer.phone)} target="_blank" rel="noreferrer"><MessageCircle size={14} /><span>WhatsApp</span></a>}
            {canEmail
              ? <Button size="sm" variant="secondary" icon={Mail} onClick={() => setWriting(true)}>Email</Button>
              : customer.email && <a className="btn btn-secondary btn-sm" href={`mailto:${customer.email}`}><Mail size={14} /><span>Email</span></a>}
          </div>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'details', label: 'Details' }, { id: 'leads', label: 'Leads', count: leads.length }, canEmail && { id: 'emails', label: 'Emails' }]} />
          {tab === 'emails' ? (
            <CustomerEmails customerId={customer._id} version={emailsSent} action={<Button size="sm" icon={Mail} onClick={() => setWriting(true)}>Send email</Button>} />
          ) : tab === 'details' ? (
            <div className="cust-details">
              <Card title="Business">
                <dl className="kv-grid">
                  <KeyValue label="Company">{customer.companyName}</KeyValue>
                  <KeyValue label="Legal name">{customer.legalName}</KeyValue>
                  <KeyValue label="Trade name">{customer.tradeName}</KeyValue>
                  <KeyValue label="Business type">{customer.constitution}</KeyValue>
                  <KeyValue label="Industry">{customer.industry}</KeyValue>
                  <KeyValue label="Website">{customer.website && <a href={/^https?:/.test(customer.website) ? customer.website : `https://${customer.website}`} target="_blank" rel="noreferrer">{customer.website}</a>}</KeyValue>
                </dl>
              </Card>
              <Card title="GST">
                <dl className="kv-grid">
                  <KeyValue label="GSTIN" mono>{customer.gstin}</KeyValue>
                  <KeyValue label="PAN" mono>{customer.pan}</KeyValue>
                  <KeyValue label="Status">{customer.gstStatus}</KeyValue>
                  <KeyValue label="Registered on">{customer.gstRegisteredOn && dateLong(customer.gstRegisteredOn)}</KeyValue>
                  <KeyValue label="Taxpayer type">{customer.taxpayerType}</KeyValue>
                  <KeyValue label="Nature of business">{customer.natureOfBusiness?.join(', ')}</KeyValue>
                </dl>
              </Card>
              <Card title="Contact">
                <dl className="kv-grid">
                  <KeyValue label="Contact person">{customer.contactName}</KeyValue>
                  <KeyValue label="Designation">{customer.designation}</KeyValue>
                  <KeyValue label="Mobile">{customer.phone && dial(customer.phone)}</KeyValue>
                  <KeyValue label="WhatsApp">{customer.whatsapp}</KeyValue>
                  <KeyValue label="Alternate phone">{customer.altPhone}</KeyValue>
                  {(customer.phones || []).map((item) => (
                    <KeyValue key={item.number} label={item.label || 'Business number'}>{dial(item.number)}</KeyValue>
                  ))}
                  <KeyValue label="Email">{customer.email && (canEmail ? <button type="button" className="contact-call contact-email" onClick={() => setWriting(true)} title={`Email ${customer.email}`}>{customer.email}</button> : <a href={`mailto:${customer.email}`}>{customer.email}</a>)}</KeyValue>
                </dl>
              </Card>
              <Card title="Address">
                <p className="address-block"><MapPin size={15} />{[address.line1, address.line2, address.city, districtOf(address), address.state, address.pincode, address.country].filter(Boolean).join(', ') || <span className="muted">No address saved.</span>}</p>
              </Card>
              <Card title="Record">
                <dl className="kv-grid">
                  <KeyValue label="Owner">{personName(customer.owner)}</KeyValue>
                  <KeyValue label="Source">{customer.source}</KeyValue>
                  <KeyValue label="Added">{`${dateLong(customer.createdAt)}${customer.createdBy ? ` by ${personName(customer.createdBy)}` : ''}`}</KeyValue>
                  <KeyValue label="Last change">{`${relative(customer.updatedAt)}${customer.updatedBy ? ` by ${personName(customer.updatedBy)}` : ''}`}</KeyValue>
                </dl>
                {customer.notes && <p className="prewrap notes-block">{customer.notes}</p>}
              </Card>
            </div>
          ) : leads.length ? (
            <ul className="cust-leads">
              {leads.map((lead) => (
                <li key={lead._id}>
                  <a href={`#/leads/${lead._id}`}>
                    <span className="lead-no">{leadNo(lead.number)}</span>
                    <span className="recent-main"><strong>{lead.title}</strong><small>{dateLong(lead.createdAt)}{lead.assignedTo ? ` · ${personName(lead.assignedTo)}` : ''}</small></span>
                    {lead.status === 'open' ? <StagePill stage={stageOf(lead.stage)} size="sm" /> : <StatusBadge status={lead.status} />}
                    <span className="recent-value">{lead.value ? inr(lead.value) : '—'}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={FileText} title="No leads for this customer yet" action={<Button size="sm" icon={Plus} onClick={() => openComposer({ customer })}>New lead</Button>} />
          )}
        </>
      )}
      {editing && customer && (
        <CustomerModal customer={customer} members={members} onClose={() => setEditing(false)}
          onSaved={(saved) => { setData((current) => ({ ...current, customer: saved })); onChanged(); }} />
      )}
      {calling && customer && <WhatsAppCall kind="customer" id={customer._id} customer={customer} to={calling} onClose={() => setCalling('')} />}
      {writing && customer && (
        <EmailSend customer={customer} onClose={() => setWriting(false)}
          onSent={() => {
            setEmailsSent((times) => times + 1);
            // The address typed for a customer without one may have been saved.
            if (!customer.email) api.customers.get(id).then(setData).catch(() => {});
          }} />
      )}
    </Drawer>
  );
}

export default function Customers() {
  const { permissions, route, dataVersion, bumpData } = useApp();
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [owner, setOwner] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [members, setMembers] = useState([]);
  const [adding, setAdding] = useState(false);
  const q = useDebounced(query, 300);

  useEffect(() => {
    if (permissions.canAssign) api.users.list().then((result) => setMembers(result.users)).catch(() => {});
  }, [permissions.canAssign]);

  useEffect(() => {
    let cancelled = false;
    api.customers.list({ q, type, owner, page, limit: PAGE_SIZE })
      .then((result) => { if (!cancelled) { setData(result); setError(''); } })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [q, type, owner, page, dataVersion]);

  return (
    <div className="customers-page">
      <PageHeader title="Customers" subtitle={data ? `${count(data.total)} ${data.total === 1 ? 'customer' : 'customers'}${permissions.isManager ? '' : ' you work with'}` : 'Loading…'}
        actions={<Button icon={Plus} onClick={() => setAdding(true)}>Add customer</Button>} />

      <div className="toolbar">
        <label className="search-box">
          <Search size={16} />
          <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search company, contact, phone, email, GSTIN or city" aria-label="Search customers" />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X size={14} /></button>}
        </label>
        <Segmented size="sm" value={type} onChange={(value) => { setType(value); setPage(1); }}
          options={[{ value: '', label: 'All' }, { value: 'prospect', label: 'Prospects' }, { value: 'customer', label: 'Customers' }]} />
        {permissions.canAssign && (
          <select className="filter-select" value={owner} onChange={(event) => { setOwner(event.target.value); setPage(1); }} aria-label="Owner">
            <option value="">Any owner</option>
            <option value="none">No owner</option>
            {members.map((member) => <option key={member._id} value={member._id}>{personName(member)}</option>)}
          </select>
        )}
      </div>

      {error && <Notice tone="danger" title="Customers could not load">{error}</Notice>}
      {!data ? <Spinner /> : data.customers.length ? (
        <div className="card card-flush table-card">
          <div className="table-scroll">
            <table className="data-table customers-table">
              <thead>
                <tr><th>Company</th><th>Contact</th><th>Location</th><th className="num">Leads</th><th className="num">Won value</th><th>Owner</th><th>Updated</th></tr>
              </thead>
              <tbody>
                {data.customers.map((customer) => (
                  <tr key={customer._id} className="click-row" onClick={() => navigate(`/customers/${customer._id}`)}>
                    <td>
                      <div className="company-cell">
                        <span className="cust-mark sm"><Building2 size={15} /></span>
                        <span>
                          <a href={`#/customers/${customer._id}`} onClick={(event) => event.stopPropagation()}><strong>{customerName(customer)}</strong></a>
                          {customer.gstin ? <small className="mono">{customer.gstin}</small> : (customer.industry || customer.type !== 'customer') && <small>{customer.industry || 'Prospect'}</small>}
                        </span>
                        {customer.type === 'customer' && <Badge tone="success">Customer</Badge>}
                      </div>
                    </td>
                    <td><div className="cust-cell"><strong>{customer.contactName}</strong><small>{customer.phone}</small></div></td>
                    <td className="muted">{[customer.address?.city, customer.address?.state].filter(Boolean).join(', ') || '—'}</td>
                    <td className="num">{customer.stats.leads ? <>{count(customer.stats.leads)}{customer.stats.open ? <span className="muted"> · {customer.stats.open} open</span> : null}</> : <span className="muted">—</span>}</td>
                    <td className="num">{customer.stats.wonValue ? inr(customer.stats.wonValue) : <span className="muted">—</span>}</td>
                    <td>{customer.owner ? <span className="person-cell"><Avatar name={personName(customer.owner)} photo={customer.owner.photo} size="xs" />{customer.owner.firstName}</span> : <span className="muted">—</span>}</td>
                    <td className="muted nowrap">{relative(customer.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.pages > 1 && (
            <div className="pager">
              <span className="muted">Page {data.page} of {data.pages}</span>
              <div className="row-gap">
                <Button variant="secondary" size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="secondary" size="sm" iconRight={ChevronRight} disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="card">
          <EmptyState icon={UsersRound} title={q || type || owner ? 'No customer matches' : 'No customers yet'}
            text={q || type || owner ? 'Try another search.' : 'Customers are added when you create a lead, or here.'}
            action={<Button icon={Plus} onClick={() => setAdding(true)}>Add customer</Button>} />
        </div>
      )}

      {adding && <CustomerModal members={members} onClose={() => setAdding(false)} onSaved={(customer) => { bumpData(); navigate(`/customers/${customer._id}`); }} />}
      {route.page === 'customers' && route.id && <CustomerDrawer id={route.id} members={members} onClose={() => navigate('/customers')} onChanged={bumpData} />}
    </div>
  );
}
