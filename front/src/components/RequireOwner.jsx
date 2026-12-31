// AOS26: guards every owner page. Not logged in -> the login page, which
// sends you back to the page you wanted afterwards (FL-02).
// The server goes to sleep when nobody uses it and needs up to a minute to
// wake, so a slow or missing answer is said here, not shown as logged out.
import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../context/index.js';
import { AuthLayout } from './AuthLayout.jsx';
import { LoginForm } from './LoginForm.jsx';
import { Button } from './ui/Button.jsx';
import { Dialog } from './ui/Dialog.jsx';

const SLOW_AFTER = 5000; // ms

export function FullPageLoading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="flex min-h-full items-center justify-center px-4 text-center" role="status">
      <span className="text-sm text-secondary">
        {slow ? 'Waking the server, this can take a minute…' : 'Loading…'}
      </span>
    </div>
  );
}

export function ServerUnreachable({ onRetry }) {
  return (
    <AuthLayout title="Can’t reach the server">
      <div className="flex flex-col gap-4" role="alert">
        <p className="text-sm text-secondary">
          Check your internet, then try again. If the server was asleep, it can take a minute to wake.
        </p>
        <Button icon="refresh" onClick={onRetry} className="w-full">
          Try again
        </Button>
      </div>
    </AuthLayout>
  );
}

/** Over the page, not in place of it: what the owner typed there is still there. */
function LoginOverPage() {
  return (
    <Dialog open locked title="Log in again" onClose={() => {}}>
      <div className="flex flex-col gap-4">
        <p>Your login has ended. Log in, and the page goes on where you were.</p>
        <LoginForm onForgot={() => window.location.assign('/login')} />
      </div>
    </Dialog>
  );
}

export function RequireOwner() {
  const { status, checkAgain } = useAuth();
  const location = useLocation();

  if (status === 'checking') return <FullPageLoading />;
  if (status === 'unreachable') return <ServerUnreachable onRetry={checkAgain} />;
  if (status === 'out') {
    const next = location.pathname + location.search;
    const params = new URLSearchParams();
    if (next !== '/') params.set('next', next);
    const query = params.toString();
    return <Navigate to={`/login${query ? `?${query}` : ''}`} replace />;
  }
  return (
    <>
      <Outlet />
      {status === 'ended' && <LoginOverPage />}
    </>
  );
}
