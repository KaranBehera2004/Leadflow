import { useEffect, useState } from 'react';
import {
  ArrowRight, BadgeIndianRupee, CalendarClock, Eye, EyeOff, KeyRound, LayoutGrid, LockKeyhole, Mail, ShieldCheck, UserRound,
} from 'lucide-react';
import { api } from '../lib/api';
import { ACCENTS, applyAccent } from '../lib/meta';
import { useTheme } from '../lib/theme';
import { BrandLockup, MakerCredit, ThemeToggle } from '../components/Brand';
import NetworkBackground from '../components/NetworkBackground';
import { Button, Notice, Spinner } from '../components/ui';

const POINTS = [
  { icon: LayoutGrid, text: 'Quotes built from product cards, GST included' },
  { icon: CalendarClock, text: 'Follow-ups for everyone, so no lead goes cold' },
  { icon: BadgeIndianRupee, text: 'Customer details filled in from the GSTIN' },
];

const rgb = (hex) => {
  const value = parseInt(hex.slice(1), 16);
  return `${(value >> 16) & 255},${(value >> 8) & 255},${value & 255}`;
};

// The live server sleeps when nobody has used it for a while and takes up to a minute to wake. The
// sign-in screen keeps asking quietly in that time; a notice shows only if it is still not answering
// after that, and it goes away by itself as soon as the server answers.
const WAKE_MS = 60000;

function Field({ id, label, icon: Icon, action, hint, children }) {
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

export default function Login({ onSignedIn }) {
  const dark = useTheme() === 'dark';
  const [status, setStatus] = useState(null);
  const [waking, setWaking] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '', setupKey: '' });
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  useEffect(() => {
    const started = Date.now();
    let stopped = false;
    let timer;
    const ask = () => api.setupStatus()
      .then((result) => { if (!stopped) { setStatus(result); applyAccent(result.accent); } })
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

  const setup = Boolean(status?.setupRequired);
  const appName = status?.appName || 'LeadFlow';
  const accent = ACCENTS[status?.accent] || ACCENTS.ember;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = setup
        ? await api.bootstrap(form)
        : await api.login(form.email.trim(), form.password);
      onSignedIn(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const eye = (
    <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'}>
      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
    </button>
  );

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
          {!status ? <div className="login-wait"><Spinner label={waking ? 'Starting the server. This can take up to a minute…' : 'Connecting…'} /></div> : (
            <>
              <h2>{setup ? 'Create the Super Admin' : 'Welcome back'}</h2>
              <p className="login-sub">
                {setup ? 'This first account owns the platform. It creates businesses and their Business Admins.' : `Sign in to ${appName} with your work email.`}
              </p>

              <form className="login-form" onSubmit={submit} noValidate>
                {status.offline && <Notice tone="warning" title="Still connecting">The server has not answered yet. Check your internet connection. This message goes away by itself once it answers.</Notice>}
                {setup && !status.setupEnabled && (
                  <Notice tone="warning" title="First-time setup is off">Add <code>SETUP_KEY</code> to <code>server/.env</code>, restart the server, then reload this page.</Notice>
                )}

                {setup && (
                  <div className="login-two">
                    <Field id="login-first" label="First name" icon={UserRound}>
                      <input id="login-first" value={form.firstName} onChange={(event) => set({ firstName: event.target.value })} autoComplete="given-name" placeholder="First name" required />
                    </Field>
                    <Field id="login-last" label="Last name" icon={UserRound}>
                      <input id="login-last" value={form.lastName} onChange={(event) => set({ lastName: event.target.value })} autoComplete="family-name" placeholder="Last name" />
                    </Field>
                  </div>
                )}

                <Field id="login-email" label="Email" icon={Mail}>
                  <input id="login-email" type="email" value={form.email} onChange={(event) => set({ email: event.target.value })}
                    autoComplete="email" placeholder="you@company.com" required autoFocus />
                </Field>

                <Field
                  id="login-password"
                  label="Password"
                  icon={LockKeyhole}
                  hint={setup ? 'At least 8 characters.' : undefined}
                  action={!setup && (
                    <button type="button" className="login-link" onClick={() => setForgot((value) => !value)} aria-expanded={forgot} aria-controls="login-forgot">
                      Forgot password?
                    </button>
                  )}
                >
                  <input id="login-password" type={showPassword ? 'text' : 'password'} value={form.password} onChange={(event) => set({ password: event.target.value })}
                    autoComplete={setup ? 'new-password' : 'current-password'} placeholder={setup ? 'Choose a password' : 'Enter your password'} required />
                  {eye}
                </Field>

                {forgot && !setup && (
                  <p className="login-info" id="login-forgot" role="status">
                    Ask your Business Admin to set a new password for you under <b>Team</b>. They can share it with you straight away.
                  </p>
                )}

                {setup && (
                  <Field id="login-key" label="Setup key" icon={KeyRound} hint="The SETUP_KEY value from server/.env.">
                    <input id="login-key" type="password" value={form.setupKey} onChange={(event) => set({ setupKey: event.target.value })} autoComplete="off" placeholder="Setup key" required />
                  </Field>
                )}

                {error && <p className="login-error" role="alert">{error}</p>}
                <Button type="submit" block loading={busy} iconRight={ArrowRight} className="login-submit" disabled={status.offline || (setup && !status.setupEnabled)}>
                  {setup ? 'Create account' : 'Sign in'}
                </Button>
              </form>
            </>
          )}
          <div className="login-legal"><span /><MakerCredit /></div>
        </div>
      </main>
    </div>
  );
}
