// AOS26: a box that filters a list while the owner types (Search, "Marks at
// least"). The filter itself is in the address bar; the box waits for typing to
// stop before it changes it, and follows Back or a link.
import { useEffect, useState } from 'react';
import { useDebounced } from './useDebounced.js';

/**
 * @param {string} value the filter as the address has it
 * @param {(typed: string) => void} onTyped called once typing stops, when it is another value
 * @returns {[string, (text: string) => void]} what the box shows, and how to change it
 */
export function useTypedFilter(value, onTyped) {
  const [text, setText] = useState(value);
  const [inStepWith, setInStepWith] = useState(value); // the address the box was last in step with
  const typed = useDebounced(text.trim(), 300);
  if (inStepWith !== value) {
    setInStepWith(value);
    // Not our own typing that arrived, but Back or a link: show that one.
    if (value !== typed) setText(value);
  }
  useEffect(() => {
    if (typed !== value) onTyped(typed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);
  return [text, setText];
}
