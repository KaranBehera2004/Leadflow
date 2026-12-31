import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Mail } from 'lucide-react';
import { api } from '../lib/api';
import { PASSWORD_MAX, PASSWORD_RULE, passwordProblem } from '../lib/passwordRule';
import { navigate } from '../lib/router';
import SignInFrame, { PasswordField, SignInField } from '../components/SignInFrame';
import { Button, Spinner } from '../components/ui';

// "Forgot password?" (server lib/passwordReset.js), in two parts. On the sign-in page the person types their email and
// gets a link; the link opens the second part, where they choose a new password.

const Problem = ({ children }) => (children ? <p className="login-error" role="alert">{children}</p> : null);

/** Asking for the link. The words are the same whether the email has an account or not. onBack gets what was typed. */
export function ForgotPassword({ email: typed, appName, onBack }) {
  const [email, setEmail] = useState(typed);
  const [sent, setSent] = useState(null); // { to, times }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const to = email.trim();
    try {
      await api.forgotPassword(to);
      setSent((before) => ({ to, times: (before?.times || 0) + 1 }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <>
        <h2>Look in your inbox</h2>
        <p className="login-sub">If <b>{sent.to}</b> has an account, a link is on its way. It works once, for 30 minutes.</p>
        <form className="login-form" onSubmit={send}>
          {sent.times > 1 && !error && <p className="login-info" role="status">Sent again. Only the newest link works.</p>}
          <p className="login-text">Nothing there after a few minutes? Look in Spam, or check that you typed the right address. Your Business Admin can also set a new password for you under <b>Team</b>.</p>
          <Problem>{error}</Problem>
          <Button block iconRight={ArrowRight} className="login-submit" onClick={() => onBack(sent.to)}>Back to sign in</Button>
          <button type="submit" className="login-link" disabled={busy}>{busy ? 'Sending…' : 'Send it again'}</button>
        </form>
      </>
    );
  }
  return (
    <>
      <h2>Forgot your password?</h2>
      <p className="login-sub">Type the email address you sign in to {appName} with. We send you a link to choose a new password.</p>
      <form className="login-form" onSubmit={send} noValidate>
        <SignInField id="forgot-email" label="Email" icon={Mail}>
          <input id="forgot-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)}
            autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="you@company.com" required autoFocus />
        </SignInField>
        <Problem>{error}</Problem>
        <Button type="submit" block loading={busy} iconRight={ArrowRight} className="login-submit">Send the link</Button>
        <button type="button" className="login-link" onClick={() => onBack(email.trim())}>Back to sign in</button>
      </form>
    </>
  );
}

// A page with nothing to fill in: what happened, and where to go from here.
function Message({ title, text, action, onAction, children }) {
  return (
    <>
      <h2>{title}</h2>
      <p className="login-sub">{text}</p>
      <div className="login-form">
        {action && <Button block iconRight={ArrowRight} className="login-submit" onClick={onAction}>{action}</Button>}
        {children}
      </div>
    </>
  );
}
const toSignIn = () => navigate('/', { replace: true });

function ChoosePassword({ token, onSaved }) {
  const [step, setStep] = useState({ at: 'opening' }); // opening, choose { email }, ended, stuck { text }, saved
  const [form, setForm] = useState({ password: '', again: '' });
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  // A link that has ended needs a new one; without a connection the same link still works.
  const failed = useCallback((err) => setStep(err.status === 410 ? { at: 'ended', text: err.message } : { at: 'stuck', text: err.message }), []);
  const open = useCallback(() => {
    setStep({ at: 'opening' });
    api.openResetLink(token).then(({ email }) => setStep({ at: 'choose', email }), failed);
  }, [token, failed]);
  // Once the password is saved the link leaves the address bar, which is no reason to look at it again.
  useEffect(() => { if (token) open(); else setStep((now) => (now.at === 'saved' ? now : { at: 'ended', text: 'This address has no link in it. Open the whole link from the email, or ask for a new one.' })); }, [token, open]);

  const save = async (event) => {
    event.preventDefault();
    const problem = passwordProblem(form.password) || (form.password !== form.again ? 'The two passwords are not the same.' : '');
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const { email } = await api.resetPassword(token, form.password);
      setStep({ at: 'saved' });
      onSaved(email);
    } catch (err) {
      if (err.status === 410) failed(err); else setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (step.at === 'opening') return <div className="login-wait"><Spinner label="Opening your link…" /></div>;
  if (step.at === 'saved') return <Message title="Your new password is saved" text="Sign in with it now. You were signed out on every device." action="Go to sign in" onAction={toSignIn} />;
  if (step.at === 'stuck') return <Message title="Your link could not be opened" text={step.text} action="Try again" onAction={open} />;
  if (step.at === 'ended') {
    return (
      <Message title="This link does not work any more" text={step.text} action="Ask for a new link" onAction={() => navigate('/forgot-password', { replace: true })}>
        <button type="button" className="login-link" onClick={toSignIn}>Back to sign in</button>
      </Message>
    );
  }
  return (
    <>
      <h2>Choose a new password</h2>
      <p className="login-sub">For <b>{step.email}</b></p>
      <form className="login-form" onSubmit={save} noValidate>
        {/* Tells the browser's password manager whose password this is. */}
        <input type="email" name="email" autoComplete="username" value={step.email} readOnly hidden />
        <PasswordField id="reset-password" label="New password" shown={shown} onShow={setShown} value={form.password} maxLength={PASSWORD_MAX} hint={PASSWORD_RULE}
          onChange={(event) => set({ password: event.target.value })} autoComplete="new-password" placeholder="Choose a password" autoFocus />
        <PasswordField id="reset-again" label="Same password again" shown={shown} onShow={setShown} value={form.again} maxLength={PASSWORD_MAX}
          onChange={(event) => set({ again: event.target.value })} autoComplete="new-password" placeholder="Type it once more" />
        <Problem>{error}</Problem>
        <Button type="submit" block loading={busy} iconRight={ArrowRight} className="login-submit">Save the new password</Button>
      </form>
    </>
  );
}

/** Opened from the email. onSaved(email): the password is changed, so whoever is signed in here is signed out. */
export default function PasswordReset({ token, onSaved }) {
  return (
    <SignInFrame>
      {(status) => (status.offline
        ? <Message title="Your link could not be opened yet" text="The server has not answered. Check your internet connection. This page goes on by itself once it answers." />
        : <ChoosePassword token={token} onSaved={onSaved} />)}
    </SignInFrame>
  );
}
