import { useEffect, useMemo, useState } from 'react';
import {
  AlarmClock, ArrowRight, Building2, Check, Download, ExternalLink, FilePen, FileText, Mail, MapPin, MessageCircle, Pencil, Phone, Plus,
  RotateCcw, Trash2, Trophy, X, XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useConfirm, useToast } from '../lib/context';
import {
  customerName, dateLong, dateTime, districtOf, followUpState, followUpText, fromInput, inr, leadNo, personName, relative, toInputDate,
} from '../lib/format';
import { PRIORITIES } from '../lib/meta';
import { QUOTATION_STATUS, quotationNumber } from '../lib/quotation';
import { navigate } from '../lib/router';
import { ActivityComposer, FollowUpPicker, Timeline } from '../components/Activity';
import { CatalogBrowser } from '../components/Catalog';
import { QuoteEditor, customLine, discountDraft, discountPayload, itemsPayload, quoteFor } from '../components/QuoteEditor';
import WhatsAppSend, { whatsappReady } from '../components/WhatsAppSend';
import {
  Badge, Button, Card, Drawer, EmptyState, IconButton, Input, Menu, Modal, Notice, PriorityBadge, Spinner, StatusBadge, Tabs, TextArea, cx,
} from '../components/ui';

export const typeLabel = (business, type) => (type === 'catalog' ? business.catalogSettings?.label || 'Products' : business.catalogSettings?.otherLabel || 'Others');

export function TypeBadge({ type }) {
  const { business } = useApp();
  return <Badge tone={type === 'catalog' ? 'accent' : 'neutral'} className="type-badge">{typeLabel(business, type)}</Badge>;
}

const waLink = (phone) => `https://wa.me/${String(phone || '').replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}`;
/** The lead's quotation studio (it starts the quotation when the lead has none). */
export const openQuotation = (id) => navigate(`/quote/${id}`);

/** Whether the lead is at the Demo stage or past it, i.e. ready to be quoted. */
const pastDemo = (stages, lead) => {
  const sorted = [...stages].sort((a, b) => a.order - b.order);
  const demo = sorted.find((stage) => stage.key === 'demo');
  const current = sorted.find((stage) => stage.key === lead.stage);
  return Boolean(demo && current && current.order >= demo.order);
};

/** The lead's quotation: its number, where it is, and the way into it. */
function QuotationCard({ lead, canEdit, compact = false, onWhatsApp }) {
  const { business, permissions } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const quotation = lead.quotation;
  const canQuote = business.features.catalog || permissions.role === 'super_admin';
  if (!canQuote) return null;
  if (!quotation) {
    if (!canEdit || lead.status === 'lost') return null;
    return (
      <div className={cx('qcard', 'is-new', compact && 'compact')}>
        <span className="qcard-icon"><FilePen size={18} /></span>
        <div className="qcard-text">
          <strong>{pastDemo(business.pipelineStages, lead) ? 'Demo done? Prepare the quotation' : 'Quotation'}</strong>
          <small>Build it from the quote lines, see the PDF as you write it{permissions.quotationNeedsApproval ? ', and send it for approval' : ''}.</small>
        </div>
        <Button icon={FilePen} onClick={() => openQuotation(lead._id)}>Create quotation</Button>
      </div>
    );
  }
  const status = QUOTATION_STATUS[quotation.status];
  const download = async () => {
    setBusy(true);
    try { await api.quotations.download(lead._id); } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className={cx('qcard', `is-${quotation.status}`, compact && 'compact')}>
      <span className="qcard-icon"><status.icon size={18} /></span>
      <div className="qcard-text">
        <strong>{quotationNumber(business, quotation)} <Badge tone={status.tone} dot>{status.label}</Badge></strong>
        <small>
          {quotation.status === 'changes' && quotation.reviewNote ? `“${quotation.reviewNote}”`
            : quotation.status === 'pending' ? `Sent ${relative(quotation.submittedAt)} by ${personName(quotation.submittedBy) || 'the team'}`
              : quotation.status === 'approved' ? `Approved ${relative(quotation.reviewedAt)}${quotation.reviewedBy ? ` by ${personName(quotation.reviewedBy)}` : ''}`
                : `Draft, last changed ${relative(quotation.updatedAt)}`}
        </small>
      </div>
      <div className="qcard-actions">
        {quotation.status === 'approved' && <Button variant="secondary" icon={Download} loading={busy} onClick={download}>PDF</Button>}
        {quotation.status === 'approved' && onWhatsApp && <Button variant="secondary" icon={MessageCircle} onClick={onWhatsApp}>WhatsApp</Button>}
        <Button variant={quotation.status === 'approved' ? 'ghost' : 'primary'} iconRight={ArrowRight} onClick={() => openQuotation(lead._id)}>
          {quotation.status === 'pending' && permissions.canApproveQuotations ? 'Review' : 'Open'}
        </Button>
      </div>
    </div>
  );
}

function StageRail({ stages, lead, canEdit, busy, onMove }) {
  const current = stages.findIndex((stage) => stage.key === lead.stage);
  const lost = lead.status === 'lost';
  return (
    <ol className={cx('stage-rail', lost && 'is-lost')} aria-label="Lead stage">
      {stages.map((stage, index) => {
        const state = index < current ? 'done' : index === current ? 'current' : 'todo';
        return (
          <li key={stage.key} className={cx('rail-step', state, stage.isWon && 'won')} style={{ '--stage': stage.color }}>
            <button type="button" disabled={!canEdit || busy || index === current} onClick={() => onMove(stage)}
              title={index === current ? `Now in ${stage.name}` : `Move to ${stage.name}`} aria-current={index === current ? 'step' : undefined}>
              <span className="rail-dot">{state === 'done' ? <Check size={11} strokeWidth={3} /> : stage.isWon ? <Trophy size={11} /> : index + 1}</span>
              <span className="rail-name">{stage.name}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function LostModal({ reasons, onClose, onSubmit }) {
  const [reason, setReason] = useState(reasons[0] || '__other');
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const finalReason = reason === '__other' ? other.trim() : reason;
  const submit = async () => {
    setBusy(true);
    const ok = await onSubmit(finalReason);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal title="Mark this lead as lost" subtitle="The reason shows up in Reports, so the team can learn from it." size="sm" onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" onClick={submit} loading={busy} disabled={!finalReason}>Mark as lost</Button></>}>
      <div className="choice-list" role="radiogroup" aria-label="Why was it lost">
        {[...reasons, '__other'].map((item) => (
          <label key={item} className={cx('choice', reason === item && 'active')}>
            <input type="radio" name="lost-reason" checked={reason === item} onChange={() => setReason(item)} />
            <span>{item === '__other' ? 'Another reason' : item}</span>
          </label>
        ))}
      </div>
      {reason === '__other' && <Input label="Reason" value={other} onChange={(event) => setOther(event.target.value)} placeholder="Why was it lost?" autoFocus />}
    </Modal>
  );
}

/** Whether this person may delete the lead: what the server allows (routes/leads.js DELETE). */
export function mayDeleteLead(user, permissions, lead) {
  if (!permissions?.canDeleteLeads) return false;
  if (user.role !== 'agent') return true;
  const mine = (person) => String(person?._id || person || '') === String(user._id);
  return mine(lead.assignedTo) || mine(lead.createdBy);
}

// Deleting takes the lead out of the business for everyone; the Super Admin keeps it under Deleted
// leads, to restore it or delete it permanently.
export function DeleteLeadModal({ lead, onClose, onDeleted }) {
  const { user, business } = useApp();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const isSuper = user.role === 'super_admin';
  const submit = async () => {
    setBusy(true);
    try {
      await api.leads.remove(lead._id, reason.trim());
      toast(isSuper ? `${leadNo(lead.number)} deleted. You can restore it from Deleted leads.` : `${leadNo(lead.number)} deleted`);
      onClose();
      onDeleted?.();
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title={`Delete ${leadNo(lead.number)}?`} subtitle={lead.title} size="sm" onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" icon={Trash2} onClick={submit} loading={busy}>Delete lead</Button></>}>
      <p className="delete-note">
        It disappears from leads, quotations, follow-ups and reports for everyone in {business.name}.
        {isSuper ? ' You can restore it from Deleted leads.' : ' Only the Super Admin can restore it.'}
      </p>
      <TextArea label="Reason" hint="Optional. The Super Admin sees it with the deleted lead." value={reason} rows={2} maxLength={300}
        placeholder="e.g. Duplicate of another lead" onChange={(event) => setReason(event.target.value)} />
    </Modal>
  );
}

function EditLeadModal({ lead, onClose, onSave }) {
  const [form, setForm] = useState({ title: lead.title, requirement: lead.requirement || '', value: lead.value || '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const body = { title: form.title, requirement: form.requirement };
    if (!lead.items?.length) body.value = Number(form.value) || 0;
    const ok = await onSave(body, 'Lead details saved');
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal title="Edit lead details" onClose={onClose} size="md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
      <Input label="Title" required value={form.title} maxLength={160} onChange={(event) => setForm({ ...form, title: event.target.value })} />
      <TextArea label="Requirement" rows={5} value={form.requirement} onChange={(event) => setForm({ ...form, requirement: event.target.value })}
        placeholder="What does the customer need? Volumes, timelines, budget, decision makers…" />
      {lead.items?.length ? (
        <p className="field-hint">The lead value comes from its quote ({inr(lead.value)}). Change the quote to change it.</p>
      ) : (
        <Input label="Estimated value" type="number" min="0" prefix="₹" value={form.value} onChange={(event) => setForm({ ...form, value: event.target.value })} hint="Before GST." />
      )}
    </Modal>
  );
}

function FollowUpCard({ lead, canEdit, onSave }) {
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState(lead.nextFollowUpAt || '');
  const [note, setNote] = useState(lead.followUpNote || '');
  const [busy, setBusy] = useState(false);
  const state = followUpState(lead.nextFollowUpAt);
  const open = () => { setWhen(lead.nextFollowUpAt || ''); setNote(lead.followUpNote || ''); setEditing(true); };
  const save = async (next) => {
    setBusy(true);
    const ok = await onSave({ nextFollowUpAt: next || null, followUpNote: next ? note : '' }, next ? 'Follow-up scheduled' : 'Follow-up cleared');
    setBusy(false);
    if (ok) setEditing(false);
  };
  return (
    <Card title="Next follow-up" className={cx('follow-card', state && `is-${state}`)}
      actions={canEdit && lead.status === 'open' && !editing && <Button variant="ghost" size="sm" icon={lead.nextFollowUpAt ? Pencil : Plus} onClick={open}>{lead.nextFollowUpAt ? 'Change' : 'Schedule'}</Button>}>
      {editing ? (
        <div className="follow-edit">
          <FollowUpPicker value={when} onChange={setWhen} allowClear={false} />
          <input className="input" value={note} onChange={(event) => setNote(event.target.value)} placeholder="What is the follow-up for? (optional)" aria-label="Follow-up note" />
          <div className="row-gap end">
            {lead.nextFollowUpAt && <Button variant="ghost" size="sm" onClick={() => save('')} disabled={busy}>Clear follow-up</Button>}
            <Button variant="secondary" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" onClick={() => save(when)} loading={busy} disabled={!when}>Save</Button>
          </div>
        </div>
      ) : lead.nextFollowUpAt ? (
        <div className="follow-show">
          <span className={cx('follow-icon', state)}><AlarmClock size={18} /></span>
          <div>
            <strong>{followUpText(lead.nextFollowUpAt)}</strong>
            <small>{state === 'overdue' ? `Overdue — was due ${relative(lead.nextFollowUpAt)}` : relative(lead.nextFollowUpAt)}</small>
            {lead.followUpNote && <p>{lead.followUpNote}</p>}
          </div>
        </div>
      ) : (
        <p className="muted">{lead.status === 'open' ? 'Nothing scheduled. Plan the next call so this lead does not go cold.' : 'This lead is closed.'}</p>
      )}
    </Card>
  );
}

function CustomerCard({ customer, linkable }) {
  if (!customer) return null;
  const address = customer.address || {};
  const place = [address.line1, address.line2, address.city, districtOf(address), address.state, address.pincode].filter(Boolean).join(', ');
  return (
    <Card title="Customer" className="customer-card"
      actions={linkable && <a className="card-link" href={`#/customers/${customer._id}`}>Open<ExternalLink size={13} /></a>}>
      <div className="cust-head">
        <span className="cust-mark"><Building2 size={18} /></span>
        <div>
          <strong>{customerName(customer)}</strong>
          <small>{[customer.contactName, customer.designation].filter(Boolean).join(' · ')}</small>
        </div>
        <Badge tone={customer.type === 'customer' ? 'success' : 'neutral'}>{customer.type === 'customer' ? 'Customer' : 'Prospect'}</Badge>
      </div>
      <ul className="contact-lines">
        {customer.phone && (
          <li>
            <Phone size={15} /><a href={`tel:${customer.phone}`}>{customer.phone}</a>
            <a className="wa-link" href={waLink(customer.whatsapp || customer.phone)} target="_blank" rel="noreferrer" title="Open WhatsApp"><MessageCircle size={14} />WhatsApp</a>
          </li>
        )}
        {customer.altPhone && <li><Phone size={15} /><a href={`tel:${customer.altPhone}`}>{customer.altPhone}</a><span className="muted small">alternate</span></li>}
        {customer.email && <li><Mail size={15} /><a href={`mailto:${customer.email}`}>{customer.email}</a></li>}
        {place && <li><MapPin size={15} /><span>{place}</span></li>}
        {customer.gstin && <li><FileText size={15} /><span className="mono">{customer.gstin}</span>{customer.gstStatus && <Badge tone={/active/i.test(customer.gstStatus) ? 'success' : 'warning'}>{customer.gstStatus}</Badge>}</li>}
      </ul>
    </Card>
  );
}

function QuotePanel({ lead, canEdit, onSave, onWhatsApp }) {
  const { business, permissions } = useApp();
  const [draft, setDraft] = useState(null);
  const [discount, setDiscount] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const gstRate = lead.quote?.gstRate ?? business.catalogSettings?.gstRate ?? 18;
  const canQuote = business.features.catalog || permissions.role === 'super_admin';

  const start = () => {
    setDiscount(discountDraft(lead.discount));
    setDraft(toDraft(lead.items));
  };
  const toDraft = (items) => items.map((item) => ({
    ...item,
    key: item.kind === 'custom' ? `custom:${item._id}` : `${item.kind}:${item.product}:${item.planRef}`,
    product: item.product ? String(item.product) : item.product,
    price: item.price ?? '',
    listPrice: item.listPrice ?? null,
  }));
  const openCatalog = async () => {
    setPicking(true);
    if (!catalog) {
      try { setCatalog((await api.catalog.get()).products); } catch { setCatalog([]); }
    }
  };
  const save = async () => {
    const unnamed = draft.find((item) => item.kind === 'custom' && !String(item.name).trim());
    if (unnamed) { await onSave(null, 'Give every custom line a name.'); return; }
    setBusy(true);
    const ok = await onSave({ items: itemsPayload(draft), ...(permissions.canEditPrices ? { discount: draft.length ? discountPayload(discount) : null } : {}) }, draft.length ? 'Quote saved' : 'Quote cleared');
    setBusy(false);
    if (ok) setDraft(null);
  };

  if (draft) {
    const total = quoteFor(draft, gstRate, discount).total;
    return (
      <div className="quote-panel">
        {['pending', 'approved'].includes(lead.quotation?.status) && (
          <Notice tone="warning" title="Saving new lines sends the quotation back to draft">
            {lead.quotation.status === 'approved' ? 'It then needs approval again as its next revision; the approved one stays downloadable.' : 'It is waiting for approval and will need to be sent again.'}
          </Notice>
        )}
        <QuoteEditor items={draft} onChange={setDraft} gstRate={gstRate} canEditPrices={permissions.canEditPrices}
          discount={discount} onDiscountChange={setDiscount}
          onAddProducts={canQuote ? openCatalog : undefined} onAddCustom={() => setDraft([...draft, customLine()])} />
        <div className="quote-actions">
          <span className="muted">New total {inr(total)}</span>
          <Button variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
          <Button onClick={save} loading={busy}>Save quote</Button>
        </div>
        {picking && (
          <Modal title="Add from the catalog" subtitle="Open a product card and add plans or add-ons." size="xl" onClose={() => setPicking(false)}
            footer={<Button onClick={() => setPicking(false)}>Done · {draft.length} line{draft.length === 1 ? '' : 's'}</Button>}>
            {catalog ? <CatalogBrowser products={catalog} items={draft} onChange={setDraft} /> : <Spinner />}
          </Modal>
        )}
      </div>
    );
  }

  if (!lead.items.length) {
    return (
      <div className="quote-panel">
        <QuotationCard lead={lead} canEdit={canEdit} onWhatsApp={onWhatsApp} />
        <EmptyState icon={FileText} title="No quote lines yet"
          text={lead.type === 'catalog' ? 'Pick plans from the catalog to build the quote.' : 'Add catalog plans or your own lines to send a quotation.'}
          action={canEdit && <Button icon={Plus} onClick={start}>Add quote lines</Button>} />
      </div>
    );
  }
  return (
    <div className="quote-panel">
      <QuotationCard lead={lead} canEdit={canEdit} onWhatsApp={onWhatsApp} />
      <QuoteEditor readOnly items={lead.items} gstRate={gstRate} discount={lead.discount} />
      <div className="quote-actions">
        <span className="muted">The quotation PDF uses these lines.</span>
        {canEdit && <Button variant="secondary" icon={Pencil} onClick={start}>Edit lines</Button>}
      </div>
    </div>
  );
}

export default function LeadDetail({ id, onClose, onChanged }) {
  const { business, permissions, user } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [lead, setLead] = useState(null);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState('');
  const [members, setMembers] = useState([]);
  const stages = business.pipelineStages;

  useEffect(() => {
    let cancelled = false;
    setLead(null);
    setError('');
    api.leads.get(id)
      .then((result) => { if (!cancelled) { setLead(result.lead); setCanEdit(result.canEdit); } })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [id]);

  useEffect(() => {
    if (permissions.canAssign) api.users.list().then((result) => setMembers(result.users.filter((member) => member.isActive !== false))).catch(() => {});
  }, [permissions.canAssign]);

  // Every change goes through here: save, show the result, and refresh the lists behind the drawer.
  const save = async (body, message) => {
    if (!body) { toast(message, 'error'); return false; }
    setBusy(true);
    try {
      const result = await api.leads.update(id, body);
      setLead(result.lead);
      setCanEdit(result.canEdit);
      if (message) toast(message);
      onChanged?.();
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const logActivity = async (body) => {
    setBusy(true);
    try {
      const result = await api.leads.log(id, body);
      setLead(result.lead);
      toast('Activity saved');
      onChanged?.();
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const moveTo = async (stage) => {
    if (stage.isWon && !(await confirm({ title: `Move to ${stage.name}?`, message: 'This marks the lead as won and the customer as a paying customer.', confirmLabel: 'Yes, order closed' }))) return;
    const ok = await save({ stage: stage.key }, stage.isWon ? 'Order closed — lead marked as won' : `Moved to ${stage.name}`);
    // The demo is done: prepare the quotation straight away.
    if (ok && stage.key === 'quotation' && !lead.quotation && (business.features.catalog || permissions.role === 'super_admin')) openQuotation(id);
  };

  const owner = useMemo(() => lead?.assignedTo, [lead]);
  // WhatsApp through the connected number (Settings → WhatsApp), for whoever may change the lead.
  const canWhatsApp = Boolean(lead && canEdit && whatsappReady(business, permissions));
  const sendQuotation = canWhatsApp ? () => setDialog('whatsapp-quotation') : undefined;
  const whatsappSent = (result) => { setLead(result.lead); setCanEdit(result.canEdit); onChanged?.(); };
  const header = lead && (
    <div className="ld-head">
      <div className="ld-head-top">
        <span className="lead-no">{leadNo(lead.number)}</span>
        <TypeBadge type={lead.type} />
        <PriorityBadge priority={lead.priority} />
        {lead.status !== 'open' && <StatusBadge status={lead.status} />}
        <div className="ld-head-actions">
          {(lead.quotation || (lead.items?.length > 0 && canEdit)) && (business.features.catalog || permissions.role === 'super_admin') && (
            <Button variant="secondary" size="sm" icon={FileText} onClick={() => openQuotation(lead._id)}>
              {lead.quotation ? `${quotationNumber(business, lead.quotation)} · ${QUOTATION_STATUS[lead.quotation.status].short || QUOTATION_STATUS[lead.quotation.status].label}` : 'Create quotation'}
            </Button>
          )}
          {canWhatsApp && <Button variant="secondary" size="sm" icon={MessageCircle} onClick={() => setDialog('whatsapp')}>WhatsApp</Button>}
          <Menu label="Lead actions" items={[
            canEdit && { label: 'Edit details', icon: Pencil, onClick: () => setDialog('edit') },
            lead.quotation && { label: 'Open quotation', icon: FileText, onClick: () => openQuotation(lead._id) },
            canEdit && lead.status === 'open' && { label: 'Mark as lost', icon: XCircle, onClick: () => setDialog('lost') },
            canEdit && lead.status !== 'open' && { label: 'Reopen lead', icon: RotateCcw, onClick: () => save({ status: 'open' }, 'Lead reopened') },
            mayDeleteLead(user, permissions, lead) && { divider: true },
            mayDeleteLead(user, permissions, lead) && { label: 'Delete lead', icon: Trash2, danger: true, onClick: () => setDialog('delete') },
          ].filter(Boolean)} />
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
      </div>
      <h2 className="ld-title">{lead.title}</h2>
      <p className="ld-sub">
        <Building2 size={14} />{customerName(lead.customer)}
        {lead.customer?.contactName && lead.customer.companyName && <span>· {lead.customer.contactName}</span>}
        {lead.customer?.phone && <a href={`tel:${lead.customer.phone}`}>· {lead.customer.phone}</a>}
      </p>
    </div>
  );

  let body;
  if (error) body = <Notice tone="danger" title="This lead could not be opened">{error}</Notice>;
  else if (!lead) body = <Spinner />;
  else {
    body = (
      <>
        <div className="ld-progress">
          <StageRail stages={stages} lead={lead} canEdit={canEdit} busy={busy} onMove={moveTo} />
          {lead.status === 'lost' ? (
            <Notice tone="danger" icon={XCircle} title={`Lost${lead.closedAt ? ` on ${dateLong(lead.closedAt)}` : ''}`}
              action={canEdit && <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => save({ status: 'open' }, 'Lead reopened')}>Reopen</Button>}>
              {lead.lostReason}
            </Notice>
          ) : lead.status === 'won' ? (
            <Notice tone="success" icon={Trophy} title={`Order closed${lead.closedAt ? ` on ${dateLong(lead.closedAt)}` : ''}`}
              action={canEdit && <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => save({ status: 'open' }, 'Lead reopened')}>Reopen</Button>}>
              {inr(lead.value)} won{lead.quote?.tax > 0 ? ` · ${inr(lead.quote.total)} with GST` : ''}.
            </Notice>
          ) : canEdit && (
            <div className="ld-close-actions">
              <span className="muted small">Click a stage to move the lead.</span>
              <Button variant="ghost" size="sm" icon={XCircle} onClick={() => setDialog('lost')}>Mark lost</Button>
              <Button variant="success" size="sm" icon={Trophy} onClick={() => moveTo(stages.find((stage) => stage.isWon))}>Mark won</Button>
            </div>
          )}
          {!canEdit && <p className="muted small">You can view this lead. Only its owner or an Admin can change it.</p>}
        </div>

        <Tabs value={tab} onChange={setTab} className="ld-tabs" tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'quote', label: 'Quotation', count: lead.items.length || undefined },
          { id: 'activity', label: 'Activity', count: lead.activities.length },
        ]} />

        {tab === 'overview' && (
          <div className="ld-overview">
            <div className="ld-main">
              <Card title="Requirement" actions={canEdit && <Button variant="ghost" size="sm" icon={Pencil} onClick={() => setDialog('edit')}>Edit</Button>}>
                {lead.requirement ? <p className="prewrap">{lead.requirement}</p> : !lead.items.length && <p className="muted">No requirement written yet.</p>}
                {lead.items.length > 0 && (
                  <div className="ld-items">
                    {lead.items.map((item) => (
                      <span key={item._id} className="item-chip">
                        <strong>{item.productName || item.name}</strong>
                        {item.productName && <span>{item.name}</span>}
                        <em>{item.listPrice === null && !Number(item.price) ? 'On request' : inr((Number(item.price) || 0) * (Number(item.qty) || 0) + (Number(item.setupFee) || 0))}</em>
                      </span>
                    ))}
                    <button type="button" className="link-btn" onClick={() => setTab('quote')}>See quote</button>
                  </div>
                )}
              </Card>
              {(lead.quotation || (lead.status === 'open' && pastDemo(stages, lead))) && <QuotationCard lead={lead} canEdit={canEdit} compact onWhatsApp={sendQuotation} />}
              <FollowUpCard key={`${lead.nextFollowUpAt}-${lead.status}`} lead={lead} canEdit={canEdit} onSave={save} />
              <Card title="Recent activity" actions={<button type="button" className="link-btn" onClick={() => setTab('activity')}>{canEdit ? 'Log activity' : 'All activity'}</button>}>
                <Timeline activities={lead.activities} limit={4} />
              </Card>
            </div>
            <aside className="ld-side">
              <Card title="Deal">
                <dl className="deal-list">
                  <div className="deal-value"><dt>Value</dt><dd>{inr(lead.value)}<small>{!lead.items.length ? 'estimated, before GST' : lead.quote?.tax > 0 ? `before GST · ${inr(lead.quote.total)} with GST` : 'from the quote'}</small></dd></div>
                  <div>
                    <dt>Priority</dt>
                    <dd>{canEdit ? (
                      <select className="inline-select" value={lead.priority} onChange={(event) => save({ priority: event.target.value }, 'Priority changed')} aria-label="Priority">
                        {PRIORITIES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                      </select>
                    ) : <PriorityBadge priority={lead.priority} />}</dd>
                  </div>
                  <div>
                    <dt>Source</dt>
                    <dd>{canEdit ? (
                      <select className="inline-select" value={lead.source || ''} onChange={(event) => save({ source: event.target.value }, 'Source saved')} aria-label="Source">
                        <option value="">Not set</option>
                        {[...new Set([...(business.sources || []), ...(lead.source ? [lead.source] : [])])].map((source) => <option key={source} value={source}>{source}</option>)}
                      </select>
                    ) : lead.source || <span className="muted">Not set</span>}</dd>
                  </div>
                  <div>
                    <dt>Expected close</dt>
                    <dd>{canEdit ? (
                      <input type="date" className="inline-select" value={toInputDate(lead.expectedCloseDate)} aria-label="Expected close date"
                        onChange={(event) => save({ expectedCloseDate: event.target.value ? fromInput(`${event.target.value}T12:00`) : null }, 'Expected close date saved')} />
                    ) : lead.expectedCloseDate ? dateLong(lead.expectedCloseDate) : <span className="muted">Not set</span>}</dd>
                  </div>
                  <div>
                    <dt>Owner</dt>
                    <dd>{permissions.canAssign ? (
                      <select className="inline-select" value={owner?._id || ''} onChange={(event) => save({ assignedTo: event.target.value || null }, 'Owner changed')} aria-label="Owner">
                        <option value="">Unassigned</option>
                        {owner && !members.some((member) => member._id === owner._id) && <option value={owner._id}>{personName(owner)}</option>}
                        {members.map((member) => <option key={member._id} value={member._id}>{personName(member)}{member._id === user._id ? ' (me)' : ''}</option>)}
                      </select>
                    ) : personName(owner) || <span className="muted">Unassigned</span>}</dd>
                  </div>
                  <div><dt>Created</dt><dd>{dateLong(lead.createdAt)}<small>by {personName(lead.createdBy) || 'someone'}</small></dd></div>
                  <div><dt>Last update</dt><dd title={dateTime(lead.updatedAt)}>{relative(lead.updatedAt)}</dd></div>
                </dl>
              </Card>
              <CustomerCard customer={lead.customer} linkable={business.features.customers || permissions.role === 'super_admin'} />
            </aside>
          </div>
        )}

        {tab === 'quote' && <QuotePanel lead={lead} canEdit={canEdit} onSave={save} onWhatsApp={sendQuotation} />}

        {tab === 'activity' && (
          <div className="ld-activity">
            {canEdit && (
              <Card title="Log activity" subtitle="Calls, meetings and messages with the customer">
                <ActivityComposer onSubmit={logActivity} busy={busy} />
              </Card>
            )}
            <Card title="History">
              <Timeline activities={lead.activities} />
            </Card>
          </div>
        )}
      </>
    );
  }

  return (
    <Drawer onClose={onClose} width={940} label={lead ? `${leadNo(lead.number)} ${lead.title}` : 'Lead'}
      header={header || <div className="ld-head"><div className="ld-head-top"><span className="muted">Lead</span><div className="ld-head-actions"><IconButton icon={X} label="Close" onClick={onClose} /></div></div></div>}>
      {body}
      {dialog === 'lost' && lead && (
        <LostModal reasons={business.lostReasons || []} onClose={() => setDialog('')} onSubmit={(lostReason) => save({ status: 'lost', lostReason }, 'Lead marked as lost')} />
      )}
      {dialog === 'edit' && lead && <EditLeadModal lead={lead} onClose={() => setDialog('')} onSave={save} />}
      {dialog === 'whatsapp' && lead && <WhatsAppSend lead={lead} onClose={() => setDialog('')} onSent={whatsappSent} />}
      {dialog === 'whatsapp-quotation' && lead && <WhatsAppSend lead={lead} purpose="quotation" onClose={() => setDialog('')} onSent={whatsappSent} />}
      {dialog === 'delete' && lead && <DeleteLeadModal lead={lead} onClose={() => setDialog('')} onDeleted={() => { onChanged?.(); onClose(); }} />}
    </Drawer>
  );
}
