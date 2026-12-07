import { useEffect, useMemo, useState } from 'react';
import { FileText, MessageCircle, Send } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { customerName } from '../lib/format';
import { quotationNumber } from '../lib/quotation';
import { Button, Input, Modal, Notice, Segmented, Select, Spinner, TextArea } from './ui';

// Send WhatsApp from a lead, through the business's connected JustConnect WhatsApp number
// (Settings → WhatsApp; server routes/whatsapp.js). purpose "message": a message or an approved
// template. purpose "quotation": the approved quotation PDF, or, once the customer's 24 hours are
// over, an approved template with a Document heading that carries the PDF.

/** Whether this business can send WhatsApp now: the feature is on and a number is connected. */
export const whatsappReady = (business, permissions) => Boolean(
  (business?.features?.whatsapp || permissions?.role === 'super_admin') && business?.whatsapp?.connected,
);

const plusPhone = (phone) => (phone ? (String(phone).startsWith('+') ? phone : `+${phone}`) : '');
const newRequestId = () => {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now()}${Math.random()}${Math.random()}`;
  return random.replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
};
/** The template's text with the values in place of {{1}}, {{2}}… (blank ones stay as they are). */
const fillIn = (text, blanks, values) => blanks.reduce((result, blank) => (values[blank.key]?.trim() ? result.split(blank.fills).join(values[blank.key].trim()) : result), text || '');

function TemplateFields({ purpose, templates, error, templateId, onPick, values, onValues, headerValues, onHeaderValues }) {
  if (error) return <Notice tone="danger" title="Templates could not be loaded">{error}</Notice>;
  if (!templates) return <Spinner label="Loading templates…" />;
  if (!templates.length) {
    return (
      <Notice icon={FileText} title={purpose === 'quotation' ? 'No approved template with a Document heading yet' : 'No approved templates yet'}>
        {purpose === 'quotation'
          ? 'Make one in the WhatsApp app → Templates with the heading set to Document. Once WhatsApp approves it, it appears here. Or ask the customer to message your number first, then send the PDF directly.'
          : 'Make one in the WhatsApp app → Templates. Once WhatsApp approves it, it appears here.'}
      </Notice>
    );
  }
  const template = templates.find((item) => item.templateId === templateId);
  return (
    <>
      <Select label="Template" placeholder="Choose a template" value={templateId} onChange={(event) => onPick(event.target.value)}
        options={templates.map((item) => ({ value: item.templateId, label: `${item.name} · ${item.language}${item.unavailable ? ' (not from here)' : ''}`, disabled: Boolean(item.unavailable) }))}
        hint={templates.some((item) => item.unavailable) ? 'Templates with a button that needs a value go only from the WhatsApp app.' : undefined} />
      {template && (
        <>
          {template.headerBlanks.map((blank) => (
            <Input key={`h${blank.key}`} label={`Heading ${blank.fills}`} value={headerValues[blank.key] || ''} onChange={(event) => onHeaderValues({ ...headerValues, [blank.key]: event.target.value })} />
          ))}
          {template.blanks.map((blank) => (
            <Input key={blank.key} label={`Value for ${blank.fills}`} value={values[blank.key] || ''} onChange={(event) => onValues({ ...values, [blank.key]: event.target.value })} />
          ))}
          <div className="wa-preview" aria-label="How the message reads">
            {template.document && <span className="wa-preview-doc"><FileText size={15} />Quotation PDF</span>}
            {template.headerText && <strong>{fillIn(template.headerText, template.headerBlanks, headerValues)}</strong>}
            <p>{fillIn(template.body, template.blanks, values)}</p>
          </div>
        </>
      )}
    </>
  );
}

export default function WhatsAppSend({ lead, purpose = 'message', onClose, onSent }) {
  const { business } = useApp();
  const toast = useToast();
  const customer = lead.customer || {};
  const contact = customer.contactName || customer.companyName || '';
  const from = business.whatsapp?.number;
  const number = lead.quotation ? quotationNumber(business, lead.quotation) : '';
  const [requestId] = useState(newRequestId);
  const [to, setTo] = useState(customer.whatsapp || customer.phone || '');
  // message: 'text' or 'template'. quotation: 'pdf' or 'template'.
  const [way, setWay] = useState(purpose === 'quotation' ? 'pdf' : 'text');
  const [text, setText] = useState(contact ? `Hello ${contact}, ` : '');
  const [caption, setCaption] = useState(`Dear ${contact || 'Sir/Madam'},\n\nPlease find attached our quotation ${number}.\n\nRegards,\n${business.name}`);
  const [templates, setTemplates] = useState(null);
  const [templatesError, setTemplatesError] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [values, setValues] = useState({});
  const [headerValues, setHeaderValues] = useState({});
  const [windowClosed, setWindowClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (way !== 'template' || templates) return;
    api.whatsapp.templates(purpose === 'quotation' ? 'quotation' : undefined)
      .then((result) => setTemplates(result.templates))
      .catch((err) => setTemplatesError(err.message));
  }, [way, templates, purpose]);

  const template = useMemo(() => templates?.find((item) => item.templateId === templateId) || null, [templates, templateId]);
  const pick = (id) => {
    setTemplateId(id);
    setValues(contact ? { 0: contact } : {});
    setHeaderValues({});
  };

  // 10 digits are Indian; a number with + (or 11–15 digits) carries its country code, as the server reads it.
  const digits = to.replace(/\D/g, '');
  const toOk = to.trim().startsWith('+') ? digits.length >= 8 && digits.length <= 15 : digits.length >= 10 && digits.length <= 15;
  const filled = (blanks, given) => blanks.every((blank) => given[blank.key]?.trim());
  const ready = toOk && (way === 'template'
    ? Boolean(template && !template.unavailable && filled(template.blanks, values) && filled(template.headerBlanks, headerValues))
    : purpose === 'quotation' || Boolean(text.trim()));

  const send = async () => {
    setBusy(true);
    setError('');
    const body = { to: to.trim(), requestId };
    if (way === 'template') Object.assign(body, { kind: purpose === 'quotation' ? 'quotation' : 'template', templateId, templateName: template.name, values, headerValues });
    else if (purpose === 'quotation') Object.assign(body, { kind: 'quotation', caption });
    else Object.assign(body, { kind: 'text', text });
    try {
      const result = await api.whatsapp.send(lead._id, body);
      toast(purpose === 'quotation' ? `${number} sent on WhatsApp` : 'Sent on WhatsApp');
      onSent?.(result);
      onClose();
    } catch (err) {
      if (err.code === 'WINDOW_CLOSED' && way !== 'template') {
        setWindowClosed(true);
        setWay('template');
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const ways = purpose === 'quotation'
    ? [{ value: 'pdf', label: 'PDF', icon: FileText }, { value: 'template', label: 'Template', icon: MessageCircle }]
    : [{ value: 'text', label: 'Message', icon: MessageCircle }, { value: 'template', label: 'Template', icon: FileText }];
  return (
    <Modal size="md" onClose={onClose} className="wa-send"
      title={purpose === 'quotation' ? `Send ${number} on WhatsApp` : 'Send WhatsApp'}
      subtitle={customerName(customer)}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button icon={Send} loading={busy} disabled={!ready} onClick={send}>Send</Button>
        </>
      )}>
      <div className="wa-route">
        <Input label="To" value={to} onChange={(event) => setTo(event.target.value)} inputMode="tel" autoComplete="off"
          hint="10 digits for India, or the number with its country code (+…)." error={to && !toOk ? 'Enter 10 digits, or + and the country code.' : ''} />
        <div className="field wa-from">
          <span className="field-label">From</span>
          <p>{from ? [from.name, plusPhone(from.phone)].filter(Boolean).join(' · ') : 'The connected number'}</p>
        </div>
      </div>
      {windowClosed && (
        <Notice tone="warning" title="The 24 hours are over">
          This customer has not messaged your WhatsApp number in the last 24 hours, so WhatsApp allows only an approved template.
          {purpose === 'quotation' ? ' Pick one with a Document heading: the quotation PDF goes in it.' : ''}
        </Notice>
      )}
      <Segmented options={ways} value={way} onChange={(value) => { setWay(value); setError(''); }} className="wa-ways" />
      {way === 'template' ? (
        <TemplateFields purpose={purpose} templates={templates} error={templatesError} templateId={templateId} onPick={pick}
          values={values} onValues={setValues} headerValues={headerValues} onHeaderValues={setHeaderValues} />
      ) : purpose === 'quotation' ? (
        <>
          <div className="wa-attachment"><FileText size={18} /><div><strong>{number}</strong><small>The approved quotation, as a PDF</small></div></div>
          <TextArea label="Message with the PDF" rows={6} value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={1000} />
        </>
      ) : (
        <TextArea label="Message" rows={6} value={text} onChange={(event) => setText(event.target.value)} maxLength={4000}
          hint="Goes only if the customer messaged your number in the last 24 hours. Otherwise use a template." />
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  );
}
