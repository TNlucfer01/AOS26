// AOS26: search box used above every list (Figma: Components > Search field, 4:38).
import { Icon } from './Icon.jsx';
import { fieldBox } from './TextField.jsx';

export function SearchField({
  label = 'Search',
  placeholder = 'Search…',
  className = 'w-70',
  ...inputProps
}) {
  return (
    <label className={`relative flex items-center ${className}`}>
      <span className="sr-only">{label}</span>
      <Icon name="search" size={18} className="pointer-events-none absolute left-3 text-icon" />
      <input
        type="search"
        placeholder={placeholder}
        className={`${fieldBox} h-10 border-input pl-9 text-sm`}
        {...inputProps}
      />
    </label>
  );
}
