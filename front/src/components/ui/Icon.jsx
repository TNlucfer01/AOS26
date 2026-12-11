// AOS26: the 34 icons from the Figma "Icons" frame (Components page).
// Figma draws them as 20px line icons whose colour follows the text colour.
// We use the matching icons from lucide-react, the open-source set the Figma
// icons follow, so they stay sharp at any size and take `text-*` colours.
//
//   <Icon name="search" />                    20px, current text colour
//   <Icon name="alert" className="text-icon-danger" size={16} />
import { icons, iconNames } from './icons.js';

export function Icon({ name, size = 20, className = '', label }) {
  const Drawing = icons[name];
  if (!Drawing) throw new Error(`Unknown icon "${name}". Use one of: ${iconNames.join(', ')}`);
  // Icons are decoration unless a label is given; screen readers then skip them.
  return (
    <Drawing
      size={size}
      strokeWidth={1.75}
      className={`shrink-0 ${className}`}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    />
  );
}
