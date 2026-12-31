// AOS26: one Assessment's results as the Owner reads them on the website: who
// took it with rank and accuracy, how each Level did, and who hasn't taken it.
// No HTTP, no SQL. The ranks, averages and best mark are the ones the Academy
// app shows (resultsByLevel), so both always say the same.

import { resultsByLevel } from './academy.assessment.js';
import { NOT_TAKEN_WORDS, wordsFor } from './words.js';
import { averagePercent, shownPercent } from '../utils/percent.js';

/** The average of the numbers that are there, with this many decimals; null when there are none. */
function average(values, decimals = 1) {
  const known = values.filter((v) => v !== null);
  if (!known.length) return null;
  const mean = known.reduce((a, b) => a + b, 0) / known.length;
  return Math.round(mean * 10 ** decimals) / 10 ** decimals;
}

/** Why a student has no marks: inside it now, still to start, or it closed first (Missed). */
function notTakenState(started, closed) {
  if (started) return 'started';
  return closed ? 'missed' : 'not_started';
}

/**
 * attempts: every student it was sent to, as assessmentStore.attempts gives
 * them. closed: the Assessment has ended.
 */
export function ownerResults(attempts, { closed }) {
  const outOfByLevel = Object.fromEntries(attempts.map((a) => [Number(a.level), Number(a.out_of)]));
  const { levels: groups, notTaken, ...summary } = resultsByLevel(attempts, outOfByLevel);
  const attemptById = new Map(attempts.map((a) => [Number(a.id), a]));

  const students = groups.flatMap((group) =>
    group.rows.map((r) => {
      const at = attemptById.get(r.attemptId);
      return {
        id: r.studentId,
        attemptId: r.attemptId, // opens their answers
        name: r.name,
        rollNo: r.rollNo,
        level: group.level, // the level of the paper they sat
        rank: r.rank, // among those who sat the same level
        score: r.score,
        outOf: r.outOf,
        accuracyPercent: shownPercent(at.accuracy_percent),
        timeTakenSeconds: r.timeTakenSeconds,
        submittedAt: at.submitted_at,
        // auto_submitted = time ran out and the app handed it in
        autoSubmitted: at.status === 'auto_submitted',
      };
    }),
  );

  // Every level it was sent to, also one nobody has taken yet.
  const levels = Object.keys(outOfByLevel)
    .map(Number)
    .sort((a, b) => a - b)
    .map((level) => {
      const took = students.filter((s) => s.level === level);
      return {
        level,
        took: took.length,
        assigned: attempts.filter((a) => Number(a.level) === level).length,
        outOf: outOfByLevel[level],
        average: average(took.map((s) => s.score)),
        best: took[0]?.score ?? null, // rank 1 is first
        averageAccuracyPercent: averagePercent(
          took.map((s) => attemptById.get(s.attemptId).accuracy_percent),
        ),
        averageTimeSeconds: average(
          took.map((s) => s.timeTakenSeconds),
          0,
        ),
      };
    });

  return {
    summary,
    levels,
    students,
    notTaken: notTaken.map((s) => ({
      id: s.studentId,
      name: s.name,
      rollNo: s.rollNo,
      levelName: s.levelName,
      stateWords: wordsFor(NOT_TAKEN_WORDS, notTakenState(s.started, closed)),
    })),
  };
}
