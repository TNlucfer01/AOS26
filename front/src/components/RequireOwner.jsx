// AOS26: guards every owner page. Not logged in -> the login page, which
// sends you back to the page you wanted afterwards (FL-02).
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../context/index.js';

export function FullPageLoading() {
  return (
    <div className="flex min-h-full items-center justify-center" role="status">
      <span className="text-sm text-secondary">Loading…</span>
    </div>
  );
}

export function RequireOwner() {
  const { status, expired } = useAuth();
  const location = useLocation();

  if (status === 'checking') return <FullPageLoading />;
  if (status === 'out') {
    const next = location.pathname + location.search;
    const params = new URLSearchParams();
    if (next !== '/') params.set('next', next);
    if (expired) params.set('expired', '1');
    const query = params.toString();
    return <Navigate to={`/login${query ? `?${query}` : ''}`} replace />;
  }
  return <Outlet />;
}
