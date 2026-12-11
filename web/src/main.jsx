// AOS26: the website's starting point.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { router } from './router.jsx';
import { AuthProvider } from './lib/auth.jsx';
// Order matters: the Figma tokens first, then Tailwind (which reads them).
import './styles/tokens.css';
import './styles/theme.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {/* AuthProvider asks the API who is logged in, once, for every page. */}
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
);
