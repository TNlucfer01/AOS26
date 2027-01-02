// AOS26: Pure competition rules (no HTTP, no SQL).
// Shared by controllers, the competition clock, and fast unit tests (#8, #15, #16).

import { AppError } from '../utils/httpError.js';
import { dateToIstDayHour, dayWords, istHourToDate } from '../utils/indiaTime.js';

const PAD = (n) => String(n).padStart(2, '0');

export function formatSlot(hour) {
  return `${PAD(hour)}:00–${PAD(hour + 1)}:00`;
}

/** One-hour slots from `fromHour` (inclusive) to `toHour` (exclusive). */
export function slotsForWindow(fromHour, toHour) {
  if (!Number.isInteger(fromHour) || !Number.isInteger(toHour) || toHour <= fromHour) return [];
  const slots = [];
  for (let h = fromHour; h < toHour; h++) {
    slots.push({ hour: h, label: formatSlot(h) });
  }
  return slots;
}

export function slotsFromCompetition(comp) {
  const start = dateToIstDayHour(comp.exam_opens_at ?? comp.examOpensAt);
  const end = dateToIstDayHour(comp.exam_closes_at ?? comp.examClosesAt);
  return slotsForWindow(start.hour, end.hour);
}

// ---- Registration (glossary): one entry in one Slot ---------------------------
//
// Whether a registration may be made, moved, withdrawn or paid for now is in
// services/competition.standing.js.

/**
 * SQL for a Registration's Level (D-60): the student's Level now while
 * registration is open, and the Level locked for the Paper and the rank after
 * that. Every list, filter and Paper reads it from here, never `r.level`
 * alone. Needs `r` (registrations), `s` (students) and `c` (competitions).
 */
export const REGISTRATION_LEVEL_SQL = `(CASE WHEN c.status IN ('draft', 'registration_open') THEN s.level ELSE r.level END)`;

/** The Slot asked for, refused when the competition has no such Slot. */
export function assertSlot(comp, slot) {
  if (!slotsFromCompetition(comp).some((s) => s.hour === slot)) {
    throw new AppError(400, 'INVALID_SLOT', 'Choose a valid exam slot.', 'slot');
  }
  return slot;
}

/** The entries of a register request, checked: [{ studentId, slot }]. */
export function registrationEntries(comp, items) {
  if (!Array.isArray(items) || !items.length) {
    throw new AppError(400, 'REQUIRED', 'Pick at least one student.', 'registrations');
  }
  const entries = items.map((item) => {
    const studentId = Number(item?.studentId);
    if (!Number.isInteger(studentId)) throw new AppError(400, 'REQUIRED', 'Choose a student.', 'studentId');
    return { studentId, slot: assertSlot(comp, Number(item.slot)) };
  });
  if (new Set(entries.map((e) => e.studentId)).size !== entries.length) {
    throw new AppError(400, 'INVALID', 'Each student can be registered once.', 'registrations');
  }
  return entries;
}

/**
 * New exam hours must keep every Slot a student is already registered in,
 * paid or not. Otherwise that student could never sit the exam.
 * @param {number[]} heldSlots the Slot of each registration
 */
export function assertSlotsKept(newTimes, heldSlots) {
  const kept = slotsFromCompetition(newTimes).map((s) => s.hour);
  const lost = heldSlots.filter((h) => !kept.includes(h));
  if (!lost.length) return;
  const slots = [...new Set(lost)].sort((a, b) => a - b);
  const who = lost.length === 1 ? '1 student is' : `${lost.length} students are`;
  throw new AppError(
    409,
    'SLOTS_TAKEN',
    `${who} registered in ${slots.map(formatSlot).join(', ')}. Keep ${slots.length === 1 ? 'that slot' : 'those slots'}, or move them first.`,
    slots[0] < (kept[0] ?? 24) ? 'fromHour' : 'toHour',
  );
}

/**
 * Validates competition form input (S-16, #8).
 * Returns { errors, value } where errors is a field -> message map.
 */
export function validateCompetitionInput(b = {}, now = new Date()) {
  const errors = {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) errors.name = 'Enter a competition name.';
  else if (name.length > 120) errors.name = 'Name must be 120 characters or less.';

  const description = typeof b.description === 'string' && b.description.trim() ? b.description.trim() : null;
  if (description && description.length > 1000)
    errors.description = 'Description must be 1000 characters or less.';

  const questionCount = Number(b.questionCount ?? 100);
  if (!Number.isInteger(questionCount) || questionCount < 1 || questionCount > 500) {
    errors.questionCount = 'Enter a whole number between 1 and 500.';
  }

  const examDay = typeof b.examDay === 'string' ? b.examDay.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(examDay)) {
    errors.examDay = 'Choose a valid exam day.';
  }

  const fromHour = Number(b.fromHour);
  const toHour = Number(b.toHour);
  if (!Number.isInteger(fromHour) || fromHour < 0 || fromHour > 22) {
    errors.fromHour = 'Choose a whole start hour (00:00 to 22:00).';
  }
  if (!Number.isInteger(toHour) || toHour < 1 || toHour > 23) {
    errors.toHour = 'Choose a whole end hour (01:00 to 23:00).';
  } else if (Number.isInteger(fromHour) && toHour <= fromHour) {
    errors.toHour = 'Exam must close after it opens.';
  }

  let examOpensAt = null;
  let examClosesAt = null;
  if (!errors.examDay && !errors.fromHour && !errors.toHour) {
    examOpensAt = istHourToDate(examDay, fromHour);
    examClosesAt = istHourToDate(examDay, toHour);
    if (Number.isNaN(examOpensAt.getTime()) || Number.isNaN(examClosesAt.getTime())) {
      errors.examDay = 'Choose a valid exam day.';
    } else if (examOpensAt <= now) {
      errors.fromHour = 'Exam must open in the future.';
    }
  }

  const timeLimitMinutes = Number(b.timeLimitMinutes);
  if (!Number.isInteger(timeLimitMinutes) || timeLimitMinutes < 1 || timeLimitMinutes > 60) {
    errors.timeLimitMinutes = 'Time limit must be between 1 and 60 minutes.';
  }

  const seats = Number(b.seats);
  if (!Number.isInteger(seats) || seats < 1 || seats > 100000) {
    errors.seats = 'Enter at least 1 seat.';
  }

  const feePerStudentPaise = Number(b.feePerStudentPaise ?? 0);
  if (!Number.isInteger(feePerStudentPaise) || feePerStudentPaise < 0) {
    errors.feePerStudentPaise = 'Fee cannot be negative.';
  }

  // When results go out by themselves (D-104): empty means the Owner releases them
  // after the exam. Not sent at all (an older website) leaves it as it is.
  let resultsReleaseAt = b.resultsReleaseAt || null;
  if (b.resultsReleaseAt === undefined) resultsReleaseAt = undefined;
  else if (resultsReleaseAt !== null) {
    const at = new Date(resultsReleaseAt);
    if (Number.isNaN(at.getTime())) errors.resultsReleaseAt = 'Choose a valid date and time.';
    else if (examClosesAt && at <= examClosesAt) {
      errors.resultsReleaseAt = 'Results can only go out after the exam ends.';
    } else resultsReleaseAt = at.toISOString();
  }

  return {
    errors,
    value: {
      name,
      description,
      questionCount,
      examDay,
      fromHour,
      toHour,
      examOpensAt: examOpensAt?.toISOString() ?? null,
      examClosesAt: examClosesAt?.toISOString() ?? null,
      timeLimitMinutes,
      seats,
      feePerStudentPaise,
      resultsReleaseAt,
    },
  };
}

/**
 * Deadline for a student's attempt (#15, D-66):
 * earlier of (startedAt + timeLimitMinutes) and slotEndAt.
 */
export function computeAttemptDeadline({ startedAt, timeLimitMinutes, slotEndAt }) {
  const startMs = new Date(startedAt).getTime();
  const limitMs = startMs + timeLimitMinutes * 60_000;
  const slotEndMs = new Date(slotEndAt).getTime();
  return new Date(Math.min(limitMs, slotEndMs));
}

/**
 * Absent (glossary, D-71): a paid Student with no attempt at all.
 * A Student who started and is still inside the exam is not Absent.
 */
export function isAbsent(attemptId) {
  return attemptId === null || attemptId === undefined;
}

/**
 * What a result is marked out of: the questions on the student's own Paper.
 * That is the question count, unless the bank ran short at the draw (D-79).
 */
export function markedOutOf(row, comp) {
  return Number(row.paper_length) || Number(comp.question_count);
}

/**
 * Ranks marked attempts within a single level across all slots (#16, D-67):
 * higher score first -> lower timeTakenSeconds first -> shared rank on ties.
 * Absent students (no score / not submitted) get rankInLevel: null.
 * Returns a Map<id, rankInLevel>.
 */
export function rankLevelAttempts(attempts) {
  const sat = attempts
    .filter((a) => a.score !== null && a.score !== undefined)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (a.timeTakenSeconds ?? 0) - (b.timeTakenSeconds ?? 0);
    });

  const ranks = new Map();
  let lastScore = null;
  let lastTime = null;
  let currentRank = 0;

  sat.forEach((a, idx) => {
    const time = a.timeTakenSeconds ?? 0;
    if (a.score !== lastScore || time !== lastTime) {
      currentRank = idx + 1;
      lastScore = a.score;
      lastTime = time;
    }
    ranks.set(a.id, currentRank);
  });

  for (const a of attempts) {
    if (!ranks.has(a.id)) ranks.set(a.id, null);
  }
  return ranks;
}

/**
 * Exam details message sent when a competition registration is paid (#12, #13, D-52),
 * and again, with `changed`, when its exam day or Slot changes after that.
 */
export function formatExamDetailsMessage({ studentName, competitionName, examDay, slot, changed = false }) {
  const slotText = formatSlot(slot);
  return {
    subject: `${competitionName} — Exam details${changed ? ' changed' : ''}`,
    text:
      `Hello,\n\n` +
      (changed
        ? `The exam details for ${studentName} in ${competitionName} have changed. Please use these:\n`
        : `${studentName} is confirmed for ${competitionName}.\n`) +
      `Date: ${dayWords(`${examDay}T00:00:00+05:30`)}\n` +
      `Your slot: ${slotText}\n\n` +
      `Please log in to the Student app during your slot to take the exam.\n\n` +
      `Markitech`,
  };
}

/** Says only that they are out: the student may be Absent, with no marks. */
export function formatResultsMessage({ studentName, competitionName }) {
  return {
    subject: `${competitionName} results are out`,
    text:
      `Hello,\n\n` +
      `The results of ${competitionName} are out. See ${studentName}'s result in the Student app.\n\n` +
      `Markitech`,
  };
}
