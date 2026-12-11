// AOS26: who is logged in, for any page: const { status, owner, login, logout } = useAuth();
import { useContext } from 'react';
import { AuthContext } from './auth-context.js';

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth must be used inside <AuthProvider>');
  return auth;
}
