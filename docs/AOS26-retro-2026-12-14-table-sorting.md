AOS26

# Retro: sortable data tables (14 Dec 2026)

Client ask: a data table everywhere, sorting both ways on every table. Decision D-75 in [AOS26-00-overview.md](../design/AOS26-00-overview.md).

## What went well
- Every list already used the one shared `Table` (the 11 Dec rule "lists are data tables, never cards"), so sorting went in once and reached all 14 pages.
- `useListQuery` already kept filters in the address bar; the sort joined them with little new code.
- Sort columns on the server are a fixed list per model (`SORT_COLUMNS`), so nothing from the address reaches SQL.

## What to watch
- Each column now needs a `sortValue` when its key is not a field of the row. A new column without one sorts by `row[key]`; if that is empty the column sorts nothing. A check could flag string-header columns with no `sortValue`.
- The website tests (`front/src/lib/*.test.js`) still don't run in CI (also in the 13 Dec retro). `sortRows.test.js` was run by hand with `node --test`.
- This change was checked without installing packages (user's choice): API unit tests for sorting, website sort tests and a JSX syntax check ran; the full API suite, lint and `npm run build` did not. CI runs them on the PR.

## Suggested next
- Run `front/src/**/*.test.js` in CI (`node --test front/src`).
- Lint rule or test: every Table column with a text header has `sortValue` or `sortable: false`.
