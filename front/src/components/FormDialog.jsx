// AOS26: the dialogs that send something to the server. Two sizes of the same
// thing, so every one of them behaves the same way:
//   FormDialog     boxes to fill in, then the main button
//   ConfirmDialog  one question ("Delete Asha?"), then the main button
//
// While it saves, nothing can be pressed twice and the dialog can't close (not
// with Cancel, the × or Esc), so nobody leaves without knowing if it worked.
// A refusal shows at the top, and the dialog stays open to try again. The first
// box with a mistake gets the cursor, so a refusal is never off the screen.
// Closing it asks first when something was typed.
import { useEffect, useId, useRef, useState } from 'react';
import { Alert } from './ui/Alert.jsx';
import { Button } from './ui/Button.jsx';
import { Dialog } from './ui/Dialog.jsx';
import { DiscardQuestion } from './DiscardQuestion.jsx';
import { isTypedBox } from '../lib/typedBox.js';
import { useFormSubmit } from '../lib/useFormSubmit.js';
import { useShowRefusal } from '../lib/useShowRefusal.js';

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
  const formRef = useRef(null);
  const typed = useRef(false);
  const [asking, setAsking] = useState(null); // null: never asked, so nothing extra is drawn
  const pressed = useShowRefusal(formRef, saving);

  // Some of these stay on the page while closed: the next time starts fresh.
  useEffect(() => {
    if (!open) typed.current = false;
  }, [open]);

  function submit(e) {
    e.preventDefault();
    if (saving || disabled) return;
    pressed();
    onSubmit();
  }
  function close() {
    if (open && typed.current) setAsking(true);
    else onClose();
  }
  function discard() {
    typed.current = false;
    setAsking(false);
    onClose();
  }

  return (
    <>
      <Dialog
        open={open}
        title={title}
        onClose={close}
        size={size}
        locked={saving}
        actions={
          <>
            <Button variant="secondary" onClick={close} disabled={saving}>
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
        <form
          id={formId}
          ref={formRef}
          onSubmit={submit}
          onInput={(e) => {
            if (isTypedBox(e.target)) typed.current = true;
          }}
          noValidate
          className="flex flex-col gap-4"
        >
          {problem && (
            <div data-refusal>
              <Alert tone="danger" title={problem} />
            </div>
          )}
          {children}
        </form>
      </Dialog>
      {asking !== null && (
        <DiscardQuestion open={asking} onKeep={() => setAsking(false)} onDiscard={discard} />
      )}
    </>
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
