// AOS26: who is logged in, for the whole website (M01).
//
// On every load or refresh we ask the API "who am I?" (GET /api/owner/auth/me).
// The login itself lives in an httpOnly cookie that this code can't read, so
// asking the API is the only way to know. Until it answers, status is
// "checking" and pages show a short loading screen instead of flashing the
// login page.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, LOGGED_OUT_EVENT } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // status: 'checking' | 'in' | 'out'
  const [state, setState] = useState({ status: 'checking', owner: null });

  useEffect(() => {
    let cancelled = false;
    api('/api/owner/auth/me')
      .then(({ owner }) => !cancelled && setState({ status: 'in', owner }))
      .catch(() => !cancelled && setState({ status: 'out', owner: null }));

    // Any other API call that gets 401 means the session ended while working.
    const onLoggedOut = () => setState({ status: 'out', owner: null, expired: true });
    window.addEventListener(LOGGED_OUT_EVENT, onLoggedOut);
    return () => {
      cancelled = true;
      window.removeEventListener(LOGGED_OUT_EVENT, onLoggedOut);
    };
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

  const value = useMemo(() => ({ ...state, login, logout }), [state, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- the hook belongs with its provider
export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth must be used inside <AuthProvider>');
  return auth;
}
