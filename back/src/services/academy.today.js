// AOS26: what the Academy app's Home points at today (D-95): students to check
// on, Assessments that close today with somebody still to take them, and today's
// exams. Pure: the rows come from models/academyToday.model.js.

import { formatSlot } from './competition.rules.js';
import { levelName } from './question.rules.js';
import { shownPercent } from '../utils/percent.js';

/** A fall of this many points in accuracy is worth a look. */
export const FALL_POINTS = 15;
const SHOWN = 10;

const average = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** Why one student needs a look, from their latest tests, newest first; or null. */
function reasonFor(tests) {
  const firstTaken = tests.findIndex((t) => t.taken);
  const missed = firstTaken === -1 ? tests.length : firstTaken;
  if (missed >= 2) return { kind: 'missed', size: missed, words: `Missed the last ${missed} tests` };

  const marks = tests.filter((t) => t.taken && t.accuracy !== null).map((t) => Number(t.accuracy));
  if (marks.length < 4) return null; // two to compare with two
  const [now, before] = [average(marks.slice(0, 2)), average(marks.slice(2))];
  const fall = before - now;
  if (fall < FALL_POINTS) return null;
  return {
    kind: 'fallen',
    size: fall,
    words: `Accuracy down from ${shownPercent(before)}% to ${shownPercent(now)}%`,
  };
}

/**
 * rows = each active student's latest tests, newest first inside a student:
 * { student_id, name, level, taken, accuracy }. Students who missed come first,
 * then the ones who fell the most.
 */
export function studentsToCheck(rows) {
  const byStudent = new Map();
  for (const r of rows) {
    const id = Number(r.student_id);
    if (!byStudent.has(id)) byStudent.set(id, { id, name: r.name, level: Number(r.level), tests: [] });
    byStudent.get(id).tests.push(r);
  }
  const found = [...byStudent.values()]
    .map((s) => ({ ...s, reason: reasonFor(s.tests) }))
    .filter((s) => s.reason)
    .sort(
      (a, b) =>
        (a.reason.kind === 'missed' ? 0 : 1) - (b.reason.kind === 'missed' ? 0 : 1) ||
        b.reason.size - a.reason.size ||
        a.name.localeCompare(b.name) ||
        a.id - b.id,
    );
  return {
    total: found.length,
    students: found.slice(0, SHOWN).map((s) => ({
      id: s.id,
      name: s.name,
      level: s.level,
      levelName: levelName(s.level),
      reason: s.reason.kind,
      reasonWords: s.reason.words,
    })),
  };
}

/** The body of GET /api/academy/home/today. */
export function homeToday({ tests, closing, exams }) {
  const byCompetition = new Map();
  for (const e of exams) {
    const id = Number(e.competition_id);
    if (!byCompetition.has(id)) byCompetition.set(id, { competitionId: id, name: e.name, slots: [] });
    byCompetition
      .get(id)
      .slots.push({ slot: Number(e.slot), slotLabel: formatSlot(Number(e.slot)), students: e.students });
  }
  return {
    studentsToCheck: studentsToCheck(tests),
    closingToday: closing.map((t) => ({
      assessmentId: Number(t.id),
      name: t.name,
      endsAt: t.ends_at,
      notTaken: t.not_taken,
    })),
    examsToday: [...byCompetition.values()],
  };
}

// ---- Exam day (one Competition's page) -----------------------------------------

export const EXAM_DAY_WORDS = {
  waiting: 'Not open yet',
  not_started: 'Not started yet',
  taking: 'Taking it now',
  handed_in: 'Handed in',
  absent: 'Absent',
};

/** Where one paid student is on the exam day. `row` has attempt_status. */
export function examDayStatus(row, { slotStart, slotEnd }, now) {
  if (row.attempt_status === 'started') return 'taking';
  if (row.attempt_status) return 'handed_in';
  if (now < slotStart) return 'waiting';
  return now < slotEnd ? 'not_started' : 'absent';
}
