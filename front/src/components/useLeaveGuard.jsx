// AOS26: a form on a page of its own asks before the owner leaves it with
// something changed and not saved: by the menu, a link, Back, or by closing the
// tab (there the browser asks in its own words). Dialogs do this in FormDialog.
//
//   const guard = useLeaveGuard();
//   <form onInput={guard.changed}>…</form> {guard.question}
//   guard.saved();   // right after a save, before moving on
import { useCallback, useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import { DiscardQuestion } from './DiscardQuestion.jsx';

export function useLeaveGuard() {
  const unsaved = useRef(false);
  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) =>
        unsaved.current && currentLocation.pathname !== nextLocation.pathname,
      [],
    ),
  );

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

  const blocked = blocker.state === 'blocked';
  return {
    changed,
    saved,
    question: (
      <DiscardQuestion
        open={blocked}
        onKeep={() => blocked && blocker.reset()}
        onDiscard={() => blocked && blocker.proceed()}
      />
    ),
  };
}
