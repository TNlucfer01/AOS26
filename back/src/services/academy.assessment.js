// AOS26: Academy app assessments, the pure rules (app #16). No HTTP, no SQL.
//
// * One time limit for everyone, 10 minutes unless changed (AD-10).
// * Each level gets its own add/sub, multiply and divide counts (AD-11),
//   prefilled from the level's usual mix: the share of each type in that
//   level's question bank, out of a 100-question paper (LEVEL_RULES).
//   A type the level's bank has none of is "impossible": the app hides its
//   box and the server refuses a count for it.
// * The academy never sees an assessment's questions (D-46), with one
//   exception: Attempt review (AD-22) shows the paper inside one attempt that
//   has been handed in (attemptReview below).

import { HANDED_IN } from './assessment.attempt.js';
import { rankLevelAttempts } from './competition.rules.js';
import { dayTimeWords } from '../utils/indiaTime.js';
import { isCorrectAnswer, LEVEL_RULES, LEVELS, levelName, QUESTION_TYPES } from './question.rules.js';
import { QUESTION_TYPE_WORDS, wordsFor } from './words.js';
import { shownPercent } from '../utils/percent.js';

export const DEFAULT_TIME_LIMIT_MINUTES = LEVEL_RULES.minutes;
export const MAX_TIME_LIMIT_MINUTES = 120;
export const MAX_QUESTIONS_PER_PAPER = 200;

const CAMEL = { add_sub: 'addSub', multiply: 'multiply', divide: 'divide' };

/**
 * The usual mix for one level from its bank counts { add_sub, multiply,
 * divide }: shares of a 100-question paper, largest remainder rounding so
 * the parts add up to 100. A type with no questions gets 0 and is not
 * offered.
 */
export function usualMix(bank = {}) {
  const sizes = QUESTION_TYPES.map((t) => Math.max(0, Number(bank[t] ?? 0)));
  const total = sizes.reduce((a, b) => a + b, 0);
  const types = QUESTION_TYPES.filter((_, i) => sizes[i] > 0);
  if (total === 0) return { mix: { add_sub: 0, multiply: 0, divide: 0 }, types };
  const exact = sizes.map((n) => (n * LEVEL_RULES.questions) / total);
  const floors = exact.map(Math.floor);
  let left = LEVEL_RULES.questions - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - floors[i], i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    if (sizes[i] > 0) {
      floors[i] += 1;
      left -= 1;
    }
  }
  return { mix: Object.fromEntries(QUESTION_TYPES.map((t, i) => [t, floors[i]])), types };
}

// "Weekly 14": some words, a space or #, then a short number. Not "Level 2": its
// next one isn't a Level up.
const NUMBERED = /^(.*[ #])(\d{1,3})$/;
const ABOUT_A_LEVEL = /level[ #]*$/i;

/**
 * A name for the academy's next test (D-107): the number after its last one
 * ("Weekly 14" -> "Weekly 15"), else "Test 15" when it has made 14. Never one it has
 * used already. `names` are its tests' names, the newest first.
 */
export function nextTestName(names = []) {
  const used = new Set(names.map((name) => name.trim().toLowerCase()));
  const [, words, number] = NUMBERED.exec(names[0]?.trim() ?? '') ?? [];
  const goesOn = words && !ABOUT_A_LEVEL.test(words);
  const start = goesOn ? words : 'Test ';
  let next = goesOn ? Number(number) + 1 : names.length + 1;
  while (used.has(`${start}${next}`.toLowerCase())) next += 1;
  return `${start}${next}`;
}

/** Every level's usual mix and which types it offers, for the New assessment form. */
export function levelMixes(levelCountRows = []) {
  const byLevel = Object.fromEntries(levelCountRows.map((r) => [Number(r.level), r]));
  return LEVELS.map((level) => {
    const { mix, types } = usualMix(byLevel[level]);
    return {
      level,
      levelName: levelName(level),
      types: types.map((t) => CAMEL[t]),
      usualMix: { addSub: mix.add_sub, multiply: mix.multiply, divide: mix.divide },
    };
  });
}

/**
 * Checks a draft from the app. `bankByLevel` maps level -> { add_sub,
 * multiply, divide } bank sizes; `studentLevels` maps each picked student id
 * to their level. Returns { errors: { field: message }, value }.
 */
export function validateDraft(
  b = {},
  { bankByLevel = {}, studentLevels = new Map(), now = new Date() } = {},
) {
  const errors = {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) errors.name = 'Give the test a name.';
  else if (name.length > 80) errors.name = 'Keep the name under 80 letters.';

  const minutes = b.timeLimitMinutes === undefined ? DEFAULT_TIME_LIMIT_MINUTES : Number(b.timeLimitMinutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_TIME_LIMIT_MINUTES) {
    errors.timeLimitMinutes = `Choose 1 to ${MAX_TIME_LIMIT_MINUTES} minutes.`;
  }

  const endsAt = b.endsAt ? new Date(b.endsAt) : null;
  if (!endsAt || Number.isNaN(endsAt.getTime())) errors.endsAt = 'Choose the end date and time.';
  else if (endsAt <= now) errors.endsAt = 'The end time has to be in the future.';

  const studentIds = Array.isArray(b.studentIds) ? [...new Set(b.studentIds.map(Number))] : [];
  if (!studentIds.length) errors.studentIds = 'Pick at least one student.';
  else if (studentIds.some((id) => !studentLevels.has(id))) {
    errors.studentIds = 'Pick active students of your academy.';
  }

  // One set of counts for each level the picked students are in.
  const levels = [
    ...new Set(studentIds.filter((id) => studentLevels.has(id)).map((id) => studentLevels.get(id))),
  ].sort((a, x) => a - x);
  const input = b.countsByLevel && typeof b.countsByLevel === 'object' ? b.countsByLevel : {};
  const countsByLevel = {};
  for (const level of levels) {
    const given = input[level] ?? input[String(level)];
    const bank = bankByLevel[level] ?? {};
    const counts = {};
    let total = 0;
    for (const type of QUESTION_TYPES) {
      const raw = given?.[CAMEL[type]] ?? given?.[type] ?? 0;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0) {
        errors[`countsByLevel.${level}.${CAMEL[type]}`] = 'Enter a whole number, 0 or more.';
        continue;
      }
      if (n > 0 && !(Number(bank[type] ?? 0) > 0)) {
        errors[`countsByLevel.${level}.${CAMEL[type]}`] =
          `${levelName(level)} has no ${type === 'add_sub' ? 'add and subtract' : type} questions.`;
        continue;
      }
      counts[type] = n;
      total += n;
    }
    if (total === 0 && !Object.keys(errors).some((k) => k.startsWith(`countsByLevel.${level}.`))) {
      errors[`countsByLevel.${level}`] = `Give ${levelName(level)} at least one question.`;
    } else if (total > MAX_QUESTIONS_PER_PAPER) {
      errors[`countsByLevel.${level}`] = `Keep ${levelName(level)} to ${MAX_QUESTIONS_PER_PAPER} questions.`;
    }
    countsByLevel[level] = counts;
  }

  // The owner's pages read one set of counts: the longest paper's.
  const longest = Object.values(countsByLevel).reduce((best, c) => (sum(c) > sum(best) ? c : best), {
    add_sub: 0,
    multiply: 0,
    divide: 0,
  });
  return {
    errors,
    value: {
      name,
      timeLimitMinutes: minutes,
      endsAt,
      studentIds,
      levels,
      countsByLevel,
      questionCounts: longest,
    },
  };
}

function sum(c) {
  return QUESTION_TYPES.reduce((a, t) => a + Number(c?.[t] ?? 0), 0);
}

/** counts_by_level as the app reads it: { "2": { addSub, multiply, divide } }. */
export function countsOut(countsByLevel) {
  if (!countsByLevel) return null;
  return Object.fromEntries(
    Object.entries(countsByLevel).map(([level, c]) => [
      level,
      { addSub: Number(c.add_sub ?? 0), multiply: Number(c.multiply ?? 0), divide: Number(c.divide ?? 0) },
    ]),
  );
}

/**
 * Can Send go ahead with `needed` students and `have` credits left?
 * Returns null, or the refusal facts the review shows (AD-10, FA-2).
 */
export function creditsShort(needed, have) {
  if (needed <= have) return null;
  return {
    needed,
    have,
    missing: needed - have,
    message: `You need ${needed} credit${needed === 1 ? '' : 's'} and have ${have}. Remove ${needed - have} ${
      needed - have === 1 ? 'student' : 'students'
    } or buy extras.`,
  };
}

/** The message each parent gets at Send. They read it in the Student app, which has its own button to the test. */
export function assessmentSentMessage({ studentName, academyName, assessmentName, endsAt, minutes }) {
  return {
    subject: `${assessmentName}: a test for ${studentName}`,
    text:
      `Hello,\n\n` +
      `${academyName} has sent ${studentName} a test: ${assessmentName} (${minutes} minute${minutes === 1 ? '' : 's'}).\n` +
      `Please take it before ${dayTimeWords(endsAt)}.\n\n` +
      `${academyName}`,
  };
}

/** The Remind message for parents whose child hasn't taken it yet (#18). */
export function assessmentReminderMessage({ studentName, academyName, assessmentName, endsAt }) {
  return {
    subject: `Reminder: ${assessmentName} for ${studentName}`,
    text:
      `Hello,\n\n` +
      `${studentName} hasn't taken ${assessmentName} yet. It ends at ${dayTimeWords(endsAt)}.\n\n` +
      `${academyName}`,
  };
}

const PARENT_MESSAGES = {
  assessment_sent: assessmentSentMessage,
  assessment_reminder: assessmentReminderMessage,
};

/**
 * What each picked student's family is told about this Assessment (AD-20), for
 * sendFamilyMessages: once per student per Send, or per Remind press (`pressedAt`).
 */
export function parentMessages(trigger, { assessment, academyName, students, pressedAt }) {
  return students.map((s) => ({
    ...PARENT_MESSAGES[trigger]({
      studentName: s.name,
      academyName,
      assessmentName: assessment.name,
      endsAt: assessment.ends_at,
      minutes: Number(assessment.time_limit_minutes),
    }),
    trigger,
    academyId: assessment.academy_id,
    studentId: s.id,
    about: assessment.name,
    assessmentId: assessment.id,
    once: [trigger, assessment.id, ...(pressedAt ? [pressedAt] : []), s.id],
  }));
}

/**
 * Results grouped by level (app #18): within each level sorted by marks,
 * then time, with Rank in Level N (shared on a tie). Those who haven't taken
 * it go in Not taken yet at the bottom. Students see their marks on submit,
 * so there is no release step.
 * attempts: [{ id, student_id, name, level, status, score, time_taken_seconds }]
 */
export function resultsByLevel(attempts, outOfByLevel = {}) {
  const took = attempts.filter((a) => HANDED_IN.includes(a.status));
  const levels = [...new Set(took.map((a) => Number(a.level)))].sort((a, b) => a - b);
  const groups = levels.map((level) => {
    const rows = took
      .filter((a) => Number(a.level) === level)
      .map((a) => ({
        id: Number(a.id),
        score: a.score == null ? null : Number(a.score),
        timeTakenSeconds: a.time_taken_seconds == null ? null : Number(a.time_taken_seconds),
        studentId: Number(a.student_id),
        name: a.name,
        rollNo: a.roll_no ?? null,
        archived: a.student_status === 'archived',
      }))
      .sort(
        (a, b) =>
          (b.score ?? -1) - (a.score ?? -1) ||
          (a.timeTakenSeconds ?? Infinity) - (b.timeTakenSeconds ?? Infinity) ||
          a.name.localeCompare(b.name),
      );
    const ranks = rankLevelAttempts(rows);
    const outOf = Number(outOfByLevel[level] ?? 0);
    return {
      level,
      levelName: levelName(level),
      outOf,
      rows: rows.map((r) => ({
        rank: ranks.get(r.id),
        rankWords: `Rank ${ranks.get(r.id)} in ${levelName(level)}`,
        // Opens Attempt review (#82).
        attemptId: r.id,
        studentId: r.studentId,
        name: r.name,
        rollNo: r.rollNo,
        score: r.score,
        outOf,
        // An archived student can't be promoted from this screen.
        archived: r.archived,
        marksWords: `${r.score ?? 0}/${outOf}`,
        timeTakenSeconds: r.timeTakenSeconds,
      })),
    };
  });
  const notTaken = attempts
    .filter((a) => !HANDED_IN.includes(a.status))
    .map((a) => ({
      studentId: Number(a.student_id),
      name: a.name,
      rollNo: a.roll_no ?? null,
      levelName: levelName(Number(a.level)),
      // Taking it now: can't be removed (#20).
      started: a.status === 'started',
    }));
  const scores = took.map((a) => Number(a.score ?? 0));
  const average = scores.length
    ? Math.round((scores.reduce((x, y) => x + y, 0) / scores.length) * 10) / 10
    : null;
  const outOfValues = [...new Set(groups.map((g) => g.outOf))];
  const sharedOutOf = outOfValues.length === 1 && outOfValues[0] > 0 ? outOfValues[0] : null;
  const averageWords = average === null ? null : sharedOutOf ? `${average}/${sharedOutOf}` : `${average}`;

  const allRows = groups.flatMap((g) => g.rows);
  const bestRow = allRows.reduce((best, r) => ((r.score ?? -1) > (best?.score ?? -1) ? r : best), null);
  const best = bestRow?.score ?? null;
  const bestWords = bestRow ? bestRow.marksWords : null;

  const times = took
    .map((a) => a.time_taken_seconds)
    .filter((t) => t !== null && t !== undefined)
    .map(Number);
  const averageTimeSeconds = times.length
    ? Math.round(times.reduce((x, y) => x + y, 0) / times.length)
    : null;

  return {
    took: took.length,
    assigned: attempts.length,
    average,
    averageWords,
    best,
    bestWords,
    averageTimeSeconds,
    levels: groups,
    notTaken,
  };
}

// ---- Attempt review (app #82, AD-22) ----------------------------------------

/** pg sends numeric columns as strings; null stays null. */
const num = (v) => (v === null || v === undefined ? null : Number(v));

/**
 * Right, wrong or skipped, decided here so the app never compares numbers.
 * Skipped = no answer row, or a row with no answer given. A row whose
 * is_correct wasn't set is checked against the right answer.
 */
export function questionResult(q) {
  if (q.answer_given === null || q.answer_given === undefined) return 'skipped';
  const right = q.is_correct ?? isCorrectAnswer(q.answer_given, q.answer);
  return right ? 'right' : 'wrong';
}

/**
 * One handed-in attempt question by question (A-18): the summary with Rank in
 * Level N among those who took the same paper, right out of total per type,
 * and every question in position order. The app marks the slowest 3 itself.
 * found: { attempt, questions: [assessment_questions LEFT JOIN answers],
 *          levelAttempts: [{ id, score, time_taken_seconds }] at the same level }
 */
export function attemptReview({ attempt: a, questions, levelAttempts }) {
  const level = Number(a.level);
  const ranks = rankLevelAttempts(
    levelAttempts.map((x) => ({
      id: Number(x.id),
      score: num(x.score),
      timeTakenSeconds: num(x.time_taken_seconds),
    })),
  );
  const rank = ranks.get(Number(a.id)) ?? null;
  const out = questions.map((q) => ({
    position: Number(q.position),
    type: q.type,
    numbers: q.numbers.map(Number),
    rightAnswer: Number(q.answer),
    answerGiven: num(q.answer_given),
    result: questionResult(q),
    timeTakenMs: num(q.time_taken_ms),
  }));
  const byType = QUESTION_TYPES.map((type) => {
    const ofType = out.filter((q) => q.type === type);
    return {
      type,
      typeWords: wordsFor(QUESTION_TYPE_WORDS, type),
      right: ofType.filter((q) => q.result === 'right').length,
      total: ofType.length,
    };
  }).filter((t) => t.total > 0);
  return {
    attempt: {
      id: Number(a.id),
      assessmentId: Number(a.assessment_id),
      assessmentName: a.assessment_name,
      studentId: Number(a.student_id),
      studentName: a.student_name,
      level,
      levelName: levelName(level),
      autoSubmitted: a.status === 'auto_submitted',
      score: num(a.score),
      outOf: out.length,
      accuracyPercent: shownPercent(a.accuracy_percent),
      timeTakenSeconds: num(a.time_taken_seconds),
      rank,
      rankWords: rank === null ? null : `Rank ${rank} in ${levelName(level)}`,
    },
    byType,
    questions: out,
  };
}

// ---- End time and Close early (app #19, AD-12) ------------------------------

/**
 * When an assessment closes (at its end time or by Close early), what
 * happens to the credits it still holds: a student who never started gets
 * theirs back, the rest are used. Never gives back more than it held.
 */
export function closeCredits({ held, notStarted }) {
  const h = Math.max(0, Number(held ?? 0));
  const returned = Math.min(h, Math.max(0, Number(notStarted ?? 0)));
  return { returned, used: h - returned };
}

// ---- Add or remove students after Send (app #20, AD-14) --------------------

/** Checks the students the app adds. Returns { error } or { studentIds } (no repeats). */
export function validateAddedStudents(value) {
  if (!Array.isArray(value) || !value.length) return { error: 'Pick at least one student to add.' };
  const ids = value.map(Number);
  if (ids.some((n) => !Number.isSafeInteger(n) || n < 1))
    return { error: 'Pick active students of your academy.' };
  return { studentIds: [...new Set(ids)] };
}

/** Checks a new end time from the app. Returns { error } or { endsAt }. */
export function validateNewEnd(value, now = new Date()) {
  const endsAt = value ? new Date(value) : null;
  if (!endsAt || Number.isNaN(endsAt.getTime())) return { error: 'Choose the end date and time.' };
  if (endsAt <= now) return { error: 'The end time has to be in the future.' };
  return { endsAt };
}
