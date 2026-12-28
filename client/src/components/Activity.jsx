import { useState } from 'react';
import {
  ArrowRightLeft, CalendarClock, CircleDot, FileCheck2, FileText, Mail, MessageCircle, PhoneCall, Send, StickyNote, Trophy, UserRoundCheck, UsersRound,
} from 'lucide-react';
import { dateShort, dateTime, inr, personName, quickDate, relative, timeOf, toInputDateTime, fromInput } from '../lib/format';
import EmailView, { EmailStatusBadge } from './EmailView';
import { Button, cx } from './ui';

export const LOG_TYPES = [
  { key: 'call', label: 'Call', icon: PhoneCall },
  { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { key: 'meeting', label: 'Meeting', icon: UsersRound },
  { key: 'email', label: 'Email', icon: Mail },
  { key: 'note', label: 'Note', icon: StickyNote },
];

const ACTIVITY_ICONS = {
  note: StickyNote, call: PhoneCall, meeting: UsersRound, whatsapp: MessageCircle, email: Mail, stage: ArrowRightLeft,
  status: Trophy, assignment: UserRoundCheck, quote: FileText, quotation: FileCheck2, followup: CalendarClock, system: CircleDot,
};

const QUICK = [
  { kind: 'today', label: 'In 2 hours' },
  { kind: 'tomorrow', label: 'Tomorrow' },
  { kind: '3days', label: 'In 3 days' },
  { kind: 'week', label: 'In a week' },
];

// Quick follow-up choices plus an exact date and time. value is an ISO string or ''.
export function FollowUpPicker({ value, onChange, allowClear = true }) {
  return (
    <div className="fu-picker">
      <div className="fu-chips">
        {QUICK.map((choice) => {
          const date = quickDate(choice.kind);
          const active = Boolean(value) && Math.abs(new Date(value).getTime() - date.getTime()) < 60000;
          return (
            <button key={choice.kind} type="button" className={cx('fu-chip', active && 'active')} aria-pressed={active} onClick={() => onChange(date.toISOString())}>
              <strong>{choice.label}</strong>
              <small>{choice.kind === 'today' ? timeOf(date) : `${dateShort(date)}, ${timeOf(date)}`}</small>
            </button>
          );
        })}
      </div>
      <div className="fu-custom">
        <input type="datetime-local" className="input" value={toInputDateTime(value)} aria-label="Follow-up date and time"
          onChange={(event) => onChange(event.target.value ? fromInput(event.target.value) : '')} />
        {allowClear && value && <Button variant="ghost" size="sm" onClick={() => onChange('')}>Clear</Button>}
      </div>
    </div>
  );
}

// Log what happened, and optionally when to follow up next.
export function ActivityComposer({ onSubmit, busy = false, initialType = 'call', askNext = true, nextLabel = 'Schedule the next follow-up', submitLabel = 'Save activity', autoFocus = false }) {
  const [type, setType] = useState(initialType);
  const [text, setText] = useState('');
  const [planNext, setPlanNext] = useState(false);
  const [next, setNext] = useState('');
  const [nextNote, setNextNote] = useState('');
  const [error, setError] = useState('');
  const placeholder = {
    call: 'What did you discuss on the call?', whatsapp: 'What was said on WhatsApp?', meeting: 'Who attended and what was agreed?',
    email: 'What did you send or receive?', note: 'Write a note for the team',
  }[type];

  const submit = async () => {
    if (!text.trim()) { setError('Write a short note about what happened.'); return; }
    if (planNext && !next) { setError('Pick when to follow up, or untick the follow-up.'); return; }
    setError('');
    const ok = await onSubmit({ type, text: text.trim(), ...(planNext ? { nextFollowUpAt: next, followUpNote: nextNote.trim() } : {}) });
    if (ok !== false) {
      setText('');
      setPlanNext(false);
      setNext('');
      setNextNote('');
    }
  };

  return (
    <div className="composer">
      <div className="composer-types" role="radiogroup" aria-label="What happened">
        {LOG_TYPES.map((item) => (
          <button key={item.key} type="button" role="radio" aria-checked={type === item.key} className={cx('composer-type', type === item.key && 'active')} onClick={() => setType(item.key)}>
            <item.icon size={14} />{item.label}
          </button>
        ))}
      </div>
      <textarea className="input textarea" rows={3} value={text} placeholder={placeholder} onChange={(event) => setText(event.target.value)} aria-label="Activity note" autoFocus={autoFocus}
        onKeyDown={(event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) submit(); }} />
      {askNext && (
        <>
          <label className="inline-check composer-next">
            <input type="checkbox" checked={planNext} onChange={(event) => setPlanNext(event.target.checked)} />
            {nextLabel}
          </label>
          {planNext && (
            <div className="composer-follow">
              <FollowUpPicker value={next} onChange={setNext} allowClear={false} />
              <input className="input" value={nextNote} onChange={(event) => setNextNote(event.target.value)} placeholder="What is the follow-up for? (optional)" aria-label="Follow-up note" />
            </div>
          )}
        </>
      )}
      {error && <p className="form-error">{error}</p>}
      <div className="composer-foot">
        <span className="muted small">Ctrl + Enter to save</span>
        <Button icon={Send} size="sm" onClick={submit} loading={busy}>{submitLabel}</Button>
      </div>
    </div>
  );
}

// The line of an email sent from LeadFlow: what happened to it, and the email itself. about: the email
// that a line on a failed address belongs to.
function EmailLine({ emailId, about, status }) {
  const [open, setOpen] = useState(false);
  // What Brevo said when it was opened, until the lead brings a newer status itself.
  const [latest, setLatest] = useState({});
  return (
    <span className="tl-email">
      {emailId && <EmailStatusBadge status={latest.over === status ? latest.status : status} />}
      <button type="button" className="link-btn" onClick={() => setOpen(true)}>View email</button>
      {open && <EmailView id={emailId || about} onClose={() => setOpen(false)} onStatus={(email) => setLatest({ over: status, status: email.status })} />}
    </span>
  );
}

export function Timeline({ activities = [], limit }) {
  const sorted = [...activities].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const shown = limit ? sorted.slice(0, limit) : sorted;
  if (!shown.length) return <p className="muted">No activity yet.</p>;
  return (
    <ol className="timeline">
      {shown.map((activity) => {
        const Icon = ACTIVITY_ICONS[activity.type] || CircleDot;
        const logged = LOG_TYPES.some((item) => item.key === activity.type);
        const at = activity.metadata?.at;
        const { emailId, about } = activity.metadata || {};
        return (
          <li key={activity._id} className={cx('tl-item', `tl-${activity.type}`, logged && 'tl-logged', activity.metadata?.problem && 'tl-problem')}>
            <span className="tl-icon"><Icon size={14} /></span>
            <div className="tl-body">
              <p className="tl-text">
                {logged && <strong className="tl-type">{LOG_TYPES.find((item) => item.key === activity.type).label}</strong>}
                {activity.text}
                {activity.type === 'stage' && activity.metadata?.note && <span className="tl-extra"> — “{activity.metadata.note}”</span>}
                {activity.type === 'followup' && at && <span className="tl-extra"> for {dateTime(at)}{activity.metadata?.note ? ` — ${activity.metadata.note}` : ''}</span>}
                {activity.type === 'quote' && activity.metadata?.total !== undefined && !activity.text.includes('₹') && <span className="tl-extra"> · {inr(activity.metadata.total)}</span>}
                {(emailId || about) && <EmailLine emailId={emailId} about={about} status={activity.metadata.status} />}
              </p>
              <span className="tl-meta" title={dateTime(activity.createdAt)}>{personName(activity.actor) || 'System'} · {relative(activity.createdAt)}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
