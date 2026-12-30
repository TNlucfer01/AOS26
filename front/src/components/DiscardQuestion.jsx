// AOS26: "Discard what you typed?", asked before a form with typed text is
// closed or left. Used by FormDialog and by useLeaveGuard (forms on a page).
import { Button } from './ui/Button.jsx';
import { Dialog } from './ui/Dialog.jsx';

export function DiscardQuestion({ open, onKeep, onDiscard }) {
  return (
    <Dialog
      open={open}
      title="Discard what you typed?"
      onClose={onKeep}
      actions={
        <>
          <Button variant="secondary" onClick={onKeep}>
            Keep editing
          </Button>
          <Button variant="danger-solid" onClick={onDiscard}>
            Discard
          </Button>
        </>
      }
    >
      <p>It isn’t saved yet.</p>
    </Dialog>
  );
}
