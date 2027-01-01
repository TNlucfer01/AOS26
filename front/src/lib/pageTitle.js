// AOS26: what the browser's tab says: the page first, so a few open tabs can be
// told apart, and a saved receipt gets a file name that says which one it is.

const SITE = 'Abacus Online';

/** @param {string | null} [name] the page's own name, e.g. "Students" or a student's name */
export function pageTitle(name) {
  return name ? `${name} · ${SITE}` : SITE;
}
