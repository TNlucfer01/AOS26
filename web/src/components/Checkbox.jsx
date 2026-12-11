// AOS26: checkbox (Figma: Components > Checkbox, node 4:51), e.g. "WhatsApp
// same as phone", or the level picker on Create competition.
// It is a real <input type="checkbox">, restyled; the tick is drawn on top
// and shown with the `peer-checked` trick (style a sibling when ticked).
import { Icon } from './Icon.jsx';

export function Checkbox({ label, className = '', ...inputProps }) {
  return (
    <label className={`inline-flex items-center gap-2 text-sm text-primary ${className}`}>
      <span className="relative inline-flex size-4.5">
        <input
          type="checkbox"
          className="peer size-4.5 appearance-none rounded-sm border border-input bg-surface checked:border-brand checked:bg-brand disabled:opacity-45"
          {...inputProps}
        />
        <Icon
          name="check"
          size={14}
          className="pointer-events-none absolute inset-0 m-auto hidden text-on-brand peer-checked:block"
        />
      </span>
      {label}
    </label>
  );
}
