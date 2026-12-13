// AOS26: pure data & interaction helpers for the Student portfolio GrowthChart.
import { formatDate } from '../../../lib/dates.js';
import { formatDuration, formatMark } from '../../../lib/format.js';
import { levelName } from '../../../lib/levels.js';

/** "2026-12-05T..." -> "5 Dec" */
function shortDate(value) {
  if (!value) return '';
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Transform completed test Attempts (ordered oldest -> newest) into bar chart
 * items with pre-formatted annotation fields.
 */
export function buildBarSeries(results) {
  if (!Array.isArray(results) || results.length === 0) return [];
  return results.map((r, index) => ({
    index,
    name: r.name,
    shortDateLabel: shortDate(r.takenAt),
    fullDateLabel: formatDate(r.takenAt),
    levelsLabel: (r.levels ?? []).map(levelName).join(', ') || '—',
    scoreLabel: formatMark(r.score, r.outOf),
    accuracyPercent: r.accuracyPercent ?? null,
    accuracyLabel:
      r.accuracyPercent === null || r.accuracyPercent === undefined ? '—' : `${r.accuracyPercent}%`,
    timeTakenSeconds: r.timeTakenSeconds ?? null,
    timeMinutes:
      r.timeTakenSeconds === null || r.timeTakenSeconds === undefined ? null : r.timeTakenSeconds / 60,
    timeLabel: formatDuration(r.timeTakenSeconds),
    autoSubmitted: Boolean(r.autoSubmitted),
  }));
}

/**
 * Compute y-axis upper bounds for the grouped bar chart:
 * Accuracy is fixed at 100%, and Time rounds up to the next 5 minutes (min 5).
 */
export function computeChartScale(items) {
  const maxMinutes = Math.max(1, ...items.map((item) => item.timeMinutes ?? 0));
  return {
    accuracyMax: 100,
    timeMax: Math.ceil(maxMinutes / 5) * 5,
  };
}

/** Toggle the pinned test bar: clicking the active bar dismisses it. */
export function togglePinnedIndex(currentIndex, clickedIndex) {
  return currentIndex === clickedIndex ? null : clickedIndex;
}
