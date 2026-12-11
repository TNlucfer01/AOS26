// AOS26: what a list shows when it has nothing yet (Figma: Empty state, 5:64).
// Figma rule: every list has an empty state that says what to do next, not
// just "No data".
import { Icon } from './Icon.jsx';

export function EmptyState({ icon = 'academy', title, message, action }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-brand-subtle">
        <Icon name={icon} size={24} className="text-icon-brand" />
      </span>
      <p className="text-base font-semibold text-primary">{title}</p>
      {message && <p className="max-w-md text-sm text-secondary">{message}</p>}
      {action}
    </div>
  );
}
