// AOS26: a form on a page of its own asks before the owner leaves it with
// something changed and not saved: by the menu, a link, Back, or by closing the
// tab (there the browser asks in its own words). Dialogs do this in FormDialog.
//
//   const guard = useLeaveGuard();
//   <form onInput={guard.changed}>…</form> {guard.question}
//   guard.saved();   // right after a save, before moving on
//   guard.ask(() => …)   // before the page itself puts something else in the form
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker } from 'react-router';
import { DiscardQuestion } from './DiscardQuestion.jsx';
import { Button } from './ui/Button.jsx';
import { Dialog } from './ui/Dialog.jsx';

/** Asks nothing when the address only changes its filters or its tab. */
const leaves = ({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname;

export function useLeaveGuard() {
  const unsaved = useRef(false);
  const blocker = useBlocker(useCallback((move) => unsaved.current && leaves(move), []));

  useEffect(() => {
    const onUnload = (e) => {
      if (unsaved.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  const changed = useCallback(() => {
    unsaved.current = true;
  }, []);
  const saved = useCallback(() => {
    unsaved.current = false;
  }, []);

  const [next, setNext] = useState(null); // { go }: what the page does once the owner says Discard
  const ask = useCallback((go) => {
    if (unsaved.current) setNext({ go });
    else go();
  }, []);

  const blocked = blocker.state === 'blocked';
  return {
    changed,
    saved,
    ask,
    question: (
      <DiscardQuestion
        open={blocked || Boolean(next)}
        onKeep={() => {
          setNext(null);
          if (blocked) blocker.reset();
        }}
        onDiscard={() => {
          if (blocked) return blocker.proceed();
          saved();
          setNext(null);
          next?.go();
        }}
      />
    ),
  };
}

/**
 * The same for work the page is still doing, which stops when it is left.
 *   {useRunningGuard(logins.running, { title: 'Stop sending logins?', … })}
 * @param {boolean} running
 * @param {{ title: string, text: string, stay: string, leave: string }} words
 * @returns the question, to draw on the page
 */
export function useRunningGuard(running, { title, text, stay, leave }) {
  const blocker = useBlocker(useCallback((move) => running && leaves(move), [running]));
  useEffect(() => {
    if (!running) return undefined;
    const ask = (e) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [running]);

  const blocked = blocker.state === 'blocked';
  // It finished while the question was open: nothing is lost, so go on.
  useEffect(() => {
    if (blocked && !running) blocker.proceed();
  }, [blocked, running, blocker]);
  const keep = () => blocked && blocker.reset();
  return (
    <Dialog
      open={blocked && running}
      title={title}
      onClose={keep}
      actions={
        <>
          <Button variant="secondary" onClick={keep}>
            {stay}
          </Button>
          <Button variant="danger-solid" onClick={() => blocked && blocker.proceed()}>
            {leave}
          </Button>
        </>
      }
    >
      <p>{text}</p>
    </Dialog>
  );
}
