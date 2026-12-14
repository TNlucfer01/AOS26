import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';

const frontRoot = fileURLToPath(new URL('../../../../', import.meta.url));

test('StatusBadge renders the standing fields returned for dashboard renewals', async () => {
  const server = await createServer({
    root: frontRoot,
    server: { middlewareMode: true },
    appType: 'custom',
  });

  try {
    const { StatusBadge } = await server.ssrLoadModule('/src/pages/academies/components/StatusBadge.jsx');
    const html = renderToStaticMarkup(
      React.createElement(StatusBadge, {
        academy: { standing: 'expired', standingWords: 'Expired' },
      }),
    );

    assert.match(html, /Expired/);
  } finally {
    await server.close();
  }
});
