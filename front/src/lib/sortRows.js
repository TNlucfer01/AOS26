// AOS26: sorting for data tables (client asked, 14 Dec: every table sorts
// ascending and descending).
//
// A header click goes: ascending -> descending -> the page's normal order.
// Tables without pages sort here, in the browser. Lists with pages (Students,
// Payments, Assessments) send the same { key, dir } to the server instead,
// because the browser only has the rows of one page.

/** Empty cells (null, undefined, '', '—') always go to the bottom. */
export function isEmpty(v) {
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
 * Returns a new, sorted array. Rows with the same value keep their order.
 * @param {object[]} rows
 * @param {(row: object) => unknown} valueOf the value to sort by
 * @param {'asc' | 'desc'} dir
 */
export function sortRows(rows, valueOf, dir) {
  const sign = dir === 'desc' ? -1 : 1;
  return rows
    .map((row, index) => ({ row, index, value: valueOf(row) }))
    .sort((x, y) => {
      const ex = isEmpty(x.value);
      const ey = isEmpty(y.value);
      if (ex || ey) return ex === ey ? x.index - y.index : ex ? 1 : -1;
      return sign * compareValues(x.value, y.value) || x.index - y.index;
    })
    .map((x) => x.row);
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
