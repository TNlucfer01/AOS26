// AOS26: one sidebar menu item (Figma: Components > Nav item, 4:80).
// Figma rule: Active = the current page: lighter navy, white text, gold icon
// and a gold bar on the left (this replaces the ▸ marker in the wireframes).
// NavLink knows which page is open and adds aria-current="page" for screen readers.
import { NavLink } from 'react-router';
import { Icon } from '../components/Icon.jsx';

export function NavItem({ to, icon, label, end }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `relative flex h-10 items-center gap-3 rounded-md pr-3 pl-3.5 text-sm no-underline ${
          isActive
            ? 'bg-sidebar-active font-semibold text-on-sidebar-active'
            : 'font-medium text-on-sidebar hover:bg-sidebar-active/60'
        }`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <span aria-hidden="true" className="absolute top-2.5 left-0 h-5 w-0.75 rounded-[2px] bg-accent" />
          )}
          <Icon name={icon} className={isActive ? 'text-icon-sidebar-active' : 'text-icon-on-sidebar'} />
          {label}
        </>
      )}
    </NavLink>
  );
}
