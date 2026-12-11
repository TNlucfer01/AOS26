// AOS26: the navy menu on the left of every owner page (Figma: Sidebar, 6:40).
import { Logo } from '../components/Logo.jsx';
import { Icon } from '../components/Icon.jsx';
import { NavItem } from './NavItem.jsx';
import { navItems } from './navItems.js';

export function Sidebar() {
  return (
    <aside className="flex flex-col gap-6 bg-sidebar px-3 py-5 md:min-h-full">
      <div className="px-2">
        <Logo tone="light" />
      </div>
      <nav aria-label="Main menu" className="flex-1">
        <ul className="flex flex-col gap-1">
          {navItems.map((item) => (
            <li key={item.path}>
              <NavItem to={item.path} icon={item.icon} label={item.label} end={item.path === '/'} />
            </li>
          ))}
        </ul>
      </nav>
      {/* Log out is wired up in M01 (owner login). */}
      <button
        type="button"
        disabled
        title="Comes with M01"
        className="flex h-10 items-center gap-3 rounded-md pr-3 pl-3.5 text-sm font-medium text-on-sidebar disabled:opacity-45"
      >
        <Icon name="log-out" className="text-icon-on-sidebar" />
        Log out
      </button>
    </aside>
  );
}
