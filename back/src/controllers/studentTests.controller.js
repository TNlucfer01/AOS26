// AOS26: the Student app's Home and Tests tab (student app #6).
//
//   GET /api/student/tests -> { student, toTake, finished }
//
// One answer for both tabs, so they always agree. toTake is in the order to
// take them; finished is newest first and holds Missed ones too. No rank
// (SD-9) and no questions: before Start the app only learns how many.
// A test's id here is the id of the student's Attempt.

import { AppError } from '../utils/httpError.js';
import { studentOf } from '../middlewares/auth.js';
import { studentLoginStore } from '../models/studentLogin.model.js';
import { studentAttemptStore } from '../models/studentAttempt.model.js';
import { publicStudent } from './studentAuth.controller.js';

const num = (v) => (v == null ? null : Number(v));

function toTakeOut(r) {
  return {
    id: Number(r.id),
    name: r.name,
    questionCount: num(r.question_count),
    minutes: Number(r.time_limit_minutes),
    endsAt: r.ends_at ?? null,
    // Set once the student has pressed Start: when their minutes are up.
    deadline: r.deadline ?? null,
  };
}

function finishedOut(r) {
  const missed = r.list === 'missed';
  return {
    id: Number(r.id),
    name: r.name,
    missed,
    // When it was handed in; for a Missed one, when it ended.
    endedAt: (missed ? r.closed_at : r.submitted_at) ?? null,
    score: missed ? null : num(r.score),
    outOf: num(r.question_count),
    timeTakenSeconds: missed ? null : num(r.time_taken_seconds),
  };
}

export async function listTests(req, res) {
  const studentId = studentOf(req);
  const [student, rows] = await Promise.all([
    studentLoginStore.findById(studentId),
    studentAttemptStore.listForStudent(studentId),
  ]);
  if (!student) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({
    student: publicStudent(student),
    toTake: rows.filter((r) => r.list === 'to_take').map(toTakeOut),
    finished: rows.filter((r) => r.list !== 'to_take').map(finishedOut),
  });
}
