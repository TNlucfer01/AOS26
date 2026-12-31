// AOS26: a page's filters, kept in the address bar like the list pages' ones
// (useListQuery), for a table that has no pages: a link can open it filtered,
// and Back or a refresh shows the same rows.
import { useSearchParams } from 'react-router';
import { changeList, listFilters, readList } from './listAddress.js';

/**
 * @param {string[]} keys the page's own filters
 * @returns {{ values: Record<string, string>, query: string, filtered: boolean,
 *   setFilters: (change: Record<string, string>) => void }} query is for the API;
 *   an empty value takes a filter off
 */
export function useAddressFilters(keys) {
  const [params, setParams] = useSearchParams();
  const { values } = readList(params, keys);
  const query = String(listFilters({ values }));
  return {
    values,
    query,
    filtered: query !== '',
    setFilters: (change) => setParams(changeList(params, change), { replace: true }),
  };
}
