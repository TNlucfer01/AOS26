// AOS26: the owner's email and password (S-01), on the login page and over a
// page whose login ended while working (RequireOwner.jsx).
import { useEffect, useState } from 'react';
import { useAuth } from '../context/index.js';
import { Button } from './ui/Button.jsx';
import { PasswordField } from './ui/PasswordField.jsx';
import { TextField } from './ui/TextField.jsx';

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

/** `onDone`: what to do once logged in. */
export function LoginForm({ onForgot, onDone }) {
  const { login } = useAuth();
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
    setLockedUntil(null);
    try {
      await login(email, password);
      onDone?.();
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
          {locked && `Too many tries. Try again in ${minutesAndSeconds(lockSeconds)}.`}
          {!locked && (lockedUntil ? 'You can try again now.' : error.message)}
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
