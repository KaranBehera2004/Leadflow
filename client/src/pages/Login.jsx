import { useRef, useState } from 'react';
import { ArrowRight, KeyRound, Mail, UserRound } from 'lucide-react';
import { api } from '../lib/api';
import { navigate, useRoute } from '../lib/router';
import SignInFrame, { PasswordField, SignInField } from '../components/SignInFrame';
import { Button, Notice } from '../components/ui';
import { ForgotPassword } from './PasswordReset';

/** email: already typed in, for someone who just chose a new password. */
export default function Login({ onSignedIn, email }) {
  return <SignInFrame>{(status, appName) => <SignIn status={status} appName={appName} email={email} onSignedIn={onSignedIn} />}</SignInFrame>;
}

function SignIn({ status, appName, email = '', onSignedIn }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({ firstName: '', lastName: '', email, password: '', setupKey: '' });
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const setup = Boolean(status.setupRequired);

  // "Forgot password?" has an address of its own, so the browser's Back button returns here. Leaving it goes back to
  // the address before it, which may be the lead that an email's button was for.
  const forgot = useRoute().page === 'forgot-password' && !setup;
  const opened = useRef(false);
  const openForgot = () => { opened.current = true; setError(''); navigate('/forgot-password'); };
  const closeForgot = () => { if (opened.current) window.history.back(); else navigate('/', { replace: true }); opened.current = false; };
  const back = (typed) => { if (typed) set({ email: typed }); closeForgot(); };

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

  if (forgot && status.passwordReset) return <ForgotPassword email={form.email.trim()} appName={appName} onBack={back} />;
  return (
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
            <SignInField id="login-first" label="First name" icon={UserRound}>
              <input id="login-first" value={form.firstName} onChange={(event) => set({ firstName: event.target.value })} autoComplete="given-name" placeholder="First name" required />
            </SignInField>
            <SignInField id="login-last" label="Last name" icon={UserRound}>
              <input id="login-last" value={form.lastName} onChange={(event) => set({ lastName: event.target.value })} autoComplete="family-name" placeholder="Last name" />
            </SignInField>
          </div>
        )}

        <SignInField id="login-email" label="Email" icon={Mail}>
          <input id="login-email" type="email" value={form.email} onChange={(event) => set({ email: event.target.value })}
            autoComplete="email" placeholder="you@company.com" required autoFocus={!form.email} />
        </SignInField>

        <PasswordField
          id="login-password"
          label="Password"
          hint={setup ? 'At least 8 characters.' : undefined}
          action={!setup && (
            <button type="button" className="login-link" onClick={forgot ? closeForgot : openForgot} aria-expanded={forgot} aria-controls="login-forgot">
              Forgot password?
            </button>
          )}
          shown={showPassword}
          onShow={setShowPassword}
          value={form.password}
          onChange={(event) => set({ password: event.target.value })}
          autoComplete={setup ? 'new-password' : 'current-password'}
          placeholder={setup ? 'Choose a password' : 'Enter your password'}
          autoFocus={Boolean(form.email)}
        />

        {/* No business has connected email, so no link can be sent. */}
        {forgot && (
          <p className="login-info" id="login-forgot" role="status">
            Ask your Business Admin to set a new password for you under <b>Team</b>. They can share it with you straight away.
          </p>
        )}

        {setup && (
          <SignInField id="login-key" label="Setup key" icon={KeyRound} hint="The SETUP_KEY value from server/.env.">
            <input id="login-key" type="password" value={form.setupKey} onChange={(event) => set({ setupKey: event.target.value })} autoComplete="off" placeholder="Setup key" required />
          </SignInField>
        )}

        {error && <p className="login-error" role="alert">{error}</p>}
        <Button type="submit" block loading={busy} iconRight={ArrowRight} className="login-submit" disabled={status.offline || (setup && !status.setupEnabled)}>
          {setup ? 'Create account' : 'Sign in'}
        </Button>
      </form>
    </>
  );
}
