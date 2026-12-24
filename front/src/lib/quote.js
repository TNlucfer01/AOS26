// AOS26: the server's Quote for a plan purchase (GET /api/owner/quote).
//
// The website never works out a purchase price or its GST itself: it asks
// the server, shows that Quote, and sends its total back as
// expectedAmountPaise. If the price changed in between, the server says
// PRICE_CHANGED and the dialog loads the Quote again.
import { useApi } from './useApi.js';

/**
 * @param {Record<string, string | number> | null} params
 *   e.g. { purchase: 'renew', academyId: 7, packageId: 2, months: 3 },
 *   or null while the form has nothing to price yet.
 * @returns {{ quote: object | null, error: string | null, reload: Function }}
 */
export function useQuote(params) {
  const path = params ? `/api/owner/quote?${new URLSearchParams(params)}` : null;
  const { data, error, loading, reload } = useApi(path);
  // Not while it loads again: after PRICE_CHANGED the old price must not be sent.
  return { quote: loading ? null : (data?.quote ?? null), error, reload };
}

/** True when a save was refused because the price changed after it was shown. */
export function isPriceChanged(err) {
  return err?.code === 'PRICE_CHANGED';
}
