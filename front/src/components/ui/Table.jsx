// AOS26: table (Figma: Components > Table cell, 5:31).
// Figma rules: header row 40px on bg/subtle, body rows 52px with a subtle line
// between rows. Numbers use tabular figures; money is right-aligned.
// Pass the columns and the rows; an empty list shows the EmptyState instead.
//   columns: [{ key: 'name', header: 'Academy', render?: (row, index) => ..., align?: 'right' }]
import { EmptyState } from './EmptyState.jsx';

export function Table({ caption, columns, rows, rowKey = 'id', onRowClick, empty }) {
  if (rows.length === 0) {
    return <EmptyState {...empty} />;
  }
  const align = (c) => (c.align === 'right' ? 'text-right' : 'text-left');
  const clickable = typeof onRowClick === 'function';

  return (
    <div className="overflow-x-auto rounded-lg border border-subtle bg-surface">
      <table className="w-full border-collapse">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="bg-subtle">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={`h-8 px-3 text-xs font-semibold text-secondary ${align(c)}`}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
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
