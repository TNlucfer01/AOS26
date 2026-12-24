// AOS26: the button that shows the server's answer (D-70, card 25).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';

let server;
let ActionButton;
before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('../../', import.meta.url)),
    server: { middlewareMode: true },
    appType: 'custom',
  });
  ({ ActionButton } = await server.ssrLoadModule('/src/components/ActionButton.jsx'));
});
after(async () => server?.close());

const draw = (props) => renderToStaticMarkup(React.createElement(ActionButton, props, 'Add-on'));
const isOff = (html) => /<button[^>]* disabled=""/.test(html);

test('allowed: an ordinary button', () => {
  const html = draw({ action: { ok: true } });
  assert.equal(isOff(html), false);
  assert.match(html, /Add-on/);
});

test('refused: off, with the reason of the server under it', () => {
  const html = draw({ action: { ok: false, reason: 'Renew the plan first.' } });
  assert.equal(isOff(html), true);
  const [, id] = /aria-describedby="([^"]+)"/.exec(html);
  assert.ok(html.includes(`id="${id}"`));
  assert.match(html, />Renew the plan first\.</);
});

test('in a table row the reason is there for hover and a screen reader only', () => {
  const html = draw({ action: { ok: false, reason: 'Renew the plan first.' }, showReason: false });
  assert.match(html, /title="Renew the plan first\."/);
  assert.match(html, /class="sr-only"/);
});

test('off while the answer is not there, and when the page itself says so', () => {
  assert.equal(isOff(draw({ action: undefined })), true);
  assert.equal(isOff(draw({ action: { ok: true }, disabled: true })), true);
});
