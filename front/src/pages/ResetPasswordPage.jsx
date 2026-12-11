// AOS26: set a new password from the emailed link (S-02, end of FL-02).
// The link looks like /reset-password?token=...
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api/client.js';
import { AuthLayout } from '../components/AuthLayout.jsx';
import { PasswordField } from '../components/ui/PasswordField.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Alert } from '../components/ui/Alert.jsx';

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (password !== repeat) {
      setError({ field: 'repeat', message: "The two passwords don't match." });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/api/owner/auth/reset-password', { method: 'POST', body: { token, password } });
      setDone(true);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  if (done) {
    return (
      <AuthLayout title="Password changed">
        <div className="flex flex-col gap-4">
          <Alert tone="success" title="Your new password is set">
            You've been logged out everywhere. Log in with the new password.
          </Alert>
          <Link
            to="/login"
            className="inline-flex h-10 items-center justify-center rounded-md bg-brand px-4 text-sm font-semibold text-on-brand hover:bg-brand-hover"
          >
            Go to log in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  const expired = !token || error?.code === 'RESET_LINK_EXPIRED';
  if (expired) {
    return (
      <AuthLayout title="This link has expired">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-secondary">
            Reset links work once and only for 15 minutes. Ask for a new one from the log in page.
          </p>
          <Link
            to="/login"
            className="inline-flex h-10 items-center justify-center rounded-md border border-input bg-surface px-4 text-sm font-semibold text-primary hover:bg-subtle"
          >
            Back to log in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Set a new password" subtitle="Use at least 10 characters.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <PasswordField
          label="New password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error?.field === 'password' ? error.message : null}
          required
        />
        <PasswordField
          label="Type it again"
          autoComplete="new-password"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          error={error?.field === 'repeat' ? error.message : null}
          required
        />
        {error && !error.field && (
          <p role="alert" className="text-sm text-danger">
            {error.message}
          </p>
        )}
        <Button type="submit" busy={busy} className="w-full">
          Save new password
        </Button>
      </form>
    </AuthLayout>
  );
}
