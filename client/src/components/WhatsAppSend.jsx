import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, FileText, History, LayoutTemplate, MessageCircle, RotateCcw, Save, Send } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../lib/context';
import { customerName, dateLong, dateTime, inr, leadNo, personName } from '../lib/format';
import { approvalOff, latestVersion, quotationNumber, statusOf } from '../lib/quotation';
import { navigate } from '../lib/router';
import { FIELD_OPTIONS, QUOTATION_FIELDS, blankContext, fieldValue, fillBlanks, oneLine, sameFields } from '../lib/templateFields';
import { Badge, Button, IconButton, Input, Modal, Notice, Segmented, Select, Spinner, TextArea } from './ui';

// Send WhatsApp from a lead, through the business's connected JustConnect WhatsApp number
// (Settings → WhatsApp; server routes/whatsapp.js): a message, an approved template, or the lead's
// approved quotation as a PDF (or, once the customer's 24 hours are over, in an approved template
// with a Document heading). It goes to any number saved on the customer, another one typed in, or a
// team member: the Business Admin or an Operational Manager (To → Your team).
// A template's blanks fill from the lead (lib/templateFields.js); a manager can save how, for everyone.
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
const fillIn = (text, blanks, values) => blanks.reduce((result, blank) => (values[blank.key]?.trim() ? result.split(blank.fills).join(oneLine(values[blank.key]).trim()) : result), text || '');
const filled = (blanks, given) => blanks.every((blank) => given[blank.key]?.trim());
const blankChoice = () => ({ templateId: '', values: {}, headerValues: {}, fields: {}, headerFields: {} });
const TEAM = 'team:';

// One blank of a template: where it sits, where its value comes from, and the value (editable).
function BlankRow({ blank, text, field, value, onField, onValue, context, heading }) {
  const where = blankContext(text, blank.fills);
  const auto = field.field === 'custom' ? value : fieldValue(field.field, { ...context, text, fills: blank.fills });
  const edited = field.field !== 'custom' && value !== auto;
  // A blank alone on its line (a signature under "Best Regards,") shows the line above it too.
  const alone = where.line === blank.fills && where.above;
  const [beforeText, afterText] = where.line ? [where.line.slice(0, where.line.indexOf(blank.fills)), where.line.slice(where.line.indexOf(blank.fills) + blank.fills.length)] : ['', ''];
  const missing = !value.trim();
  return (
    <div className={`wa-blank${missing ? ' is-missing' : ''}`}>
      <div className="wa-blank-where">
        <span className="wa-blank-key">{heading ? `Heading ${blank.fills}` : blank.fills}</span>
        {where.line && <small title={alone ? `${where.above} ${where.line}` : where.line}>{alone ? `${where.above} ` : beforeText}<mark>{blank.fills}</mark>{afterText}</small>}
      </div>
      <div className="wa-blank-inputs">
        <Select aria-label={`Fill ${blank.fills} from`} value={field.field} onChange={(event) => onField(event.target.value)} options={FIELD_OPTIONS} />
        <Input aria-label={`Value for ${blank.fills}`} value={value} onChange={(event) => onValue(event.target.value)} maxLength={500}
          placeholder={field.field === 'custom' ? 'Type the value' : 'Nothing on this lead: type it'}
          suffix={edited ? <IconButton size="sm" icon={RotateCcw} label="Use the lead’s value again" onClick={() => onValue(auto)} /> : undefined} />
      </div>
    </div>
  );
}

function TemplateFields({ purpose, templates, error, choice, onChoice, from, context, canSave, onSaved, approved }) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  if (error) return <Notice tone="danger" title="Templates could not be loaded">{error}</Notice>;
  if (!templates) return <Spinner label="Loading templates…" />;
  if (!templates.length) {
    return (
      <Notice icon={LayoutTemplate} title={purpose === 'quotation' ? 'No approved template with a Document heading for this number yet' : 'No approved templates for this number yet'}>
        {`Only templates made for ${from} can go from it. `}
        {purpose === 'quotation'
          ? 'Make one in the WhatsApp app → Templates for this number, with the heading set to Document. Once WhatsApp approves it, it appears here. Or ask the customer to message your number first, then send the PDF directly.'
          : 'Make one in the WhatsApp app → Templates for this number. Once WhatsApp approves it, it appears here.'}
      </Notice>
    );
  }
  const template = templates.find((item) => item.templateId === choice.templateId);
  const off = approvalOff(context.business);
  const needs = off ? 'a finalised quotation' : 'an approved quotation';
  const set = (patch) => onChoice({ ...choice, ...patch });
  // Choosing a template fills every blank: as the team saved it, else from the words around it.
  const pick = (templateId) => {
    const item = templates.find((entry) => entry.templateId === templateId);
    if (!item) return onChoice(blankChoice());
    const body = fillBlanks({ blanks: item.blanks, text: item.body, saved: item.fields?.blanks, context });
    const head = fillBlanks({ blanks: item.headerBlanks, text: item.headerText, saved: item.fields?.headerBlanks, context });
    setSaveError('');
    return onChoice({ templateId, values: body.values, headerValues: head.values, fields: body.fields, headerFields: head.fields });
  };
  // part: 'body' or 'heading'.
  const setField = (part, blank, field, text) => {
    const [fieldsKey, valuesKey] = part === 'heading' ? ['headerFields', 'headerValues'] : ['fields', 'values'];
    const current = choice[valuesKey][blank.key] || '';
    const next = field === 'custom' ? { field, text: current } : { field };
    const value = field === 'custom' ? current : fieldValue(field, { ...context, text, fills: blank.fills });
    set({ [fieldsKey]: { ...choice[fieldsKey], [blank.key]: next }, [valuesKey]: { ...choice[valuesKey], [blank.key]: value } });
  };
  const setValue = (part, blank, value) => {
    const [fieldsKey, valuesKey] = part === 'heading' ? ['headerFields', 'headerValues'] : ['fields', 'values'];
    const field = choice[fieldsKey][blank.key];
    set({
      [valuesKey]: { ...choice[valuesKey], [blank.key]: value },
      ...(field?.field === 'custom' ? { [fieldsKey]: { ...choice[fieldsKey], [blank.key]: { field: 'custom', text: value } } } : {}),
    });
  };
  const saved = template?.fields || null;
  const changed = Boolean(template && (!saved || !sameFields(choice.fields, saved.blanks) || !sameFields(choice.headerFields, saved.headerBlanks)));
  const blankCount = template ? template.blanks.length + template.headerBlanks.length : 0;
  const needsQuote = template && !approved && [...Object.values(choice.fields), ...Object.values(choice.headerFields)].some((item) => QUOTATION_FIELDS.includes(item?.field));
  const save = async () => {
    setSaving(true);
    setSaveError('');
    try {
      const result = await api.whatsapp.saveFields(template.templateId, { name: template.name, blanks: choice.fields, headerBlanks: choice.headerFields });
      onSaved(template.templateId, result.fields);
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  };
  const options = templates.map((item) => ({
    value: item.templateId,
    label: `${item.name} · ${item.language}${item.unavailable ? ' (not from here)' : item.document && purpose !== 'quotation' && !approved ? ` (needs ${needs})` : ''}`,
    disabled: Boolean(item.unavailable) || (item.document && purpose !== 'quotation' && !approved),
    group: purpose === 'quotation' ? undefined : item.document ? 'With the quotation PDF' : 'Templates',
  }));
  options.sort((a, b) => (a.group === b.group ? 0 : a.group === 'Templates' ? -1 : 1));
  return (
    <>
      <Select label="Template" placeholder="Choose a template" value={choice.templateId} onChange={(event) => pick(event.target.value)} options={options}
        hint={templates.some((item) => item.unavailable) ? 'Templates with a button that needs a value go only from the WhatsApp app.' : undefined} />
      {template && (
        <>
          {template.document && purpose !== 'quotation' && (
            <p className="wa-doc-note"><FileText size={14} />The lead’s quotation PDF goes in this template’s Document heading.</p>
          )}
          {blankCount > 0 && (
            <section className="wa-blanks" aria-label="Template values">
              <header>
                <strong>Values</strong>
                <small>{saved && !changed ? 'Filled the way your team saved this template.' : 'Filled from this lead. Check them before sending.'}</small>
              </header>
              {template.headerBlanks.map((blank) => (
                <BlankRow key={`h${blank.key}`} heading blank={blank} text={template.headerText} context={context}
                  field={choice.headerFields[blank.key] || { field: 'custom' }} value={choice.headerValues[blank.key] || ''}
                  onField={(field) => setField('heading', blank, field, template.headerText)} onValue={(value) => setValue('heading', blank, value)} />
              ))}
              {template.blanks.map((blank) => (
                <BlankRow key={blank.key} blank={blank} text={template.body} context={context}
                  field={choice.fields[blank.key] || { field: 'custom' }} value={choice.values[blank.key] || ''}
                  onField={(field) => setField('body', blank, field, template.body)} onValue={(value) => setValue('body', blank, value)} />
              ))}
              {needsQuote && <p className="field-hint">Quotation values come from {needs}. This lead has none yet, so type them or {off ? 'finalise' : 'approve'} the quotation first.</p>}
              {canSave && (
                <div className="wa-blanks-save">
                  {changed ? (
                    <>
                      <Button size="sm" variant="secondary" icon={Save} loading={saving} onClick={save}>Save for the team</Button>
                      <small>Everyone gets these “Fill from” choices for {template.name}, on every lead.</small>
                    </>
                  ) : (
                    <small className="wa-blanks-saved"><Check size={14} />Saved for the team{saved?.savedAt ? ` · ${dateLong(saved.savedAt)}` : ''}</small>
                  )}
                  {saveError && <p className="field-error">{saveError}</p>}
                </div>
              )}
            </section>
          )}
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

// What stops the quotation from going: there is none yet, or it is not approved (finalised, with approval off).
function QuotationNotReady({ lead, number, onOpen }) {
  const { business, permissions } = useApp();
  const quotation = lead.quotation;
  const word = approvalOff(business) ? 'finalised' : 'approved';
  const next = permissions.quotationNeedsApproval ? 'Send it for approval' : 'Finalise it';
  if (!quotation) {
    return (
      <Notice icon={FileText} title="This lead has no quotation yet"
        action={<Button size="sm" variant="secondary" iconRight={ArrowRight} onClick={onOpen}>Create quotation</Button>}>
        Prepare it in the quotation studio. Once it is {word}, you can send it from here.
      </Notice>
    );
  }
  const status = statusOf(quotation);
  const why = {
    draft: `It is still a draft. ${next} in the quotation studio.`,
    pending: approvalOff(business) ? 'It was sent for approval, which is switched off now. Finalise it in the quotation studio.' : 'It is waiting for the Business Admin’s approval.',
    changes: `Changes were requested${quotation.reviewNote ? `: “${quotation.reviewNote}”` : ''}. Make them, then ${next === 'Finalise it' ? 'finalise it' : 'send it for approval again'}.`,
  }[quotation.status];
  return (
    <Notice tone="warning" icon={status.icon} title={<span className="wa-not-ready">{number} is not {word} yet <Badge tone={status.tone} dot>{status.label}</Badge></span>}
      action={<Button size="sm" variant="secondary" iconRight={ArrowRight} onClick={onOpen}>Open quotation</Button>}>
      {why} Only {word === 'finalised' ? 'a finalised' : 'an approved'} quotation can be sent on WhatsApp.
    </Notice>
  );
}

// The green tick: what went, to which number, from which, and when.
function SentView({ sent, from, contact, onClose }) {
  const member = sent.member;
  return (
    <Modal key="sent" size="sm" onClose={onClose} className="wa-send wa-sent"
      footer={<Button onClick={onClose} block>Done</Button>}>
      <div className="wa-sent-hero" role="status">
        <span className="wa-sent-check" aria-hidden="true"><Check size={30} strokeWidth={3} /></span>
        <h3>{sent.title}</h3>
        <p>Sent successfully on WhatsApp{member ? ` to ${member.name}` : contact ? ` to ${contact}` : ''}.</p>
      </div>
      <dl className="wa-sent-details">
        <div><dt>To</dt><dd>{showNumber(sent.to)}{sent.toLabel && <small>{sent.toLabel}</small>}</dd></div>
        <div><dt>From</dt><dd>{from}</dd></div>
        <div><dt>{sent.whatLabel}</dt><dd className="wa-sent-what">{sent.what}</dd></div>
        <div><dt>Sent at</dt><dd>{dateTime(sent.at)}</dd></div>
      </dl>
      <p className="wa-sent-note"><History size={14} />Saved in the lead’s activity. {member ? `${member.name}’s` : 'The customer’s'} reply arrives in your WhatsApp app’s Inbox.</p>
    </Modal>
  );
}

export default function WhatsAppSend({ lead, purpose = 'message', onClose, onSent }) {
  const { business, permissions, user } = useApp();
  const customer = lead.customer || {};
  const contact = customer.contactName || customer.companyName || '';
  const connected = business.whatsapp?.number;
  const from = connected ? [connected.name, showNumber(connected.phone)].filter(Boolean).join(' · ') : 'The connected number';
  const number = lead.quotation ? quotationNumber(business, lead.quotation) : '';
  const approved = lead.quotation?.status === 'approved';
  const version = approved ? latestVersion(lead.quotation) : null;
  const quotesOn = Boolean(business.features?.catalog || permissions.role === 'super_admin');
  const numbers = useMemo(() => savedNumbers(lead.customer || {}), [lead.customer]);
  const fieldContext = useMemo(() => ({ lead, business, user }), [lead, business, user]);

  // What the message and the PDF's message say by default, to the customer or to a team member.
  const customerText = contact ? `Hello ${contact}, ` : '';
  const customerCaption = `Dear ${contact || 'Sir/Madam'},\n\nPlease find attached our quotation ${number}.\n\nRegards,\n${business.name}`;
  const about = `${leadNo(lead.number)} · ${lead.title} for ${customerName(customer)}`;
  const teamText = (member) => `Hi ${member.name.split(' ')[0]}, about ${about}: `;
  const teamCaption = (member) => `Hi ${member.name.split(' ')[0]},\n\nThe ${approved ? statusOf(lead.quotation).label.toLowerCase() : 'approved'} quotation ${number} for ${customerName(customer)} (${leadNo(lead.number)}).\n\n${personName(user)}`;

  const [requestId] = useState(newRequestId);
  const [team, setTeam] = useState([]);
  const [pick, setPick] = useState(numbers.length ? '0' : 'other');
  const [other, setOther] = useState('');
  const [tab, setTab] = useState(purpose === 'quotation' && quotesOn ? 'quotation' : 'text');
  const [quoteWay, setQuoteWay] = useState('pdf'); // the quotation as a PDF, or in a template
  const [text, setText] = useState(customerText);
  const [caption, setCaption] = useState(customerCaption);
  const [templates, setTemplates] = useState({});
  const [templateErrors, setTemplateErrors] = useState({});
  const [choices, setChoices] = useState({ message: blankChoice(), quotation: blankChoice() });
  const [windowClosed, setWindowClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(null);

  // The Business Admin and the Operational Managers, for To → Your team. Without them, no team group.
  useEffect(() => {
    let live = true;
    api.whatsapp.team().then((result) => live && setTeam(result.team || [])).catch(() => {});
    return () => { live = false; };
  }, []);
  const member = pick.startsWith(TEAM) ? team.find((person) => `${TEAM}${person._id}` === pick) || null : null;
  const recipient = member ? member.name : 'the customer';

  // Switching between the customer and a team member swaps the starting words, if not yet changed.
  const choose = (next) => {
    const nextMember = next.startsWith(TEAM) ? team.find((person) => `${TEAM}${person._id}` === next) : null;
    const wasText = member ? teamText(member) : customerText;
    const wasCaption = member ? teamCaption(member) : customerCaption;
    if (text === wasText) setText(nextMember ? teamText(nextMember) : customerText);
    if (caption === wasCaption) setCaption(nextMember ? teamCaption(nextMember) : customerCaption);
    setPick(next);
    setWindowClosed(false);
    setError('');
  };

  // Which template list is showing: all of them (Template tab) or those carrying the PDF.
  const templatePurpose = tab === 'template' ? 'message' : tab === 'quotation' && quoteWay === 'template' ? 'quotation' : '';
  useEffect(() => {
    if (!templatePurpose || templates[templatePurpose]) return;
    api.whatsapp.templates(templatePurpose === 'quotation' ? 'quotation' : undefined)
      .then((result) => setTemplates((current) => ({ ...current, [templatePurpose]: result.templates })))
      .catch((err) => setTemplateErrors((current) => ({ ...current, [templatePurpose]: err.message })));
  }, [templatePurpose, templates]);

  const choice = templatePurpose ? choices[templatePurpose] : null;
  const template = choice ? templates[templatePurpose]?.find((item) => item.templateId === choice.templateId) || null : null;
  const templateReady = Boolean(template && !template.unavailable && (!template.document || approved)
    && filled(template.blanks, choice.values) && filled(template.headerBlanks, choice.headerValues));
  // A saved "Fill from" choice goes into both template lists, so the other tab picks it up too.
  const fieldsSaved = (templateId, fields) => setTemplates((current) => Object.fromEntries(Object.entries(current).map(([key, list]) => [
    key, list.map((item) => (item.templateId === templateId ? { ...item, fields } : item)),
  ])));

  // 10 digits are Indian; a number with + (or 11–15 digits) carries its country code, as the server reads it.
  const to = member ? member.phone || '' : pick === 'other' ? other.trim() : numbers[Number(pick)]?.number || '';
  const toDigits = digitsOf(to);
  const toOk = to.startsWith('+') ? toDigits.length >= 8 && toDigits.length <= 15 : toDigits.length >= 10 && toDigits.length <= 15;
  const ready = toOk && (tab === 'text' ? Boolean(text.trim())
    : tab === 'template' ? templateReady
      : approved && (quoteWay === 'pdf' || templateReady));

  const openQuotation = () => { onClose(); navigate(`/quote/${lead._id}`); };

  const send = async () => {
    setBusy(true);
    setError('');
    const body = member ? { teamMember: member._id, requestId } : { to, requestId };
    const withPdf = tab === 'quotation' || Boolean(template?.document);
    if (tab === 'text') Object.assign(body, { kind: 'text', text });
    else if (tab === 'quotation' && quoteWay === 'pdf') Object.assign(body, { kind: 'quotation', caption });
    else {
      const clean = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, oneLine(value).trim()]));
      Object.assign(body, { kind: withPdf ? 'quotation' : 'template', templateId: choice.templateId, templateName: template.name, values: clean(choice.values), headerValues: clean(choice.headerValues) });
    }
    try {
      const result = await api.whatsapp.send(lead._id, body);
      const what = tab === 'text'
        ? { title: 'Message sent', whatLabel: 'Message', what: text.trim() }
        : tab === 'template' && !withPdf
          ? { title: 'Template sent', whatLabel: 'Template', what: fillIn(template.body, template.blanks, choice.values) || template.name }
          : { title: 'Quotation sent', whatLabel: 'Quotation', what: `${number} · PDF${tab === 'template' || quoteWay === 'template' ? ` in the template “${template.name}”` : ''}` };
      setSent({
        ...what,
        to: result.to || to,
        toLabel: member ? `${member.name} · ${member.roleName}` : pick === 'other' ? '' : numbers[Number(pick)]?.label,
        member: member ? { name: member.name, role: member.roleName } : null,
        at: new Date(),
      });
      onSent?.(result);
    } catch (err) {
      if (err.code === 'WINDOW_CLOSED' && (tab === 'text' || (tab === 'quotation' && quoteWay === 'pdf'))) {
        setError('');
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
          {(numbers.length > 0 || team.length > 0) && (
            <Select label="To" value={pick} onChange={(event) => choose(event.target.value)}
              options={[
                ...numbers.map((item, index) => ({ value: String(index), label: `${showNumber(item.number)} · ${item.label}`, group: 'Customer' })),
                ...team.map((person) => ({
                  value: `${TEAM}${person._id}`,
                  label: `${person.name} · ${person.roleName}${person.mine ? ' (your manager)' : ''}${person.phone ? '' : ' · no mobile number'}`,
                  disabled: !person.phone,
                  group: 'Your team',
                })),
                { value: 'other', label: 'Another number…' },
              ]} />
          )}
          {pick === 'other' && (
            <Input label={numbers.length || team.length ? 'Number' : 'To'} value={other} onChange={(event) => setOther(event.target.value)} inputMode="tel" autoComplete="off" autoFocus={numbers.length > 0 || team.length > 0}
              placeholder="98765 43210" hint="10 digits for India, or the number with its country code (+…)."
              error={other.trim() && !toOk ? 'Enter 10 digits, or + and the country code.' : ''} />
          )}
          {member && <p className="field-hint">On WhatsApp at {showNumber(member.phone)}. The message is saved on this lead.</p>}
          {!member && pick !== 'other' && numbers.length > 1 && <p className="field-hint">{numbers.length} numbers are saved for this customer.</p>}
        </div>
        <div className="field wa-from">
          <span className="field-label">From</span>
          <p>{from}</p>
        </div>
      </div>
      {windowClosed && (
        <Notice tone="warning" title="The 24 hours are over">
          {member ? `${member.name} has` : 'This customer has'} not messaged your WhatsApp number in the last 24 hours, so WhatsApp allows only an approved template.
          {tab === 'quotation' ? ' Pick one with a Document heading: the quotation PDF goes in it.' : ''}
          {member ? ` Or ask ${member.name.split(' ')[0]} to send any message to ${connected ? showNumber(connected.phone) : 'your WhatsApp number'} once: then messages go freely for 24 hours.` : ''}
        </Notice>
      )}
      <Segmented options={tabs} value={tab} onChange={(value) => { setTab(value); setError(''); }} className="wa-ways" />
      {tab === 'text' && (
        <TextArea label="Message" rows={6} value={text} onChange={(event) => setText(event.target.value)} maxLength={4000}
          hint={`Goes only if ${recipient} messaged your number in the last 24 hours. Otherwise use a template.`} />
      )}
      {tab === 'template' && (
        <TemplateFields purpose="message" templates={templates.message} error={templateErrors.message} from={from}
          context={fieldContext} canSave={Boolean(permissions?.isManager)} onSaved={fieldsSaved} approved={approved}
          choice={choices.message} onChoice={(next) => setChoices((current) => ({ ...current, message: next }))} />
      )}
      {tab === 'quotation' && (approved ? (
        <>
          <div className="wa-attachment">
            <FileText size={18} />
            <div>
              <strong>{number}</strong>
              <small>{['Quotation PDF', version?.approvedAt && dateLong(version.approvedAt), version?.total ? `total ${inr(version.total)}` : ''].filter(Boolean).join(' · ')}</small>
            </div>
            <Badge tone="success" dot>{statusOf(lead.quotation).label}</Badge>
          </div>
          <div className="wa-quote-way">
            <Segmented size="sm" value={quoteWay} onChange={(value) => { setQuoteWay(value); setError(''); }}
              options={[{ value: 'pdf', label: 'PDF with a message' }, { value: 'template', label: 'In a template' }]} />
            <small>{quoteWay === 'pdf' ? 'Within 24 hours of the customer’s last message.' : 'Any time: an approved template with a Document heading.'}</small>
          </div>
          {quoteWay === 'pdf' ? (
            <TextArea label="Message with the PDF" rows={6} value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={1000} />
          ) : (
            <TemplateFields purpose="quotation" templates={templates.quotation} error={templateErrors.quotation} from={from}
              context={fieldContext} canSave={Boolean(permissions?.isManager)} onSaved={fieldsSaved} approved={approved}
              choice={choices.quotation} onChoice={(next) => setChoices((current) => ({ ...current, quotation: next }))} />
          )}
        </>
      ) : <QuotationNotReady lead={lead} number={number} onOpen={openQuotation} />)}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  );
}
