// AOS26: who is logged in, for the whole website (M01).
//
// On every load or refresh we ask the API "who am I?" (GET /api/owner/auth/me).
// The login itself lives in an httpOnly cookie that this code can't read, so
// asking the API is the only way to know. Until it answers, status is
// "checking" and pages show a short loading screen instead of flashing the
// login page. If the server can't be reached, status is "unreachable": that is
// not the same as logged out, so RequireOwner says so and offers Try again.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, LOGGED_OUT_EVENT } from '../api/client.js';
import { AuthContext } from './auth-context.js';
import { statusAfter } from './sessionCheck.js';

export function AuthProvider({ children }) {
  // status: 'checking' | 'in' | 'out' | 'unreachable'
  const [state, setState] = useState({ status: 'checking', owner: null });
  const [attempt, setAttempt] = useState(0); // Try again asks once more

  useEffect(() => {
    let cancelled = false;
    // Only while still checking: the owner may have logged in on the login page meanwhile.
    const settle = (next) => !cancelled && setState((s) => (s.status === 'checking' ? next : s));
    api('/api/owner/auth/me').then(
      ({ owner }) => settle({ status: 'in', owner }),
      (err) => settle({ status: statusAfter(err), owner: null }),
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const checkAgain = useCallback(() => {
    setState({ status: 'checking', owner: null });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    // Any other API call that gets 401 means the session ended while working.
    const onLoggedOut = () => setState({ status: 'out', owner: null, expired: true });
    window.addEventListener(LOGGED_OUT_EVENT, onLoggedOut);
    return () => window.removeEventListener(LOGGED_OUT_EVENT, onLoggedOut);
  }, []);

  const login = useCallback(async (email, password) => {
    const { owner } = await api('/api/owner/auth/login', { method: 'POST', body: { email, password } });
    setState({ status: 'in', owner });
  }, []);

  const logout = useCallback(async () => {
    // Even if the server can't be reached, forget the login on this screen.
    await api('/api/owner/auth/logout', { method: 'POST' }).catch(() => {});
    setState({ status: 'out', owner: null });
  }, []);

  // My account page: show a changed name or email in the top bar at once.
  const setOwner = useCallback((owner) => setState((s) => ({ ...s, owner })), []);

  const value = useMemo(
    () => ({ ...state, login, logout, setOwner, checkAgain }),
    [state, login, logout, setOwner, checkAgain],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
