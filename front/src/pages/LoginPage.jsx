// AOS26: S-01 Owner login and S-02 Forgot password (M01, US-01, US-18).
// One box with three states: log in, ask for a reset link, link sent.
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../context/index.js';
import { api } from '../api/client.js';
import { AuthLayout } from '../components/AuthLayout.jsx';
import { TextField } from '../components/ui/TextField.jsx';
import { PasswordField } from '../components/ui/PasswordField.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Alert } from '../components/ui/Alert.jsx';

// Only go back to a page on this website, never to another site
// ("//evil.com" would count as another site).
function safeNext(next) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

// Seconds left until a time, counting down once a second. 0 when passed.
function useSecondsUntil(until) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}

function minutesAndSeconds(total) {
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function LoginForm({ onForgot }) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [lockedUntil, setLockedUntil] = useState(null);
  const lockSeconds = useSecondsUntil(lockedUntil);
  const locked = lockSeconds > 0;

  async function submit(event) {
    event.preventDefault();
    if (busy || locked) return; // can't be clicked twice
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      navigate(safeNext(params.get('next')), { replace: true });
    } catch (err) {
      if (err.code === 'ACCOUNT_LOCKED' && err.details?.lockedUntil) {
        setLockedUntil(new Date(err.details.lockedUntil).getTime());
      }
      setError(err);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {params.get('expired') && !error && (
        <Alert tone="info" title="Your session has ended">
          Please log in again.
        </Alert>
      )}
      <TextField
        label="Email"
        type="email"
        autoComplete="username"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={error?.field === 'email' ? error.message : null}
        required
      />
      <PasswordField
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={error?.field === 'password' ? error.message : null}
        required
      />
      {/* The wireframe puts the error line just above the button. */}
      {error && !error.field && (
        <p role="alert" className="text-sm text-danger">
          {locked ? `Too many tries. Try again in ${minutesAndSeconds(lockSeconds)}.` : error.message}
        </p>
      )}
      <Button type="submit" busy={busy} busyLabel="Logging in…" disabled={locked} className="w-full">
        {locked ? `Try again in ${minutesAndSeconds(lockSeconds)}` : 'Log in'}
      </Button>
      <Button variant="tertiary" onClick={() => onForgot(email)} className="self-center">
        Forgot password?
      </Button>
    </form>
  );
}

function ForgotForm({ initialEmail, onSent, onBack }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api('/api/owner/auth/forgot-password', { method: 'POST', body: { email } });
      onSent();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <TextField
        label="Email"
        type="email"
        autoComplete="username"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={error?.field === 'email' ? error.message : null}
        required
      />
      {error && !error.field && (
        <p role="alert" className="text-sm text-danger">
          {error.message}
        </p>
      )}
      <Button type="submit" busy={busy} busyLabel="Sending…" className="w-full">
        Send reset link
      </Button>
      <Button variant="tertiary" icon="chevron-left" onClick={onBack} className="self-center">
        Back to log in
      </Button>
    </form>
  );
}

export function LoginPage() {
  const { status } = useAuth();
  const [params] = useSearchParams();
  // mode: 'login' | 'forgot' | 'sent'
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');

  // Already logged in (e.g. opened /login in a new tab): go straight in.
  if (status === 'in') return <Navigate to={safeNext(params.get('next'))} replace />;

  if (mode === 'forgot') {
    return (
      <AuthLayout title="Forgot password" subtitle="We'll email you a link to set a new password.">
        <ForgotForm initialEmail={email} onSent={() => setMode('sent')} onBack={() => setMode('login')} />
      </AuthLayout>
    );
  }

  if (mode === 'sent') {
    return (
      <AuthLayout title="Check your email">
        <div className="flex flex-col gap-4">
          <Alert tone="success" title="If this email exists, a link is on its way">
            The link works once and only for 15 minutes.
          </Alert>
          <Button variant="secondary" onClick={() => setMode('login')} className="w-full">
            Back to log in
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Log in" subtitle="Markitech owner">
      <LoginForm
        onForgot={(typed) => {
          setEmail(typed);
          setMode('forgot');
        }}
      />
    </AuthLayout>
  );
}
