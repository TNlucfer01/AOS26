// AOS26: the navy menu on the left of every owner page (Figma: Sidebar, 6:40).
import { Logo } from '../components/Logo.jsx';
import { Icon } from '../components/Icon.jsx';
import { NavItem } from './NavItem.jsx';
import { navItems } from './navItems.js';
import { useAuth } from '../lib/auth.jsx';

export function Sidebar() {
  const { logout } = useAuth();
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
      {/* Clears the login cookie; RequireOwner then shows the login page. */}
      <button
        type="button"
        onClick={logout}
        className="flex h-10 items-center gap-3 rounded-md pr-3 pl-3.5 text-sm font-medium text-on-sidebar hover:bg-sidebar-active/60"
      >
        <Icon name="log-out" className="text-icon-on-sidebar" />
        Log out
      </button>
    </aside>
  );
}
