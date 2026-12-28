import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, FileText, HelpCircle, History, Paperclip, Send, X } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useConfirm } from '../lib/context';
import { customerName, dateLong, dateTime, inr } from '../lib/format';
import {
  FILE_TYPES, MAX_FILES, MAX_FILE_BYTES, MAX_PEOPLE, MAX_TOTAL_BYTES, STARTER, fileSize, fillTemplate, openBlanks, readAddresses, showSender,
} from '../lib/email';
import { latestVersion, quotationNumber } from '../lib/quotation';
import { Badge, Button, IconButton, Input, Modal, Notice, Select, TextArea, Toggle, cx } from './ui';

// Send email from a lead or a customer, through the business's Brevo account (Settings → Email; server
// routes/email.js). Templates fill from the lead, the approved quotation can go along as a PDF, and the
// email is kept in the lead's activity with what happened to it (components/EmailView.jsx).
// purpose "quotation" opens with the quotation template and its PDF.

const newRequestId = () => {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now()}${Math.random()}${Math.random()}`;
  return random.replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
};
const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

// The green tick, or an amber mark when Brevo did not confirm it.
function SentView({ email, isLead, onClose }) {
  const unsure = email.status === 'unsure';
  const people = (copy) => email.recipients.filter((person) => person.copy === copy).map((person) => person.email).join(', ');
  return (
    <Modal key="sent" size="sm" onClose={onClose} className="wa-send wa-sent" footer={<Button onClick={onClose} block>Done</Button>}>
      <div className="wa-sent-hero" role="status">
        <span className={cx('wa-sent-check', unsure && 'em-unsure')} aria-hidden="true">{unsure ? <HelpCircle size={30} strokeWidth={2.6} /> : <Check size={30} strokeWidth={3} />}</span>
        <h3>{unsure ? 'It may have gone' : 'Email sent'}</h3>
        <p>{unsure ? 'Brevo did not answer in time. Open the email in the activity and check it before you send it again.' : 'You can see in the activity when it is delivered and opened.'}</p>
      </div>
      <dl className="wa-sent-details">
        <div><dt>To</dt><dd>{people(false)}{people(true) && <small>Copy to {people(true)}</small>}</dd></div>
        <div><dt>From</dt><dd>{email.from.email}{email.from.name && <small>{email.from.name}</small>}</dd></div>
        <div><dt>Subject</dt><dd className="wa-sent-what">{email.subject}</dd></div>
        {email.attachments.length > 0 && <div><dt>Files</dt><dd className="wa-sent-what">{email.attachments.map((file) => file.name).join('\n')}</dd></div>}
        <div><dt>Sent at</dt><dd>{dateTime(email.sentAt)}</dd></div>
      </dl>
      <p className="wa-sent-note"><History size={14} />{isLead ? 'Saved in the lead’s activity.' : 'Saved in the customer’s Emails.'} Replies go to {email.replyTo.email}.</p>
    </Modal>
  );
}

export default function EmailSend({ lead = null, customer: given = null, purpose = 'message', onClose, onSent }) {
  const { business, user } = useApp();
  const confirm = useConfirm();
  const customer = lead?.customer || given || {};
  const { senders = [], defaultSender = '', templates = [], replyTo, footer } = business.email || {};
  const context = useMemo(() => ({ lead: lead || { customer: given || {} }, business, user }), [lead, given, business, user]);
  const quotation = lead?.quotation?.status === 'approved' ? lead.quotation : null;
  const version = quotation ? latestVersion(quotation) : null;
  const first = purpose === 'quotation' && quotation ? templates.find((template) => template.quotation) : null;

  const [requestId] = useState(newRequestId);
  const [to, setTo] = useState(customer.email || '');
  const [cc, setCc] = useState('');
  const [showCc, setShowCc] = useState(false);
  const [from, setFrom] = useState(defaultSender);
  const [templateId, setTemplateId] = useState(first?.id || '');
  const [subject, setSubject] = useState(() => (first ? fillTemplate(first.subject, context) : ''));
  const [text, setText] = useState(() => fillTemplate(first?.body || STARTER, context));
  // The words as last filled in, to tell whether someone has written their own since.
  const [filled, setFilled] = useState({ subject, text });
  const [withQuotation, setWithQuotation] = useState(purpose === 'quotation' && Boolean(quotation));
  const [files, setFiles] = useState([]);
  const [saveAddress, setSaveAddress] = useState(true);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(null);
  const [left, setLeft] = useState({}); // boxes someone has typed in and left, so a half-typed address is not called wrong
  const picker = useRef(null);

  const toRead = readAddresses(to);
  const ccRead = readAddresses(cc);
  const people = toRead.list.length + ccRead.list.length;
  const blanks = openBlanks(subject, text);
  const sender = senders.find((item) => item.email === from) || senders[0];
  const ready = toRead.list.length > 0 && !toRead.wrong && !ccRead.wrong && people <= MAX_PEOPLE && subject.trim() && text.trim() && !blanks.length && !reading;

  const chooseTemplate = async (id) => {
    const template = templates.find((item) => item.id === id);
    if ((subject !== filled.subject || text !== filled.text)
      && !(await confirm({ title: 'Replace what you wrote?', message: 'The subject and the message change to the template’s words.', confirmLabel: 'Replace' }))) return;
    const next = { subject: template ? fillTemplate(template.subject, context) : '', text: fillTemplate(template?.body || STARTER, context) };
    setTemplateId(id);
    setSubject(next.subject);
    setText(next.text);
    setFilled(next);
    if (template?.quotation && quotation) setWithQuotation(true);
  };

  const attach = async (event) => {
    const chosen = [...event.target.files];
    event.target.value = '';
    if (!chosen.length) return;
    setError('');
    const wrongType = chosen.find((file) => !FILE_TYPES.includes(file.name.split('.').pop().toLowerCase()));
    const tooBig = chosen.find((file) => file.size > MAX_FILE_BYTES);
    const total = [...files, ...chosen].reduce((sum, file) => sum + file.size, 0);
    if (files.length + chosen.length > MAX_FILES) setError(`Attach up to ${MAX_FILES} files.`);
    else if (wrongType) setError(`“${wrongType.name}” cannot be sent. Use a PDF, Word, Excel, PowerPoint, text, picture or ZIP file.`);
    else if (tooBig) setError(`“${tooBig.name}” is larger than ${fileSize(MAX_FILE_BYTES)}.`);
    else if (chosen.some((file) => !file.size)) setError('This file is empty.');
    else if (total > MAX_TOTAL_BYTES) setError(`The files together are larger than ${fileSize(MAX_TOTAL_BYTES)}.`);
    else {
      setReading(true);
      try {
        const read = await Promise.all(chosen.map(async (file) => ({ name: file.name, size: file.size, data: await readFile(file) })));
        setFiles((current) => [...current, ...read]);
      } catch {
        setError('This file could not be read. Try attaching it again.');
      } finally {
        setReading(false);
      }
    }
  };

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await api.email.send(lead ? 'lead' : 'customer', lead?._id || customer._id, {
        requestId, to: toRead.list, cc: ccRead.list, from: sender?.email, subject, text, quotation: withQuotation && Boolean(quotation),
        files: files.map(({ name, data }) => ({ name, data })), saveAddress: !customer.email && saveAddress,
      });
      setSent(result.email);
      onSent?.(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (sent) return <SentView email={sent} isLead={Boolean(lead)} onClose={onClose} />;

  const templateOptions = templates.map((template) => ({
    value: template.id, label: `${template.name}${template.quotation && !quotation ? ' (needs an approved quotation)' : ''}`, disabled: template.quotation && !quotation,
  }));
  return (
    <Modal size="lg" onClose={onClose} className="em-send" title="Send email" subtitle={customerName(customer)} closeOnBackdrop={false}
      footer={(
        <>
          {error && <span className="composer-error" role="alert">{error}</span>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button icon={Send} loading={busy} disabled={!ready} onClick={send}>Send email</Button>
        </>
      )}>
      <div className="em-people">
        <Input label="To" value={to} onChange={(event) => setTo(event.target.value)} inputMode="email" autoComplete="off" spellCheck={false} placeholder="name@company.com"
          onBlur={() => setLeft({ ...left, to: true })} error={left.to && toRead.wrong ? `“${toRead.wrong}” is not an email address.` : people > MAX_PEOPLE ? `One email can go to ${MAX_PEOPLE} people at most.` : ''}
          hint={customer.email ? '' : 'No email is saved for this customer yet. For more than one person, put a comma between the addresses.'}
          suffix={!showCc && <button type="button" className="link-btn" onClick={() => setShowCc(true)}>Cc</button>} />
        {showCc && (
          <Input label="Cc (gets a copy)" value={cc} onChange={(event) => setCc(event.target.value)} inputMode="email" autoComplete="off" spellCheck={false} placeholder="name@company.com"
            onBlur={() => setLeft({ ...left, cc: true })} error={left.cc && ccRead.wrong ? `“${ccRead.wrong}” is not an email address.` : ''} autoFocus />
        )}
        {!customer.email && toRead.list.length > 0 && !toRead.wrong && (
          <label className="inline-check"><input type="checkbox" checked={saveAddress} onChange={(event) => setSaveAddress(event.target.checked)} />Save {toRead.list[0]} on this customer</label>
        )}
      </div>
      <div className="em-row">
        {senders.length > 1
          ? <Select label="From" value={sender?.email} onChange={(event) => setFrom(event.target.value)} options={senders.map((item) => ({ value: item.email, label: showSender(item) }))} />
          : <div className="field wa-from"><span className="field-label">From</span><p>{showSender(sender)}</p></div>}
        <Select label="Template" value={templateId} onChange={(event) => chooseTemplate(event.target.value)} placeholder="Write my own" options={templateOptions} />
      </div>
      <Input label="Subject" value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} />
      <TextArea label="Message" rows={11} value={text} maxLength={20000} onChange={(event) => setText(event.target.value)} />
      {blanks.length > 0 && <Notice tone="warning" icon={AlertTriangle} title={`Write your own words in place of ${blanks.join(' and ')}`}>LeadFlow has nothing saved to fill {blanks.length === 1 ? 'it' : 'them'} with.</Notice>}

      <div className="em-files">
        {quotation && (
          <div className={cx('wa-attachment', !withQuotation && 'em-off')}>
            <FileText size={18} />
            <div>
              <strong>{quotationNumber(business, quotation)} <Badge tone="success" dot>Approved</Badge></strong>
              <small>{['Quotation PDF', version?.approvedAt && dateLong(version.approvedAt), version?.total ? `total ${inr(version.total)}` : ''].filter(Boolean).join(' · ')}</small>
            </div>
            <Toggle compact checked={withQuotation} onChange={setWithQuotation} label="Attach" />
          </div>
        )}
        {files.map((file, index) => (
          <div key={`${file.name}-${index}`} className="wa-attachment em-file">
            <Paperclip size={16} />
            <div><strong>{file.name}</strong><small>{fileSize(file.size)}</small></div>
            <IconButton icon={X} size="sm" label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((_, at) => at !== index))} />
          </div>
        ))}
        <input ref={picker} type="file" multiple hidden accept={FILE_TYPES.map((type) => `.${type}`).join(',')} onChange={attach} aria-label="Files to attach" />
        <Button variant="secondary" size="sm" icon={Paperclip} loading={reading} disabled={files.length >= MAX_FILES} onClick={() => picker.current.click()}>Attach files</Button>
      </div>
      <p className="em-foot">
        Replies go to <strong>{replyTo === 'from' ? sender?.email : user.email}</strong>.
        {footer && <> Under the message: <span>{footer}</span></>}
      </p>
    </Modal>
  );
}
