// AOS26: which website a browser is calling the API from.
//
// The browser fills in both headers itself, and page scripts can't change them:
//   Sec-Fetch-Site  "cross-site" when the page and the API are on different sites
//   Origin          the page's address
// The website on Render is on the same address as the API (render.yaml passes
// /api on), so it is never cross-site. Its copy on Firebase Hosting always is.

import { config } from '../config/env.js';

/**
 * 'same'  the page is on the API's own site, or this isn't a browser (the apps)
 * 'ours'  another site, and its address is in CORS_ORIGIN
 * 'other' another site that isn't ours
 */
export function callingSite(req) {
  if (req.get('sec-fetch-site') !== 'cross-site') return 'same';
  return config.corsOrigins.includes(req.get('origin')) ? 'ours' : 'other';
}
