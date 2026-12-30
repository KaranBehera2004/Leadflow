import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Mail, Paperclip, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { emailStatus, fileSize, mayChange, showSender } from '../lib/email';
import { dateTime } from '../lib/format';
import { Badge, Button, EmptyState, Modal, Notice, Spinner, cx } from './ui';

// One email that was sent: what it said, and what happened to it for each person. Opening it asks Brevo
// for news once (server routes/email.js), so the answer is right even where Brevo cannot report by itself.

export function EmailStatusBadge({ status }) {
  const { label, tone, text } = emailStatus(status);
  return <Badge tone={tone} dot title={text}>{label}</Badge>;
}

/** An email that is more than plain text, as it looked. It has a frame of its own, in which no script runs and links open in a new tab. */
export function EmailFrame({ html }) {
  const frame = useRef(null);
  const [height, setHeight] = useState(480);
  const measure = useCallback(() => {
    const body = frame.current?.contentDocument?.body;
    if (body) setHeight(body.offsetHeight);
  }, []);
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);
  return (
    <iframe ref={frame} className="em-frame" title="The email" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" style={{ height }}
      srcDoc={html.replace('<head>', '<head><base target="_blank">')} onLoad={measure} />
  );
}

/** Asks for one email and keeps it fresh. onStatus: told each time the status is known. */
function useEmail(id, onStatus) {
  const [email, setEmail] = useState(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState('');
  const told = useRef(onStatus);
  told.current = onStatus;
  const load = useCallback(async (check) => {
    if (check) setChecking(true);
    try {
      const result = await api.email.message(id, check);
      setEmail(result.email);
      setProblem(result.checkProblem || '');
      told.current?.(result.email);
      return result.email;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      if (check) setChecking(false);
    }
  }, [id]);
  // The saved copy shows at once; Brevo is asked after that, one time only.
  const started = useRef('');
  useEffect(() => {
    if (started.current === id) return;
    started.current = id;
    load(false).then((found) => { if (found && mayChange(found.status)) load(true); });
  }, [id, load]);
  return { email, error, checking, problem, check: () => load(true) };
}

export default function EmailView({ id, onClose, onStatus }) {
  const { email, error, checking, problem, check } = useEmail(id, onStatus);
  return (
    <Modal size="lg" onClose={onClose} className="em-view" title={email?.subject || 'Email'}
      subtitle={email ? `Sent ${dateTime(email.sentAt)}${email.automatic ? ' by LeadFlow' : email.sentBy ? ` by ${email.sentBy}` : ''}` : undefined}
      footer={(
        <>
          {problem && <span className="em-problem">{problem}</span>}
          {email && mayChange(email.status) && <Button variant="secondary" icon={RefreshCw} loading={checking} onClick={check}>Check again</Button>}
          <Button onClick={onClose}>Close</Button>
        </>
      )}>
      {error && !email ? <Notice tone="danger" title="This email could not be opened">{error}</Notice> : !email ? <Spinner /> : (
        <>
          {email.status === 'unsure' && (
            <Notice tone="warning" title="Brevo did not confirm this email">
              It may have gone. Check again in a few minutes before you send it once more. You can also look in Brevo under Transactional → Logs.
            </Notice>
          )}
          <ul className="em-recipients">
            {email.recipients.map((person) => {
              const status = email.status === 'unsure' || email.status === 'sending' ? email.status : person.status;
              const info = emailStatus(status);
              return (
                <li key={person.email} className={cx(info.tone === 'danger' && 'is-bad')}>
                  <info.icon size={16} />
                  <div>
                    <strong>{email.automatic && person.name ? `${person.name} · ` : ''}{person.email}{person.copy && <small> copy</small>}</strong>
                    <small>{info.text}{person.statusAt ? ` ${dateTime(person.statusAt)}.` : ''}</small>
                    {info.tone === 'danger' && person.reason && <small className="em-reason">{person.reason}</small>}
                  </div>
                  <EmailStatusBadge status={status} />
                </li>
              );
            })}
          </ul>
          <dl className="em-facts">
            <div><dt>From</dt><dd>{showSender(email.from)}</dd></div>
            <div><dt>Replies to</dt><dd>{email.replyTo.email}</dd></div>
          </dl>
          {email.html ? <EmailFrame html={email.html} /> : (
            <div className="em-body">
              {email.logo && <img className="em-logo" src={api.email.logoUrl(email.logo)} alt="Logo" />}
              <p>{email.text}</p>
              {email.footer && <small>{email.footer}</small>}
            </div>
          )}
          {email.attachments.length > 0 && (
            <ul className="em-attached">
              {email.attachments.map((file, index) => (
                <li key={`${file.name}-${index}`}>{file.quotation ? <FileText size={14} /> : <Paperclip size={14} />}{file.name}<small>{fileSize(file.size)}</small></li>
              ))}
            </ul>
          )}
        </>
      )}
    </Modal>
  );
}

/** The emails sent to one customer, newest first (Customers → Emails). version: changes when one was sent. */
export function CustomerEmails({ customerId, version, action }) {
  const [emails, setEmails] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState('');
  useEffect(() => {
    let live = true;
    api.email.forCustomer(customerId).then((result) => { if (live) setEmails(result.emails); }).catch((err) => { if (live) setError(err.message); });
    return () => { live = false; };
  }, [customerId, version]);
  if (error) return <Notice tone="danger" title="Emails could not load">{error}</Notice>;
  if (!emails) return <Spinner />;
  if (!emails.length) return <EmptyState compact icon={Mail} title="No emails sent to this customer yet" text="Emails you send from LeadFlow show here, with whether they were delivered and opened." action={action} />;
  return (
    <>
      <ul className="em-list">
        {emails.map((email) => (
          <li key={email._id}>
            <button type="button" onClick={() => setOpen(email._id)}>
              <Mail size={16} />
              <span>
                <strong>{email.subject}</strong>
                <small>{email.recipients.map((person) => person.email).join(', ')} · {dateTime(email.sentAt)}{email.sentBy ? ` · ${email.sentBy}` : ''}</small>
              </span>
              {email.attachments.length > 0 && <Paperclip size={14} aria-label="Has files" />}
              <EmailStatusBadge status={email.status} />
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <EmailView id={open} onClose={() => setOpen('')}
          onStatus={(email) => setEmails((current) => current.map((item) => (item._id === email._id ? { ...item, status: email.status } : item)))} />
      )}
    </>
  );
}
