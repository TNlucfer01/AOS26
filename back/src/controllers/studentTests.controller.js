// AOS26: the Student app's Home and Tests tab (student app #6).
//
//   GET  /api/student/tests -> { student, toTake, finished, levels, limited }
//   POST /api/student/tests/:id/start { phoneKey, takeOver? } -> { test, questions }
//        (student app #7; takeOver false = only if this phone still holds it, #11)
//   PUT  /api/student/tests/:id/answers/:questionId { phoneKey, answer, timeTakenMs?, secondsLeft? }
//        (answer null = Skip, student app #8; secondsLeft = what the
//        timer said when it was given, for one sent late, student app #10)
//   POST /api/student/tests/:id/answers { phoneKey, answers: [{ questionId, answer, timeTakenMs?, secondsLeft? }] }
//        -> { results: [{ ok, error? }] }, one for each answer in the same order
//        (all that wait on the phone, 100 at most, student app #58)
//   POST /api/student/tests/:id/hand-in { phoneKey, secondsLeft? } -> { marks }
//   GET  /api/student/month -> { month } (this month in Progress, for a parent, D-95)
//   GET  /api/student/tests/:id -> { marks, rightAnswers: { open, expectedAt }, questions }
//        (a handed-in test, student app #12)
//
// GET is one answer for both tabs, so they always agree. toTake is in the order to
// take them; finished is newest first and holds Missed ones too. No rank
// (SD-9) and no questions: before Start the app only learns how many. levels is
// the Level history, newest first, for Progress (student app #22).
// limited says why the login can open so little now, or null (student app #25).
// phoneKey is the random key each phone makes: the phone that opened a test
// last holds it, and another one gets TEST_MOVED (SD-11).
// A test's id here is the id of the student's Attempt.
// Only GET :id says if an answer was right, and it holds the right answers only
// once the test has ended for everyone (SD-14).

import { AppError } from '../utils/httpError.js';
import { studentOf } from '../middlewares/auth.js';
import { studentStore } from '../models/student.model.js';
import { studentLoginStore } from '../models/studentLogin.model.js';
import { studentAttemptStore } from '../models/studentAttempt.model.js';
import { sumTypesOut, sumTypeStore } from '../models/sumTypes.model.js';
import { limitedWords } from '../services/student.access.js';
import { monthReport, monthStarts } from '../services/student.month.js';
import { isAnswer, levelName } from '../services/question.rules.js';
import { questionResult } from '../services/academy.assessment.js';
import {
  attemptMarks,
  handInAttempt,
  saveAnswer as saveAttemptAnswer,
  saveAnswers as saveAttemptAnswers,
  startAttempt,
} from '../services/assessment.attempt.js';
import { answerList, answerReplies } from '../services/answering.js';
import { idParam, requiredText, wholeNumber } from '../utils/validate.js';
import { publicStudent } from './studentAuth.controller.js';
import { averagePercent, shownPercent } from '../utils/percent.js';

const phoneKeyOf = (req) => requiredText(req.body?.phoneKey, 'phoneKey', { label: 'The phone key' });

const num = (v) => (v == null ? null : Number(v));

// The time left by the server's clock, so a wrong clock on the phone changes
// nothing.
const secondsLeft = (deadline, now) => Math.max(0, Math.floor((new Date(deadline) - now) / 1000));

function toTakeOut(r, now) {
  // It leaves the list by itself when the student's minutes are up, or when it ends.
  const until = r.deadline ?? r.ends_at;
  return {
    id: Number(r.id),
    name: r.name,
    questionCount: num(r.question_count),
    minutes: Number(r.time_limit_minutes),
    endsAt: r.ends_at ?? null,
    // Set once the student has pressed Start: when their minutes are up.
    deadline: r.deadline ?? null,
    secondsLeft: r.deadline ? secondsLeft(r.deadline, now) : null,
    // Where Continue opens (student app #9); null when only handing in is left.
    nextQuestion: r.deadline ? num(r.next_question) : null,
    // As for a Competition: until then the app needs no new list.
    secondsToChange: until ? Math.max(0, Math.ceil((new Date(until) - now) / 1000)) : null,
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
    accuracyPercent: missed ? null : shownPercent(r.accuracy_percent),
    timeTakenSeconds: missed ? null : num(r.time_taken_seconds),
    // The Level of its paper, for Progress (student app #21); it can be lower
    // than the student's Level now.
    levelName: levelName(Number(r.level)),
  };
}

/**
 * Every Level the student has had, newest first. The first one is from before
 * any change, so it starts when they joined. The academy's note stays out.
 */
function levelsOut(student, changes) {
  const at = (level, since) => ({ level: Number(level), levelName: levelName(Number(level)), since });
  return [
    ...changes.map((c) => at(c.to_level, c.created_at)),
    at(changes.at(-1)?.from_level ?? student.level, student.created_at),
  ];
}

export async function listTests(req, res) {
  const studentId = studentOf(req);
  const now = new Date();
  const [student, rows, changes] = await Promise.all([
    studentLoginStore.findById(studentId),
    studentAttemptStore.listForStudent(studentId),
    studentStore.levelHistory(studentId),
  ]);
  if (!student) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({
    student: publicStudent(student),
    toTake: rows.filter((r) => r.list === 'to_take').map((r) => toTakeOut(r, now)),
    finished: rows.filter((r) => r.list !== 'to_take').map(finishedOut),
    // Over every finished test, for Progress.
    averagePercent: averagePercent(rows.filter((r) => r.list === 'finished').map((r) => r.accuracy_percent)),
    levels: levelsOut(student, changes),
    limited: limitedWords(req.user.limitedTo),
  });
}

export async function startTest(req, res) {
  const now = new Date();
  const at = await startAttempt({
    studentId: studentOf(req),
    attemptId: idParam(req.params.id, 'test'),
    phoneKey: phoneKeyOf(req),
    takeOver: req.body.takeOver !== false,
    now,
  });
  res.json({
    test: {
      id: Number(at.id),
      name: at.name,
      level: Number(at.level),
      deadline: at.deadline,
      secondsLeft: secondsLeft(at.deadline, now),
    },
    questions: at.questions,
  });
}

/** One answer as the app sends it, for the question with this id. */
function readAnswer(questionId, { answer, timeTakenMs, secondsLeft }) {
  if (answer !== null && !isAnswer(answer)) {
    throw new AppError(400, 'INVALID', 'Enter a number.', 'answer');
  }
  return {
    questionId: idParam(questionId, 'question'),
    answer,
    timeTakenMs: timeTakenMs == null ? null : wholeNumber(timeTakenMs, 'timeTakenMs'),
    secondsLeft: secondsLeft == null ? null : wholeNumber(secondsLeft, 'secondsLeft'),
  };
}

export async function saveAnswer(req, res) {
  await saveAttemptAnswer({
    ...readAnswer(req.params.questionId, req.body ?? {}),
    studentId: studentOf(req),
    attemptId: idParam(req.params.id, 'test'),
    phoneKey: phoneKeyOf(req),
    now: new Date(),
  });
  res.json({ ok: true });
}

export async function saveAnswers(req, res) {
  const results = await saveAttemptAnswers({
    studentId: studentOf(req),
    attemptId: idParam(req.params.id, 'test'),
    phoneKey: phoneKeyOf(req),
    answers: answerList(req.body.answers, (a) => readAnswer(a.questionId, a)),
    now: new Date(),
  });
  res.json(answerReplies(results));
}

export async function handInTest(req, res) {
  const { secondsLeft } = req.body ?? {};
  const own = { studentId: studentOf(req), attemptId: idParam(req.params.id, 'test') };
  await handInAttempt({
    ...own,
    phoneKey: phoneKeyOf(req),
    secondsLeft: secondsLeft == null ? null : wholeNumber(secondsLeft, 'secondsLeft'),
    now: new Date(),
  });
  res.json({ marks: marksOut(await attemptMarks(own)) });
}

function marksOut(at) {
  const [score, outOf, answered] = [num(at.score) ?? 0, num(at.out_of) ?? 0, Number(at.answered)];
  return {
    id: Number(at.id),
    name: at.name,
    takenAt: at.submitted_at,
    // Time ran out, so the student didn't press Hand in.
    timeUp: at.status === 'auto_submitted',
    score,
    outOf,
    wrong: answered - score,
    skipped: outOf - answered,
    accuracyPercent: shownPercent(at.accuracy_percent) ?? 0,
    timeTakenSeconds: num(at.time_taken_seconds) ?? 0,
  };
}

export async function reviewTest(req, res) {
  const { attempt, questions, answersOpen, answersExpectedAt } = await studentAttemptStore.review(
    studentOf(req),
    idParam(req.params.id, 'test'),
    new Date(),
  );
  res.json({
    marks: marksOut(attempt),
    rightAnswers: { open: answersOpen, expectedAt: answersExpectedAt },
    questions: questions.map((q) => ({
      position: Number(q.position),
      type: q.type,
      numbers: q.numbers.map(Number),
      answerGiven: num(q.answer_given),
      result: questionResult(q),
      ...(answersOpen && { rightAnswer: Number(q.answer) }),
    })),
  });
}

/** How the student did since the 1st, for a parent to read in a few seconds (D-95). */
export async function thisMonth(req, res) {
  const studentId = studentOf(req);
  const [tests, changes, { rows }] = await Promise.all([
    studentAttemptStore.listForStudent(studentId),
    studentStore.levelHistory(studentId),
    sumTypeStore.forStudent(studentId, { since: monthStarts(req.now).thisMonth }),
  ]);
  res.json({ month: monthReport({ tests, types: sumTypesOut(rows), changes, now: req.now }) });
}
