// AOS26: one way to run a list page (Students, Payments, Assessments,
// Competitions).
//
// Each list keeps its search box, filters, sort and page number in the address bar,
// so a refresh, a shared link or the browser's Back shows the same table. The
// search box waits for typing to stop before it changes the address. The rules of
// the address are in listAddress.js.
//
//   const { data, error, reload, values, setFilter, table } = useListQuery(path, { filters });
//   <StudentsTable students={data.students} {...table} />
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { changeList, listFilters, pageInstead, readList } from './listAddress.js';
import { useApi } from './useApi.js';
import { useDebounced } from './useDebounced.js';

/**
 * @param {string} path API address of the list, e.g. '/api/owner/students'
 * @param {object} options
 * @param {string[]} [options.filters] address-bar keys besides search and page
 * @param {boolean} [options.paged] true when the list has pages
 * @returns {object} the loaded list (see useApi), `values` and `setFilter` for the
 *   pick lists, `filters` for the CSV export, `clearFilters`, and `table`: the
 *   sorting, paging and search of a server-paged table, ready to spread
 */
export function useListQuery(path, { filters: keys = [], paged = true } = {}) {
  const [params, setParams] = useSearchParams();
  const now = readList(params, keys);
  const filters = listFilters(now);

  const address = paged ? `${filters}&page=${now.page}&pageSize=${now.pageSize}` : filters;
  const list = useApi(`${path}?${address}`, { keepOld: true });
  const change = (what, options) => setParams(changeList(params, what), options);

  // The search box, and the address it was last in step with.
  const [text, setText] = useState(now.search);
  const [inStepWith, setInStepWith] = useState(now.search);
  const typed = useDebounced(text.trim(), 300);
  if (inStepWith !== now.search) {
    setInStepWith(now.search);
    // Not our own typing that arrived, but Back or a link: show that search.
    if (now.search !== typed) setText(now.search);
  }
  useEffect(() => {
    if (typed !== now.search) change({ search: typed }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);

  // The last row of the last page was deleted: show the page before it.
  const { data } = list;
  const better = paged && data ? pageInstead(data) : null;
  useEffect(() => {
    if (better && now.page !== better) change({ page: better }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [better]);

  return {
    ...list,
    values: now.values,
    filters,
    setFilter: (key, value) => change({ [key]: value }, { replace: true }),
    clearFilters: () => setParams({}, { replace: true }),
    table: {
      sort: now.sort,
      /** { key, dir }, or null for the normal order. */
      onSortChange: (sort) => change({ sort }, { replace: true }),
      server: data && {
        page: data.page,
        pageSize: data.pageSize,
        total: data.total,
        onPageChange: (page) => change({ page }),
        onPageSizeChange: (pageSize) => change({ pageSize }, { replace: true }),
        search: text,
        onSearchChange: setText,
      },
    },
  };
}
