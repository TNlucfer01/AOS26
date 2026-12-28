// AOS26: after a refused press, bring what is wrong into view. A long form has
// its button at the bottom and the mistake further up, so without this the
// press seems to do nothing.
import { useCallback, useEffect, useRef } from 'react';
import { showRefusal } from './showRefusal.js';

/**
 * @param {{ current: HTMLFormElement | null }} formRef the form
 * @param {boolean} saving still waiting for the server: not known yet
 * @returns {() => void} call it when the form is sent
 */
export function useShowRefusal(formRef, saving) {
  const pressed = useRef(false);
  // No list of dependencies on purpose: the mistakes are drawn by the page, so
  // look after the first drawing that follows the press and isn't still saving.
  useEffect(() => {
    if (!pressed.current || saving) return;
    pressed.current = false;
    if (formRef.current) showRefusal(formRef.current);
  });
  return useCallback(() => {
    pressed.current = true;
  }, []);
}
