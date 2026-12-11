// AOS26: every page address of the owner website.
// `handle.crumb` is the name the top bar shows for the page.
// M01 will wrap the shell in a login check and add /login (S-01).
import { createBrowserRouter } from 'react-router';
import { OwnerShell } from './layout/OwnerShell.jsx';
import { navItems } from './layout/navItems.js';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { ComingSoonPage } from './pages/ComingSoonPage.jsx';
import { ComponentsPage } from './pages/ComponentsPage.jsx';
import { NotFoundPage } from './pages/NotFoundPage.jsx';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <OwnerShell />,
    children: [
      { index: true, element: <DashboardPage />, handle: { crumb: 'Dashboard' } },
      ...navItems
        .filter((item) => item.path !== '/')
        .map((item) => ({
          path: item.path.slice(1),
          element: <ComingSoonPage title={item.label} module={item.module} icon={item.icon} />,
          handle: { crumb: item.label },
        })),
      // Every Figma component on one page, to check them against the design.
      { path: 'components', element: <ComponentsPage />, handle: { crumb: 'Components' } },
      { path: '*', element: <NotFoundPage />, handle: { crumb: 'Not found' } },
    ],
  },
]);
