// AOS26: M10 Competitions for the Owner website. The Academy app's are in
// academyCompetitions.controller.js, the Student app's in
// studentCompetitions.controller.js.

import { AppError } from '../utils/httpError.js';
import { dateToIstDayHour } from '../utils/indiaTime.js';
import { idParam } from '../utils/validate.js';
import { academyParam, choiceParam, levelParam, pickedIds, searchParam } from '../utils/listParams.js';
import { paidInput } from '../utils/paymentInput.js';
import { competitionStore } from '../models/competition.model.js';
import { cancelRazorpayLinks } from '../models/payment.model.js';
import {
  assertCompetitionCan,
  competitionActions,
  competitionStatusLine,
  isAfterExam,
} from '../services/competition.standing.js';
import {
  isAbsent,
  markedOutOf,
  registrationEntries,
  slotsFromCompetition,
  validateCompetitionInput,
} from '../services/competition.rules.js';
import { openRegistration, setRelease } from '../services/competition.lifecycle.js';
import { sendCompetitionExamDetails, sendRegistrationOpened } from '../services/competition.messages.js';
import { registerEntries } from '../services/competition.register.js';
import { levelName } from '../services/question.rules.js';
import { COMPETITION_STATUS_WORDS, wordsFor } from '../services/words.js';
import { competitionOr404 } from './competitionOr404.js';
import { percentOf } from '../utils/percent.js';

const COMP_STATUSES = ['draft', 'registration_open', 'exam_live', 'marked', 'results_released'];

function competitionOut(row) {
  const start = dateToIstDayHour(row.exam_opens_at);
  const end = dateToIstDayHour(row.exam_closes_at);
  const seatsUsed = Number(row.seats_used ?? 0);
  const paidCount = Number(row.paid_count ?? 0);
  const satCount = Number(row.sat_count ?? 0);
  return {
    id: Number(row.id),
    code: row.public_code,
    name: row.name,
    description: row.description,
    questionCount: Number(row.question_count ?? 100),
    examDay: start.day,
    fromHour: start.hour,
    toHour: end.hour,
    examOpensAt: row.exam_opens_at,
    examClosesAt: row.exam_closes_at,
    slots: slotsFromCompetition(row),
    insideCount: Number(row.inside_count ?? 0),
    shortPapers: Number(row.short_paper_count ?? 0),
    timeLimitMinutes: Number(row.time_limit_minutes),
    seats: Number(row.seats),
    seatsUsed,
    paidCount,
    unpaidCount: Number(row.unpaid_count ?? 0),
    receivedPaise: Number(row.received_paise ?? 0),
    satCount,
    absentCount: Math.max(0, paidCount - satCount - Number(row.inside_count ?? 0)),
    feePerStudentPaise: Number(row.fee_per_student_paise),
    resultsReleaseAt: row.results_release_at,
    resultsReleasedAt: row.results_released_at,
    status: row.status,
    statusWords: wordsFor(COMPETITION_STATUS_WORDS, row.status),
    // The longer line for its own page, what may be done now, and which half of
    // the page to show: the website never works these out itself (D-70, D-74).
    statusLine: competitionStatusLine(row),
    actions: competitionActions(row),
    afterExam: isAfterExam(row),
    createdAt: row.created_at,
  };
}

function registrationOut(row) {
  return {
    id: Number(row.id),
    competitionId: Number(row.competition_id),
    studentId: Number(row.student_id),
    studentName: row.student_name,
    rollNo: row.roll_no,
    academyId: Number(row.academy_id),
    academyName: row.academy_name,
    level: Number(row.level),
    slot: Number(row.slot),
    paid: Boolean(row.paid),
    paymentId: row.payment_id ? Number(row.payment_id) : null,
    registeredAt: row.registered_at,
    attemptStatus: row.attempt_status ?? null,
    score: row.score ?? null,
    timeTakenSeconds: row.time_taken_seconds ?? null,
    rankInLevel: row.rank_in_level ?? null,
  };
}

function validateOrThrow(body) {
  const { errors, value } = validateCompetitionInput(body);
  const firstField = Object.keys(errors)[0];
  if (firstField) {
    throw new AppError(400, 'INVALID', errors[firstField], firstField);
  }
  return value;
}

export async function listCompetitions(req, res) {
  const rows = await competitionStore.list({
    search: searchParam(req.query),
    status: choiceParam(req.query.status, COMP_STATUSES),
  });
  res.json({ competitions: rows.map(competitionOut) });
}

export async function getCompetition(req, res) {
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  res.json({ competition: competitionOut(comp) });
}

export async function createCompetition(req, res) {
  const input = validateOrThrow(req.body);
  const comp = await competitionStore.create(input);
  res.status(201).json({ competition: competitionOut(comp) });
}

export async function updateCompetition(req, res) {
  const id = idParam(req.params.id, 'competition');
  const input = validateOrThrow(req.body);
  // The store re-checks the bank under its lock if the count goes up (D-79).
  const { competition, toTell, nowPaid } = await competitionStore.update(id, input);
  // The exam day changed: families told the old day get the new one.
  for (const reg of toTell) {
    await sendCompetitionExamDetails(competition, reg, { changed: true }).catch(() => {});
  }
  // The fee became 0, so these entries are paid now (#206): their first message.
  for (const reg of nowPaid) await sendCompetitionExamDetails(competition, reg).catch(() => {});
  res.json({ competition: competitionOut(competition) });
}

export async function deleteCompetition(req, res) {
  const id = idParam(req.params.id, 'competition');
  assertCompetitionCan(await competitionOr404(id), 'deleteDraft');
  // Deletes only a draft, so one opened just now is kept: then this refuses it.
  if (!(await competitionStore.removeDraft(id))) {
    assertCompetitionCan(await competitionOr404(id), 'deleteDraft');
  }
  res.status(204).end();
}

export async function openCompetition(req, res) {
  const id = idParam(req.params.id, 'competition');
  // Status, date and bank are checked together under the bank lock (D-59, D-79).
  const updated = await openRegistration(id);
  // Not awaited: registration is open, however slow Google is with the alerts.
  sendRegistrationOpened(updated);
  res.json({ competition: competitionOut(updated) });
}

export async function listRegistrations(req, res) {
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  const slot = req.query.slot === undefined || req.query.slot === '' ? undefined : Number(req.query.slot);
  const paid = req.query.paid === 'true' ? true : req.query.paid === 'false' ? false : undefined;
  // Every filter but the Slot, so the Slot filter (S-17) can show how many
  // students each choice would give, whichever one is picked now.
  const inAnySlot = await competitionStore.listRegistrations(id, {
    search: searchParam(req.query),
    academyId: academyParam(req.query),
    level: levelParam(req.query),
    paid,
  });
  const slotCounts = {};
  for (const s of slotsFromCompetition(comp)) slotCounts[s.hour] = 0;
  for (const r of inAnySlot) slotCounts[r.slot] = (slotCounts[r.slot] ?? 0) + 1;
  const rows = Number.isInteger(slot) ? inAnySlot.filter((r) => Number(r.slot) === slot) : inAnySlot;

  res.json({
    registrations: rows.map(registrationOut),
    slotCounts,
    updatedAt: new Date().toISOString(),
  });
}

export async function registerStudentsOwner(req, res) {
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  const created = await registerEntries(comp, registrationEntries(comp, req.body?.registrations));
  res.status(201).json({ count: created.length });
}

export async function markRegistrationsPaid(req, res) {
  const id = idParam(req.params.id, 'competition');
  const regIds = pickedIds(req.body?.registrationIds, {
    message: 'Select at least one unpaid registration.',
    field: 'registrationIds',
  });
  const paid = paidInput(req.body);
  const { comp, regs, oldLinkIds } = await competitionStore.markRegistrationsPaid(id, regIds, {
    ...paid,
    ownerId: req.user.id,
  });
  await cancelRazorpayLinks(oldLinkIds);
  for (const r of regs) {
    await sendCompetitionExamDetails(comp, r).catch(() => {});
  }
  res.json({ paidCount: regs.length });
}

export async function withdrawRegistrationOwner(req, res) {
  const id = idParam(req.params.id, 'competition');
  const regId = idParam(req.params.regId, 'registration');
  await cancelRazorpayLinks(await competitionStore.withdrawRegistration(id, regId));
  res.status(204).end();
}

export async function getRegistrationPaper(req, res) {
  const id = idParam(req.params.id, 'competition');
  const regId = idParam(req.params.regId, 'registration');
  await competitionOr404(id);
  const { registration, questions } = await competitionStore.getRegistrationPaper(id, regId);
  res.json({
    registration: registrationOut(registration),
    accuracyPercent: registration.score === null ? null : percentOf(registration.score, questions.length),
    questions: questions.map((q) => ({
      id: Number(q.id),
      position: q.position,
      type: q.type,
      numbers: q.numbers,
      answer: Number(q.answer),
      answerGiven: q.answer_given === null ? null : Number(q.answer_given),
      isCorrect: q.is_correct,
      timeTakenMs: q.time_taken_ms,
    })),
  });
}

export async function listResultsOwner(req, res) {
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  const minMarks =
    req.query.minMarks === undefined || req.query.minMarks === '' ? undefined : Number(req.query.minMarks);
  const rows = await competitionStore.listResults(id, {
    search: searchParam(req.query),
    level: levelParam(req.query),
    academyId: academyParam(req.query),
    minMarks: Number.isInteger(minMarks) && minMarks >= 0 ? minMarks : undefined,
  });
  res.json({
    competition: competitionOut(comp),
    results: rows.map((r) => ({
      registrationId: Number(r.registration_id),
      studentId: Number(r.student_id),
      studentName: r.student_name,
      rollNo: r.roll_no,
      academyId: Number(r.academy_id),
      academyName: r.academy_name,
      level: Number(r.level),
      slot: Number(r.slot),
      attemptId: r.attempt_id ? Number(r.attempt_id) : null,
      absent: isAbsent(r.attempt_id),
      score: r.score,
      outOf: markedOutOf(r, comp),
      timeTakenSeconds: r.time_taken_seconds,
      rankInLevel: r.rank_in_level,
    })),
  });
}

export async function releaseResults(req, res) {
  const id = idParam(req.params.id, 'competition');
  const at = req.body?.at;
  if (at !== 'now') {
    const parsed = new Date(at);
    if (!at || Number.isNaN(parsed.getTime()) || parsed <= new Date()) {
      throw new AppError(400, 'INVALID_DATE', 'Choose "now" or a future date and time.', 'at');
    }
  }
  const comp = await setRelease(id, at);
  res.json({ competition: competitionOut(comp) });
}

export async function printCertificates(req, res) {
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  assertCompetitionCan(comp, 'certificates');
  const minMarks =
    req.body?.minMarks === undefined || req.body?.minMarks === '' ? undefined : Number(req.body.minMarks);
  const rows = await competitionStore.listResults(id, {
    level: levelParam(req.body),
    academyId: academyParam(req.body),
    minMarks: Number.isInteger(minMarks) && minMarks >= 0 ? minMarks : undefined,
  });
  const marked = rows.filter((r) => r.attempt_id && r.attempt_status === 'marked');
  if (!marked.length) {
    throw new AppError(409, 'NO_RESULTS', 'No results to print.');
  }
  await competitionStore.ensureCertificates(
    id,
    marked.map((m) => m.attempt_id),
  );
  const { day } = dateToIstDayHour(comp.exam_opens_at);
  res.json({
    competition: { id: Number(comp.id), name: comp.name, examDay: day },
    certificates: marked.map((m) => ({
      attemptId: Number(m.attempt_id),
      studentName: m.student_name,
      academyName: m.academy_name,
      level: Number(m.level),
      levelName: levelName(Number(m.level)),
      rankInLevel: m.rank_in_level,
      score: m.score,
      outOf: markedOutOf(m, comp),
      competitionName: comp.name,
      date: day,
    })),
  });
}
