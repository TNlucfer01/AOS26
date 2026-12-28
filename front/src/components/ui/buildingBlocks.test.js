// AOS26: the UI building blocks refuse wrong input, instead of drawing
// something wrong and saying nothing. Each case below was a real bug.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';

let server;
const load = async (file, name) => (await server.ssrLoadModule(`/src/${file}`))[name];
const draw = (Block, props, ...children) =>
  renderToStaticMarkup(React.createElement(Block, props, ...children));

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('../../../', import.meta.url)),
    server: { middlewareMode: true },
    appType: 'custom',
  });
});
after(async () => server?.close());

test('Toast: nothing without a message, and it must be able to close', async () => {
  const Toast = await load('components/ui/Toast.jsx', 'Toast');
  const onClose = () => {};
  assert.equal(draw(Toast, { message: null, onClose }), '');
  assert.match(draw(Toast, { message: 'Saved.', onClose }), /Saved\./);
  assert.throws(() => draw(Toast, { message: 'Saved.', onDone: onClose }), /no prop called "onDone"/);
  assert.throws(() => draw(Toast, { message: 'Saved.' }), /needs onClose/);
});

test('Toast: a failure is an alert with its own Close, a message is not', async () => {
  const Toast = await load('components/ui/Toast.jsx', 'Toast');
  const onClose = () => {};
  const failure = draw(Toast, { message: new Error('No internet.'), onClose });
  assert.match(failure, /role="alert"/);
  assert.match(failure, /No internet\./);
  assert.match(failure, /aria-label="Close"/);
  assert.match(draw(Toast, { message: 'Saved.', onClose }), /role="status"/);
});

test('Alert: known tones, a title or words, and its reason inside it', async () => {
  const Alert = await load('components/ui/Alert.jsx', 'Alert');
  assert.match(draw(Alert, { tone: 'warning', title: 'No' }, 'Because.'), /Because\./);
  assert.throws(() => draw(Alert, { tone: 'warning', title: 'No', message: 'Because.' }), /"message"/);
  assert.throws(() => draw(Alert, { tone: 'error', title: 'No' }), /unknown tone "error"/);
  assert.match(draw(Alert, { tone: 'danger' }, 'Only words.'), /Only words\./);
  assert.throws(() => draw(Alert, { tone: 'info' }), /needs a title or some words/);
});

test('Badge: known tones only, and every Competition status has one', async () => {
  const Badge = await load('components/ui/Badge.jsx', 'Badge');
  assert.throws(() => draw(Badge, { tone: 'info' }, 'Open'), /unknown tone "info"/);
  const tones = await load('pages/competitions/competitionStatus.js', 'COMP_STATUS_TONE');
  for (const tone of Object.values(tones)) assert.match(draw(Badge, { tone }, 'Word'), /Word/);
});

test('LoadFailed: an error or its words', async () => {
  const LoadFailed = await load('components/LoadState.jsx', 'LoadFailed');
  for (const error of ['No internet.', new Error('No internet.')]) {
    assert.match(draw(LoadFailed, { what: 'results', error }), /No internet\./);
  }
});

test('Table: every row needs its own id', async () => {
  const rowIds = await load('lib/rowIds.js', 'rowIds');
  assert.deepEqual(rowIds([{ registrationId: 4 }, { registrationId: 5 }], 'registrationId'), [4, 5]);
  assert.throws(() => rowIds([{ registrationId: 4 }], 'id'), /row 1 has no "id"/);
  assert.throws(() => rowIds([{ id: 4 }, { id: 4 }], 'id'), /same "id" \(4\)/);
});

test('on the live website a wrong name is only noted, and the block is still drawn', async (t) => {
  // Imported by Node, not Vite, so this is not a development build.
  const { knownName } = await import('../../lib/wrongInput.js');
  const { rowIds } = await import('../../lib/rowIds.js');
  const noted = t.mock.method(console, 'error', () => {});
  assert.equal(knownName('Badge', 'tone', { neutral: 'grey' }, 'info', 'neutral'), 'grey');
  assert.deepEqual(rowIds([{}, {}], 'id'), ['row-0', 'row-1'], 'two rows, not one on top of the other');
  assert.equal(noted.mock.callCount(), 3);
});
