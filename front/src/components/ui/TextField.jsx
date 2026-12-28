// AOS26: text field (Figma: Components > Input, node 4:30).
// Figma rules: every input has a visible label. The border uses border/input
// (3:1 contrast on white). An error shows red text with an icon under the
// field, and nothing the user typed is lost.
// States: Default, Focus (2px blue border + focus ring), Error, Disabled.
import { useId } from 'react';
import { Icon } from './Icon.jsx';

// Shared by TextField, Select and SearchField so all boxes look the same.
// The 1px inner shadow on focus/error makes the 1px border look 2px, as in
// Figma, without the box jumping in size.
export const fieldBox =
  'w-full rounded-md border bg-surface px-3 text-base text-primary placeholder:text-muted ' +
  'focus:outline-none focus:border-focus focus:shadow-[0_0_0_1px_var(--color-border-focus),var(--focus-ring)] ' +
  'disabled:bg-subtle disabled:text-disabled';

export function FieldMessage({ id, error, hint }) {
  if (error) {
    return (
      // data-refusal: what lib/showRefusal.js looks for.
      <p id={id} data-refusal className="flex items-center gap-1 text-xs text-danger">
        <Icon name="alert" size={14} />
        {error}
      </p>
    );
  }
  if (hint) {
    return (
      <p id={id} className="text-xs text-muted">
        {hint}
      </p>
    );
  }
  return null;
}

export function TextField({ label, hint, error, id, className = '', ...inputProps }) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const messageId = `${inputId}-message`;

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <label htmlFor={inputId} className="text-sm font-medium text-primary">
        {label}
      </label>
      <input
        id={inputId}
        // aria-invalid + aria-describedby make screen readers read the error.
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? messageId : undefined}
        className={`${fieldBox} h-9 ${error ? 'border-danger shadow-[0_0_0_1px_var(--color-border-danger)]' : 'border-input'}`}
        {...inputProps}
      />
      <FieldMessage id={messageId} error={error} hint={hint} />
    </div>
  );
}
