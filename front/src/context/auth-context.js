// AOS26: the login context object. Kept in its own file so AuthContext.jsx
// only exports a component (React's fast refresh needs that).
import { createContext } from 'react';

export const AuthContext = createContext(null);
