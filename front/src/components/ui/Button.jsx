// AOS26: Button (Figma: Components > Button, node 3:78).
// Figma rules: one primary button per screen (top-right on owner pages).
// Secondary for Cancel/CSV/Copy link, Tertiary for text links like
// "Forgot password?", Danger for delete, Danger quiet for Delete in a table
// row, Danger solid only inside a delete confirm. Height 40px, radius 8.
// Disabled and "Saving…" use the Disabled look.
import { Icon } from './Icon.jsx';

// One entry per Figma "Style". Hover classes copy the Figma "Hover" state.
const variants = {
  primary: 'bg-brand text-on-brand hover:bg-brand-hover',
  secondary: 'bg-surface text-primary border border-input hover:bg-subtle',
  tertiary: 'bg-transparent text-brand hover:bg-brand-subtle',
  'danger-quiet': 'bg-transparent text-danger hover:bg-danger-subtle',
  danger: 'bg-surface text-danger border border-danger hover:bg-danger-subtle',
  'danger-solid': 'bg-danger text-on-brand',
};

export function Button({
  variant = 'primary',
  icon,
  type = 'button',
  busy = false,
  busyLabel = 'Saving…',
  disabled = false,
  className = '',
  children,
  ...rest
}) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      // aria-busy tells screen readers the button is working.
      aria-busy={busy || undefined}
      className={`inline-flex h-9 items-center justify-center gap-2 rounded-md px-3 text-sm font-semibold whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-45 ${variants[variant]} ${className}`}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {busy ? busyLabel : children}
    </button>
  );
}
