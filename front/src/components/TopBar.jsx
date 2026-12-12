// AOS26: top strip of every screen (Figma: Top bar, 6:140): where you are on
// the left, help and the owner menu on the right. The owner chip opens
// My account (S-20).
import { Link, useMatches } from 'react-router';
import { Icon } from './ui/Icon.jsx';
import { useAuth } from '../context/index.js';

export function TopBar() {
  // Each route can name itself with handle: { crumb: 'Academies' } (see App.jsx).
  const crumb = useMatches()
    .map((m) => m.handle?.crumb)
    .filter(Boolean)
    .at(-1);

  const { owner } = useAuth();
  const name = owner?.name || 'Owner';

  return (
    <header className="flex h-16 items-center gap-4 border-b border-subtle bg-surface px-4 md:px-8">
      <p className="flex-1 truncate text-sm font-medium text-secondary">{crumb}</p>
      {/* The support WhatsApp number is still to come from the supervisor. */}
      <span className="hidden items-center gap-1.5 text-sm text-secondary sm:flex">
        <Icon name="whatsapp" size={16} className="text-icon" />
        Support
      </span>
      <Link
        to="/account"
        aria-label={`${name}: my account`}
        className="flex items-center gap-2 rounded-md p-1 hover:bg-subtle"
      >
        <span className="flex size-8 items-center justify-center rounded-full bg-sidebar text-xs font-semibold text-on-sidebar">
          {name.charAt(0).toUpperCase()}
        </span>
        <span className="max-w-40 truncate text-sm font-medium text-primary">{name}</span>
        <Icon name="chevron-down" size={16} className="text-icon" />
      </Link>
    </header>
  );
}
