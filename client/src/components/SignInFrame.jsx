import { useEffect, useState } from 'react';
import { BadgeIndianRupee, CalendarClock, Eye, EyeOff, LayoutGrid, LockKeyhole, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { ACCENTS, applyAccent } from '../lib/meta';
import { useTheme } from '../lib/theme';
import { BrandLockup, MakerCredit, ThemeToggle } from './Brand';
import NetworkBackground from './NetworkBackground';
import { Spinner } from './ui';

// The page before the app: signing in, asking for a new password and choosing one. What LeadFlow does stands on one
// side, the form on the other.

const POINTS = [
  { icon: LayoutGrid, text: 'Quotes built from product cards, GST included' },
  { icon: CalendarClock, text: 'Follow-ups for everyone, so no lead goes cold' },
  { icon: BadgeIndianRupee, text: 'Customer details filled in from the GSTIN' },
];

const rgb = (hex) => {
  const value = parseInt(hex.slice(1), 16);
  return `${(value >> 16) & 255},${(value >> 8) & 255},${value & 255}`;
};

// The live server sleeps when nobody has used it for a while and takes up to a minute to wake. The page keeps
// asking quietly in that time; a notice shows only if it is still not answering after that, and it goes away by
// itself as soon as the server answers.
const WAKE_MS = 60000;
let answered = null; // kept for the next of these pages, so going from one to the other does not wait again

/** One line of the form: its label (with a link beside it), the box and a hint. */
export function SignInField({ id, label, icon: Icon, action, hint, children }) {
  return (
    <div className="login-field">
      <div className="login-field-row">
        <label htmlFor={id}>{label}</label>
        {action}
      </div>
      <div className="login-input">
        <Icon size={16} aria-hidden="true" />
        {children}
      </div>
      {hint && <small className="login-hint">{hint}</small>}
    </div>
  );
}

/** A password box with the eye that shows what is typed. shown and onShow are the page's, so two boxes show together. */
export function PasswordField({ id, label, action, hint, shown, onShow, ...input }) {
  const words = shown ? 'Hide password' : 'Show password';
  return (
    <SignInField id={id} label={label} icon={LockKeyhole} action={action} hint={hint}>
      <input id={id} type={shown ? 'text' : 'password'} required {...input} />
      <button type="button" onClick={() => onShow(!shown)} aria-label={words} title={words}>
        {shown ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </SignInField>
  );
}

/** children(status, appName) draws the form once the server has answered; status.offline: it has not, for a minute. */
export default function SignInFrame({ children }) {
  const dark = useTheme() === 'dark';
  const [status, setStatus] = useState(answered);
  const [waking, setWaking] = useState(false);

  useEffect(() => {
    const started = Date.now();
    let stopped = false;
    let timer;
    const ask = () => api.setupStatus()
      .then((result) => { answered = result; if (!stopped) { setStatus(result); applyAccent(result.accent); } })
      .catch(() => {
        if (stopped) return;
        const waited = Date.now() - started;
        if (waited >= WAKE_MS) setStatus((current) => (current && !current.offline ? current : { setupRequired: false, offline: true }));
        else if (waited >= 4000) setWaking(true);
        timer = setTimeout(ask, waited >= WAKE_MS ? 10000 : 3000);
      });
    ask();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);

  const appName = status?.appName || 'LeadFlow';
  const accent = ACCENTS[status?.accent] || ACCENTS.ember;

  return (
    <div className="login">
      <section className="login-showcase" aria-label={`About ${appName}`}>
        <NetworkBackground dark={dark} line={dark ? '195,205,224' : '11,22,48'} dot={rgb(dark ? accent.accent : accent.strong)} />
        <div className="login-showcase-copy">
          <span className="login-kicker"><i aria-hidden="true" />Lead management</span>
          <h1>Every lead, quote and follow-up, <em>in one place.</em></h1>
          <p>From the first call to the closed order, your whole team works from one pipeline, with quotations and customers always up to date.</p>
          <ul className="login-points">
            {POINTS.map((point) => (
              <li key={point.text}><span aria-hidden="true"><point.icon size={18} /></span>{point.text}</li>
            ))}
          </ul>
        </div>
        <p className="login-showcase-foot"><ShieldCheck size={15} aria-hidden="true" />Each business sees only its own data.</p>
      </section>

      <main className="login-main">
        <div className="login-ambient" aria-hidden="true"><i /><i /><i /></div>
        <ThemeToggle className="login-theme" />
        <div className="login-card">
          <BrandLockup name={appName} />
          {status ? children(status, appName) : <div className="login-wait"><Spinner label={waking ? 'Starting the server. This can take up to a minute…' : 'Connecting…'} /></div>}
          <div className="login-legal"><span /><MakerCredit /></div>
        </div>
      </main>
    </div>
  );
}
