// AOS26: short confirmation at the bottom of the screen (Figma: Toast, 5:83),
// e.g. "Question #212 deleted · Undo" for 10 seconds (rule U-05).
//   {toast && <Toast message="Question #212 deleted" actionLabel="Undo"
//                    onAction={undo} onClose={() => setToast(null)} />}
import { useEffect, useRef } from 'react';

export function Toast({ message, actionLabel, onAction, onClose, duration = 10000 }) {
  // Close by itself after `duration` ms. The cleanup stops the timer if the
  // toast goes away early (for example after Undo). The ref keeps the latest
  // onClose without restarting the timer on every re-render.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    const timer = setTimeout(() => closeRef.current?.(), duration);
    return () => clearTimeout(timer);
  }, [duration]);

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
