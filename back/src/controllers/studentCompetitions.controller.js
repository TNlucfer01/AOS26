// AOS26: Competitions in the Student app (#15, #17): the list, sitting the exam and
// the result.

import { idParam } from '../utils/validate.js';
import { studentOf } from '../middlewares/auth.js';
import {
  saveAnswer,
  startAttempt,
  studentCompetitions,
  studentResult,
  submitAttempt,
} from '../services/competition.attempt.js';
import { competitionOr404 } from './competitionOr404.js';

/** GET /competitions -> { competitions }, the latest Slot first (student app #23). */
export async function listStudentCompetitions(req, res) {
  res.json({ competitions: await studentCompetitions({ studentId: studentOf(req) }) });
}

export async function startStudentAttempt(req, res) {
  const { now } = req; // the time this request brought the Competition up to date
  const competitionId = idParam(req.params.id, 'competition');
  res.json(await startAttempt({ competitionId, studentId: studentOf(req), body: req.body ?? {}, now }));
}

export async function saveStudentAnswer(req, res) {
  const { now } = req; // the time this request brought the Competition up to date
  const competitionId = idParam(req.params.id, 'competition');
  res.json(await saveAnswer({ competitionId, studentId: studentOf(req), body: req.body ?? {}, now }));
}

export async function submitStudentAttempt(req, res) {
  const { now } = req; // the time this request brought the Competition up to date
  const competitionId = idParam(req.params.id, 'competition');
  res.json(await submitAttempt({ competitionId, studentId: studentOf(req), body: req.body ?? {}, now }));
}

export async function studentResults(req, res) {
  const competition = await competitionOr404(idParam(req.params.id, 'competition'));
  res.json({ result: await studentResult({ competition, studentId: studentOf(req) }) });
}
