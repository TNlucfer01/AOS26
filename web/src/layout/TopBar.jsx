// AOS26: top strip of every screen (Figma: Top bar, 6:140): where you are on
// the left, help and the owner menu on the right.
import { useMatches } from 'react-router';
import { Icon } from '../components/Icon.jsx';

export function TopBar() {
  // Each route can name itself with handle: { crumb: 'Academies' } (see router.jsx).
  const crumb = useMatches()
    .map((m) => m.handle?.crumb)
    .filter(Boolean)
    .at(-1);

  return (
    <header className="flex h-16 items-center gap-4 border-b border-subtle bg-surface px-4 md:px-8">
      <p className="flex-1 truncate text-sm font-medium text-secondary">{crumb}</p>
      {/* The support WhatsApp number is still to come from the supervisor. */}
      <span className="hidden items-center gap-1.5 text-sm text-secondary sm:flex">
        <Icon name="whatsapp" size={16} className="text-icon" />
        Support
      </span>
      <span className="flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-full bg-sidebar text-xs font-semibold text-on-sidebar">
          O
        </span>
        <span className="text-sm font-medium text-primary">Owner</span>
        <Icon name="chevron-down" size={16} className="text-icon" />
      </span>
    </header>
  );
}
