// AOS26: money helpers. The API always sends and takes paise (₹1 = 100
// paise) as whole numbers, so sums never get rounding errors. These turn
// paise into "₹1,999" for people, and what a person typed back into paise.

const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** 199900 -> "₹1,999". null (not set yet) -> "Not set". */
export function formatPaise(paise) {
  return paise === null || paise === undefined ? 'Not set' : rupees.format(paise / 100);
}

/** 199900 -> "1999" for a form box; null -> "". */
export function paiseToInput(paise) {
  return paise === null || paise === undefined ? '' : String(paise / 100);
}

/**
 * What a person typed ("1,999" or "1999.50") -> paise (199950).
 * Returns null when it isn't a price, so the form can show an error.
 */
export function inputToPaise(text) {
  const clean = String(text).replaceAll(',', '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** "500" -> 500. null when it isn't a whole number of 0 or more. */
export function inputToWhole(text) {
  const clean = String(text).replaceAll(',', '').trim();
  return /^\d+$/.test(clean) ? Number(clean) : null;
}

const count = new Intl.NumberFormat('en-IN');
/** 2000 -> "2,000" (Indian grouping: 1,00,000). */
export function formatCount(n) {
  return n === null || n === undefined ? 'Not set' : count.format(n);
}

export const GST_PERCENT = 18;

// Only for the GST preview while the owner types a price in the Package and
// Add-on edit forms (D-74). The saved prices, and the with-GST prices the
// Packages page shows, come from the API; every purchase price comes from the
// server's Quote (lib/quote.js).

/** 18% GST on a base amount in paise. */
export function gstFromBase(basePaise) {
  if (basePaise === null || basePaise === undefined) return null;
  return Math.round(basePaise * (GST_PERCENT / 100));
}

/** Base amount + 18% GST in paise. */
export function withGst(basePaise) {
  if (basePaise === null || basePaise === undefined) return null;
  return basePaise + gstFromBase(basePaise);
}
