// AOS26: one sidebar menu item (Figma: Components > Nav item, 4:80).
// Figma rule: Active = the current page: lighter navy, white text, gold icon
// and a gold bar on the left (this replaces the ▸ marker in the wireframes).
// NavLink knows which page is open and adds aria-current="page" for screen readers.
import { NavLink } from 'react-router';
import { Icon } from './ui/Icon.jsx';

// folded: icon only; the label stays for screen readers and shows as a tooltip.
export function NavItem({ to, icon, label, end, folded = false }) {
  return (
    <NavLink
      to={to}
      end={end}
      title={folded ? label : undefined}
      className={({ isActive }) =>
        `relative flex h-10 items-center gap-3 rounded-md text-sm no-underline ${
          folded ? 'justify-center' : 'pr-3 pl-3.5'
        } ${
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
          <span className={folded ? 'sr-only' : ''}>{label}</span>
        </>
      )}
    </NavLink>
  );
}
