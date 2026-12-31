import { useEffect, useMemo, useState } from 'react';
import {
  AlarmClock, ArrowRight, Building2, Check, Download, ExternalLink, FilePen, FileText, Mail, MapPin, MessageCircle, Pencil, Phone, Plus,
  RotateCcw, Trash2, Trophy, X, XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import {
  customerName, dateLong, dateTime, districtOf, followUpState, followUpText, fromInput, inr, leadNo, personName, relative, toInputDate,
} from '../lib/format';
import { emailReady } from '../lib/email';
import { PRIORITIES } from '../lib/meta';
import { afterNewLines, approvalOff, quotationNumber, statusOf } from '../lib/quotation';
import { navigate } from '../lib/router';
import { ActivityComposer, FollowUpPicker, Timeline } from '../components/Activity';
import { CatalogBrowser } from '../components/Catalog';
import { QuoteEditor, customLine, discountDraft, discountPayload, itemsPayload, quoteFor } from '../components/QuoteEditor';
import EmailSend from '../components/EmailSend';
import WhatsAppSend, { whatsappReady } from '../components/WhatsAppSend';
import WhatsAppCall from '../components/WhatsAppCall';
import { DiscountApproval, discountBlocked } from '../components/DiscountApproval';
import {
  Avatar, Badge, Button, Card, Drawer, EmptyState, IconButton, Input, Menu, Modal, Notice, PriorityBadge, Spinner, StatusBadge, Tabs, TextArea, cx,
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
function QuotationCard({ lead, canEdit, compact = false, onWhatsApp, onEmail }) {
  const { business, permissions } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const quotation = lead.quotation;
  const canQuote = business.features.catalog || permissions.role === 'super_admin';
  if (!canQuote) return null;
  if (discountBlocked(lead)) return <Notice tone="warning" title="Quotation blocked">Approve the discount first. You can track it in Discount approvals.</Notice>;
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
  const status = statusOf(quotation);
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
              : quotation.status === 'approved' ? `${status.label} ${relative(quotation.reviewedAt)}${quotation.reviewedBy ? ` by ${personName(quotation.reviewedBy)}` : ''}`
                : `Draft, last changed ${relative(quotation.updatedAt)}`}
        </small>
      </div>
      <div className="qcard-actions">
        {quotation.status === 'approved' && <Button variant="secondary" icon={Download} loading={busy} onClick={download}>PDF</Button>}
        {quotation.status === 'approved' && onWhatsApp && <Button variant="secondary" icon={MessageCircle} onClick={onWhatsApp}>WhatsApp</Button>}
        {quotation.status === 'approved' && onEmail && <Button variant="secondary" icon={Mail} onClick={onEmail}>Email</Button>}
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

// What "done" means for the standard stages, shown when someone confirms them.
const STAGE_DONE = {
  identified: 'The customer and what they need are known.',
  demo: 'The product demo was given to the customer.',
  quotation: 'The quotation was prepared.',
  approval_pending: 'The quotation was sent for approval.',
  approval_received: 'The quotation was approved.',
};
// With quotation approval switched off, nobody waits for one.
const DONE_WITHOUT_APPROVAL = { ...STAGE_DONE, approval_received: 'The quotation was finalised.' };

/**
 * Moving a lead to another stage (the stage rail, Mark won, or the board). Forward: the person ticks
 * each stage it leaves behind as done (the current one, and any it skips). Back: they confirm the
 * step back. Either way an optional note goes into the lead's activity with the move.
 * onMove(body) saves and resolves true when it worked.
 */
export function StageMoveModal({ stages, lead, target, onClose, onMove }) {
  const off = approvalOff(useApp().business);
  const current = stages.findIndex((stage) => stage.key === lead.stage);
  const to = stages.findIndex((stage) => stage.key === target.key);
  const forward = to > current;
  const toConfirm = forward ? stages.slice(Math.max(current, 0), to).filter((stage) => !stage.isWon) : [];
  const [ticked, setTicked] = useState(() => new Set());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const allTicked = toConfirm.every((stage) => ticked.has(stage.key));
  const from = stages[current];
  const reopens = lead.status !== 'open' && !target.isWon;

  const toggle = (key) => setTicked((now) => {
    const next = new Set(now);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const submit = async () => {
    setBusy(true);
    const ok = await onMove({
      stage: target.key,
      ...(toConfirm.length ? { stageDone: toConfirm.map((stage) => stage.key) } : {}),
      ...(note.trim() ? { stageNote: note.trim() } : {}),
    });
    setBusy(false);
    if (ok) onClose();
  };

  const doneText = (stage, index) => {
    const isCurrent = index === 0 && stage.key === lead.stage;
    if (off && stage.key === 'approval_pending') return `${isCurrent ? 'The current stage' : 'Skipped on the way'} · Not needed while quotation approval is off, so just tick it`;
    return [isCurrent ? 'The current stage' : 'Skipped on the way: tick it only if it was done', (off ? DONE_WITHOUT_APPROVAL : STAGE_DONE)[stage.key]].filter(Boolean).join(' · ');
  };
  const title = target.isWon ? 'Close the order?' : forward ? `Move to ${target.name}?` : `Move back to ${target.name}?`;
  const action = target.isWon ? 'Yes, close the order' : forward ? `Yes, move to ${target.name}` : `Move back to ${target.name}`;
  return (
    <Modal size="sm" className="stage-move" title={title} subtitle={`${leadNo(lead.number)} · ${lead.title}`} onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant={target.isWon ? 'success' : 'primary'} icon={target.isWon ? Trophy : forward ? Check : RotateCcw} loading={busy} disabled={!allTicked} onClick={submit}>{action}</Button>
        </>
      )}>
      <div className="stage-move-path" aria-label={`From ${from?.name || 'no stage'} to ${target.name}`}>
        <span className="stage-chip" style={{ '--stage': from?.color }}><i />{from?.name || 'No stage'}</span>
        <ArrowRight size={16} aria-hidden="true" />
        <span className="stage-chip is-target" style={{ '--stage': target.color }}><i />{target.name}</span>
      </div>
      {toConfirm.length > 0 && (
        <fieldset className="stage-checks">
          <legend>{toConfirm.length === 1 ? 'Is this stage done?' : 'Are these stages done?'}</legend>
          {toConfirm.map((stage, index) => (
            <label key={stage.key} className={cx('stage-check', ticked.has(stage.key) && 'on')}>
              <input type="checkbox" checked={ticked.has(stage.key)} onChange={() => toggle(stage.key)} />
              <span className="stage-check-box" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>
              <span className="stage-check-text">
                <strong>{stage.name} is done</strong>
                <small>{doneText(stage, index)}</small>
              </span>
            </label>
          ))}
          {!allTicked && <p className="field-hint">Tick {toConfirm.length === 1 ? 'it' : 'each one'} to move the lead on.</p>}
        </fieldset>
      )}
      {!forward && (
        <p className="stage-move-text">
          The lead goes back to <strong>{target.name}</strong>. {stages.slice(to + 1, current + 1).filter((stage) => !stage.isWon).map((stage) => stage.name).join(', ') || 'The later stages'} will show as not done.
        </p>
      )}
      {target.isWon && <Notice tone="success" icon={Trophy}>This marks the lead as won and the customer as a paying customer.</Notice>}
      {reopens && <Notice icon={RotateCcw}>This lead is {lead.status === 'lost' ? 'marked as lost' : 'closed'}. Moving it reopens it.</Notice>}
      <TextArea label={forward ? 'What was done? (optional)' : 'Why move back? (optional)'} rows={2} maxLength={300} value={note}
        onChange={(event) => setNote(event.target.value)} hint="Saved with the move in the lead’s activity."
        placeholder={target.isWon ? 'e.g. Order confirmed by email; advance received' : forward ? 'e.g. Demo given to the owner; they asked for a quotation' : 'e.g. The customer wants a second demo'} />
    </Modal>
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

// onCall: the numbers call on WhatsApp from this browser (components/WhatsAppCall.jsx); without it, the phone's dialer.
// onEmail: the address opens Send email; without it, the person's own mail app.
function CustomerCard({ customer, linkable, onCall, onEmail }) {
  if (!customer) return null;
  const dial = (number) => (onCall
    ? <button type="button" className="contact-call" onClick={() => onCall(number)} title={`WhatsApp call ${number}`}>{number}</button>
    : <a href={`tel:${number}`}>{number}</a>);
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
            <Phone size={15} />{dial(customer.phone)}
            <a className="wa-link" href={waLink(customer.whatsapp || customer.phone)} target="_blank" rel="noreferrer" title="Open WhatsApp"><MessageCircle size={14} />WhatsApp</a>
          </li>
        )}
        {customer.altPhone && <li><Phone size={15} />{dial(customer.altPhone)}<span className="muted small">alternate</span></li>}
        {(customer.phones || []).map((item) => (
          <li key={item.number}><Phone size={15} />{dial(item.number)}<span className="muted small">{item.label || 'business'}</span></li>
        ))}
        {customer.email && <li><Mail size={15} />{onEmail ? <button type="button" className="contact-call contact-email" onClick={onEmail} title={`Email ${customer.email}`}>{customer.email}</button> : <a href={`mailto:${customer.email}`}>{customer.email}</a>}</li>}
        {place && <li><MapPin size={15} /><span>{place}</span></li>}
        {customer.gstin && <li><FileText size={15} /><span className="mono">{customer.gstin}</span>{customer.gstStatus && <Badge tone={/active/i.test(customer.gstStatus) ? 'success' : 'warning'}>{customer.gstStatus}</Badge>}</li>}
      </ul>
    </Card>
  );
}

function QuotePanel({ lead, canEdit, onSave, onWhatsApp, onEmail }) {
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
            {afterNewLines(lead.quotation, permissions.quotationNeedsApproval)}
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
        <QuotationCard lead={lead} canEdit={canEdit} onWhatsApp={onWhatsApp} onEmail={onEmail} />
        <EmptyState icon={FileText} title="No quote lines yet"
          text={lead.type === 'catalog' ? 'Pick plans from the catalog to build the quote.' : 'Add catalog plans or your own lines to send a quotation.'}
          action={canEdit && <Button icon={Plus} onClick={start}>Add quote lines</Button>} />
      </div>
    );
  }
  return (
    <div className="quote-panel">
      <QuotationCard lead={lead} canEdit={canEdit} onWhatsApp={onWhatsApp} onEmail={onEmail} />
      <QuoteEditor readOnly items={lead.items} gstRate={gstRate} discount={lead.discount} />
      <div className="quote-actions">
        <span className="muted">The quotation PDF uses these lines.</span>
        {canEdit && <Button variant="secondary" icon={Pencil} onClick={start}>Edit lines</Button>}
      </div>
    </div>
  );
}

export default function LeadDetail({ id, onClose, onChanged }) {
  const { business, permissions, user, noteApproval } = useApp();
  const toast = useToast();
  const [lead, setLead] = useState(null);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState('');
  const [calling, setCalling] = useState(''); // the number being called on WhatsApp
  const [members, setMembers] = useState([]);
  const [moving, setMoving] = useState(null); // the stage the lead is about to move to
  const stages = business.pipelineStages;

  useEffect(() => {
    let cancelled = false;
    setLead(null);
    setError('');
    api.leads.get(id)
      .then((result) => { if (!cancelled) { setLead(result.lead); setCanEdit(result.canEdit); noteApproval(result.approval); } })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [id, noteApproval]);

  // LeadFlow emails the team about a new lead after it is saved (server lib/leadEmail.js). The line about it is
  // fetched a moment later; a lead that changed here in the meantime is left as it is.
  const isNew = Boolean(lead) && emailReady(business, permissions) && Date.now() - new Date(lead.createdAt).getTime() < 30000 && !lead.activities.some((item) => item.type === 'email');
  useEffect(() => {
    if (!isNew) return undefined;
    let live = true;
    const look = () => api.leads.get(id).then((result) => { if (live) setLead((shown) => (shown?.updatedAt === result.lead.updatedAt ? result.lead : shown)); }).catch(() => {});
    const timers = [2500, 9000].map((pause) => setTimeout(look, pause));
    return () => { live = false; timers.forEach(clearTimeout); };
  }, [isNew, id]);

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

  // A click on a stage (or Mark won) asks first: StageMoveModal, then this saves the move.
  const moveTo = (stage) => { if (stage) setMoving(stage); };
  const confirmMove = async (body) => {
    const stage = stages.find((item) => item.key === body.stage);
    const ok = await save(body, stage.isWon ? 'Order closed — lead marked as won' : `Moved to ${stage.name}`);
    // The demo is done: prepare the quotation straight away.
    if (ok && stage.key === 'quotation' && !lead.quotation && (business.features.catalog || permissions.role === 'super_admin')) openQuotation(id);
    return ok;
  };

  const owner = useMemo(() => lead?.assignedTo, [lead]);
  // WhatsApp through the connected number (Settings → WhatsApp), for whoever may change the lead.
  const canWhatsApp = Boolean(lead && canEdit && whatsappReady(business, permissions));
  const sendQuotation = canWhatsApp ? () => setDialog('whatsapp-quotation') : undefined;
  const messageSent = (result) => { if (result.lead) { setLead(result.lead); setCanEdit(result.canEdit); } onChanged?.(); };
  // Email through the business's Brevo account (Settings → Email), for the same people.
  const canEmail = Boolean(lead && canEdit && emailReady(business, permissions));
  const emailQuotation = canEmail ? () => setDialog('email-quotation') : undefined;
  const header = lead && (
    <div className="ld-head">
      <div className="ld-head-top">
        <span className="lead-no">{leadNo(lead.number)}</span>
        <TypeBadge type={lead.type} />
        <PriorityBadge priority={lead.priority} />
        {lead.status !== 'open' && <StatusBadge status={lead.status} />}
        <div className="ld-head-actions">
          {(lead.quotation || (lead.items?.length > 0 && canEdit)) && (business.features.catalog || permissions.role === 'super_admin') && (
            <Button variant="secondary" size="sm" icon={FileText} disabled={discountBlocked(lead)} title={discountBlocked(lead) ? 'Discount approval is required first' : undefined} onClick={() => openQuotation(lead._id)}>
              {lead.quotation ? `${quotationNumber(business, lead.quotation)} · ${statusOf(lead.quotation).short || statusOf(lead.quotation).label}` : 'Create quotation'}
            </Button>
          )}
          {canWhatsApp && <Button variant="secondary" size="sm" icon={MessageCircle} onClick={() => setDialog('whatsapp')}>WhatsApp</Button>}
          {canEmail && <Button variant="secondary" size="sm" icon={Mail} onClick={() => setDialog('email')}>Email</Button>}
          <Menu label="Lead actions" items={[
            canEdit && { label: 'Edit details', icon: Pencil, onClick: () => setDialog('edit') },
            lead.quotation && !discountBlocked(lead) && { label: 'Open quotation', icon: FileText, onClick: () => openQuotation(lead._id) },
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
        {lead.customer?.phone && (canWhatsApp
          ? <button type="button" className="contact-call" onClick={() => setCalling(lead.customer.phone)} title={`WhatsApp call ${lead.customer.phone}`}>· {lead.customer.phone}</button>
          : <a href={`tel:${lead.customer.phone}`}>· {lead.customer.phone}</a>)}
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

        <DiscountApproval lead={lead} canEdit={canEdit} onSaved={(result) => { setLead(result.lead); setCanEdit(result.canEdit); onChanged?.(); }} />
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
              {(lead.quotation || (lead.status === 'open' && pastDemo(stages, lead))) && <QuotationCard lead={lead} canEdit={canEdit} compact onWhatsApp={sendQuotation} onEmail={emailQuotation} />}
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
                    <dd className={cx(owner && 'deal-owner')}>{owner && <Avatar name={personName(owner)} photo={owner.photo} size="sm" />}{permissions.canAssign ? (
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
              <CustomerCard customer={lead.customer} linkable={business.features.customers || permissions.role === 'super_admin'} onCall={canWhatsApp ? setCalling : undefined} onEmail={canEmail ? () => setDialog('email') : undefined} />
            </aside>
          </div>
        )}

        {tab === 'quote' && <QuotePanel lead={lead} canEdit={canEdit} onSave={save} onWhatsApp={sendQuotation} onEmail={emailQuotation} />}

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
      {moving && lead && <StageMoveModal stages={stages} lead={lead} target={moving} onClose={() => setMoving(null)} onMove={confirmMove} />}
      {dialog === 'edit' && lead && <EditLeadModal lead={lead} onClose={() => setDialog('')} onSave={save} />}
      {dialog === 'whatsapp' && lead && <WhatsAppSend lead={lead} onClose={() => setDialog('')} onSent={messageSent} />}
      {dialog === 'whatsapp-quotation' && lead && <WhatsAppSend lead={lead} purpose="quotation" onClose={() => setDialog('')} onSent={messageSent} />}
      {dialog === 'email' && lead && <EmailSend lead={lead} onClose={() => setDialog('')} onSent={messageSent} />}
      {dialog === 'email-quotation' && lead && <EmailSend lead={lead} purpose="quotation" onClose={() => setDialog('')} onSent={messageSent} />}
      {calling && lead && (
        <WhatsAppCall kind="lead" id={lead._id} customer={lead.customer} to={calling} onClose={() => setCalling('')}
          onEnded={(result) => { if (result?.lead) { setLead(result.lead); setCanEdit(result.canEdit); } onChanged?.(); }}
          onWhatsApp={() => { setCalling(''); setDialog('whatsapp'); }} />
      )}
      {dialog === 'delete' && lead && <DeleteLeadModal lead={lead} onClose={() => setDialog('')} onDeleted={() => { onChanged?.(); onClose(); }} />}
    </Drawer>
  );
}
