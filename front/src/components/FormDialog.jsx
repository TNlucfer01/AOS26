// AOS26: the dialogs that send something to the server. Two sizes of the same
// thing, so every one of them behaves the same way:
//   FormDialog     boxes to fill in, then the main button
//   ConfirmDialog  one question ("Delete Asha?"), then the main button
//
// While it saves, nothing can be pressed twice and the dialog can't close (not
// with Cancel, the × or Esc), so nobody leaves without knowing if it worked.
// A refusal shows at the top, and the dialog stays open to try again.
import { useId } from 'react';
import { Alert } from './ui/Alert.jsx';
import { Button } from './ui/Button.jsx';
import { Dialog } from './ui/Dialog.jsx';
import { useFormSubmit } from '../lib/useFormSubmit.js';

/**
 * Goes with useFormSubmit: hand it `saving` and `problem` from there.
 * @param {object} props
 * @param {string} props.label the main button, e.g. "Save changes"
 * @param {() => void} props.onSubmit checks the boxes and sends; also on Enter
 * @param {string | null} [props.problem] what to show on top: the refusal, or
 *   why the form couldn't load
 * @param {boolean} [props.disabled] the main button is off, e.g. nothing picked
 * @param {boolean} [props.danger] a red main button, for what can't be undone
 */
export function FormDialog({
  open = true,
  title,
  label,
  busyLabel,
  cancelLabel = 'Cancel',
  onSubmit,
  onClose,
  saving = false,
  problem = null,
  disabled = false,
  danger = false,
  size,
  children,
}) {
  const formId = useId();
  function submit(e) {
    e.preventDefault();
    if (!saving && !disabled) onSubmit();
  }
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      size={size}
      locked={saving}
      actions={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {cancelLabel}
          </Button>
          <Button
            type="submit"
            form={formId}
            busy={saving}
            busyLabel={busyLabel}
            disabled={disabled}
            variant={danger ? 'danger-solid' : 'primary'}
          >
            {label}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        {children}
      </form>
    </Dialog>
  );
}

/**
 * Asks once, then does it. `send` is the call to the API; when it worked,
 * onDone gets its answer (and closes the dialog, as onClose does by default).
 * What it means for the owner goes inside, as text.
 */
export function ConfirmDialog({ send, onDone, onClose, children, ...dialog }) {
  // No boxes here, so every refusal goes on top.
  const { problem, saving, submit } = useFormSubmit({ mapField: () => null });
  async function confirm() {
    const { ok, value } = await submit(send);
    if (ok) (onDone ?? onClose)(value);
  }
  return (
    <FormDialog {...dialog} onSubmit={confirm} onClose={onClose} saving={saving} problem={problem}>
      {children}
    </FormDialog>
  );
}
