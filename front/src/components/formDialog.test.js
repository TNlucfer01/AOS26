// AOS26: the dialogs that send something to the server (card 27).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';

let server;
let FormDialog;
let ConfirmDialog;
before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('../../', import.meta.url)),
    server: { middlewareMode: true },
    appType: 'custom',
  });
  ({ FormDialog, ConfirmDialog } = await server.ssrLoadModule('/src/components/FormDialog.jsx'));
});
after(async () => server?.close());

const draw = (part, props) =>
  renderToStaticMarkup(
    React.createElement(part, { title: 'Edit Asha', label: 'Save', onClose() {}, ...props }, 'Her name'),
  );
/** Every button drawn, as { html, off }. */
const buttons = (html) =>
  [...html.matchAll(/<button[\s\S]*?<\/button>/g)].map(([b]) => ({
    html: b,
    off: /^<button[^>]* disabled=""/.test(b),
  }));

test('a form: the main button sends the boxes, and nothing is off', () => {
  const html = draw(FormDialog, { onSubmit() {} });
  const [close, cancel, main] = buttons(html);
  assert.match(close.html, /aria-label="Close"/);
  assert.match(cancel.html, /Cancel/);
  const [, form] = /form="([^"]+)"/.exec(main.html);
  assert.ok(html.includes(`<form id="${form}"`));
  assert.deepEqual(
    [close, cancel, main].map((b) => b.off),
    [false, false, false],
  );
});

test('while it saves, nothing can be pressed: not the ×, not Cancel, not the main button', () => {
  const html = draw(FormDialog, { onSubmit() {}, saving: true });
  assert.deepEqual(
    buttons(html).map((b) => b.off),
    [true, true, true],
  );
});

test('a refusal shows on top, above the boxes', () => {
  const html = draw(FormDialog, { onSubmit() {}, problem: 'That phone is taken.' });
  assert.ok(html.indexOf('That phone is taken.') > 0);
  assert.ok(html.indexOf('That phone is taken.') < html.indexOf('Her name'));
});

test('only the main button is off while something is still to pick', () => {
  const html = draw(FormDialog, { onSubmit() {}, disabled: true });
  assert.deepEqual(
    buttons(html).map((b) => b.off),
    [false, false, true],
  );
});

test('a question: the same frame, with its own words on the buttons', () => {
  const html = draw(ConfirmDialog, { send() {}, label: 'Delete', cancelLabel: 'Keep it', danger: true });
  const [, cancel, main] = buttons(html);
  assert.match(cancel.html, /Keep it/);
  assert.match(main.html, /Delete/);
  assert.match(main.html, /danger/);
});
