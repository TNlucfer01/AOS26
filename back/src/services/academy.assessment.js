// AOS26: Academy app assessments, the pure rules (app #16). No HTTP, no SQL.
//
// * One time limit for everyone, 10 minutes unless changed (AD-10).
// * Each level gets its own add/sub, multiply and divide counts (AD-11),
//   prefilled from the level's usual mix: the share of each type in that
//   level's question bank, out of a 100-question paper (LEVEL_RULES).
//   A type the level's bank has none of is "impossible": the app hides its
//   box and the server refuses a count for it.
// * The academy never sees questions (D-46): nothing here returns them.

import { rankLevelAttempts } from './competition.rules.js';
import { LEVEL_RULES, LEVELS, levelName, QUESTION_TYPES } from './question.rules.js';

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
  if (!name) errors.name = 'Give the assessment a name.';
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
    message: `You need ${needed} credits and have ${have}. Remove ${needed - have} ${
      needed - have === 1 ? 'student' : 'students'
    } or buy an add-on.`,
  };
}

/** "18 Dec, 8:00 pm" in India time, for messages to parents. */
export function istDayTime(value) {
  const d = new Date(new Date(value).getTime() + 5.5 * 3600e3);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const h = d.getUTCHours();
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]}, ${hour12}:${min} ${h < 12 ? 'am' : 'pm'}`;
}

/** The message each parent gets at Send: test name, end time, Student app link. */
export function assessmentSentMessage({ studentName, academyName, assessmentName, endsAt, minutes, link }) {
  return {
    subject: `${assessmentName}: a test for ${studentName}`,
    text:
      `Hello,\n\n` +
      `${academyName} has sent ${studentName} a test: ${assessmentName} (${minutes} minutes).\n` +
      `Please take it before ${istDayTime(endsAt)}.\n\n` +
      `Open it in the Student app: ${link}\n\n` +
      `${academyName}`,
  };
}

/** The Remind message for parents whose child hasn't taken it yet (#18). */
export function assessmentReminderMessage({ studentName, academyName, assessmentName, endsAt, link }) {
  return {
    subject: `Reminder: ${assessmentName} for ${studentName}`,
    text:
      `Hello,\n\n` +
      `${studentName} hasn't taken ${assessmentName} yet. It closes at ${istDayTime(endsAt)}.\n\n` +
      `Open it in the Student app: ${link}\n\n` +
      `${academyName}`,
  };
}

const TOOK = new Set(['submitted', 'auto_submitted']);

/**
 * Results grouped by level (app #18): within each level sorted by marks,
 * then time, with Rank in Level N (shared on a tie). Those who haven't taken
 * it go in Not taken yet at the bottom. Students see their marks on submit,
 * so there is no release step.
 * attempts: [{ id, student_id, name, level, status, score, time_taken_seconds }]
 */
export function resultsByLevel(attempts, outOfByLevel = {}) {
  const took = attempts.filter((a) => TOOK.has(a.status));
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
        attemptId: r.id,
        rank: ranks.get(r.id),
        rankWords: `Rank ${ranks.get(r.id)} in ${levelName(level)}`,
        studentId: r.studentId,
        name: r.name,
        score: r.score,
        outOf,
        marksWords: `${r.score ?? 0}/${outOf}`,
        timeTakenSeconds: r.timeTakenSeconds,
      })),
    };
  });
  const notTaken = attempts
    .filter((a) => !TOOK.has(a.status))
    .map((a) => ({
      studentId: Number(a.student_id),
      name: a.name,
      levelName: levelName(Number(a.level)),
      // Taking it now: can't be removed (#20).
      started: a.status === 'started',
    }));
  const scores = took.map((a) => Number(a.score ?? 0));
  return {
    took: took.length,
    assigned: attempts.length,
    average: scores.length ? Math.round((scores.reduce((x, y) => x + y, 0) / scores.length) * 10) / 10 : null,
    levels: groups,
    notTaken,
  };
}

const TYPE_LABELS = {
  add_sub: 'Add/sub',
  multiply: 'Multiply',
  divide: 'Divide',
};

function formatSum(type, numbers = []) {
  if (!numbers.length) return '';
  if (type === 'multiply') return numbers.join(' × ');
  if (type === 'divide') return numbers.join(' / ');
  return numbers.slice(1).reduce((acc, n) => (n < 0 ? `${acc} - ${Math.abs(n)}` : `${acc} + ${n}`), `${numbers[0]}`);
}

function formatNumberText(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? String(n) : String(raw);
}

/**
 * Attempt review (#82, AD-22): one assessment attempt question by question,
 * with rank in level, totals by type, skipped questions, and the slowest 3 marked.
 */
export function attemptReviewOut(attempt, questions, peerAttempts = []) {
  const level = Number(attempt.level);
  const peers = peerAttempts
    .map((p) => ({
      id: Number(p.id),
      score: p.score == null ? null : Number(p.score),
      timeTakenSeconds: p.time_taken_seconds == null ? null : Number(p.time_taken_seconds),
      name: p.name ?? '',
    }))
    .sort(
      (a, b) =>
        (b.score ?? -1) - (a.score ?? -1) ||
        (a.timeTakenSeconds ?? Infinity) - (b.timeTakenSeconds ?? Infinity) ||
        a.name.localeCompare(b.name),
    );
  const ranks = rankLevelAttempts(peers);
  const rank = ranks.get(Number(attempt.id)) ?? 1;

  const items = questions.map((q) => {
    const answerGiven = formatNumberText(q.answer_given);
    const status = answerGiven === null ? 'skipped' : q.is_correct ? 'right' : 'wrong';
    const timeTakenMs = q.time_taken_ms == null ? 0 : Number(q.time_taken_ms);
    return {
      id: Number(q.id),
      position: Number(q.position),
      type: q.type,
      sum: formatSum(q.type, q.numbers),
      rightAnswer: formatNumberText(q.answer) ?? '',
      answerGiven,
      status,
      timeTakenMs,
    };
  });

  const slowIds = new Set(
    items
      .filter((q) => q.timeTakenMs > 0)
      .sort((a, b) => b.timeTakenMs - a.timeTakenMs || a.position - b.position)
      .slice(0, 3)
      .map((q) => q.id),
  );

  const byType = QUESTION_TYPES.map((type) => {
    const ofType = items.filter((q) => q.type === type);
    return ofType.length === 0
      ? null
      : {
          type,
          label: TYPE_LABELS[type],
          right: ofType.filter((q) => q.status === 'right').length,
          total: ofType.length,
        };
  }).filter(Boolean);

  return {
    attempt: {
      id: Number(attempt.id),
      assessmentId: Number(attempt.assessment_id),
      assessmentName: attempt.assessment_name,
      studentId: Number(attempt.student_id),
      studentName: attempt.student_name,
      level,
      levelName: levelName(level),
      score: attempt.score == null ? 0 : Number(attempt.score),
      outOf: items.length,
      accuracyPercent: attempt.accuracy_percent == null ? null : Number(attempt.accuracy_percent),
      timeTakenSeconds: attempt.time_taken_seconds == null ? null : Number(attempt.time_taken_seconds),
      rank,
      rankWords: `Rank ${rank} in ${levelName(level)}`,
    },
    byType,
    questions: items.map((q) => ({ ...q, slow: slowIds.has(q.id) })),
  };
}

// ---- End time, Close early and auto-submit (app #19, AD-12) ----------------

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

/**
 * When a started attempt is handed in automatically: start + the time limit.
 * The end time does not cut it short (AD-12): a student who started before
 * the end keeps their full minutes. ATTEMPT_DEADLINE_SQL is the same rule
 * for the clock's bulk auto-submit; keep the two in step.
 */
export function attemptDeadline({ startedAt, minutes }) {
  return new Date(new Date(startedAt).getTime() + Number(minutes) * 60_000);
}

/** attemptDeadline as SQL. Needs `at` (attempts) and `t` (assessments) in the query. */
export const ATTEMPT_DEADLINE_SQL = `(at.started_at + make_interval(mins => t.time_limit_minutes::int))`;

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
