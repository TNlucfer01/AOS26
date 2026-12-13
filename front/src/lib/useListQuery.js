// AOS26: one way to run a list page (Students, Payments, Assessments,
// Competitions).
//
// Each list keeps its search box, filters and page number in the address bar,
// so a refresh or a shared link shows the same table. The search box waits for
// typing to stop before it changes the address. Changing a filter goes back to
// page 1. Before this hook each list page copied all of that.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useApi } from './useApi.js';
import { useDebounced } from './useDebounced.js';

/**
 * @param {string} path API address of the list, e.g. '/api/owner/students'
 * @param {object} options
 * @param {string[]} [options.filters] address-bar keys besides search and page
 * @param {boolean} [options.paged] true when the list has pages
 */
export function useListQuery(path, { filters: keys = [], paged = true } = {}) {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('search') ?? '');
  const query = useDebounced(search.trim(), 300);
  const page = Number(params.get('page')) || 1;

  const values = Object.fromEntries(keys.map((key) => [key, params.get(key) ?? '']));
  // The filters as the API takes them; also used for the CSV export.
  const filters = new URLSearchParams();
  if (query) filters.set('search', query);
  for (const key of keys) if (values[key]) filters.set(key, values[key]);
  const list = useApi(paged ? `${path}?${filters}&page=${page}` : `${path}?${filters}`);

  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    setParams(next, { replace: true });
  }

  function setPage(n) {
    const next = new URLSearchParams(params);
    next.set('page', String(n));
    setParams(next);
  }

  function clearFilters() {
    setSearch('');
    setParams({}, { replace: true });
  }

  // The search box updates the address after the typing pause.
  useEffect(() => {
    if ((params.get('search') ?? '') !== query) setFilter('search', query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  return { ...list, search, setSearch, query, values, filters, setFilter, page, setPage, clearFilters };
}
