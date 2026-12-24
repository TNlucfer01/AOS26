// AOS26: short confirmation at the bottom of the screen (Figma: Toast, 5:83),
// e.g. "Question #212 deleted · Undo" for 10 seconds (rule U-05).
//   {toast && <Toast message="Question #212 deleted" actionLabel="Undo"
//                    onAction={undo} onClose={() => setToast(null)} />}
import { useEffect, useRef } from 'react';
import { noOtherProps, wrongInput } from '../../lib/wrongInput.js';

export function Toast({ message, actionLabel, onAction, onClose, duration = 10000, ...rest }) {
  noOtherProps('Toast', rest);
  if (typeof onClose !== 'function') wrongInput('Toast needs onClose, or it never goes away.');
  // Close by itself after `duration` ms, counted again for a new message. The cleanup stops the timer if the
  // toast goes away early (for example after Undo). The ref keeps the latest
  // onClose without restarting the timer on every re-render.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => closeRef.current?.(), duration);
    return () => clearTimeout(timer);
  }, [message, duration]);

  if (!message) return null; // nothing to say

  return (
    <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
      <div
        role="status"
        className="flex items-center gap-4 rounded-md bg-sidebar px-4 py-3 text-sm shadow-raised"
      >
        <span className="text-on-brand">{message}</span>
        {actionLabel && (
          <button
            type="button"
            onClick={onAction}
            className="font-semibold text-sidebar-accent hover:underline"
          >
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  );
}
