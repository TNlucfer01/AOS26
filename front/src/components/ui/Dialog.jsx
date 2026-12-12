// AOS26: dialog (Figma: Dialog/Header 5:86 and Dialog/Footer 5:91).
// Header: title + close (×). Footer: Cancel (secondary) then the main action
// (primary, or Danger solid for deletes), right-aligned.
// Why the browser's own <dialog>: it already traps keyboard focus and closes
// on Esc, which is hard to get right by hand.
//   <Dialog open={open} title="Delete question?" onClose={close}
//           actions={<><Button variant="secondary" onClick={close}>Cancel</Button>
//                     <Button variant="danger-solid">Delete</Button></>}>…</Dialog>
import { useEffect, useId, useRef } from 'react';
import { Icon } from './Icon.jsx';

const widths = {
  md: 'w-[min(480px,calc(100%-32px))] rounded-lg',
  lg: 'w-[min(520px,calc(100%-32px))] rounded-xl',
};

export function Dialog({ open, title, onClose, children, actions, size = 'md' }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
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
          aria-label="Close"
          className="rounded-sm p-1 text-icon hover:bg-subtle"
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
