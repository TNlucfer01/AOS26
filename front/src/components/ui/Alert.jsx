// AOS26: page-level banner (Figma: Components > Alert, 5:63) for errors and
// warnings like "Expired · read-only" or "Set all 3 package prices before
// adding academies". Figma rule: icon + words, never colour alone.
import { knownName, noOtherProps, wrongInput } from '../../lib/wrongInput.js';
import { Icon } from './Icon.jsx';

const tones = {
  info: { box: 'bg-brand-subtle border-brand', icon: 'info', iconColour: 'text-icon-brand' },
  success: { box: 'bg-success-subtle border-success', icon: 'check-circle', iconColour: 'text-icon-success' },
  warning: { box: 'bg-warning-subtle border-warning', icon: 'alert', iconColour: 'text-icon-warning' },
  danger: { box: 'bg-danger-subtle border-danger', icon: 'alert', iconColour: 'text-icon-danger' },
};

export function Alert({ tone = 'info', title, children, ...rest }) {
  noOtherProps('Alert', rest);
  if (!title && !children) wrongInput('Alert needs a title or some words inside it.');
  const t = knownName('Alert', 'tone', tones, tone, 'info');
  // Danger and warning interrupt a screen reader (role="alert"); others wait.
  const role = tone === 'danger' || tone === 'warning' ? 'alert' : 'status';
  return (
    <div role={role} className={`flex items-start gap-3 rounded-md border-l-4 px-4 py-3 ${t.box}`}>
      <Icon name={t.icon} className={t.iconColour} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
        {title && <p className="font-semibold text-primary">{title}</p>}
        {children && <div className="text-secondary">{children}</div>}
      </div>
    </div>
  );
}
