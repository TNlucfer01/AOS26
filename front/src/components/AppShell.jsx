// AOS26: S-00 Owner shell. The same frame on every owner page, so the owner
// never gets lost: navy menu on the left, top bar, page content on the right.
// On a phone the menu sits on top instead (md: = screens 768px and wider).
//
// The menu is sticky: it is always the height of the screen and stays put
// while the page scrolls, so Log out is always in view. The fold button
// shrinks it to icons only; the choice is remembered in this browser.
import { useState } from 'react';
import { Outlet } from 'react-router';
import { Sidebar } from './Sidebar.jsx';
import { TopBar } from './TopBar.jsx';

const FOLDED_KEY = 'aos26.sidebarFolded';

function readFolded() {
  try {
    return localStorage.getItem(FOLDED_KEY) === '1';
  } catch {
    return false; // private window or blocked storage: start unfolded
  }
}

export function AppShell() {
  const [folded, setFolded] = useState(readFolded);

  function toggleFolded() {
    const next = !folded;
    setFolded(next);
    try {
      localStorage.setItem(FOLDED_KEY, next ? '1' : '0');
    } catch {
      // Not saved; it still works for this visit.
    }
  }

  return (
    <div
      className={`min-h-full md:grid ${folded ? 'md:grid-cols-[72px_1fr]' : 'md:grid-cols-[248px_1fr]'}`}
    >
      <Sidebar folded={folded} onToggleFolded={toggleFolded} />
      <div className="flex min-w-0 flex-col">
        <TopBar />
        <main className="flex-1 p-4 md:px-6 md:py-5">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
