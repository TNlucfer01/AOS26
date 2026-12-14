// AOS26: Pure competition rules (no HTTP, no SQL).
// Shared by controllers, the competition clock, and fast unit tests (#8, #15, #16).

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

/** Converts an IST day ('YYYY-MM-DD') and whole hour (0..23) to a UTC Date. */
export function istHourToDate(day, hour) {
  return new Date(`${day}T${PAD(hour)}:00:00+05:30`);
}

/** Extracts { day: 'YYYY-MM-DD', hour: number } in IST from a Date or ISO string. */
export function dateToIstDayHour(value) {
  const d = new Date(value);
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return {
    day: ist.toISOString().slice(0, 10),
    hour: ist.getUTCHours(),
  };
}

export function slotsFromCompetition(comp) {
  const start = dateToIstDayHour(comp.exam_opens_at ?? comp.examOpensAt);
  const end = dateToIstDayHour(comp.exam_closes_at ?? comp.examClosesAt);
  return slotsForWindow(start.hour, end.hour);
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
 * Exam details message sent when a competition registration is paid (#12, #13, D-52).
 */
export function formatExamDetailsMessage({ studentName, competitionName, examDay, slot }) {
  const slotText = formatSlot(slot);
  return {
    subject: `${competitionName} — Exam details`,
    text:
      `Hello,\n\n` +
      `${studentName} is confirmed for ${competitionName}.\n` +
      `Date: ${examDay}\n` +
      `Your slot: ${slotText}\n\n` +
      `Please log in to the Student app during your slot to take the exam.\n\n` +
      `Markitech`,
  };
}
