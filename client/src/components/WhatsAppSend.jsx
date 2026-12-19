import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, FileText, History, LayoutTemplate, MessageCircle, Send } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { customerName, dateLong, dateTime, inr } from '../lib/format';
import { QUOTATION_STATUS, latestVersion, quotationNumber } from '../lib/quotation';
import { navigate } from '../lib/router';
import { Badge, Button, Input, Modal, Notice, Segmented, Select, Spinner, TextArea } from './ui';

// Send WhatsApp from a lead, through the business's connected JustConnect WhatsApp number
// (Settings → WhatsApp; server routes/whatsapp.js): a message, an approved template, or the lead's
// approved quotation as a PDF (or, once the customer's 24 hours are over, in an approved template
// with a Document heading). It goes to any number saved on the customer, or another one typed in.
// purpose "quotation" opens on the Quotation tab. Once sent, the window shows what went where.

/** Whether this business can send WhatsApp now: the feature is on and a number is connected. */
export const whatsappReady = (business, permissions) => Boolean(
  (business?.features?.whatsapp || permissions?.role === 'super_admin') && business?.whatsapp?.connected,
);

const digitsOf = (value) => String(value || '').replace(/\D/g, '');
const lastTen = (value) => digitsOf(value).slice(-10);

/** A number as WhatsApp reads it, spaced for reading: 10 digits are Indian (+91). */
export function showNumber(value) {
  const raw = String(value || '').trim();
  const plain = digitsOf(raw);
  const indian = !raw.startsWith('+') && plain.length === 10 ? plain : plain.length === 12 && plain.startsWith('91') ? plain.slice(2) : '';
  if (indian) return `+91 ${indian.slice(0, 5)} ${indian.slice(5)}`;
  return plain ? `+${plain}` : '';
}

/** The numbers saved on the customer, WhatsApp first; a number saved twice is listed once. */
export function savedNumbers(customer = {}) {
  const list = [];
  const add = (number, label) => {
    const clean = String(number || '').trim();
    if (digitsOf(clean).length < 7) return;
    const same = list.find((item) => lastTen(item.number) === lastTen(clean));
    if (same) {
      if (!same.labels.includes(label)) same.labels.push(label);
    } else {
      list.push({ number: clean, labels: [label] });
    }
  };
  add(customer.whatsapp, 'WhatsApp');
  add(customer.phone, 'Mobile');
  add(customer.altPhone, 'Alternate');
  (customer.phones || []).forEach((item) => add(item.number, item.label || 'Business number'));
  return list.map((item) => ({ number: item.number, label: item.labels.join(', ') }));
}

const newRequestId = () => {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now()}${Math.random()}${Math.random()}`;
  return random.replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
};
/** The template's text with the values in place of {{1}}, {{2}}… (blank ones stay as they are). */
const fillIn = (text, blanks, values) => blanks.reduce((result, blank) => (values[blank.key]?.trim() ? result.split(blank.fills).join(values[blank.key].trim()) : result), text || '');
const filled = (blanks, given) => blanks.every((blank) => given[blank.key]?.trim());
const blankChoice = () => ({ templateId: '', values: {}, headerValues: {} });

function TemplateFields({ purpose, templates, error, choice, onChoice, contact }) {
  if (error) return <Notice tone="danger" title="Templates could not be loaded">{error}</Notice>;
  if (!templates) return <Spinner label="Loading templates…" />;
  if (!templates.length) {
    return (
      <Notice icon={LayoutTemplate} title={purpose === 'quotation' ? 'No approved template with a Document heading yet' : 'No approved templates yet'}>
        {purpose === 'quotation'
          ? 'Make one in the WhatsApp app → Templates with the heading set to Document. Once WhatsApp approves it, it appears here. Or ask the customer to message your number first, then send the PDF directly.'
          : 'Make one in the WhatsApp app → Templates. Once WhatsApp approves it, it appears here.'}
      </Notice>
    );
  }
  const template = templates.find((item) => item.templateId === choice.templateId);
  const set = (patch) => onChoice({ ...choice, ...patch });
  return (
    <>
      <Select label="Template" placeholder="Choose a template" value={choice.templateId}
        onChange={(event) => set({ templateId: event.target.value, values: contact ? { 0: contact } : {}, headerValues: {} })}
        options={templates.map((item) => ({ value: item.templateId, label: `${item.name} · ${item.language}${item.unavailable ? ' (not from here)' : ''}`, disabled: Boolean(item.unavailable) }))}
        hint={templates.some((item) => item.unavailable) ? 'Templates with a button that needs a value go only from the WhatsApp app.' : undefined} />
      {template && (
        <>
          {template.headerBlanks.map((blank) => (
            <Input key={`h${blank.key}`} label={`Heading ${blank.fills}`} value={choice.headerValues[blank.key] || ''}
              onChange={(event) => set({ headerValues: { ...choice.headerValues, [blank.key]: event.target.value } })} />
          ))}
          {template.blanks.map((blank) => (
            <Input key={blank.key} label={`Value for ${blank.fills}`} value={choice.values[blank.key] || ''}
              onChange={(event) => set({ values: { ...choice.values, [blank.key]: event.target.value } })} />
          ))}
          <div className="wa-preview" aria-label="How the message reads">
            {template.document && <span className="wa-preview-doc"><FileText size={15} />Quotation PDF</span>}
            {template.headerText && <strong>{fillIn(template.headerText, template.headerBlanks, choice.headerValues)}</strong>}
            <p>{fillIn(template.body, template.blanks, choice.values)}</p>
          </div>
        </>
      )}
    </>
  );
}

// What stops the quotation from going: there is none yet, or it is not approved.
function QuotationNotReady({ lead, number, onOpen }) {
  const quotation = lead.quotation;
  if (!quotation) {
    return (
      <Notice icon={FileText} title="This lead has no quotation yet"
        action={<Button size="sm" variant="secondary" iconRight={ArrowRight} onClick={onOpen}>Create quotation</Button>}>
        Prepare it in the quotation studio. Once it is approved, you can send it from here.
      </Notice>
    );
  }
  const status = QUOTATION_STATUS[quotation.status] || QUOTATION_STATUS.draft;
  const why = {
    draft: 'It is still a draft. Send it for approval from the quotation studio.',
    pending: 'It is waiting for the Business Admin’s approval.',
    changes: `Changes were requested${quotation.reviewNote ? `: “${quotation.reviewNote}”` : ''}. Make them and send it for approval again.`,
  }[quotation.status];
  return (
    <Notice tone="warning" icon={status.icon} title={<span className="wa-not-ready">{number} is not approved yet <Badge tone={status.tone} dot>{status.label}</Badge></span>}
      action={<Button size="sm" variant="secondary" iconRight={ArrowRight} onClick={onOpen}>Open quotation</Button>}>
      {why} Only an approved quotation can be sent on WhatsApp.
    </Notice>
  );
}

// The green tick: what went, to which number, from which, and when.
function SentView({ sent, from, contact, onClose }) {
  return (
    <Modal key="sent" size="sm" onClose={onClose} className="wa-send wa-sent"
      footer={<Button onClick={onClose} block>Done</Button>}>
      <div className="wa-sent-hero" role="status">
        <span className="wa-sent-check" aria-hidden="true"><Check size={30} strokeWidth={3} /></span>
        <h3>{sent.title}</h3>
        <p>Sent successfully on WhatsApp{contact ? ` to ${contact}` : ''}.</p>
      </div>
      <dl className="wa-sent-details">
        <div><dt>To</dt><dd>{showNumber(sent.to)}{sent.toLabel && <small>{sent.toLabel}</small>}</dd></div>
        <div><dt>From</dt><dd>{from}</dd></div>
        <div><dt>{sent.whatLabel}</dt><dd className="wa-sent-what">{sent.what}</dd></div>
        <div><dt>Sent at</dt><dd>{dateTime(sent.at)}</dd></div>
      </dl>
      <p className="wa-sent-note"><History size={14} />Saved in the lead’s activity. The customer’s reply arrives in your WhatsApp app’s Inbox.</p>
    </Modal>
  );
}

export default function WhatsAppSend({ lead, purpose = 'message', onClose, onSent }) {
  const { business, permissions } = useApp();
  const customer = lead.customer || {};
  const contact = customer.contactName || customer.companyName || '';
  const connected = business.whatsapp?.number;
  const from = connected ? [connected.name, showNumber(connected.phone)].filter(Boolean).join(' · ') : 'The connected number';
  const number = lead.quotation ? quotationNumber(business, lead.quotation) : '';
  const approved = lead.quotation?.status === 'approved';
  const version = approved ? latestVersion(lead.quotation) : null;
  const quotesOn = Boolean(business.features?.catalog || permissions.role === 'super_admin');
  const numbers = useMemo(() => savedNumbers(lead.customer || {}), [lead.customer]);

  const [requestId] = useState(newRequestId);
  const [pick, setPick] = useState(numbers.length ? '0' : 'other');
  const [other, setOther] = useState('');
  const [tab, setTab] = useState(purpose === 'quotation' && quotesOn ? 'quotation' : 'text');
  const [quoteWay, setQuoteWay] = useState('pdf'); // the quotation as a PDF, or in a template
  const [text, setText] = useState(contact ? `Hello ${contact}, ` : '');
  const [caption, setCaption] = useState(`Dear ${contact || 'Sir/Madam'},\n\nPlease find attached our quotation ${number}.\n\nRegards,\n${business.name}`);
  const [templates, setTemplates] = useState({});
  const [templateErrors, setTemplateErrors] = useState({});
  const [choices, setChoices] = useState({ message: blankChoice(), quotation: blankChoice() });
  const [windowClosed, setWindowClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(null);

  // Which template list is showing: the plain ones (Template tab) or those carrying the PDF.
  const templatePurpose = tab === 'template' ? 'message' : tab === 'quotation' && quoteWay === 'template' ? 'quotation' : '';
  useEffect(() => {
    if (!templatePurpose || templates[templatePurpose]) return;
    api.whatsapp.templates(templatePurpose === 'quotation' ? 'quotation' : undefined)
      .then((result) => setTemplates((current) => ({ ...current, [templatePurpose]: result.templates })))
      .catch((err) => setTemplateErrors((current) => ({ ...current, [templatePurpose]: err.message })));
  }, [templatePurpose, templates]);

  const choice = templatePurpose ? choices[templatePurpose] : null;
  const template = choice ? templates[templatePurpose]?.find((item) => item.templateId === choice.templateId) || null : null;
  const templateReady = Boolean(template && !template.unavailable && filled(template.blanks, choice.values) && filled(template.headerBlanks, choice.headerValues));

  // 10 digits are Indian; a number with + (or 11–15 digits) carries its country code, as the server reads it.
  const to = pick === 'other' ? other.trim() : numbers[Number(pick)]?.number || '';
  const toDigits = digitsOf(to);
  const toOk = to.startsWith('+') ? toDigits.length >= 8 && toDigits.length <= 15 : toDigits.length >= 10 && toDigits.length <= 15;
  const ready = toOk && (tab === 'text' ? Boolean(text.trim())
    : tab === 'template' ? templateReady
      : approved && (quoteWay === 'pdf' || templateReady));

  const openQuotation = () => { onClose(); navigate(`/quote/${lead._id}`); };

  const send = async () => {
    setBusy(true);
    setError('');
    const body = { to, requestId };
    if (tab === 'text') Object.assign(body, { kind: 'text', text });
    else if (tab === 'quotation' && quoteWay === 'pdf') Object.assign(body, { kind: 'quotation', caption });
    else Object.assign(body, { kind: tab === 'quotation' ? 'quotation' : 'template', templateId: choice.templateId, templateName: template.name, values: choice.values, headerValues: choice.headerValues });
    try {
      const result = await api.whatsapp.send(lead._id, body);
      const what = tab === 'text'
        ? { title: 'Message sent', whatLabel: 'Message', what: text.trim() }
        : tab === 'template'
          ? { title: 'Template sent', whatLabel: 'Template', what: fillIn(template.body, template.blanks, choice.values) || template.name }
          : { title: 'Quotation sent', whatLabel: 'Quotation', what: `${number} · PDF${quoteWay === 'template' ? ` in the template “${template.name}”` : ''}` };
      setSent({ ...what, to: result.to || to, toLabel: pick === 'other' ? '' : numbers[Number(pick)]?.label, at: new Date() });
      onSent?.(result);
    } catch (err) {
      if (err.code === 'WINDOW_CLOSED' && (tab === 'text' || (tab === 'quotation' && quoteWay === 'pdf'))) {
        setWindowClosed(true);
        if (tab === 'text') setTab('template');
        else setQuoteWay('template');
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  if (sent) return <SentView sent={sent} from={from} contact={contact} onClose={onClose} />;

  const tabs = [
    { value: 'text', label: 'Message', icon: MessageCircle },
    { value: 'template', label: 'Template', icon: LayoutTemplate },
    ...(quotesOn ? [{ value: 'quotation', label: 'Quotation', icon: FileText }] : []),
  ];
  return (
    <Modal size="md" onClose={onClose} className="wa-send" title="Send WhatsApp" subtitle={customerName(customer)}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          {(tab !== 'quotation' || approved) && <Button icon={Send} loading={busy} disabled={!ready} onClick={send}>Send</Button>}
        </>
      )}>
      <div className="wa-route">
        <div className="wa-to">
          {numbers.length > 0 && (
            <Select label="To" value={pick} onChange={(event) => setPick(event.target.value)}
              options={[
                ...numbers.map((item, index) => ({ value: String(index), label: `${showNumber(item.number)} · ${item.label}` })),
                { value: 'other', label: 'Another number…' },
              ]} />
          )}
          {pick === 'other' && (
            <Input label={numbers.length ? 'Number' : 'To'} value={other} onChange={(event) => setOther(event.target.value)} inputMode="tel" autoComplete="off" autoFocus={numbers.length > 0}
              placeholder="98765 43210" hint="10 digits for India, or the number with its country code (+…)."
              error={other.trim() && !toOk ? 'Enter 10 digits, or + and the country code.' : ''} />
          )}
          {pick !== 'other' && numbers.length > 1 && <p className="field-hint">{numbers.length} numbers are saved for this customer.</p>}
        </div>
        <div className="field wa-from">
          <span className="field-label">From</span>
          <p>{from}</p>
        </div>
      </div>
      {windowClosed && (
        <Notice tone="warning" title="The 24 hours are over">
          This customer has not messaged your WhatsApp number in the last 24 hours, so WhatsApp allows only an approved template.
          {tab === 'quotation' ? ' Pick one with a Document heading: the quotation PDF goes in it.' : ''}
        </Notice>
      )}
      <Segmented options={tabs} value={tab} onChange={(value) => { setTab(value); setError(''); }} className="wa-ways" />
      {tab === 'text' && (
        <TextArea label="Message" rows={6} value={text} onChange={(event) => setText(event.target.value)} maxLength={4000}
          hint="Goes only if the customer messaged your number in the last 24 hours. Otherwise use a template." />
      )}
      {tab === 'template' && (
        <TemplateFields purpose="message" templates={templates.message} error={templateErrors.message} contact={contact}
          choice={choices.message} onChoice={(next) => setChoices((current) => ({ ...current, message: next }))} />
      )}
      {tab === 'quotation' && (approved ? (
        <>
          <div className="wa-attachment">
            <FileText size={18} />
            <div>
              <strong>{number}</strong>
              <small>{['Approved quotation, PDF', version?.approvedAt && dateLong(version.approvedAt), version?.total ? `total ${inr(version.total)}` : ''].filter(Boolean).join(' · ')}</small>
            </div>
            <Badge tone="success" dot>Approved</Badge>
          </div>
          <div className="wa-quote-way">
            <Segmented size="sm" value={quoteWay} onChange={(value) => { setQuoteWay(value); setError(''); }}
              options={[{ value: 'pdf', label: 'PDF with a message' }, { value: 'template', label: 'In a template' }]} />
            <small>{quoteWay === 'pdf' ? 'Within 24 hours of the customer’s last message.' : 'Any time: an approved template with a Document heading.'}</small>
          </div>
          {quoteWay === 'pdf' ? (
            <TextArea label="Message with the PDF" rows={6} value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={1000} />
          ) : (
            <TemplateFields purpose="quotation" templates={templates.quotation} error={templateErrors.quotation} contact={contact}
              choice={choices.quotation} onChoice={(next) => setChoices((current) => ({ ...current, quotation: next }))} />
          )}
        </>
      ) : <QuotationNotReady lead={lead} number={number} onOpen={openQuotation} />)}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  );
}
