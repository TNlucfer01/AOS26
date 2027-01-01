// AOS26: puts the page's own name in the browser's tab (pageTitle.js). Every page
// with its own title calls it, and PageHeader does it for the others.
import { useEffect } from 'react';
import { pageTitle } from './pageTitle.js';

/**
 * @param {string | null | undefined} name empty while it is still loading: the tab
 *   then keeps the name AppShell gave it ("Student")
 */
export function usePageTitle(name) {
  useEffect(() => {
    if (name) document.title = pageTitle(name);
  }, [name]);
}
