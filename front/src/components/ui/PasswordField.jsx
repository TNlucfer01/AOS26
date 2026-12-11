// AOS26: password box with a show/hide eye button (S-01 wireframe).
// Built on the same look as TextField so every box matches Figma.
import { useId, useState } from 'react';
import { fieldBox, FieldMessage } from './TextField.jsx';
import { Icon } from './Icon.jsx';

export function PasswordField({ label = 'Password', hint, error, id, className = '', ...inputProps }) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const messageId = `${inputId}-message`;
  const [shown, setShown] = useState(false);

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <label htmlFor={inputId} className="text-sm font-medium text-primary">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          type={shown ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? messageId : undefined}
          className={`${fieldBox} h-10 pr-11 ${error ? 'border-danger shadow-[0_0_0_1px_var(--color-border-danger)]' : 'border-input'}`}
          {...inputProps}
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-icon hover:text-primary"
        >
          <Icon name={shown ? 'eye-off' : 'eye'} size={18} />
        </button>
      </div>
      <FieldMessage id={messageId} error={error} hint={hint} />
    </div>
  );
}
