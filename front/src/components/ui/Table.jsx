// AOS26: data table built on DataTables (datatables.net-dt + datatables.net-buttons-dt).
// DataTables manages the <table>, multi-column sorting, search, page-length dropdown,
// New button, info summary, and full_numbers pagination. React renders each cell via
// portals so links, badges, progress bars, and row actions keep full React state/context/router support.
//
// Two modes:
// - Client-side (default): DataTables handles search, multi-column sorting (Shift+click),
//   and paging (with rows-per-page dropdown).
// - Server-paged (pass `server={{ page, pageSize, total, onPageChange, onPageSizeChange, search, onSearchChange }}`
//   with `sort` & `onSortChange`): DataTables keeps the exact same toolbar, rows-per-page dropdown,
//   Search box, header sort arrows, info line, and « ‹ 1 2 3 › » pagination wired to the API.
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import DataTables from 'datatables.net-dt';
import 'datatables.net-buttons-dt';
import { EmptyState } from './EmptyState.jsx';
import { compareValues, nextSort } from '../../lib/sortRows.js';

const PAGE_LENGTH_OPTIONS = [10, 25, 50, 100];
const isSortable = (c) => c.sortable !== false && typeof c.header === 'string' && c.header !== '';
const align = (c) => (c.align === 'right' ? 'text-right' : 'text-left');

function encodeSortValue(v) {
  if (v === null || v === undefined || v === '' || v === '—') return 'e:';
  if (v instanceof Date) return `n:${v.getTime()}`;
  if (typeof v === 'number') return Number.isNaN(v) ? 'e:' : `n:${v}`;
  if (typeof v === 'boolean') return `n:${v ? 1 : 0}`;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const ts = Date.parse(v);
    if (Number.isFinite(ts)) return `n:${ts}`;
  }
  return `s:${String(v)}`;
}

function decodeSortValue(v) {
  if (typeof v !== 'string') return v;
  if (v === '' || v === 'e:') return null;
  if (v.startsWith('n:')) return Number(v.slice(2));
  if (v.startsWith('s:')) return v.slice(2);
  return v;
}

function compareEncoded(rawA, rawB, sign) {
  const a = decodeSortValue(rawA);
  const b = decodeSortValue(rawB);
  const emptyA = a === null || a === undefined || a === '';
  const emptyB = b === null || b === undefined || b === '';
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
  return sign * compareValues(a, b);
}

// Register the custom 'aos' sort type once so numbers, dates, natural text
// ("Level 2" < "Level 10"), and empty-last rules match AOS26 everywhere.
if (!DataTables.ext.type.order['aos-asc']) {
  DataTables.ext.type.order['aos-asc'] = (a, b) => compareEncoded(a, b, 1);
  DataTables.ext.type.order['aos-desc'] = (a, b) => compareEncoded(a, b, -1);
}

function extractCellText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node.trim();
  const raw = typeof node.innerText === 'string' ? node.innerText : (node.textContent ?? '');
  return raw.trim().replace(/\s*\n+\s*/g, ' · ');
}

function buildPageList(current, totalPages) {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(totalPages - 1, current + 1);
  if (start > 2) pages.push('ellipsis-left');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < totalPages - 1) pages.push('ellipsis-right');
  pages.push(totalPages);
  return pages;
}

export function Table(props) {
  const { rows, empty, server } = props;
  const hasServerSearch = Boolean(server?.search);

  // Keep the table mounted while a server search is active so the Search input stays usable.
  if (rows.length === 0 && !hasServerSearch) {
    return <EmptyState {...empty} />;
  }

  return <Grid key={props.columns.map((c) => c.key).join('|')} {...props} />;
}

/** The DOM nodes DataTables manages. React only fills the cells via portals. */
function createNodes(caption, columns, isServer) {
  const table = document.createElement('table');
  table.className = 'w-full border-collapse hover';
  if (caption) {
    const el = table.createCaption();
    el.className = 'sr-only';
    el.textContent = caption;
  }

  const headRow = table.createTHead().insertRow();
  const headers = columns.map(() => headRow.appendChild(document.createElement('th')));

  table.createTBody();

  const serverLengthHost = isServer ? document.createElement('div') : null;
  const serverSearchHost = isServer ? document.createElement('div') : null;
  const serverInfoHost = isServer ? document.createElement('div') : null;
  const serverPagingHost = isServer ? document.createElement('div') : null;

  return {
    table,
    headers,
    rows: new Map(),
    serverLengthHost,
    serverSearchHost,
    serverInfoHost,
    serverPagingHost,
  };
}

function Grid({
  caption,
  columns,
  rows,
  rowKey = 'id',
  onRowClick,
  sort,
  onSortChange,
  onNew,
  pageLength = 10,
  server,
}) {
  const hostRef = useRef(null);
  const apiRef = useRef(null);
  const mountedRef = useRef(false);
  const prevRowsRef = useRef(null);
  const latest = useRef({});

  const isServer = Boolean(server);
  const [titles, setTitles] = useState([]);
  const [nodes] = useState(() => createNodes(caption, columns, isServer));
  const clickable = typeof onRowClick === 'function';

  // One <tr> per row key, reused across sorts/updates so cell React state stays intact.
  const items = rows.map((row, index) => {
    const id = row[rowKey];
    let tr = nodes.rows.get(id);
    if (!tr) {
      tr = document.createElement('tr');
      columns.forEach(() => tr.appendChild(document.createElement('td')));
      nodes.rows.set(id, tr);
    }
    return { id, row, index, tr, cells: Array.from(tr.children) };
  });

  useLayoutEffect(() => {
    latest.current = {
      onRowClick,
      onNew,
      onSortChange,
      sort,
      byTr: new Map(items.map((i) => [i.tr, i.row])),
    };
  });

  useLayoutEffect(() => {
    const { table } = nodes;
    mountedRef.current = true;

    if (!apiRef.current) {
      hostRef.current.appendChild(table);

      const buttons = onNew
        ? [
            {
              name: 'new',
              text: 'New',
              action: () => latest.current.onNew?.(),
            },
          ]
        : null;

      const dtColumns = columns.map((c, idx) => ({
        title: typeof c.header === 'string' ? c.header : '',
        orderable: !isServer && isSortable(c),
        searchable: typeof c.header === 'string' && c.header !== '',
        type: 'aos',
        data: {
          _: `${idx}.display`,
          sort: `${idx}.@data-order`,
          type: `${idx}.@data-order`,
          filter: `${idx}.@data-search`,
        },
      }));

      const topStartFeatures = isServer
        ? [...(buttons ? [{ buttons }] : []), ...(server.onPageSizeChange ? [nodes.serverLengthHost] : [])]
        : [
            ...(buttons ? [{ buttons }] : []),
            { pageLength: { menu: PAGE_LENGTH_OPTIONS, text: 'Show _MENU_ rows' } },
          ];

      apiRef.current = new DataTables(table, {
        autoWidth: false,
        order: [],
        orderMulti: true,
        ordering: !isServer,
        paging: !isServer,
        pageLength,
        searching: !isServer,
        info: !isServer,
        columns: dtColumns,
        language: {
          search: 'Search:',
          emptyTable: 'No matching records found',
          zeroRecords: 'No matching records found',
          info: 'Showing _START_ to _END_ of _TOTAL_ entries',
          infoEmpty: 'Showing 0 to 0 of 0 entries',
          infoFiltered: '(filtered from _MAX_ total entries)',
        },
        layout: {
          topStart: topStartFeatures,
          topEnd: isServer ? nodes.serverSearchHost : 'search',
          bottomStart: isServer ? nodes.serverInfoHost : 'info',
          bottomEnd: isServer
            ? nodes.serverPagingHost
            : {
                paging: {
                  type: 'full_numbers',
                  buttons: 7,
                  firstLast: true,
                  previousNext: true,
                  numbers: true,
                },
              },
        },
        initComplete: () => {
          setTitles(
            nodes.headers.map((th) => {
              const titleEl = th.querySelector('.dt-column-title') || th;
              titleEl.textContent = '';
              return titleEl;
            }),
          );
        },
      });

      prevRowsRef.current = null;
    }

    const tbody = table.tBodies[0];
    const open = (tr) => {
      const { onRowClick: click, byTr } = latest.current;
      if (click && byTr.has(tr)) click(byTr.get(tr));
    };
    const handleClick = (e) => {
      if (e.target.closest('a, button, input, label, select, textarea')) return;
      open(e.target.closest('tr'));
    };
    const handleKeyDown = (e) => {
      if (e.target.tagName !== 'TR' || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      open(e.target);
    };
    tbody.addEventListener('click', handleClick);
    tbody.addEventListener('keydown', handleKeyDown);

    return () => {
      mountedRef.current = false;
      tbody.removeEventListener('click', handleClick);
      tbody.removeEventListener('keydown', handleKeyDown);
      // Defer DataTables destroy until after React finishes unmounting portals
      // in this commit; otherwise cleanHeader() removes portal targets mid-unmount.
      queueMicrotask(() => {
        if (mountedRef.current || !apiRef.current) return;
        apiRef.current.destroy(true);
        apiRef.current = null;
      });
    };
    // Grid re-mounts whenever columns change (via key on Grid).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes]);

  // Sync cell attributes, header sort classes, and DataTables rows.
  useLayoutEffect(() => {
    const api = apiRef.current;
    if (!api) return;

    columns.forEach((c, i) => {
      const th = nodes.headers[i];
      th.scope = 'col';
      th.classList.toggle('text-right', c.align === 'right');
      th.classList.toggle('text-left', c.align !== 'right');

      if (isServer) {
        const sortable = isSortable(c);
        const dir = sortable && sort?.key === c.key ? sort.dir : null;
        th.classList.toggle('dt-orderable-none', !sortable);
        th.classList.toggle('dt-orderable-asc', sortable);
        th.classList.toggle('dt-orderable-desc', sortable);
        th.classList.toggle('dt-ordering-asc', dir === 'asc');
        th.classList.toggle('dt-ordering-desc', dir === 'desc');
        if (dir) th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
        else th.removeAttribute('aria-sort');
      }
    });

    items.forEach(({ row, tr, cells }) => {
      tr.className = clickable ? 'cursor-pointer' : '';
      if (clickable) tr.tabIndex = 0;
      else tr.removeAttribute('tabindex');

      cells.forEach((td, i) => {
        const col = columns[i];
        td.className = align(col);
        const sortVal = col.sortValue ? col.sortValue(row) : row[col.key];
        td.setAttribute('data-order', encodeSortValue(sortVal));
        const searchText =
          extractCellText(td) || (typeof sortVal === 'string' && sortVal !== '—' ? sortVal : '');
        td.setAttribute('data-search', searchText);
      });
    });

    if (prevRowsRef.current === rows) return;
    prevRowsRef.current = rows;

    const focused = document.activeElement;
    api.clear();
    if (items.length > 0) {
      api.rows.add(items.map((i) => i.tr));
    }
    api.draw(false);
    if (focused && focused !== document.activeElement && nodes.table.contains(focused)) focused.focus();

    const live = new Set(items.map((i) => i.id));
    nodes.rows.forEach((_, id) => {
      if (!live.has(id)) nodes.rows.delete(id);
    });
  });

  return (
    <div className="aos-dt overflow-hidden rounded-lg border border-subtle bg-surface shadow-card">
      <div ref={hostRef} />
      {columns.map((c, i) => {
        if (!titles[i]) return null;
        if (isServer && isSortable(c)) {
          return createPortal(
            <button
              type="button"
              onClick={() => onSortChange(nextSort(sort, c.key))}
              className="dt-column-header w-full font-semibold text-inherit hover:text-primary"
            >
              <span className="dt-column-title">{c.header}</span>
              <span className="dt-column-order" aria-hidden="true" />
            </button>,
            titles[i],
            c.key,
          );
        }
        return createPortal(c.header, titles[i], c.key);
      })}

      {items.flatMap(({ id, row, index, cells }) =>
        columns.map((c, i) =>
          createPortal(c.render ? c.render(row, index) : row[c.key], cells[i], `${id}:${c.key}`),
        ),
      )}

      {isServer &&
        server.onPageSizeChange &&
        nodes.serverLengthHost &&
        createPortal(
          <div className="dt-length">
            <label htmlFor={`dt-length-${caption || 'table'}`}>
              Show
              <select
                id={`dt-length-${caption || 'table'}`}
                className="dt-input"
                value={server.pageSize}
                onChange={(e) => server.onPageSizeChange(Number(e.target.value))}
              >
                {PAGE_LENGTH_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              rows
            </label>
          </div>,
          nodes.serverLengthHost,
          'server-length',
        )}

      {isServer &&
        nodes.serverSearchHost &&
        createPortal(
          <div className="dt-search">
            <label htmlFor={`dt-search-${caption || 'table'}`}>Search:</label>
            <input
              id={`dt-search-${caption || 'table'}`}
              type="search"
              className="dt-input"
              value={server.search ?? ''}
              onChange={(e) => server.onSearchChange?.(e.target.value)}
            />
          </div>,
          nodes.serverSearchHost,
          'server-search',
        )}

      {isServer &&
        nodes.serverInfoHost &&
        createPortal(
          <ServerInfo
            page={server.page}
            pageSize={server.pageSize}
            total={server.total}
            count={rows.length}
          />,
          nodes.serverInfoHost,
          'server-info',
        )}

      {isServer &&
        nodes.serverPagingHost &&
        createPortal(
          <ServerPaging
            page={server.page}
            pageSize={server.pageSize}
            total={server.total}
            onPageChange={server.onPageChange}
          />,
          nodes.serverPagingHost,
          'server-paging',
        )}
    </div>
  );
}

function ServerInfo({ page, pageSize, total, count }) {
  if (total === 0 || count === 0) {
    return (
      <div className="dt-info" role="status" aria-live="polite">
        Showing 0 to 0 of 0 entries
      </div>
    );
  }
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(first + count - 1, total);
  return (
    <div className="dt-info" role="status" aria-live="polite">
      Showing {first} to {last} of {total} entries
    </div>
  );
}

function ServerPaging({ page, pageSize, total, onPageChange }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pages = buildPageList(page, totalPages);
  return (
    <div className="dt-paging">
      <nav aria-label="pagination">
        <button
          type="button"
          className={`dt-paging-button first ${page <= 1 ? 'disabled' : ''}`}
          disabled={page <= 1}
          aria-label="First"
          onClick={() => onPageChange(1)}
        >
          «
        </button>
        <button
          type="button"
          className={`dt-paging-button previous ${page <= 1 ? 'disabled' : ''}`}
          disabled={page <= 1}
          aria-label="Previous"
          onClick={() => onPageChange(page - 1)}
        >
          ‹
        </button>
        {pages.map((p) =>
          typeof p === 'string' ? (
            <span key={p} className="ellipsis px-1 text-secondary">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              className={`dt-paging-button ${p === page ? 'current' : ''}`}
              aria-current={p === page ? 'page' : undefined}
              onClick={() => onPageChange(p)}
            >
              {p}
            </button>
          ),
        )}
        <button
          type="button"
          className={`dt-paging-button next ${page >= totalPages ? 'disabled' : ''}`}
          disabled={page >= totalPages}
          aria-label="Next"
          onClick={() => onPageChange(page + 1)}
        >
          ›
        </button>
        <button
          type="button"
          className={`dt-paging-button last ${page >= totalPages ? 'disabled' : ''}`}
          disabled={page >= totalPages}
          aria-label="Last"
          onClick={() => onPageChange(totalPages)}
        >
          »
        </button>
      </nav>
    </div>
  );
}
