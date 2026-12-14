// AOS26: table (Figma: Components > Table cell, 5:31).
// Figma rules: header row 40px on bg/subtle, body rows 52px with a subtle line
// between rows. Numbers use tabular figures; money is right-aligned.
// Pass the columns and the rows; an empty list shows the EmptyState instead.
//   columns: [{ key: 'name', header: 'Academy', render?: (row, index) => ..., align?: 'right',
//               sortValue?: (row) => value, sortable?: false }]
//
// Sorting (client ask, 14 Dec): every column with a text header sorts.
// A click goes ascending -> descending -> the page's normal order.
// - sortValue(row) is what the column sorts by. Without it the column sorts by
//   row[key], so give sortValue whenever the key is not a field of the row.
// - Columns whose header is not text (the hidden "Actions" header) do not
//   sort, and neither do columns with sortable: false.
// - Lists with pages sort on the server: pass sort and onSortChange (from
//   useListQuery). The table then only shows the arrows and reports clicks;
//   the rows come back from the server already in order.
import { useState } from 'react';
import { EmptyState } from './EmptyState.jsx';
import { Icon } from './Icon.jsx';
import { nextSort, sortRows } from '../../lib/sortRows.js';

const isSortable = (c) => c.sortable !== false && typeof c.header === 'string' && c.header !== '';

export function Table({
  caption,
  columns,
  rows,
  rowKey = 'id',
  onRowClick,
  empty,
  sort: sortProp,
  onSortChange,
}) {
  const onServer = typeof onSortChange === 'function';
  const [localSort, setLocalSort] = useState(null);
  const sort = onServer ? (sortProp ?? null) : localSort;

  if (rows.length === 0) {
    return <EmptyState {...empty} />;
  }
  const align = (c) => (c.align === 'right' ? 'text-right' : 'text-left');
  const clickable = typeof onRowClick === 'function';

  const sortColumn = sort ? columns.find((c) => c.key === sort.key && isSortable(c)) : undefined;
  const shown =
    !onServer && sortColumn
      ? sortRows(
          rows,
          (row) => (sortColumn.sortValue ? sortColumn.sortValue(row) : row[sortColumn.key]),
          sort.dir,
        )
      : rows;

  function clickHeader(key) {
    const next = nextSort(sort, key);
    if (onServer) onSortChange(next);
    else setLocalSort(next);
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-subtle bg-surface">
      <table className="w-full border-collapse">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="bg-subtle">
            {columns.map((c) => {
              const active = sortColumn?.key === c.key;
              const dir = active ? sort.dir : null;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined}
                  className={`h-8 px-3 text-xs font-semibold text-secondary ${align(c)}`}
                >
                  {isSortable(c) ? (
                    <button
                      type="button"
                      onClick={() => clickHeader(c.key)}
                      title={
                        dir === 'asc'
                          ? `Sorted A to Z, low to high. Click for the other way.`
                          : dir === 'desc'
                            ? `Sorted Z to A, high to low. Click for the normal order.`
                            : `Sort by ${c.header}`
                      }
                      className={`inline-flex items-center gap-1 rounded hover:text-primary focus-visible:outline-2 ${
                        c.align === 'right' ? 'flex-row-reverse' : ''
                      } ${active ? 'text-primary' : ''}`}
                    >
                      {c.header}
                      <Icon
                        name={dir === 'asc' ? 'sort-asc' : dir === 'desc' ? 'sort-desc' : 'sort-none'}
                        size={14}
                        className={active ? '' : 'opacity-40'}
                      />
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, index) => (
            <tr
              key={row[rowKey]}
              onClick={
                clickable
                  ? (e) => {
                      if (e.target.closest('a, button, input, label, select, textarea')) return;
                      onRowClick(row);
                    }
                  : undefined
              }
              onKeyDown={
                clickable
                  ? (e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
              tabIndex={clickable ? 0 : undefined}
              className={`border-t border-subtle ${clickable ? 'cursor-pointer transition-colors hover:bg-subtle' : ''}`}
            >
              {columns.map((c) => (
                <td key={c.key} className={`h-10 px-3 text-sm text-primary ${align(c)}`}>
                  {c.render ? c.render(row, index) : row[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
