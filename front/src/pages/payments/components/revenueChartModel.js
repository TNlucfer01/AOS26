// AOS26: what the revenue chart says in words, and how the arrow keys go through
// its bars. Pure, so it is tested without a browser.
import { formatPaise } from '../../../lib/money.js';

/** "2026-12-05" -> "5 Dec" (days) or "Dec 2026" (months). */
export function bucketLabel(start, bucket, long = false) {
  const d = new Date(`${start}T00:00:00Z`);
  return bucket === 'month'
    ? d.toLocaleDateString('en-IN', { month: long ? 'long' : 'short', year: 'numeric', timeZone: 'UTC' })
    : d.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        ...(long ? { year: 'numeric' } : {}),
        timeZone: 'UTC',
      });
}

/** The days the chart is about: "3 Dec 2026 to 1 Jan 2027". */
export function rangeWords({ from, to }) {
  return `${bucketLabel(from, 'day', true)} to ${bucketLabel(to, 'day', true)}`;
}

const payments = (count) => `${count} payment${count === 1 ? '' : 's'}`;

/** The whole chart in a sentence or two, for who can't see the bars. */
export function revenueSentence(data) {
  const total = `${formatPaise(data.totalPaise)} received from ${payments(data.count)}, ${rangeWords(data)}.`;
  const most = data.points.reduce((a, b) => (b.paise > a.paise ? b : a));
  if (most.paise <= 0) return total;
  return `${total} The most was ${formatPaise(most.paise)}, ${bucketLabel(most.start, data.bucket, true)}.`;
}

/**
 * The bar to show after a key: the arrows go one on, Home and End to the ends,
 * Esc shows none. From nothing, the right arrow starts at the first bar and the
 * left one at the last.
 * @returns {number | null | undefined} undefined: not a key for the chart
 */
export function barAfterKey(key, bar, count) {
  const last = count - 1;
  if (key === 'ArrowRight') return bar === null ? 0 : Math.min(last, bar + 1);
  if (key === 'ArrowLeft') return bar === null ? last : Math.max(0, bar - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return last;
  if (key === 'Escape') return null;
  return undefined;
}
