// AOS26: S-00 Owner shell. The same frame on every owner page, so the owner
// never gets lost: navy menu on the left, top bar, page content on the right.
// On a phone the menu sits on top instead (md: = screens 768px and wider).
//
// The menu is sticky: it is always the height of the screen and stays put
// while the page scrolls, so Log out is always in view. The fold button
// shrinks it to icons only; the choice is remembered in this browser.
//
// For the keyboard and a screen reader: "Skip to the page" is the first thing
// Tab finds, and another page puts the cursor on its title, so nobody goes
// through the whole menu again.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useMatches } from 'react-router';
import { pageTitle } from '../lib/pageTitle.js';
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

/** The name the top bar shows for the page (App.jsx), until the page says its own. */
function useCrumb() {
  const crumbs = useMatches().map((m) => m.handle?.crumb);
  return crumbs.filter(Boolean).at(-1);
}

/** Puts the cursor on the new page's title; not on the first page, and not out of a dialog or a box. */
function useFocusNewPage() {
  const mainRef = useRef(null);
  const { pathname } = useLocation();
  const shown = useRef(pathname);
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    const main = mainRef.current;
    if (document.querySelector('dialog[open]') || main.contains(document.activeElement)) return;
    const title = main.querySelector('h1') ?? main; // still loading: the page itself
    title.setAttribute('tabindex', '-1');
    title.focus({ preventScroll: true });
  }, [pathname]);
  return mainRef;
}

export function AppShell() {
  const [folded, setFolded] = useState(readFolded);
  const mainRef = useFocusNewPage();
  const crumb = useCrumb();
  const { pathname } = useLocation();
  // A layout effect runs before the page's own usePageTitle, whose name wins.
  useLayoutEffect(() => {
    document.title = pageTitle(crumb);
  }, [crumb, pathname]);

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
    <div className={`min-h-full md:grid ${folded ? 'md:grid-cols-[72px_1fr]' : 'md:grid-cols-[248px_1fr]'}`}>
      <a
        href="#page"
        onClick={(e) => {
          e.preventDefault(); // the address stays as it is
          mainRef.current.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-brand focus:shadow-raised"
      >
        Skip to the page
      </a>
      <Sidebar folded={folded} onToggleFolded={toggleFolded} />
      <div className="flex min-w-0 flex-col">
        <TopBar />
        <main ref={mainRef} id="page" tabIndex={-1} className="flex-1 p-4 md:px-6 md:py-5">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
