// AOS26: "This month" in the Student app's Progress (D-95): how the student did
// since the 1st, in India, for a parent to read in a few seconds. Assessments
// only (SD-18), and never a rank (SD-9). Pure: the clock is passed in.

import { indiaDay, istHourToDate } from '../utils/indiaTime.js';
import { levelName } from './question.rules.js';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** The moment the month of `now` began in India, and the one before it. */
export function monthStarts(now) {
  const [year, month] = indiaDay(now).split('-').map(Number);
  const start = (y, m) => istHourToDate(`${y}-${String(m).padStart(2, '0')}-01`, 0);
  return {
    name: `${MONTHS[month - 1]} ${year}`,
    thisMonth: start(year, month),
    lastMonth: month === 1 ? start(year - 1, 12) : start(year, month - 1),
  };
}

const percentOf = (t) => (t.question_count ? (100 * Number(t.score ?? 0)) / Number(t.question_count) : null);

function averageOf(tests) {
  const percents = tests.map(percentOf).filter((p) => p !== null);
  return percents.length ? Math.floor(percents.reduce((a, b) => a + b, 0) / percents.length + 1e-9) : null;
}

/** The strongest and weakest type, only when there are two that differ. */
function strongAndWeak(types) {
  if (types.length < 2) return { strongest: null, weakest: null };
  const sorted = [...types].sort((a, b) => b.percent - a.percent);
  const [strongest, weakest] = [sorted[0], sorted.at(-1)];
  return strongest.percent === weakest.percent ? { strongest: null, weakest: null } : { strongest, weakest };
}

/**
 * tests: studentAttemptStore.listForStudent rows; types: sumTypesOut of this
 * month's; changes: the Level history, newest first.
 */
export function monthReport({ tests, types, changes, now }) {
  const { name, thisMonth, lastMonth } = monthStarts(now);
  const when = (t) => new Date((t.list === 'missed' ? t.closed_at : t.submitted_at) ?? 0);
  const inMonth = (t) => when(t) >= thisMonth;
  const finished = tests.filter((t) => t.list === 'finished');
  const mine = finished.filter(inMonth);
  const before = finished.filter((t) => when(t) >= lastMonth && !inMonth(t));

  const best = mine.reduce((top, t) => (top && percentOf(top) >= percentOf(t) ? top : t), null);
  const earlier = finished.filter((t) => !inMonth(t)).map(percentOf);
  const isRecord = best && earlier.length > 0 && percentOf(best) > Math.max(...earlier);
  // The Level now against the one on the 1st: a move that was undone says nothing.
  const moves = changes.filter((c) => new Date(c.created_at) >= thisMonth);
  const moved = moves.length > 0 && moves[0].to_level > moves.at(-1).from_level ? moves[0] : null;

  return {
    name,
    taken: mine.length,
    missed: tests.filter((t) => t.list === 'missed' && inMonth(t)).length,
    averagePercent: averageOf(mine),
    lastMonthPercent: averageOf(before),
    ...strongAndWeak(types),
    newLevelName: moved ? levelName(Number(moved.to_level)) : null,
    bestYet: isRecord ? { testName: best.name, percent: Math.floor(percentOf(best) + 1e-9) } : null,
  };
}
