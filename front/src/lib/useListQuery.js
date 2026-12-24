// AOS26: one way to run a list page (Students, Payments, Assessments,
// Competitions).
//
// Each list keeps its search box, filters, sort and page number in the address bar,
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
  const pageSize = Number(params.get('pageSize')) || 25;

  const values = Object.fromEntries(keys.map((key) => [key, params.get(key) ?? '']));
  // The filters as the API takes them; also used for the CSV export.
  const filters = new URLSearchParams();
  if (query) filters.set('search', query);
  for (const key of keys) if (values[key]) filters.set(key, values[key]);
  // Column sort (client ask, 14 Dec). The server sorts across every page, so
  // it goes in the address too; the CSV export comes out in the same order.
  const sortKey = params.get('sort');
  const sort = sortKey ? { key: sortKey, dir: params.get('dir') === 'desc' ? 'desc' : 'asc' } : null;
  if (sort) {
    filters.set('sort', sort.key);
    filters.set('dir', sort.dir);
  }
  const list = useApi(paged ? `${path}?${filters}&page=${page}&pageSize=${pageSize}` : `${path}?${filters}`, {
    keepOld: true,
  });

  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    setParams(next, { replace: true });
  }

  /** next = { key, dir } or null for the normal order. Goes back to page 1. */
  function setSort(next) {
    const p = new URLSearchParams(params);
    if (next) {
      p.set('sort', next.key);
      p.set('dir', next.dir);
    } else {
      p.delete('sort');
      p.delete('dir');
    }
    p.delete('page');
    setParams(p, { replace: true });
  }

  function setPage(n) {
    const next = new URLSearchParams(params);
    next.set('page', String(n));
    setParams(next);
  }

  function setPageSize(n) {
    const next = new URLSearchParams(params);
    next.set('pageSize', String(n));
    next.delete('page');
    setParams(next, { replace: true });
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

  return {
    ...list,
    search,
    setSearch,
    query,
    values,
    filters,
    setFilter,
    page,
    setPage,
    pageSize,
    setPageSize,
    clearFilters,
    sort,
    setSort,
  };
}
