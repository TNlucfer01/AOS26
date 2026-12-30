// AOS26: Badge, a status tag (Figma: Components > Badge, node 3:103).
// Figma rule: always carries a word, never colour alone.
//   Competition: Draft=neutral, Registration open=brand, Exam live=warning,
//                Marked=neutral, Results out=success.
//   Payments:    Paid = success + "check" icon, Unpaid = warning + "circle" icon.
import { knownName, noOtherProps } from '../../lib/wrongInput.js';
import { Icon } from './Icon.jsx';

const tones = {
  neutral: 'bg-subtle text-secondary',
  brand: 'bg-brand-subtle text-brand',
  success: 'bg-success-subtle text-success-strong',
  warning: 'bg-warning-subtle text-warning-strong',
  danger: 'bg-danger-subtle text-danger-strong',
  accent: 'bg-accent-subtle text-accent',
};

export function Badge({ tone = 'neutral', icon, children, ...rest }) {
  noOtherProps('Badge', rest);
  const colours = knownName('Badge', 'tone', tones, tone, 'neutral');
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${colours}`}
    >
      {icon && <Icon name={icon} size={12} />}
      {children}
    </span>
  );
}
