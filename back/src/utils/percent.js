// AOS26: how a percent is shown (D-99): with one decimal and always rounded
// down, so 100% means all right, and a parent, the academy and the owner read
// the same number. The server sends the number to show; nobody rounds it again.

/** 79.75 -> 79.7. Null stays null. */
export function shownPercent(value) {
  if (value === null || value === undefined) return null;
  // Accuracy is saved with two decimals: an average of 33.33, 33.33 and 83.33 is 50, not 49.9.
  return Math.floor((Number(value) + 0.005) * 10 + 1e-9) / 10;
}

/** 2 right of 3 -> 66.6. Null out of nothing. */
export function percentOf(part, whole) {
  return Number(whole) > 0 ? shownPercent((100 * Number(part)) / Number(whole)) : null;
}

/** The average of the percents that are there, to show; null when there are none. */
export function averagePercent(values) {
  const known = values.filter((v) => v !== null && v !== undefined).map(Number);
  return known.length ? shownPercent(known.reduce((a, b) => a + b, 0) / known.length) : null;
}
