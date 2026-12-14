import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';

const frontRoot = fileURLToPath(new URL('../../', import.meta.url));

test('GstPriceBreakdown emphasizes the inclusive total before the base and GST', async () => {
  const server = await createServer({
    root: frontRoot,
    server: { middlewareMode: true },
    appType: 'custom',
  });

  try {
    const { GstPriceBreakdown } = await server.ssrLoadModule('/src/components/GstPriceBreakdown.jsx');
    const withBreakdown = renderToStaticMarkup(
      React.createElement(GstPriceBreakdown, {
        totalPaise: 177000,
        basePaise: 150000,
        gstPaise: 27000,
      }),
    );
    const unpriced = renderToStaticMarkup(React.createElement(GstPriceBreakdown, { totalPaise: null }));

    assert.match(withBreakdown, /<strong[^>]*>₹1,770<\/strong>/);
    assert.ok(withBreakdown.indexOf('₹1,770') < withBreakdown.indexOf('₹1,500 base + ₹270 GST (18%)'));
    assert.match(unpriced, /Not set/);
    assert.doesNotMatch(unpriced, /GST/);
  } finally {
    await server.close();
  }
});
