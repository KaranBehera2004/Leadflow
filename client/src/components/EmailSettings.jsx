import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertTriangle, AtSign, Eye, FileText, ImageUp, KeyRound, LayoutTemplate, Mail, Pencil, Plus, RefreshCw, RotateCcw, Send, Star, Trash2, Unplug, X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useConfirm, useToast } from '../lib/context';
import { BLANKS, MAX_NEW_LEAD_CC, emailStatus, isFreeMail, readAddresses, showSender } from '../lib/email';
import { dateLong, namesText } from '../lib/format';
import { LOGO_TYPES, logoAt, logoFrom } from '../lib/logo';
import { approvalOff } from '../lib/quotation';
import { EmailFrame, EmailStatusBadge } from './EmailView';
import { Badge, Button, Card, EmptyState, IconButton, Input, Modal, Notice, Segmented, Select, Spinner, TextArea, Toggle } from './ui';

// Settings → Email: the business connects its own Brevo account, chooses the addresses its emails come
// from, the logo on top of them and who hears about a new lead, sends a test, and writes the team's
// templates (server routes/email.js).

const API_KEY = /^xkeysib-[\w-]{20,300}$/;
const MAX_SENDERS = 10;
const MAX_TEMPLATES = 30;
const oneAddress = (value) => { const { list, wrong } = readAddresses(value); return list.length === 1 && !wrong; };

function FreeMailNotice({ address }) {
  if (!isFreeMail(address)) return null;
  return (
    <Notice tone="warning" icon={AlertTriangle} title="This address will not work well">
      Gmail, Yahoo and similar services do not let Brevo send as their addresses, so the email changes on the way or lands in spam. Use an address on your own domain, like info@yourcompany.com.
    </Notice>
  );
}

// firstTime: also asks for the address emails come from. A new key for the same business keeps them.
function KeyForm({ firstTime, business, busy, error, onConnect, onCancel }) {
  const [key, setKey] = useState('');
  const [name, setName] = useState(business.name.slice(0, 70));
  const [email, setEmail] = useState(isFreeMail(business.primaryEmail) ? '' : business.primaryEmail || '');
  const clean = key.replace(/\s+/g, '');
  const wrong = clean && !API_KEY.test(clean) ? (/^xsmtpsib-/i.test(clean) ? 'This is the SMTP key. Copy the API key, which starts with xkeysib-.' : 'Paste the whole API key. It starts with xkeysib-.') : '';
  const ready = API_KEY.test(clean) && (!firstTime || oneAddress(email));
  return (
    <form className="wa-key-form" onSubmit={(event) => { event.preventDefault(); if (ready) onConnect({ apiKey: clean, ...(firstTime ? { name: name.trim(), email: email.trim() } : {}) }); }}>
      <Input label="Brevo API key" type="password" autoComplete="off" spellCheck={false} placeholder="xkeysib-…" value={key} onChange={(event) => setKey(event.target.value)}
        hint="Kept encrypted. Nobody can see it again after you connect." error={wrong} />
      {firstTime && (
        <div className="em-row">
          <Input label="From name" value={name} maxLength={70} onChange={(event) => setName(event.target.value)} hint="Customers see this name." />
          <Input label="From address" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="info@yourcompany.com" hint="The same address you added in Brevo." />
        </div>
      )}
      {firstTime && <FreeMailNotice address={email} />}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="wa-key-actions">
        {onCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" icon={Mail} loading={busy} disabled={!ready}>{firstTime ? 'Connect' : 'Use this key'}</Button>
      </div>
    </form>
  );
}

// The people in CC of the new lead email. Each is saved as soon as it is added: with Enter, a comma, Add, by leaving
// the box, or by picking someone of the team from the list the box suggests. onSave(list) is true when it worked.
function CcPeople({ saved, team, onSave }) {
  const [list, setList] = useState(saved);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const box = useRef(null);
  const stored = useRef(saved);
  stored.current = saved;
  const last = useRef(Promise.resolve());
  const id = useId();
  const nameOf = (address) => team.find((person) => person.email === address)?.name;

  // Shown at once and saved one after the other, so adding several quickly loses none. Back to what is saved if it fails.
  const store = (next, message) => {
    setList(next);
    last.current = last.current.then(async () => { if (!(await onSave(next, message))) setList(stored.current); });
  };
  const add = (typed) => {
    const { list: found, wrong } = readAddresses(typed);
    if (!found.length) return;
    const next = [...new Set([...list, ...found])];
    if (wrong) setProblem(`“${wrong}” is not an email address.`);
    else if (next.length > MAX_NEW_LEAD_CC) setProblem(`You can add up to ${MAX_NEW_LEAD_CC} people.`);
    else {
      setText('');
      setProblem('');
      if (next.length > list.length) store(next, 'Added to CC');
    }
  };
  const type = (event) => {
    const { value } = event.target;
    setText(value);
    setProblem('');
    const { list: found, wrong } = readAddresses(value);
    // Picked from the suggestions: browsers mark that differently from typing.
    const picked = [undefined, '', 'insertReplacementText'].includes(event.nativeEvent.inputType) && team.some((person) => person.email === value.trim().toLowerCase());
    if (found.length && !wrong && (picked || found.length > 1 || /[\s,;]$/.test(value))) add(value);
  };
  return (
    <div className="field em-cc">
      <label className="field-label" htmlFor={id}>CC</label>
      <div className="list-add">
        <div className="chips-input" onClick={(event) => { if (event.target === event.currentTarget) box.current?.focus(); }}>
          {list.map((address) => (
            <span className="chip" key={address} title={address}>
              <span>{nameOf(address) ? `${nameOf(address)} (${address})` : address}</span>
              <button type="button" aria-label={`Remove ${address} from CC`} onClick={() => { store(list.filter((item) => item !== address), 'Removed from CC'); box.current?.focus(); }}><X size={12} /></button>
            </span>
          ))}
          <input ref={box} id={id} type="text" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} list={`${id}-team`} value={text}
            placeholder={list.length ? 'Add another address' : 'name@company.com'} onChange={type} onBlur={() => add(text)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add(text); } }} />
        </div>
        <Button variant="secondary" icon={Plus} onClick={() => { add(text); box.current?.focus(); }}>Add</Button>
      </div>
      <datalist id={`${id}-team`}>
        {team.filter((person) => !list.includes(person.email)).map((person) => <option key={person.email} value={person.email}>{[person.name, person.role].filter(Boolean).join(' · ')}</option>)}
      </datalist>
      {problem ? <p className="field-error" role="alert">{problem}</p> : <p className="field-hint">These people get a copy of every new lead, too. They can be outside your team. Add up to {MAX_NEW_LEAD_CC}.</p>}
    </div>
  );
}

// The email LeadFlow sends by itself when someone adds a lead (server lib/leadEmail.js): who gets it, and how it looks.
function NewLeadCard({ email, run, busy }) {
  const toast = useToast();
  const [example, setExample] = useState(null);
  const [opening, setOpening] = useState(false);
  const { newLead, newLeadCc = [], newLeadTeam: { admins, withoutManager, people = [] } } = email;
  const choice = (key) => ({ disabled: busy, checked: newLead[key], onChange: (value) => run('newLead', () => api.email.update({ newLead: { [key]: value } }), 'Saved') });
  const show = async () => {
    setOpening(true);
    try { setExample((await api.email.newLeadExample()).example); } catch (err) { toast(err.message, 'error'); } finally { setOpening(false); }
  };
  return (
    <Card className="em-card" title="New lead email" subtitle="When someone adds a lead, LeadFlow emails all its details to these people at once, by itself."
      actions={<Button size="sm" variant="secondary" icon={Eye} loading={opening} onClick={show}>See the email</Button>}>
      <div className="em-choices">
        <Toggle {...choice('agent')} label="The Agent" description="Who added the lead, and who it is assigned to." />
        <Toggle {...choice('manager')} label="Their Operational Manager" description="The manager the Agent reports to in Team." />
        <Toggle {...choice('admins')} label="Business Admins" description={namesText(admins) || 'Nobody has this role yet. Add one in Team.'} />
      </div>
      <CcPeople saved={newLeadCc} team={people} onSave={(list, message) => run('newLead', () => api.email.update({ newLeadCc: list }), message)} />
      {newLead.manager && withoutManager.length > 0 && (
        <Notice tone="warning" icon={AlertTriangle} title={`No Operational Manager for ${namesText(withoutManager)}`}>Open Team, edit the Agent and choose one. Until then nobody gets the manager’s email for their leads.</Notice>
      )}
      <p className="field-hint">Your team gets it at the email they sign in with, so that must be a mailbox they read. Brevo counts one email for each person, also in CC.</p>
      {example && (
        <Modal size="lg" className="em-view" title={example.subject} onClose={() => setExample(null)} footer={<Button onClick={() => setExample(null)}>Close</Button>}
          subtitle={[example.to.length && `To ${example.to.join(', ')}`, example.cc.length && `Copy to ${example.cc.join(', ')}`].filter(Boolean).join(' · ') || 'Nobody gets it now: every switch is off, and nobody is in CC.'}>
          <Notice icon={Eye}>{example.number ? `An example with your newest lead, ${example.number}.` : 'An example with a made-up lead.'} Nothing was sent.</Notice>
          <EmailFrame html={example.html} />
        </Modal>
      )}
    </Card>
  );
}

// The logo on top of every email: the one on the business's website, by its address, or a file. The small
// sheet shows it as customers get it.
function LogoCard({ email, business, run, busy, error, onOpen }) {
  const confirm = useConfirm();
  const picker = useRef(null);
  const [address, setAddress] = useState('');
  const [changing, setChanging] = useState(false);
  const change = (open) => { setChanging(open); setAddress(''); onOpen(); };
  const { logo } = email;
  const onQuotations = Boolean(business.quotationSettings?.assets?.logo);
  const save = async (prepare) => {
    if (await run('logo', async () => api.email.saveLogo(await prepare()), 'Logo saved')) change(false);
  };
  const choose = (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (file) save(() => logoFrom(file));
  };
  const remove = async () => {
    if (await confirm({ title: 'Remove the logo?', message: 'New emails go without it. Emails already sent still show it.', confirmLabel: 'Remove', danger: true })) await run('logo', api.email.removeLogo, 'Logo removed');
  };
  return (
    <Card title="Logo" subtitle="At the top of every email your team sends.">
      <div className="em-logo-row">
        <div className="em-sheet">
          {logo ? <img className="em-logo" src={api.email.logoUrl(logo)} alt="Your logo" /> : <span className="em-no-logo"><ImageUp size={16} />Your logo</span>}
          <p>Dear Ravi Kumar,</p>
          <p>Thank you for your time. Please find attached our quotation.</p>
        </div>
        {logo && !changing ? (
          <div className="em-logo-side">
            <p>{logo.link ? <>From <strong>{new URL(logo.link).hostname}</strong></> : 'An uploaded picture'}</p>
            <div className="row-gap">
              <Button size="sm" variant="secondary" icon={ImageUp} onClick={() => change(true)}>Change logo</Button>
              <Button size="sm" variant="ghost" icon={Trash2} loading={busy} onClick={remove}>Remove</Button>
            </div>
          </div>
        ) : (
          <form className="em-logo-side" onSubmit={(event) => { event.preventDefault(); save(() => logoAt(address)); }}>
            <Input label="Web address of your logo" inputMode="url" autoComplete="off" spellCheck={false} value={address} onChange={(event) => setAddress(event.target.value)} placeholder="https://www.yourcompany.com/logo.png"
              hint="On your website, right-click the logo and choose “Copy image address”. Use the one made for a white background." error={error} />
            <div className="row-gap">
              <Button type="submit" size="sm" loading={busy} disabled={!address.trim()}>Use this logo</Button>
              <input ref={picker} type="file" accept={LOGO_TYPES.join(',')} hidden onChange={choose} aria-label="Logo file" />
              <Button size="sm" variant="secondary" icon={ImageUp} disabled={busy} onClick={() => picker.current.click()}>Upload a picture</Button>
              {onQuotations && <Button size="sm" variant="secondary" icon={FileText} disabled={busy} onClick={() => save(async () => logoFrom(await api.quotations.asset('logo')))}>Use the quotation logo</Button>}
              {logo && <Button size="sm" variant="ghost" disabled={busy} onClick={() => change(false)}>Cancel</Button>}
            </div>
          </form>
        )}
      </div>
      {logo && !email.logoReachable && (
        <Notice tone="warning" icon={AlertTriangle} title="Emails do not show this logo yet">Mail apps load an uploaded picture from your live LeadFlow site, which does not have this version yet. The web address of a logo on your website works at once.</Notice>
      )}
    </Card>
  );
}

function SendersCard({ email, run, busy }) {
  const confirm = useConfirm();
  const [form, setForm] = useState(null); // { email, name, was }: was = the address being edited, '' for a new one
  const [found, setFound] = useState([]);
  const { senders, defaultSender } = email;
  const adding = form?.was === '';

  // Senders already made in Brevo, offered so nobody has to type them (when the key may read them).
  useEffect(() => {
    if (!adding) return;
    api.email.senders().then((result) => setFound(result.senders)).catch(() => {});
  }, [adding]);
  const offered = found.filter((sender) => !senders.some((saved) => saved.email === sender.email));

  const save = async () => {
    const entry = { email: form.email.trim(), name: form.name.trim() };
    const next = adding ? [...senders, entry] : senders.map((sender) => (sender.email === form.was ? entry : sender));
    if (await run('senders', () => api.email.update({ senders: next, defaultSender: form.was === defaultSender ? entry.email : defaultSender }), adding ? 'Address added' : 'Address saved')) setForm(null);
  };
  const remove = async (sender) => {
    if (await confirm({ title: `Remove ${sender.email}?`, message: 'Your team can no longer send from it in LeadFlow. Emails already sent stay in the history.', confirmLabel: 'Remove', danger: true })) {
      await run('senders', () => api.email.update({ senders: senders.filter((item) => item.email !== sender.email) }), 'Address removed');
    }
  };
  return (
    <Card className="em-card" title="From addresses" subtitle="Your team picks one of these when sending. Add each address in Brevo under Senders first."
      actions={!form && senders.length < MAX_SENDERS && <Button size="sm" variant="secondary" icon={Plus} onClick={() => setForm({ email: '', name: senders[0]?.name || '', was: '' })}>Add address</Button>}>
      <ul className="em-senders">
        {senders.map((sender) => (
          <li key={sender.email}>
            <AtSign size={16} />
            <div><strong>{sender.email}</strong><small>{sender.name || 'No name'}</small></div>
            {sender.email === defaultSender
              ? <Badge tone="success">Used first</Badge>
              : <Button size="sm" variant="ghost" icon={Star} disabled={busy} onClick={() => run('senders', () => api.email.update({ defaultSender: sender.email }), `${sender.email} is used first now`)}>Use first</Button>}
            <IconButton icon={Pencil} size="sm" label={`Edit ${sender.email}`} onClick={() => setForm({ ...sender, was: sender.email })} />
            {senders.length > 1 && <IconButton icon={Trash2} size="sm" label={`Remove ${sender.email}`} onClick={() => remove(sender)} />}
          </li>
        ))}
      </ul>
      {form && (
        <form className="wa-key-form em-panel" onSubmit={(event) => { event.preventDefault(); save(); }}>
          {adding && offered.length > 0 && (
            <div className="em-chips"><span>In your Brevo account:</span>
              {offered.map((sender) => <button key={sender.email} type="button" onClick={() => setForm({ ...form, email: sender.email, name: sender.name || form.name })}>{sender.email}</button>)}
            </div>
          )}
          <div className="em-row">
            <Input label="From address" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="sales@yourcompany.com" />
            <Input label="From name" value={form.name} maxLength={70} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </div>
          <FreeMailNotice address={form.email} />
          <div className="wa-key-actions">
            <Button variant="secondary" onClick={() => setForm(null)}>Cancel</Button>
            <Button type="submit" loading={busy} disabled={!oneAddress(form.email)}>{adding ? 'Add address' : 'Save'}</Button>
          </div>
        </form>
      )}
    </Card>
  );
}

// When to ask Brevo about the test, in seconds after sending. It answers only a few questions a minute.
const CHECKS = [4, 12, 30, 60];
const WAITING = ['sending', 'unsure', 'sent', 'deferred'];

function TestCard({ email: settings }) {
  const [to, setTo] = useState('');
  const [from, setFrom] = useState(settings.defaultSender);
  const [email, setEmail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [following, setFollowing] = useState(false);
  const [error, setError] = useState('');
  const id = email?._id;

  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    let timer;
    const follow = (step) => {
      if (step >= CHECKS.length) { setFollowing(false); return; }
      timer = setTimeout(async () => {
        const result = await api.email.message(id, true).catch(() => null);
        if (!live) return;
        if (result) setEmail(result.email);
        if (result && !WAITING.includes(result.email.status)) setFollowing(false);
        else follow(step + 1);
      }, (CHECKS[step] - (CHECKS[step - 1] || 0)) * 1000);
    };
    setFollowing(true);
    follow(0);
    return () => { live = false; clearTimeout(timer); };
  }, [id]);

  const send = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setEmail(null);
    try {
      setEmail((await api.email.test({ to: to.trim(), from: settings.senders.some((sender) => sender.email === from) ? from : undefined })).email);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const person = email?.recipients[0];
  const info = email && emailStatus(email.status);
  const arrived = email && ['delivered', 'opened', 'clicked'].includes(email.status);
  return (
    <Card title="Send a test email" subtitle="Send one to yourself first, for example to your own Gmail.">
      <form className="em-test" onSubmit={send}>
        <Input label="To" type="email" value={to} onChange={(event) => setTo(event.target.value)} placeholder="you@gmail.com" autoComplete="email" />
        {settings.senders.length > 1 && <Select label="From" value={from} onChange={(event) => setFrom(event.target.value)} options={settings.senders.map((sender) => ({ value: sender.email, label: showSender(sender) }))} />}
        <Button type="submit" icon={Send} loading={busy} disabled={!oneAddress(to)}>Send test</Button>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
      {email && (
        <Notice tone={info.tone === 'danger' ? 'danger' : arrived ? 'success' : 'info'} icon={info.icon}
          title={<span className="wa-not-ready">{arrived ? `It reached ${person.email}` : info.tone === 'danger' ? `It did not reach ${person.email}` : `Sent to ${person.email}`} <EmailStatusBadge status={email.status} /></span>}>
          {arrived ? 'Not in the inbox? Look in Spam and Promotions too.'
            : info.tone === 'danger' ? <>{info.text}{person.reason && <> Brevo says: {person.reason}</>}</>
              : following ? <Spinner inline label="Waiting for Brevo to say it was delivered…" />
                : 'Brevo has not reported yet. Look in the mailbox, and in Spam.'}
        </Notice>
      )}
    </Card>
  );
}

function RepliesCard({ email, run, busy }) {
  const [replyTo, setReplyTo] = useState(email.replyTo);
  const [own, setOwn] = useState(email.footer !== null);
  const [footer, setFooter] = useState(email.footer ?? email.automaticFooter);
  const next = own ? footer.trim() : null;
  const changed = replyTo !== email.replyTo || next !== email.footer;
  return (
    <Card title="Replies and footer">
      <div className="form-grid tight">
        <div className="field">
          <span className="field-label">When a customer replies, it goes to</span>
          <Segmented value={replyTo} onChange={setReplyTo} className="wa-ways" options={[{ value: 'person', label: 'The person who sent it' }, { value: 'from', label: 'The From address' }]} />
          <p className="field-hint">{replyTo === 'person' ? 'Each person gets replies at the email they sign in to LeadFlow with. Make sure those are real mailboxes.' : 'Replies come to the address the email was sent from. It must be a mailbox someone reads.'}</p>
        </div>
        <Toggle compact checked={own} onChange={setOwn} label="Write my own footer" description="The small grey line under every email. Off: it is written from your business profile." />
        {own
          ? <TextArea aria-label="Footer" rows={2} maxLength={500} value={footer} onChange={(event) => setFooter(event.target.value)} hint="Leave it empty for no footer." />
          : <p className="em-footer-sample">{email.automaticFooter}</p>}
      </div>
      <div className="save-bar"><Button disabled={!changed} loading={busy} onClick={() => run('options', () => api.email.update({ replyTo, footer: next }), 'Saved')}>Save changes</Button></div>
    </Card>
  );
}

function TemplateModal({ template, busy, onClose, onSave }) {
  const { business } = useApp();
  const [form, setForm] = useState(template);
  // The box last written in, so a blank goes where the cursor was.
  const box = useRef(null);
  const field = (key) => ({ value: form[key], onChange: (event) => setForm({ ...form, [key]: event.target.value }), onFocus: (event) => { box.current = { key, node: event.target }; } });
  const insert = (blank) => {
    const { key, node } = box.current || { key: 'body' };
    const at = node ? node.selectionStart : form[key].length;
    const end = node ? node.selectionEnd : at;
    // Drawn at once, so the cursor is back before the person clicks into another box.
    flushSync(() => setForm({ ...form, [key]: `${form[key].slice(0, at)}{${blank}}${form[key].slice(end)}` }));
    node?.focus();
    node?.setSelectionRange(at + blank.length + 2, at + blank.length + 2);
  };
  const ready = form.name.trim() && form.subject.trim() && form.body.trim();
  return (
    <Modal size="lg" title={template.id ? 'Edit template' : 'New template'} onClose={onClose} closeOnBackdrop={false}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!ready} loading={busy} onClick={() => onSave(form)}>Save template</Button></>}>
      <Input label="Template name" value={form.name} maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} hint="Only your team sees this." />
      <Input label="Subject" maxLength={200} {...field('subject')} />
      <TextArea label="Message" rows={11} maxLength={10000} {...field('body')} />
      <div className="em-chips"><span>Add a blank that fills from the lead:</span>
        {BLANKS.map((blank) => <button key={blank.key} type="button" title={`{${blank.key}}`} onClick={() => insert(blank.key)}>{blank.label}</button>)}
      </div>
      <Toggle compact checked={form.quotation} onChange={(quotation) => setForm({ ...form, quotation })} label="Attach the quotation PDF" description={`The template can then be used only on leads with ${approvalOff(business) ? 'a finalised' : 'an approved'} quotation.`} />
    </Modal>
  );
}

function TemplatesCard({ email, run, busy }) {
  const confirm = useConfirm();
  const [editing, setEditing] = useState(null);
  const { templates } = email;
  const save = async (form) => {
    const next = form.id ? templates.map((template) => (template.id === form.id ? form : template)) : [...templates, form];
    if (await run('templates', () => api.email.saveTemplates(next), 'Template saved')) setEditing(null);
  };
  const remove = async (template) => {
    if (await confirm({ title: `Delete “${template.name}”?`, message: 'Your team can no longer pick it. Emails already sent do not change.', confirmLabel: 'Delete', danger: true })) {
      await run('templates', () => api.email.saveTemplates(templates.filter((item) => item.id !== template.id)), 'Template deleted');
    }
  };
  const reset = async () => {
    if (await confirm({ title: 'Go back to the ready templates?', message: 'Your own templates and changes are deleted, and the five ready ones come back.', confirmLabel: 'Go back', danger: true })) {
      await run('templates', () => api.email.saveTemplates(null), 'The ready templates are back');
    }
  };
  return (
    <Card className="em-card" title="Templates" subtitle="Ready emails for your team. The customer’s name, the quotation and the rest fill in by themselves."
      actions={(
        <>
          <Button size="sm" variant="ghost" icon={RotateCcw} disabled={busy} onClick={reset}>Ready ones</Button>
          {templates.length < MAX_TEMPLATES && <Button size="sm" variant="secondary" icon={Plus} onClick={() => setEditing({ name: '', subject: '', body: '', quotation: false })}>New template</Button>}
        </>
      )}>
      {templates.length ? (
        <ul className="em-senders">
          {templates.map((template) => (
            <li key={template.id}>
              {template.quotation ? <FileText size={16} /> : <LayoutTemplate size={16} />}
              <div><strong>{template.name}</strong><small>{template.subject}</small></div>
              {template.quotation && <Badge>With the quotation</Badge>}
              <IconButton icon={Pencil} size="sm" label={`Edit ${template.name}`} onClick={() => setEditing(template)} />
              <IconButton icon={Trash2} size="sm" label={`Delete ${template.name}`} onClick={() => remove(template)} />
            </li>
          ))}
        </ul>
      ) : <EmptyState compact icon={LayoutTemplate} title="No templates" text="Your team writes each email from the start." />}
      {editing && <TemplateModal template={editing} busy={busy} onClose={() => setEditing(null)} onSave={save} />}
    </Card>
  );
}

export default function EmailSettings({ business }) {
  const { permissions, refreshWorkspace } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [email, setEmail] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [failed, setFailed] = useState({ name: '', message: '' });
  const [replacing, setReplacing] = useState(false);
  const featureOn = Boolean(business.features?.email || permissions.role === 'super_admin');

  useEffect(() => {
    if (!featureOn) return;
    api.email.get().then((result) => setEmail(result.email)).catch((err) => setLoadError(err.message));
  }, [featureOn]);

  // Saves one thing, shows the result and refreshes what the rest of the app knows. True when it worked.
  const run = async (name, call, message) => {
    setBusy(name);
    setFailed({ name: '', message: '' });
    try {
      const result = await call();
      setEmail(result.email);
      await refreshWorkspace();
      if (message) toast(message);
      return true;
    } catch (err) {
      setFailed({ name, message: err.message });
      if (!['connect', 'check', 'logo'].includes(name)) toast(err.message, 'error');
      return false;
    } finally {
      setBusy('');
    }
  };

  if (!featureOn) return <Card title="Email"><Notice icon={Mail} title="Email is switched off for this business">Ask your Super Admin to turn it on.</Notice></Card>;
  if (loadError) return <Card title="Email"><Notice tone="danger" title="Could not load the email settings">{loadError}</Notice></Card>;
  if (!email) return <Card title="Email"><Spinner /></Card>;

  const connect = async (body) => { if (await run('connect', () => api.email.connect(body), 'Email connected')) setReplacing(false); };
  const problem = (name) => (failed.name === name ? failed.message : '');
  const forget = () => setFailed({ name: '', message: '' });
  if (!email.connected) {
    return (
      <Card title="Connect email" subtitle="Send emails and quotations to customers from your own address, through your Brevo account.">
        <ol className="steps">
          <li>In Brevo, open <strong>Senders</strong> and add the address your emails come from. Its domain must show <strong>Authenticated</strong>.</li>
          <li>Open <strong>SMTP &amp; API → API keys &amp; MCP</strong> and generate an API key. If you choose <strong>Restricted</strong>, set Transactional email to <strong>All</strong> and Webhooks to <strong>Read/write</strong>.</li>
          <li>Copy the key (it starts with <strong>xkeysib-</strong>) and paste it here.</li>
        </ol>
        <Notice icon={Mail} title="New leads are emailed too">Once this is connected, LeadFlow emails every new lead to its Agent, their Operational Manager and the Business Admins by itself.</Notice>
        <KeyForm firstTime business={business} busy={busy === 'connect'} error={problem('connect')} onConnect={connect} />
      </Card>
    );
  }

  const disconnect = async () => {
    if (await confirm({ title: 'Disconnect email?', message: 'Nobody can send emails from LeadFlow until it is connected again. Your templates and the emails already sent stay.', confirmLabel: 'Disconnect', danger: true })) {
      await run('disconnect', api.email.disconnect, 'Email disconnected');
    }
  };
  const changeKey = replacing || !email.readable;
  return (
    <>
      <Card title="Email" subtitle="Emails from LeadFlow go through your Brevo account." actions={<Badge tone={email.readable ? 'success' : 'warning'} dot>{email.readable ? 'Connected' : 'Key needed'}</Badge>}>
        <div className="mini-stats wa-stats">
          {email.account && <div><span>Brevo account</span><strong>{email.account}</strong></div>}
          <div><span>Key</span><strong className="mono">{email.keyHint}</strong></div>
          <div><span>Connected</span><strong>{dateLong(email.connectedAt)}</strong>{email.connectedBy && <small>by {email.connectedBy}</small>}</div>
          <div><span>Delivery status</span><strong>{email.live ? 'Automatic' : 'Checked'}</strong><small>{email.live ? 'as soon as Brevo knows' : 'when you open an email'}</small></div>
        </div>
        {!email.readable && <Notice tone="warning" icon={KeyRound} title="Paste the Brevo key again">The key was saved on another LeadFlow server, and this one cannot read it. Your addresses and templates are all here.</Notice>}
        {changeKey ? (
          <KeyForm business={business} busy={busy === 'connect'} error={problem('connect')} onConnect={connect} onCancel={email.readable ? () => { setReplacing(false); forget(); } : undefined} />
        ) : (
          <>
            {problem('check') && <p className="form-error" role="alert">{problem('check')}</p>}
            <div className="wa-key-actions">
              <Button variant="ghost" icon={Unplug} loading={busy === 'disconnect'} onClick={disconnect}>Disconnect</Button>
              <Button variant="secondary" icon={KeyRound} onClick={() => setReplacing(true)}>Use a different key</Button>
              <Button variant="secondary" icon={RefreshCw} loading={busy === 'check'} onClick={() => run('check', api.email.check, 'The connection works')}>Check connection</Button>
            </div>
          </>
        )}
      </Card>
      <NewLeadCard email={email} run={run} busy={busy === 'newLead'} />
      <LogoCard email={email} business={business} run={run} busy={busy === 'logo'} error={problem('logo')} onOpen={forget} />
      {email.readable && <TestCard email={email} />}
      {email.readable && <SendersCard email={email} run={run} busy={busy === 'senders'} />}
      <TemplatesCard email={email} run={run} busy={busy === 'templates'} />
      <RepliesCard key={`${email.replyTo}-${email.footer}`} email={email} run={run} busy={busy === 'options'} />
    </>
  );
}
