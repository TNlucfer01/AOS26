// AOS26: dialog (Figma: Dialog/Header 5:86 and Dialog/Footer 5:91).
// Header: title + close (×). Footer: Cancel (secondary) then the main action
// (primary, or Danger solid for deletes), right-aligned.
// To send something to the server, use FormDialog or ConfirmDialog
// (components/FormDialog.jsx), which are made from this one.
// Why the browser's own <dialog>: it already traps keyboard focus and closes
// on Esc, which is hard to get right by hand.
//   <Dialog open={open} title="Delete question?" onClose={close}
//           actions={<><Button variant="secondary" onClick={close}>Cancel</Button>
//                     <Button variant="danger-solid">Delete</Button></>}>…</Dialog>
import { useEffect, useId, useRef } from 'react';
import { Icon } from './Icon.jsx';

const widths = {
  md: 'w-[min(480px,calc(100%-32px))] rounded-lg',
  lg: 'w-[min(520px,calc(100%-32px))] rounded-lg',
};

/** `locked`: it can't be closed now (not with × or Esc), because something is being saved. */
export function Dialog({ open, title, onClose, children, actions, size = 'md', locked = false }) {
  const ref = useRef(null);
  const opener = useRef(null); // what had the cursor when it opened, e.g. the Edit button
  // We closed it ourselves. The browser says so a moment later, when it may be
  // opening again: that late word must not close it.
  const closedHere = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current = document.activeElement;
      dialog.showModal();
    }
    if (!open && dialog.open) {
      opener.current = null; // close() puts the cursor back itself
      closedHere.current = true;
      dialog.close();
    }
  }, [open]);

  // Taken off the page while open: the browser forgets the cursor, so put it back.
  useEffect(
    () => () => {
      if (opener.current && document.activeElement === document.body) {
        opener.current.focus({ preventScroll: true });
      }
    },
    [],
  );

  // Esc: the page decides if it closes (onClose may ask first), not the browser.
  // A file box inside also sends "cancel", when no file was picked: not for us.
  function escPressed(e) {
    if (e.target !== e.currentTarget || !e.cancelable) return;
    e.preventDefault();
    if (!locked) onClose();
  }
  // The browser may close it anyway the second time. Still open for the page: show it again.
  function closed() {
    if (closedHere.current) {
      closedHere.current = false;
      return;
    }
    if (open) ref.current.showModal();
    if (!open || !locked) onClose();
  }

  return (
    <dialog
      ref={ref}
      onCancel={escPressed}
      onClose={closed}
      aria-labelledby={titleId}
      className={`m-auto max-h-[calc(100vh-48px)] bg-surface p-0 text-primary shadow-dialog backdrop:bg-overlay open:flex open:flex-col ${widths[size] ?? widths.md}`}
    >
      <div className="flex shrink-0 items-center gap-3 pt-5 pr-4 pb-4 pl-6">
        <h2 id={titleId} className="flex-1 text-xl leading-7 font-semibold">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          disabled={locked}
          aria-label="Close"
          className="rounded-sm p-1 text-icon hover:bg-subtle disabled:opacity-45"
        >
          <Icon name="x" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5 text-sm text-secondary">{children}</div>
      {actions && (
        <div className="flex shrink-0 justify-end gap-3 border-t border-subtle px-6 pt-4 pb-5">{actions}</div>
      )}
    </dialog>
  );
}
