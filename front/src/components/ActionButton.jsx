// AOS26: a button for something the server decides (D-70). The server sends
// { ok: true } or { ok: false, reason } for every action on an academy; this
// button is off when the answer is no, and shows the server's reason. So a
// page never works the rule out itself, and never offers what is refused.
import { useId } from 'react';
import { Button } from './ui/Button.jsx';

/**
 * @param {object} props what Button takes, and:
 * @param {{ ok: boolean, reason?: string } | undefined} props.action the server's
 *   answer; the button is off until it is there
 * @param {boolean} [props.showReason] false in a table row, where the reason
 *   shows on hover and to a screen reader instead of under the button
 */
export function ActionButton({ action, showReason = true, disabled = false, ...button }) {
  const reasonId = useId();
  const reason = action && !action.ok ? action.reason : null;
  return (
    <span className="inline-flex flex-col items-start gap-1" title={reason ?? undefined}>
      <Button
        {...button}
        disabled={disabled || !action?.ok}
        aria-describedby={reason ? reasonId : undefined}
      />
      {reason && (
        <span id={reasonId} className={showReason ? 'max-w-64 text-xs text-secondary' : 'sr-only'}>
          {reason}
        </span>
      )}
    </span>
  );
}
