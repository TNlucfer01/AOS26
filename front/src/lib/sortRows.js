// AOS26: sorting for data tables (client asked, 14 Dec: every table sorts
// ascending and descending). This file owns the sort rules for the website
// (D-80); Table.jsx only wires them into DataTables.
//
// A header click goes: ascending -> descending -> the page's normal order.
// Tables without pages sort here, in the browser. Lists with pages (Students,
// Payments, Assessments) send the same { key, dir } to the server instead,
// because the browser only has the rows of one page. The server follows the
// same blank-last rule (back/src/utils/sort.js).

/** Empty cells (null, undefined, '', '—') always go to the bottom. */
function isEmpty(v) {
  return v === null || v === undefined || v === '' || v === '—';
}

/**
 * Compares two cell values. Numbers and dates compare as values; text
 * compares like a person reads it ("Level 2" before "Level 10", any case).
 */
export function compareValues(a, b) {
  if (a instanceof Date) a = a.getTime();
  if (b instanceof Date) b = b.getTime();
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
}

/**
 * Turns a cell value into the text the table keeps on each cell
 * (data-order). Numbers, dates, true/false and ISO date text become a number
 * ("n:"), other text stays text ("s:"), and empty cells become "e:".
 * @param {unknown} v
 * @returns {string}
 */
export function sortKey(v) {
  if (isEmpty(v)) return 'e:';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? 'e:' : `n:${v.getTime()}`;
  if (typeof v === 'number') return Number.isNaN(v) ? 'e:' : `n:${v}`;
  if (typeof v === 'boolean') return `n:${v ? 1 : 0}`;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const ts = Date.parse(v);
    if (Number.isFinite(ts)) return `n:${ts}`;
  }
  return `s:${String(v)}`;
}

/** Reads back a sortKey(); null means an empty cell. */
function fromSortKey(k) {
  if (typeof k !== 'string') return isEmpty(k) ? null : k;
  if (k === '' || k === 'e:') return null;
  if (k.startsWith('n:')) return Number(k.slice(2));
  if (k.startsWith('s:')) return k.slice(2);
  return k;
}

/**
 * Compares two sortKey() values for one direction. Empty cells go last in
 * both directions.
 * @param {string} a
 * @param {string} b
 * @param {'asc' | 'desc'} dir
 */
export function compareSortKeys(a, b, dir) {
  const va = fromSortKey(a);
  const vb = fromSortKey(b);
  const ea = va === null || va === '';
  const eb = vb === null || vb === '';
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  return (dir === 'desc' ? -1 : 1) * compareValues(va, vb);
}

/**
 * The sort after a click on a header.
 * @param {{ key: string, dir: 'asc' | 'desc' } | null} current
 * @param {string} key the clicked column
 * @returns {{ key: string, dir: 'asc' | 'desc' } | null} null = normal order
 */
export function nextSort(current, key) {
  if (!current || current.key !== key) return { key, dir: 'asc' };
  if (current.dir === 'asc') return { key, dir: 'desc' };
  return null;
}
