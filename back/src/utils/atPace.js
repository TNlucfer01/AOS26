// AOS26: many small jobs, a few at a time. Used to message many families: one
// after another keeps a big Competition waiting, and all at once would take every
// database connection (the pool has 10), so other requests would wait.

/** Runs fn on every item, at most `atOnce` together. Returns the results in the items' order. */
export async function atPace(items, fn, atOnce = 5) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  return results;
}
