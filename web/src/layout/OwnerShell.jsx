// AOS26: S-00 Owner shell. The same frame on every owner page, so the owner
// never gets lost: navy menu on the left, top bar, page content on the right.
// On a phone the menu sits on top instead (md: = screens 768px and wider).
import { Outlet } from 'react-router';
import { Sidebar } from './Sidebar.jsx';
import { TopBar } from './TopBar.jsx';

export function OwnerShell() {
  return (
    <div className="min-h-full md:grid md:grid-cols-[240px_1fr]">
      <Sidebar />
      <div className="flex min-w-0 flex-col">
        <TopBar />
        <main className="flex-1 p-4 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
