// AOS26: column sorting for the lists with pages (Students, Payments,
// Assessments). Client ask, 14 Dec: every table sorts both ways.
//
// The website sends ?sort=<column key>&dir=asc|desc. Each list names the
// columns it can sort and the SQL for each, so a column name from the address
// never reaches SQL by itself. An unknown column falls back to the list's
// normal order.
//
// One difference from tables without pages is kept on purpose (D-80): text
// here sorts letter by letter ("Level 10" before "Level 2"), not the natural
// way the browser does. Changing that needs a database collation; these
// columns are names, emails and phone numbers, so it rarely shows.

/** Reads ?sort= and ?dir= from a request's query. */
export function sortParam(q = {}) {
  const key = typeof q.sort === 'string' && /^[a-zA-Z]{1,40}$/.test(q.sort) ? q.sort : undefined;
  return key ? { key, dir: q.dir === 'desc' ? 'desc' : 'asc' } : undefined;
}

/**
 * A text column for a sort list. Empty text counts as blank, so it goes to the
 * bottom with NULLs in both directions, the same as tables without pages
 * (D-80). Wrap text columns only: '' is not a number or a date.
 * @param {string} expr SQL expression that gives text
 */
export const textColumn = (expr) => `nullif(${expr}, '')`;

/**
 * The ORDER BY list (without the words ORDER BY).
 * @param {{ key: string, dir: 'asc' | 'desc' } | undefined} sort
 * @param {Record<string, string>} columns column key -> SQL expression
 * @param {string} normal the list's normal order
 * @param {string} tieBreak keeps rows with the same value in a fixed order
 */
export function orderBySql(sort, columns, normal, tieBreak) {
  const expr = sort && Object.hasOwn(columns, sort.key) ? columns[sort.key] : undefined;
  if (!expr) return normal;
  return `${expr} ${sort.dir === 'desc' ? 'DESC' : 'ASC'} NULLS LAST, ${tieBreak}`;
}

const ALLOWED_PAGE_SIZES = new Set([10, 25, 50, 100]);

/** Reads ?pageSize= from a request's query, falling back to 25 if missing or invalid. */
export function pageSizeParam(q = {}, fallback = 25) {
  const n = Number.parseInt(q.pageSize, 10);
  return ALLOWED_PAGE_SIZES.has(n) ? n : fallback;
}
