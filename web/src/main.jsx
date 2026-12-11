// AOS26: the website's starting point.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { router } from './router.jsx';
// Order matters: the Figma tokens first, then Tailwind (which reads them).
import './styles/tokens.css';
import './styles/theme.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
