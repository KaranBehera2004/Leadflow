import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, CheckCircle2, Clock3, Download, FilePen, History, Landmark, ListPlus, Lock, Mail, MessageCircle, Palette, Pencil, RotateCcw, Send, ShieldCheck, ShieldOff, Undo2, XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useConfirm, useToast } from '../lib/context';
import { customerName, dateLong, dateTime, inr, leadNo, personName, relative } from '../lib/format';
import { emailReady } from '../lib/email';
import { BANK_FIELDS, PAYMENT_FIELDS, filledRows, paymentOf } from '../lib/payment';
import { navigate } from '../lib/router';
import { INTRO_PLACEHOLDERS, approvalOff, historyText, latestVersion, quotationNumber, statusOf, versionWord } from '../lib/quotation';
import { discountText, lineAmount, lineDiscount } from '../lib/quote';
import { NegotiatedNote, discountName } from '../components/QuoteEditor';
import { DetailList, PaymentFields, StandardDialog, TermsField } from '../components/BankInformation';
import { DiscountApproval, discountBlocked } from '../components/DiscountApproval';
import PdfPreview from '../components/PdfPreview';
import QuoteLinesModal from '../components/QuoteLinesModal';
import EmailSend from '../components/EmailSend';
import WhatsAppSend, { whatsappReady } from '../components/WhatsAppSend';
import { Badge, Button, Card, EmptyState, Input, Modal, Notice, Spinner, TextArea, Toggle, cx } from '../components/ui';

// The quotation studio (#/quote/<lead id>): the words of a lead's quotation on the left, the PDF
// beside them, updating as you type. Changes save by themselves. An Agent sends it to the
// Business Admin, who approves it or sends it back with a note; only then can it be downloaded.
// With quotation approval switched off, whoever prepares it finalises it.

const fieldsOf = (quotation) => ({
  subject: quotation.subject || '',
  customIntro: Boolean(quotation.customIntro),
  intro: quotation.intro || '',
  notes: quotation.notes || '',
  customPayment: Boolean(quotation.customPayment),
  payment: paymentOf(quotation.payment),
  customTerms: Boolean(quotation.customTerms),
  terms: quotation.terms || '',
  validityDays: quotation.validityDays || 15,
});

const HISTORY_ICONS = { created: FilePen, submitted: Send, approved: CheckCircle2, changes: RotateCcw, withdrawn: Undo2, revised: FilePen, reset: RotateCcw };

/** A short message to go with an action (required for "Send back"). */
function NoteDialog({ title, subtitle, label, placeholder, required = false, confirmLabel, variant = 'primary', icon, onClose, onSubmit }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const ok = await onSubmit(note.trim());
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal title={title} subtitle={subtitle} size="sm" onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={variant} icon={icon} onClick={submit} loading={busy} disabled={required && !note.trim()}>{confirmLabel}</Button></>}>
      <TextArea label={label} rows={4} value={note} onChange={(event) => setNote(event.target.value)} placeholder={placeholder} required={required} maxLength={1000} />
    </Modal>
  );
}

/** Where the quotation stands, and what to do next, in one line. off: quotation approval is switched off. */
function StatusBanner({ quotation, isOwner, canEdit, needsApproval, off }) {
  const submitter = personName(quotation.submittedBy);
  const reviewer = personName(quotation.reviewedBy);
  if (quotation.status === 'pending' && off && !isOwner) {
    return (
      <Notice tone="info" icon={ShieldOff} title="Quotation approval is switched off now">
        This quotation does not have to wait any more. {canEdit ? 'Finalise it yourself, or withdraw it to change something first.' : 'Its owner can finalise it.'}
      </Notice>
    );
  }
  if (quotation.status === 'pending') {
    return (
      <Notice tone="warning" icon={Clock3} title={isOwner ? `${submitter || 'Your team'} sent this for your approval` : 'Waiting for the Business Admin’s approval'}>
        {isOwner
          ? <>Sent {relative(quotation.submittedAt)}. Check it in the preview, then approve it or send it back with a note.{off && ` Quotation approval is off, so ${submitter || 'your team'} can also finalise it.`}</>
          : <>Sent {relative(quotation.submittedAt)}. You can download it once it’s approved. Withdraw it if you need to change something.</>}
        {quotation.history?.at(-1)?.action === 'submitted' && quotation.history.at(-1).note && <p className="qs-quote">“{quotation.history.at(-1).note}”</p>}
      </Notice>
    );
  }
  if (quotation.status === 'changes') {
    return (
      <Notice tone="danger" icon={RotateCcw} title={`${reviewer || 'The Business Admin'} asked for changes`}>
        <p className="qs-quote">“{quotation.reviewNote}”</p>
        Make the changes, then {needsApproval ? 'send it again' : 'finalise it'}.
      </Notice>
    );
  }
  if (quotation.status === 'approved') {
    return (
      <Notice tone="success" icon={ShieldCheck} title={`${statusOf(quotation).label}${reviewer ? ` by ${reviewer}` : ''} on ${dateLong(quotation.reviewedAt)}`}>
        Download the PDF and send it to the customer.{quotation.reviewNote && <p className="qs-quote">“{quotation.reviewNote}”</p>}
      </Notice>
    );
  }
  return (
    <Notice tone="info" icon={FilePen} title="Draft">
      {needsApproval
        ? 'When it’s ready, send it to the Business Admin for approval. The PDF can be downloaded once it’s approved.'
        : 'When it’s ready, finalise it to download the PDF.'}
    </Notice>
  );
}

function LinesCard({ lead, editable, onEdit }) {
  const quote = lead.quote || {};
  return (
    <Card title="Quote lines" subtitle={lead.items.length ? `${lead.items.length} line${lead.items.length === 1 ? '' : 's'} · ${inr(quote.total)} with GST` : 'What the customer is quoted for'}
      actions={editable && lead.items.length > 0 && <Button variant="secondary" size="sm" icon={Pencil} onClick={onEdit}>Edit lines</Button>}>
      {lead.items.length ? (
        <>
          <ul className="qs-lines">
            {lead.items.map((item) => {
              const onRequest = item.listPrice === null && !Number(item.price);
              return (
                <li key={item._id}>
                  <div>
                    <strong>{item.productName ? `${item.productName} — ${item.name}` : item.name}</strong>
                    <small>{Number(item.qty).toLocaleString('en-IN')}{item.qtyLabel ? ` ${item.qtyLabel}` : ''} × {onRequest ? 'on request' : inr(item.price)}{item.unit ? ` / ${item.unit}` : ''}{lineDiscount(item) > 0 ? ` · ${discountText(item.discountKind, item.discount)} off` : ''}{item.setupFee > 0 ? ` · + ${inr(item.setupFee)} one-time` : ''}</small>
                    <NegotiatedNote item={item} />
                  </div>
                  <span>{onRequest ? '—' : inr(lineAmount(item) + (Number(item.setupFee) || 0))}</span>
                </li>
              );
            })}
          </ul>
          <dl className="qs-totals">
            <div><dt>Subtotal</dt><dd>{inr(quote.subtotal)}</dd></div>
            {quote.oneTime > 0 && <div><dt>One-time charges</dt><dd>{inr(quote.oneTime)}</dd></div>}
            {quote.extraDiscount > 0 && <div><dt>{discountName(lead.discount)}</dt><dd>− {inr(quote.extraDiscount)}</dd></div>}
            {quote.tax > 0 && <div><dt>GST @ {quote.gstRate}%</dt><dd>{inr(quote.tax)}</dd></div>}
            <div className="qs-grand"><dt>Total</dt><dd>{inr(quote.total)}</dd></div>
            {quote.discount > 0 && <div className="qs-saving"><dt>Discount given</dt><dd>{inr(quote.discount)}</dd></div>}
          </dl>
        </>
      ) : (
        <EmptyState compact icon={ListPlus} title="No lines yet" text="Add the plans the customer chose in the demo, or your own lines."
          action={editable && <Button size="sm" icon={ListPlus} onClick={onEdit}>Add lines</Button>} />
      )}
    </Card>
  );
}

/** Said on a section's card when Quotation design leaves the section out. */
function HiddenNotice({ name, isOwner }) {
  return (
    <Notice tone="info" title="Not on the quotation" action={isOwner && <Button variant="secondary" size="sm" icon={Palette} onClick={() => navigate('/quotation-design')}>Quotation design</Button>}>
      {name} are switched off in Quotation design.
    </Notice>
  );
}

// The two cards below show the business's standard, or this quotation's own. approved: what the approved PDF says,
// which stays when the business changes its own. saved: "Saved", "Saving…". onEdit: opens the standard (Business Admin).

/** "Bank information": how the customer pays, and the account they pay into. */
function BankCard({ business, fields, onChange, approved, locked, isOwner, saved, onEdit }) {
  const standard = business.catalogSettings || {};
  const { bank, bankDetails, payment } = approved || standard;
  const hidden = business.quotationSettings?.showBank === false;
  const pays = filledRows(PAYMENT_FIELDS, payment);
  const account = filledRows(BANK_FIELDS, bank);
  const customise = (customPayment) => onChange({ customPayment, payment: customPayment && !filledRows(PAYMENT_FIELDS, fields.payment).length ? paymentOf(standard.payment) : fields.payment });
  return (
    <Card className="bi-card" title="Bank information" subtitle="In a box under the totals: how the customer pays, and your account."
      actions={!hidden && <>{fields.customPayment && saved}{isOwner && !approved && <Button variant="secondary" size="sm" icon={Pencil} onClick={onEdit}>Edit for all quotations</Button>}</>}>
      {hidden ? <HiddenNotice name="Payment and bank details" isOwner={isOwner} /> : (
        <>
          <fieldset className="qs-fields" disabled={locked}>
            {!approved && <Toggle compact checked={fields.customPayment} onChange={customise} disabled={locked} label="Use different payment details for this quotation" />}
            {fields.customPayment && !approved
              ? <PaymentFields value={fields.payment} onChange={(next) => onChange({ payment: next })} />
              : pays.length ? <DetailList rows={pays} inRow /> : <p className="qs-standard">No payment details.</p>}
          </fieldset>
          <div className="form-section bi-account">
            <h3><Landmark size={16} />Bank account</h3>
            {account.length > 0 && <DetailList rows={account} />}
            {bankDetails && <p className="qs-standard prewrap">{bankDetails}</p>}
            {!account.length && !bankDetails && (
              <Notice tone="warning" title="No bank account yet" action={isOwner && !approved && <Button size="sm" onClick={onEdit}>Add bank account</Button>}>
                {isOwner ? 'The customer cannot see where to pay.' : 'Ask your Business Admin to add it. Then it shows on every quotation.'}
              </Notice>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

/** "Terms & conditions": the standard ones, or this quotation's own. */
function TermsCard({ business, fields, onChange, approved, locked, isOwner, saved, onEdit }) {
  const standard = business.catalogSettings?.quoteTerms || '';
  const terms = approved ? approved.terms : standard;
  const hidden = business.quotationSettings?.showTerms === false;
  return (
    <Card className="bi-card" title="Terms & conditions" subtitle="At the end of the quotation, beside the signature."
      actions={!hidden && <>{fields.customTerms && saved}{isOwner && !approved && <Button variant="secondary" size="sm" icon={Pencil} onClick={onEdit}>Edit for all quotations</Button>}</>}>
      {hidden ? <HiddenNotice name="Terms & conditions" isOwner={isOwner} /> : (
        <fieldset className="qs-fields" disabled={locked}>
          {!approved && (
            <Toggle compact checked={fields.customTerms} disabled={locked} label="Use different terms & conditions for this quotation"
              onChange={(customTerms) => onChange({ customTerms, terms: customTerms && !fields.terms ? standard : fields.terms })} />
          )}
          {fields.customTerms && !approved
            ? <TermsField value={fields.terms} onChange={(next) => onChange({ terms: next })} payment={fields.customPayment ? fields.payment : business.catalogSettings?.payment} />
            : <p className="qs-standard prewrap">{terms || 'No terms yet.'}</p>}
        </fieldset>
      )}
    </Card>
  );
}

function HistoryCard({ quotation, business, onDownload }) {
  const events = (quotation.history || []).map((event, index, history) => ({ ...event, text: historyText(history, index) })).reverse();
  const versions = [...(quotation.versions || [])].reverse();
  return (
    <Card title="History and versions" subtitle="Who did what, and every final version">
      {versions.length > 0 && (
        <ul className="qs-versions">
          {versions.map((version) => (
            <li key={version.revision}>
              <ShieldCheck size={16} />
              <div>
                <strong>{quotationNumber(business, { number: quotation.number, revision: version.revision })}</strong>
                <small>{versionWord(quotation, version)} {dateTime(version.approvedAt)}{version.approvedBy ? ` by ${personName(version.approvedBy)}` : ''} · {inr(version.total)}</small>
              </div>
              <Button variant="ghost" size="sm" icon={Download} onClick={() => onDownload(version.revision)}>PDF</Button>
            </li>
          ))}
        </ul>
      )}
      <ol className="qs-history">
        {events.map((item, index) => {
          const Icon = HISTORY_ICONS[item.action] || History;
          return (
            <li key={`${item.at}-${index}`} className={`is-${item.action}`}>
              <span className="qs-history-icon"><Icon size={14} /></span>
              <div>
                <p><strong>{personName(item.by) || 'Someone'}</strong> {item.text.toLowerCase()}{item.revision ? ` (R${item.revision})` : ''}</p>
                {item.note && <p className="qs-quote">“{item.note}”</p>}
                <small title={dateTime(item.at)}>{relative(item.at)}</small>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

export default function QuotationStudio({ id }) {
  const { business, permissions, bumpData, noteApproval } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [lead, setLead] = useState(null);
  const [canEdit, setCanEdit] = useState(false);
  const [approval, setApproval] = useState(null); // the approval rule as the server last gave it with this quotation
  const [error, setError] = useState('');
  const [fields, setFields] = useState(null);
  const [saveState, setSaveState] = useState('saved');
  const [dialog, setDialog] = useState('');
  const [busy, setBusy] = useState('');
  const timer = useRef(null);
  const dirty = useRef(false);
  const latestFields = useRef(null);
  latestFields.current = fields;

  const apply = useCallback((result, { keepFields = false } = {}) => {
    setLead(result.lead);
    setCanEdit(result.canEdit);
    if (result.approval) {
      setApproval(result.approval);
      noteApproval(result.approval);
    }
    if (!keepFields && result.lead.quotation) setFields(fieldsOf(result.lead.quotation));
  }, [noteApproval]);

  // Open the lead's quotation, starting it when the lead has none yet.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let result = await api.leads.get(id);
        if (cancelled) return; // or a page opened twice at once would start the quotation twice
        if (!result.lead.quotation && result.canEdit && result.lead.status !== 'lost' && !discountBlocked(result.lead)) {
          result = await api.quotations.start(id);
          bumpData();
        }
        if (!cancelled) apply(result);
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    })();
    return () => { cancelled = true; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Whatever is still unsaved when leaving the page is saved on the way out.
  useEffect(() => () => {
    clearTimeout(timer.current);
    if (dirty.current && latestFields.current) api.quotations.update(id, latestFields.current).catch(() => {});
  }, [id]);

  const quotation = lead?.quotation;
  const status = quotation?.status;
  const isOwner = Boolean(permissions.canApproveQuotations);
  const needsApproval = Boolean(approval ? approval.needed : permissions.quotationNeedsApproval);
  const off = approval ? approval.off : approvalOff(business);
  const released = status === 'pending' && off && !isOwner; // sent for approval before it was switched off
  const final = needsApproval || (status === 'pending' && !released) ? 'approved' : 'finalised'; // how it becomes final from here
  const locked = !canEdit || status === 'approved' || (status === 'pending' && !isOwner);
  const linesEditable = canEdit && ['draft', 'changes'].includes(status);
  const design = business.quotationSettings || {};
  const number = quotationNumber(business, quotation);

  useEffect(() => {
    if (lead) document.title = `${number} · ${customerName(lead.customer)}`;
  }, [lead, number]);

  const save = useCallback(async (next) => {
    clearTimeout(timer.current);
    setSaveState('saving');
    try {
      const result = await api.quotations.update(id, next);
      apply(result, { keepFields: true });
      dirty.current = false;
      setSaveState('saved');
      return true;
    } catch (err) {
      setSaveState('error');
      toast(err.message, 'error');
      return false;
    }
  }, [id, apply, toast]);

  const change = (patch) => {
    const next = { ...fields, ...patch };
    setFields(next);
    dirty.current = true;
    setSaveState('unsaved');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save(next), 800);
  };

  /** Runs an action on the quotation once unsaved words are saved. message: the words, or a function of the answer. */
  const act = async (name, run, message) => {
    setBusy(name);
    try {
      if (dirty.current && !(await save(latestFields.current))) return false;
      const result = await run();
      apply(result);
      bumpData();
      if (message) toast(typeof message === 'function' ? message(result) : message);
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    } finally {
      setBusy('');
    }
  };

  const download = async (revision) => {
    setBusy(`download-${revision ?? 'latest'}`);
    try {
      await api.quotations.download(id, revision);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  // Approval may have been switched since this page was opened: the message says what became of the quotation.
  const submitted = (result) => {
    if (result.lead.quotation.status === 'pending') return needsApproval ? 'Sent for approval' : 'Quotation approval is on again, so it was sent to the Business Admin.';
    return needsApproval ? 'Quotation approval is off now, so it is finalised already. You can download it.' : 'Quotation finalised. You can download it now.';
  };
  const finalise = async () => {
    if (!lead.items.length) { toast('Add the quote lines first.', 'error'); return; }
    if (needsApproval) { setDialog('submit'); return; }
    if (await confirm({ title: `Finalise ${number}?`, message: 'It becomes the final quotation, ready to download and send. To change it later, you start a new revision.', confirmLabel: 'Finalise' })) {
      await act('submit', () => api.quotations.submit(id), submitted);
    }
  };
  const revise = async () => {
    const next = quotationNumber(business, { ...quotation, revision: quotation.revision + 1 });
    if (await confirm({ title: 'Make changes?', message: `This starts ${next} as a draft, ${needsApproval ? 'which needs approval again' : 'to be finalised again'}. The ${statusOf(quotation).label.toLowerCase()} ${number} stays downloadable until then.`, confirmLabel: 'Start the revision' })) {
      await act('revise', () => api.quotations.revise(id), `${next} started`);
    }
  };

  if (error) {
    return (
      <div className="qs-page">
        <Notice tone="danger" title="This quotation could not be opened" action={<Button variant="secondary" icon={ArrowLeft} onClick={() => navigate('/leads')}>Back to leads</Button>}>{error}</Notice>
      </div>
    );
  }
  if (!lead) return <Spinner label="Opening the quotation…" />;
  if (discountBlocked(lead)) return <div className="qs-page">
    <Button variant="secondary" icon={ArrowLeft} onClick={() => navigate(`/leads/${lead._id}`)}>Back to lead</Button>
    <DiscountApproval lead={lead} canEdit={canEdit} onSaved={apply} />
    <Notice tone="warning" title="Quotation is blocked">The discount must be approved before preparing or sending this quotation.</Notice>
  </div>;
  if (!quotation) {
    return (
      <div className="qs-page">
        <EmptyState icon={FilePen} title="No quotation yet" text={lead.status === 'lost' ? 'Reopen this lead before preparing a quotation.' : 'Only the lead’s owner or an Admin can start its quotation.'}
          action={<Button variant="secondary" icon={ArrowLeft} onClick={() => navigate(`/leads/${lead._id}`)}>Back to the lead</Button>} />
      </div>
    );
  }

  const approved = status === 'approved' ? latestVersion(quotation)?.says : null;
  const saved = !locked && <span className={cx('qs-save', saveState)}>{{ saved: 'Saved', saving: 'Saving…', unsaved: 'Unsaved', error: 'Not saved' }[saveState]}</span>;
  const section = { business, fields, onChange: change, approved, locked, isOwner, saved };
  const statusInfo = statusOf(quotation);
  const lockedText = status === 'approved' ? `${statusInfo.label}: choose “Make changes” to change it.` : released && canEdit ? 'Withdraw it to change it.' : 'Locked while it waits for approval.';
  const validTill = new Date(Date.now() + (Number(fields.validityDays) || 15) * 86400000);
  const actions = (
    <div className="qs-actions">
      {status === 'approved' ? (
        <>
          {canEdit && whatsappReady(business, permissions) && <Button variant="secondary" icon={MessageCircle} onClick={() => setDialog('whatsapp')}>Send on WhatsApp</Button>}
          {canEdit && emailReady(business, permissions) && <Button variant="secondary" icon={Mail} onClick={() => setDialog('email')}>Send by email</Button>}
          <Button icon={Download} loading={busy === 'download-latest'} onClick={() => download()}>Download PDF</Button>
        </>
      ) : (
        <Button variant="secondary" icon={Lock} disabled title={`The PDF can be downloaded once the quotation is ${final}`}>Download PDF</Button>
      )}
      {status === 'pending' && !isOwner && canEdit && (
        <Button variant="secondary" icon={Undo2} loading={busy === 'withdraw'} onClick={() => act('withdraw', () => api.quotations.withdraw(id), 'Withdrawn. You can change it now.')}>Withdraw to edit</Button>
      )}
      {(['draft', 'changes'].includes(status) || released) && canEdit && (
        <Button icon={needsApproval ? Send : CheckCircle2} loading={busy === 'submit'} onClick={finalise}>
          {needsApproval ? (status === 'changes' ? 'Send again for approval' : 'Send for approval') : 'Finalise'}
        </Button>
      )}
      {status === 'pending' && isOwner && (
        <>
          <Button variant="secondary" icon={RotateCcw} onClick={() => setDialog('changes')}>Send back</Button>
          <Button variant="success" icon={CheckCircle2} loading={busy === 'approve'} onClick={() => setDialog('approve')}>Approve</Button>
        </>
      )}
      {status === 'approved' && canEdit && <Button variant="secondary" icon={Pencil} loading={busy === 'revise'} onClick={revise}>Make changes</Button>}
    </div>
  );

  return (
    <div className="qs-page">
      <header className="qs-head">
        <a className="qs-back" href={`#/leads/${lead._id}`}><ArrowLeft size={15} />{leadNo(lead.number)} · {lead.title}</a>
        <div className="qs-head-row">
          <div className="qs-title">
            <h1>{design.title || 'Quotation'} <span>{number}</span></h1>
            <Badge tone={statusInfo.tone} dot>{statusInfo.label}</Badge>
          </div>
          {actions}
        </div>
        <p className="qs-sub">
          <span>{customerName(lead.customer)}</span>
          <span>{inr(lead.quote?.total || lead.value)} {lead.quote?.tax > 0 ? 'with GST' : ''}</span>
          <span>Prepared by {personName(lead.assignedTo) || personName(lead.createdBy)}</span>
        </p>
      </header>

      <StatusBanner quotation={quotation} isOwner={isOwner} canEdit={canEdit} needsApproval={needsApproval} off={off} />

      <div className="qs-layout">
        <div className="qs-editor">
          <LinesCard lead={lead} editable={linesEditable} onEdit={() => setDialog('lines')} />

          <Card title="What the quotation says" subtitle={locked ? lockedText : 'Changes save by themselves and show in the preview.'}
            actions={saved}>
            <fieldset className="qs-fields" disabled={locked}>
              <Input label="Subject" value={fields.subject} maxLength={200} onChange={(event) => change({ subject: event.target.value })} placeholder={lead.title} hint="Shown beside the customer’s details." />
              <div className="qs-field-group">
                <Toggle compact checked={fields.customIntro} label="Write a different introduction for this quotation"
                  onChange={(customIntro) => change({ customIntro, intro: customIntro && !fields.intro ? design.intro || '' : fields.intro })} />
                {fields.customIntro ? (
                  <TextArea rows={5} value={fields.intro} maxLength={2000} onChange={(event) => change({ intro: event.target.value })}
                    hint={`These fill themselves in: ${INTRO_PLACEHOLDERS.join(' ')}`} aria-label="Introduction" />
                ) : (
                  <p className="qs-standard prewrap">{design.intro || 'No standard introduction.'}</p>
                )}
              </div>
              <TextArea label="Notes" rows={3} value={fields.notes} maxLength={2000} onChange={(event) => change({ notes: event.target.value })}
                placeholder="Anything else for this customer: delivery dates, discounts, what's included…" hint="Shown after the totals." />
              <Input label="Valid for" type="number" min="1" max="365" suffix="days" value={fields.validityDays}
                onChange={(event) => change({ validityDays: event.target.value })} hint={`Valid till ${dateLong(validTill)} if ${final} today.`} />
            </fieldset>
          </Card>

          <BankCard {...section} onEdit={() => setDialog('standard-bank')} />
          <TermsCard {...section} onEdit={() => setDialog('standard-terms')} />

          <HistoryCard quotation={quotation} business={business} onDownload={download} />
        </div>

        <div className="qs-preview">
          <PdfPreview
            title={status === 'approved' ? `${statusInfo.label} PDF` : 'Live preview'}
            version={JSON.stringify([locked ? null : fields, quotation.updatedAt, status, lead.updatedAt, design, business.catalogSettings])}
            load={() => api.quotations.preview(id, locked ? {} : fields)}
            note={status === 'approved' ? 'This is exactly the PDF that downloads.' : `Every page says DRAFT until the quotation is ${final}.`}
            actions={isOwner && <Button variant="ghost" size="sm" icon={Palette} onClick={() => navigate('/quotation-design')}>Design</Button>}
          />
        </div>
      </div>

      {dialog === 'whatsapp' && <WhatsAppSend lead={lead} purpose="quotation" onClose={() => setDialog('')} onSent={(result) => { apply(result, { keepFields: true }); bumpData(); }} />}
      {dialog === 'email' && <EmailSend lead={lead} purpose="quotation" onClose={() => setDialog('')} onSent={(result) => { if (result.lead) apply(result, { keepFields: true }); bumpData(); }} />}
      {dialog.startsWith('standard-') && <StandardDialog section={dialog.slice(9)} onClose={() => setDialog('')} />}
      {dialog === 'lines' && <QuoteLinesModal lead={lead} onClose={() => setDialog('')} onSaved={(next) => { setLead(next); bumpData(); }} />}
      {dialog === 'submit' && (
        <NoteDialog title={`Send ${number} for approval?`} subtitle="The Business Admin checks it and approves it, or sends it back with a note. You can download it once it’s approved."
          label="Message for the Business Admin (optional)" placeholder="e.g. Customer asked for the yearly plan with 10 users." confirmLabel="Send for approval" icon={Send}
          onClose={() => setDialog('')} onSubmit={(note) => act('submit', () => api.quotations.submit(id, note), submitted)} />
      )}
      {dialog === 'approve' && (
        <NoteDialog title={`Approve ${number}?`} subtitle="It can be downloaded and sent to the customer straight away."
          label="Note for the Agent (optional)" placeholder="e.g. Good to go." confirmLabel="Approve" variant="success" icon={CheckCircle2}
          onClose={() => setDialog('')} onSubmit={(note) => act('approve', () => api.quotations.approve(id, note), 'Quotation approved')} />
      )}
      {dialog === 'changes' && (
        <NoteDialog title="Send it back for changes" subtitle="The Agent sees your note on the quotation and on the lead."
          label="What needs to change" placeholder="e.g. Add the yearly discount line and change the validity to 30 days." required confirmLabel="Send back" variant="danger" icon={XCircle}
          onClose={() => setDialog('')} onSubmit={(note) => act('changes', () => api.quotations.sendBack(id, note), 'Sent back with your note')} />
      )}
    </div>
  );
}
