// AOS26: shared record table. Complete local datasets use DataTables; lists
// controlled by an API keep the existing renderer and server-side ordering.
// Columns accept key, header, render, align, sortValue, sortable and searchable.
// Set globalSearch=false when the page already owns the authoritative search.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, isValidElement } from 'react';
import DataTable, { Column } from 'datatables.net-react';
import DataTablesCore from 'datatables.net-dt';
import { Button } from './Button.jsx';
import { EmptyState } from './EmptyState.jsx';
import { Icon } from './Icon.jsx';
import { SearchField } from './SearchField.jsx';
import { Select } from './Select.jsx';
import { compareValues, isEmpty, nextSort } from '../../lib/sortRows.js';

const registerDataTables = DataTable.use;
registerDataTables(DataTablesCore);
DataTablesCore.ext.type.order['aos-natural-asc'] = (a, b) => compareSortValues(a, b, 'asc');
DataTablesCore.ext.type.order['aos-natural-desc'] = (a, b) => compareSortValues(a, b, 'desc');

const isSortable = (column) =>
  column.sortable !== false && typeof column.header === 'string' && column.header !== '';
const cellKey = (index) => `__aos_cell_${index}`;

function compareSortValues(a, b, direction) {
  const emptyA = isEmpty(a);
  const emptyB = isEmpty(b);
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
  const result = compareValues(a, b);
  if (Number.isNaN(result)) return 0;
  return direction === 'desc' ? -result : result;
}

function getCellValue(row, column) {
  return column.sortValue ? column.sortValue(row) : row[column.key];
}

function headerTitle(header) {
  if (typeof header === 'string') return escapeHtml(header);
  if (!isValidElement(header)) return '';
  const text = escapeHtml(headerText(header.props.children));
  const className = header.props.className;
  return className ? `<span class="${escapeHtml(className)}">${text}</span>` : text;
}

function headerText(value) {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(headerText).join('');
  return isValidElement(value) ? headerText(value.props.children) : '';
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return entities[character];
  });
}

function makeInitialPageInfo(total, pageLength) {
  return {
    page: 0,
    pages: Math.ceil(total / pageLength),
    recordsDisplay: total,
    start: 0,
    end: Math.min(total, pageLength),
  };
}

export function Table({
  caption,
  columns,
  rows,
  rowKey = 'id',
  onRowClick,
  empty,
  sort,
  onSortChange,
  globalSearch = true,
}) {
  if (rows.length === 0) {
    return <EmptyState {...empty} />;
  }

  if (typeof onSortChange === 'function') {
    return (
      <ControlledTable
        caption={caption}
        columns={columns}
        rows={rows}
        rowKey={rowKey}
        onRowClick={onRowClick}
        sort={sort}
        onSortChange={onSortChange}
      />
    );
  }

  return (
    <LocalTable
      caption={caption}
      columns={columns}
      rows={rows}
      rowKey={rowKey}
      onRowClick={onRowClick}
      globalSearch={globalSearch}
    />
  );
}

function LocalTable({ caption, columns, rows, rowKey, onRowClick, globalSearch }) {
  const tableRef = useRef(null);
  const rootRef = useRef(null);
  const columnsRef = useRef(columns);
  const onRowClickRef = useRef(onRowClick);
  const [query, setQuery] = useState('');
  const [pageLength, setPageLength] = useState(25);
  const [pageInfo, setPageInfo] = useState(() => makeInitialPageInfo(rows.length, 25));
  useLayoutEffect(() => {
    columnsRef.current = columns;
    onRowClickRef.current = onRowClick;
  }, [columns, onRowClick]);

  const updateRow = useCallback((row) => {
    if (onRowClickRef.current) {
      row.tabIndex = 0;
      row.classList.add('cursor-pointer', 'transition-colors', 'aos-row-clickable');
    } else {
      row.removeAttribute('tabindex');
      row.classList.remove('cursor-pointer', 'transition-colors', 'aos-row-clickable');
    }
  }, []);

  const tableRows = useMemo(
    () =>
      rows.map((row, index) => ({
        __aos_row_id: row[rowKey],
        __aos_source: row,
        __aos_index: index,
        __aos_original_order: index,
        ...Object.fromEntries(
          columns.map((column, columnIndex) => [cellKey(columnIndex), getCellValue(row, column)]),
        ),
      })),
    [columns, rowKey, rows],
  );

  const tableKey = JSON.stringify(
    columns.map((column) => [
      column.key,
      headerTitle(column.header),
      isSortable(column),
      column.searchable ?? isSortable(column),
      column.align ?? 'left',
    ]),
  );

  const options = useMemo(
    () => ({
      autoWidth: false,
      columns: [
        ...columns.map(() => ({})),
        {
          data: '__aos_original_order',
          orderable: false,
          searchable: false,
          type: 'num',
          visible: false,
        },
      ],
      info: false,
      language: { emptyTable: 'No records available', zeroRecords: 'No matching records found' },
      layout: { topStart: null, topEnd: null, bottomStart: null, bottomEnd: null },
      lengthMenu: [10, 25, 50, 100],
      order: [],
      orderClasses: false,
      orderFixed: { post: [[columns.length, 'asc']] },
      ordering: true,
      pageLength,
      paging: true,
      rowCallback: updateRow,
      rowId: '__aos_row_id',
      search: { search: query },
      searching: globalSearch,
    }),
    [columns, globalSearch, pageLength, query, updateRow],
  );

  const updatePageInfo = useCallback((event, settings) => {
    const api = tableRef.current?.dt() ?? new DataTablesCore.Api(settings);
    const info = api.page.info();
    setPageInfo({
      page: info.page,
      pages: info.pages,
      recordsDisplay: info.recordsDisplay,
      start: info.start,
      end: info.end,
    });
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;

    const activateRow = (event) => {
      const row = event.target.closest('tbody tr');
      if (!row || !root.contains(row) || event.target.closest('a, button, input, label, select, textarea'))
        return;
      const data = tableRef.current?.dt().row(row).data();
      if (data) onRowClickRef.current?.(data.__aos_source);
    };
    const activateRowFromKeyboard = (event) => {
      const row = event.target.closest('tbody tr');
      if (!row || event.target !== row || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      const data = tableRef.current?.dt().row(row).data();
      if (data) onRowClickRef.current?.(data.__aos_source);
    };

    root.addEventListener('click', activateRow);
    root.addEventListener('keydown', activateRowFromKeyboard);
    return () => {
      root.removeEventListener('click', activateRow);
      root.removeEventListener('keydown', activateRowFromKeyboard);
    };
  }, []);

  const changeSearch = (event) => {
    const value = event.target.value;
    setQuery(value);
    tableRef.current?.dt().search(value).draw();
  };

  const changePageLength = (event) => {
    const value = Number(event.target.value);
    setPageLength(value);
    tableRef.current?.dt().page.len(value).draw();
  };

  const changePage = (page) => {
    tableRef.current?.dt().page(page).draw('page');
  };

  const first = pageInfo.recordsDisplay === 0 ? 0 : pageInfo.start + 1;

  return (
    <div ref={rootRef} className="rounded-lg border border-subtle bg-surface">
      <div className="flex flex-wrap items-end justify-between gap-3 p-3">
        {globalSearch && (
          <SearchField
            label={`Search ${caption ? caption.toLowerCase() : 'records'}`}
            placeholder="Search…"
            className="w-72 max-w-full"
            value={query}
            onChange={changeSearch}
          />
        )}
        <Select
          prefix="Rows"
          aria-label="Rows per page"
          className="w-32"
          value={String(pageLength)}
          onChange={changePageLength}
          options={[
            { value: '10', label: '10' },
            { value: '25', label: '25' },
            { value: '50', label: '50' },
            { value: '100', label: '100' },
          ]}
        />
      </div>
      <div className="overflow-x-auto">
        <DataTable
          key={tableKey}
          ref={tableRef}
          className="aos-data-table w-full border-collapse"
          data={tableRows}
          options={options}
          onDraw={updatePageInfo}
        >
          {caption && <caption className="sr-only">{caption}</caption>}
          {columns.map((column, index) => (
            <Column
              key={column.key}
              data={cellKey(index)}
              title={headerTitle(column.header)}
              options={{
                className: column.align === 'right' ? 'dt-right' : 'dt-left',
                orderSequence: ['asc', 'desc', ''],
                orderable: isSortable(column),
                searchable: column.searchable ?? isSortable(column),
                type: 'aos-natural',
              }}
            >
              {(value, type, row, meta) => {
                const current = columnsRef.current[index];
                const api = tableRef.current?.dt();
                const displayedIndex =
                  api && meta
                    ? api.rows({ order: 'applied', search: 'applied' }).indexes().toArray().indexOf(meta.row)
                    : row.__aos_index;
                return current.render ? current.render(row.__aos_source, displayedIndex) : value;
              }}
            </Column>
          ))}
        </DataTable>
      </div>
      <nav
        aria-label="Table pages"
        className="flex flex-wrap items-center justify-end gap-3 p-3 text-sm text-secondary"
      >
        <span className="tabular-nums" role="status" aria-live="polite">
          Showing {first}–{pageInfo.end} of {pageInfo.recordsDisplay}
        </span>
        <Button
          variant="secondary"
          icon="chevron-left"
          disabled={pageInfo.page <= 0 || pageInfo.pages === 0}
          onClick={() => changePage('previous')}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          icon="chevron-right"
          disabled={pageInfo.pages === 0 || pageInfo.page >= pageInfo.pages - 1}
          onClick={() => changePage('next')}
        >
          Next
        </Button>
      </nav>
    </div>
  );
}

function ControlledTable({ caption, columns, rows, rowKey, onRowClick, sort, onSortChange }) {
  const currentSort = sort ?? null;
  const align = (column) => (column.align === 'right' ? 'text-right' : 'text-left');
  const clickable = typeof onRowClick === 'function';
  const sortColumn = currentSort
    ? columns.find((column) => column.key === currentSort.key && isSortable(column))
    : undefined;

  function clickHeader(key) {
    onSortChange(nextSort(currentSort, key));
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-subtle bg-surface">
      <table className="w-full border-collapse">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="bg-subtle">
            {columns.map((column) => {
              const active = sortColumn?.key === column.key;
              const direction = active ? currentSort.dir : null;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={
                    direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : undefined
                  }
                  className={`h-8 px-3 text-xs font-semibold text-secondary ${align(column)}`}
                >
                  {isSortable(column) ? (
                    <button
                      type="button"
                      onClick={() => clickHeader(column.key)}
                      title={
                        direction === 'asc'
                          ? 'Sorted A to Z, low to high. Click for the other way.'
                          : direction === 'desc'
                            ? 'Sorted Z to A, high to low. Click for the normal order.'
                            : `Sort by ${column.header}`
                      }
                      className={`inline-flex items-center gap-1 rounded hover:text-primary focus-visible:outline-2 ${
                        column.align === 'right' ? 'flex-row-reverse' : ''
                      } ${active ? 'text-primary' : ''}`}
                    >
                      {column.header}
                      <Icon
                        name={
                          direction === 'asc' ? 'sort-asc' : direction === 'desc' ? 'sort-desc' : 'sort-none'
                        }
                        size={14}
                        className={active ? '' : 'opacity-40'}
                      />
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row[rowKey]}
              onClick={
                clickable
                  ? (event) => {
                      if (event.target.closest('a, button, input, label, select, textarea')) return;
                      onRowClick(row);
                    }
                  : undefined
              }
              onKeyDown={
                clickable
                  ? (event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
              tabIndex={clickable ? 0 : undefined}
              className={`border-t border-subtle ${clickable ? 'cursor-pointer transition-colors hover:bg-subtle' : ''}`}
            >
              {columns.map((column) => (
                <td key={column.key} className={`h-10 px-3 text-sm text-primary ${align(column)}`}>
                  {column.render ? column.render(row, index) : row[column.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
