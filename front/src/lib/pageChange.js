// AOS26: "something on this page was saved". Every load of the page listens
// (useApi), so a save says it once and doesn't have to know which lists, cards
// and tabs show what it changed. What is on screen stays until the new answers
// are in.
let changes = 0;
const listeners = new Set();

/** Call it after a save that more than one part of the page can show. */
export function pageChanged() {
  changes += 1;
  for (const listener of listeners) listener();
}

/** How often a save was told, so a load knows it has to ask again. */
export const pageChanges = () => changes;

/** @returns {() => void} stops listening */
export function onPageChanged(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
