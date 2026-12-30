// AOS26: what a list page keeps in the address bar: search, filters, sort, page
// and rows per page. Pure, so its rules are tested without a browser; the hook
// around it is useListQuery.js (card 30).

const ROWS = 25;
const wholeFrom1 = (text) => (/^[1-9]\d*$/.test(text ?? '') ? Number(text) : null);

/**
 * Reads the address.
 * @param {URLSearchParams} params
 * @param {string[]} keys the page's own filters
 * @returns {{ search: string, values: Record<string, string>, page: number, pageSize: number,
 *   sort: { key: string, dir: 'asc' | 'desc' } | null }}
 */
export function readList(params, keys = []) {
  const sort = params.get('sort');
  return {
    search: params.get('search') ?? '',
    values: Object.fromEntries(keys.map((key) => [key, params.get(key) ?? ''])),
    page: wholeFrom1(params.get('page')) ?? 1,
    pageSize: wholeFrom1(params.get('pageSize')) ?? ROWS,
    sort: sort ? { key: sort, dir: params.get('dir') === 'desc' ? 'desc' : 'asc' } : null,
  };
}

/** The same list for the API, without the page: also what the CSV export takes. */
export function listFilters({ search, values, sort }) {
  const filters = new URLSearchParams();
  if (search) filters.set('search', search);
  for (const [key, value] of Object.entries(values)) if (value) filters.set(key, value);
  if (sort) {
    filters.set('sort', sort.key);
    filters.set('dir', sort.dir);
  }
  return filters;
}

/**
 * The next address after a change, e.g. { status: 'paid' } or { sort: null }.
 * An empty value goes out of the address. Anything but the page itself starts
 * again at page 1, because the rows are different ones.
 */
export function changeList(params, change) {
  const next = new URLSearchParams(params);
  next.delete('page');
  for (const [key, value] of Object.entries(change)) {
    if (key === 'sort') {
      next.delete('sort');
      next.delete('dir');
      if (value) {
        next.set('sort', value.key);
        next.set('dir', value.dir);
      }
    } else if (value) next.set(key, String(value));
    else next.delete(key);
  }
  return next;
}

/**
 * The page to go to when this one is empty: its last rows were deleted, or the
 * link is old. Null while the page is fine.
 */
export function pageInstead({ page, pageSize, total }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  return page > last ? last : null;
}
