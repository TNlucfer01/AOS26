// AOS26: dropdown (Figma: Components > Select, node 4:31).
// Figma rule: as a list filter it shows "Status  All ▾" inline (prefix on,
// no label). In forms, give it a label instead.
//   <Select prefix="Status" value={s} onChange={...} options={[...]} />   filter
//   <Select label="Package" options={[...]} />                            form
// It is the browser's own <select>, so keyboard and phone pickers just work.
import { useId } from 'react';
import { Icon } from './Icon.jsx';
import { FieldMessage } from './TextField.jsx';

export function Select({ label, prefix, options, hint, error, id, className = '', ...selectProps }) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const messageId = `${selectId}-message`;

  const control = (
    <span className="relative inline-flex items-center">
      <select
        id={selectId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? messageId : undefined}
        // appearance-none hides the browser arrow so we can draw the Figma chevron.
        className={`h-9 w-full appearance-none rounded-md border bg-surface py-2 pr-9 text-sm font-semibold text-primary focus:border-focus focus:shadow-[0_0_0_1px_var(--color-border-focus),var(--focus-ring)] focus:outline-none disabled:bg-subtle disabled:text-disabled pl-3 ${error ? 'border-danger' : 'border-input'}`}
        // Room for the prefix, whatever its length: 1ch is wider than most letters.
        style={prefix ? { paddingLeft: `calc(${prefix.length}ch + 1.25rem)` } : undefined}
        {...selectProps}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      {prefix && (
        <span className="pointer-events-none absolute left-3 text-sm text-secondary" aria-hidden="true">
          {prefix}
        </span>
      )}
      <Icon name="chevron-down" size={16} className="pointer-events-none absolute right-2.5 text-icon" />
    </span>
  );

  if (prefix && !label) {
    // The prefix doubles as the name screen readers hear.
    return (
      <label className={`inline-flex ${className}`}>
        <span className="sr-only">{prefix}</span>
        {control}
      </label>
    );
  }

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <label htmlFor={selectId} className="text-sm font-medium text-primary">
        {label}
      </label>
      {control}
      <FieldMessage id={messageId} error={error} hint={hint} />
    </div>
  );
}
