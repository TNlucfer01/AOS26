import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React from 'react';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
globalThis.React = React;
globalThis.window = dom.window;
globalThis.document = dom.window.document;
for (const name of [
  'DocumentFragment',
  'Element',
  'Event',
  'EventTarget',
  'HTMLElement',
  'HTMLTableElement',
  'KeyboardEvent',
  'MouseEvent',
  'MutationObserver',
  'Node',
  'NodeList',
  'Option',
]) {
  globalThis[name] = dom.window[name];
}
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

const { cleanup, fireEvent, render, screen, waitFor } = await import('@testing-library/react');
const { Table } = await import('./Table.jsx');
afterEach(cleanup);

test('local record search matches row values but not action labels', () => {
  const rows = [
    { id: 'alice', name: 'Alice Adams' },
    { id: 'bob', name: 'Bob Brown' },
  ];
  const columns = [
    { key: 'name', header: 'Name' },
    {
      key: 'actions',
      header: React.createElement('span', { className: 'sr-only' }, 'Actions'),
      render: (row) => React.createElement('button', { type: 'button' }, `Edit ${row.name}`),
    },
  ];
  render(React.createElement(Table, { caption: 'People', columns, rows }));
  assert.ok(screen.getByRole('table', { name: 'People' }));

  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'Bob' } });
  assert.ok(screen.getByText('Bob Brown'));
  assert.equal(screen.queryByText('Alice Adams'), null);
  assert.ok(screen.getByRole('button', { name: 'Edit Bob Brown' }));

  fireEvent.change(search, { target: { value: 'Edit' } });
  assert.ok(screen.getByText(/no matching/i));
  assert.equal(screen.queryByText('Bob Brown'), null);
});

test('local ordering is natural, keeps blanks last, and restores original order on the third click', async () => {
  const rows = [
    { id: 'ten', name: 'Ten', level: 'Level 10' },
    { id: 'blank', name: 'Blank', level: null },
    { id: 'two-first', name: 'Two first', level: 'Level 2' },
    { id: 'two-second', name: 'Two second', level: 'Level 2' },
    { id: 'one', name: 'One', level: 'Level 1' },
  ];
  const columns = [
    { key: 'name', header: 'Name' },
    { key: 'level', header: 'Level', sortValue: (row) => row.level },
  ];
  render(React.createElement(Table, { columns, rows }));

  const sortLevel = () => screen.getByRole('button', { name: /Level:/ });
  const names = () => [...document.querySelectorAll('tbody tr')].map((row) => row.cells[0].textContent);

  fireEvent.click(sortLevel());
  await waitFor(() => assert.deepEqual(names(), ['One', 'Two first', 'Two second', 'Ten', 'Blank']));
  fireEvent.click(sortLevel());
  await waitFor(() => assert.deepEqual(names(), ['Ten', 'Two first', 'Two second', 'One', 'Blank']));
  fireEvent.click(sortLevel());
  await waitFor(() => assert.deepEqual(names(), ['Ten', 'Blank', 'Two first', 'Two second', 'One']));
});

test('local ordering compares numeric and ISO date values by their value', async () => {
  const rows = [
    { id: 'later', name: 'Later', score: 10, date: '2026-12-01' },
    { id: 'earlier', name: 'Earlier', score: 2, date: '2026-02-01' },
  ];
  const columns = [
    { key: 'name', header: 'Name' },
    { key: 'score', header: 'Score', sortValue: (row) => row.score },
    { key: 'date', header: 'Date', sortValue: (row) => row.date },
  ];
  render(React.createElement(Table, { columns, rows }));
  const names = () => [...document.querySelectorAll('tbody tr')].map((row) => row.cells[0].textContent);

  fireEvent.click(screen.getByRole('button', { name: /Score:/ }));
  await waitFor(() => assert.deepEqual(names(), ['Earlier', 'Later']));
  fireEvent.click(screen.getByRole('button', { name: /Date:/ }));
  await waitFor(() => assert.deepEqual(names(), ['Earlier', 'Later']));
});

test('local page length and navigation show the selected slice and total', () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, name: `Record ${index + 1}` }));
  render(
    React.createElement(Table, {
      columns: [{ key: 'name', header: 'Name' }],
      rows,
    }),
  );

  const visibleNames = () => [...document.querySelectorAll('tbody tr')].map((row) => row.textContent);
  assert.equal(visibleNames().length, 25);
  assert.equal(screen.getByRole('status').textContent, 'Showing 1–25 of 30');

  fireEvent.change(screen.getByRole('combobox', { name: 'Rows per page' }), { target: { value: '10' } });
  assert.equal(visibleNames().length, 10);
  assert.equal(screen.getByRole('status').textContent, 'Showing 1–10 of 30');

  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  assert.equal(visibleNames()[0], 'Record 11');
  assert.equal(screen.getByRole('status').textContent, 'Showing 11–20 of 30');
});

test('Competition mode keeps local pagination but omits a second global search field', () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({
    id: index + 1,
    name: `Competition ${index + 1}`,
  }));
  render(
    React.createElement(Table, {
      columns: [{ key: 'name', header: 'Name' }],
      rows,
      globalSearch: false,
    }),
  );

  assert.equal(screen.queryByRole('searchbox'), null);
  assert.equal(document.querySelectorAll('tbody tr').length, 25);
  assert.equal(screen.getByRole('status').textContent, 'Showing 1–25 of 30');
});

test('React data updates and row actions preserve their behavior through DataTables redraws', async () => {
  const firstRowClicks = [];
  const secondRowClicks = [];
  const actions = [];
  const columns = [
    { key: 'name', header: 'Name' },
    {
      key: 'actions',
      header: 'Actions',
      sortable: false,
      searchable: false,
      render: (row) =>
        React.createElement(
          'button',
          { type: 'button', onClick: () => actions.push(row.id) },
          `Open ${row.name}`,
        ),
    },
  ];
  const view = render(
    React.createElement(Table, {
      columns,
      rows: [{ id: 'alice', name: 'Alice' }],
      onRowClick: (row) => firstRowClicks.push(row.id),
    }),
  );

  fireEvent.click(screen.getByRole('button', { name: 'Open Alice' }));
  assert.deepEqual(actions, ['alice']);
  assert.deepEqual(firstRowClicks, []);

  const aliceRow = screen.getByText('Alice').closest('tr');
  assert.equal(aliceRow.tabIndex, 0);
  fireEvent.keyDown(aliceRow, { key: 'Enter' });
  assert.deepEqual(firstRowClicks, ['alice']);

  view.rerender(
    React.createElement(Table, {
      columns,
      rows: [{ id: 'bob', name: 'Bob' }],
      onRowClick: (row) => secondRowClicks.push(row.id),
    }),
  );
  await waitFor(() => assert.ok(screen.getByText('Bob')));
  assert.equal(screen.queryByText('Alice'), null);

  fireEvent.click(screen.getByRole('button', { name: 'Open Bob' }));
  fireEvent.click(screen.getByText('Bob'));
  assert.deepEqual(actions, ['alice', 'bob']);
  assert.deepEqual(secondRowClicks, ['bob']);
});

test('empty source data keeps its contextual message and API-paged tables keep their controls', () => {
  const { rerender } = render(
    React.createElement(Table, {
      columns: [{ key: 'name', header: 'Name' }],
      rows: [],
      empty: { title: 'No students yet', message: 'Add a student to get started.' },
    }),
  );
  assert.ok(screen.getByText('No students yet'));
  assert.equal(screen.queryByRole('searchbox'), null);

  const sortChanges = [];
  rerender(
    React.createElement(Table, {
      columns: [{ key: 'name', header: 'Name' }],
      rows: [
        { id: 'one', name: 'One' },
        { id: 'two', name: 'Two' },
      ],
      sort: null,
      onSortChange: (next) => sortChanges.push(next),
    }),
  );
  assert.equal(screen.queryByRole('searchbox'), null);
  assert.equal(screen.queryByRole('combobox', { name: 'Rows per page' }), null);
  assert.equal(document.querySelectorAll('tbody tr').length, 2);

  fireEvent.click(screen.getByRole('button', { name: 'Name' }));
  assert.deepEqual(sortChanges, [{ key: 'name', dir: 'asc' }]);
});
