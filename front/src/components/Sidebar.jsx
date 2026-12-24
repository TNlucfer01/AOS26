// AOS26: the navy menu on the left of every owner page (Figma: Sidebar, 6:40).
// Sticky (md:sticky top-0 h-screen): it never scrolls with the page, so Log
// out at the bottom is always visible. `folded` shows icons only.
// On a phone it sits on top, closed until the menu button opens it, so the page
// itself is what the owner sees first.
import { useState } from 'react';
import { Logo, LogoEmblem } from './Logo.jsx';
import { Icon } from './ui/Icon.jsx';
import { NavItem } from './NavItem.jsx';
import { navItems } from './navItems.js';
import { useAuth } from '../context/index.js';

export function Sidebar({ folded = false, onToggleFolded }) {
  const { logout } = useAuth();
  const [open, setOpen] = useState(false); // on a phone only
  const onPhone = open ? '' : 'max-md:hidden';
  return (
    <aside
      className={`flex flex-col gap-1 bg-sidebar py-3 md:sticky md:py-5 md:top-0 md:h-screen md:overflow-y-auto ${
        folded ? 'px-3' : 'px-4'
      }`}
    >
      <div className={`flex items-center md:pb-6 ${folded ? 'gap-3 md:flex-col' : 'gap-2 pl-1'}`}>
        <span className="flex-1">{folded ? <LogoEmblem /> : <Logo tone="light" />}</span>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-label={open ? 'Close the menu' : 'Open the menu'}
          aria-expanded={open}
          className="flex size-10 items-center justify-center rounded-md hover:bg-sidebar-active md:hidden"
        >
          <Icon name={open ? 'x' : 'menu'} size={20} className="text-icon-on-sidebar" />
        </button>
        {/* Fold / unfold the menu. Hidden on phones, where the menu sits on top. */}
        <button
          type="button"
          onClick={onToggleFolded}
          aria-label={folded ? 'Open the menu' : 'Fold the menu'}
          title={folded ? 'Open the menu' : 'Fold the menu'}
          aria-expanded={!folded}
          className="hidden size-8 items-center justify-center rounded-md text-on-sidebar hover:bg-sidebar-active md:flex"
        >
          <Icon name={folded ? 'panel-open' : 'panel-close'} size={18} className="text-icon-on-sidebar" />
        </button>
      </div>
      <nav aria-label="Main menu" className={`flex-1 ${onPhone}`} onClick={() => setOpen(false)}>
        <ul className="flex flex-col gap-1">
          {navItems.map((item) => (
            <li key={item.path}>
              <NavItem
                to={item.path}
                icon={item.icon}
                label={item.label}
                end={item.path === '/'}
                folded={folded}
              />
            </li>
          ))}
        </ul>
      </nav>
      {/* Clears the login cookie; RequireOwner then shows the login page. */}
      <button
        type="button"
        onClick={logout}
        title={folded ? 'Log out' : undefined}
        className={`flex h-9 items-center gap-3 rounded-md text-sm font-medium text-on-sidebar hover:bg-sidebar-active/60 ${onPhone} ${
          folded ? 'justify-center' : 'pr-3 pl-3.5'
        }`}
      >
        <Icon name="log-out" className="text-icon-on-sidebar" />
        <span className={folded ? 'sr-only' : ''}>Log out</span>
      </button>
    </aside>
  );
}
