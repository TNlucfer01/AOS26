// AOS26: M10 Competitions controller (Owner, Academy, Student, and Cron).

import crypto from 'node:crypto';
import { inTransaction, query } from '../config/db.js';
import { config } from '../config/env.js';
import { academyOf } from '../middlewares/auth.js';
import { AppError } from '../utils/httpError.js';
import { idParam } from '../utils/validate.js';
import { paidInput } from '../utils/paymentInput.js';
import { LEVELS, levelName } from '../services/question.rules.js';
import { COMPETITION_STATUS_WORDS, wordsFor } from '../services/words.js';
import { competitionStore } from '../models/competition.model.js';
import { academyStore } from '../models/academy.model.js';
import { cancelRazorpayLinks, paymentStore } from '../models/payment.model.js';
import { openCompetitionFee, waitingFeePayments } from '../models/competitionPayment.model.js';
import { settleFromRazorpay } from '../services/paymentLink.service.js';
import {
  dateToIstDayHour,
  formatSlot,
  isAbsent,
  slotsFromCompetition,
  validateCompetitionInput,
} from '../services/competition.rules.js';
import {
  sendCompetitionExamDetails,
  tickCompetitions,
  tickCompetitionsSafely,
} from '../services/competition.clock.js';
import { razorpay, razorpayReady } from '../services/razorpay.service.js';
import { saveAnswer, startAttempt, studentResult, submitAttempt } from '../services/competition.attempt.js';

const COMP_STATUSES = ['draft', 'registration_open', 'exam_live', 'marked', 'results_released'];

function competitionOut(row) {
  const start = dateToIstDayHour(row.exam_opens_at);
  const end = dateToIstDayHour(row.exam_closes_at);
  const seatsUsed = Number(row.seats_used ?? 0);
  const paidCount = Number(row.paid_count ?? 0);
  const satCount = Number(row.sat_count ?? 0);
  const slots = slotsFromCompetition(row);
  // S-17 "Exam live · slot 10:00": the slot whose hour is running right now (IST).
  const nowIst = dateToIstDayHour(new Date());
  const liveSlotHour =
    row.status === 'exam_live' && nowIst.day === start.day && slots.some((s) => s.hour === nowIst.hour)
      ? nowIst.hour
      : null;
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
    slots,
    liveSlotHour,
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

/**
 * What a result is marked out of: the questions on the student's own Paper.
 * That is the question count, unless the bank ran short at the draw (D-79).
 */
function outOf(row, comp) {
  return Number(row.paper_length) || Number(comp.question_count);
}

async function competitionOr404(id) {
  const c = await competitionStore.findById(id);
  if (!c) throw new AppError(404, 'NOT_FOUND', 'No such competition.');
  return c;
}

// ---- Owner routes (#8, #9, #10, #11, #13, #16, #17, #18) ------------------

export async function listCompetitions(req, res) {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
  const status = COMP_STATUSES.includes(req.query.status) ? req.query.status : undefined;
  const rows = await competitionStore.list({ search, status });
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
  const comp = await competitionStore.update(id, input);
  res.json({ competition: competitionOut(comp) });
}

export async function deleteCompetition(req, res) {
  const id = idParam(req.params.id, 'competition');
  await competitionOr404(id);
  const deleted = await competitionStore.removeDraft(id);
  if (!deleted) {
    throw new AppError(409, 'NOT_DRAFT', 'Only draft competitions can be deleted.');
  }
  res.status(204).end();
}

export async function openCompetition(req, res) {
  const id = idParam(req.params.id, 'competition');
  // Status, date and bank are checked together under the bank lock (D-59, D-79).
  const updated = await competitionStore.openRegistration(id);
  res.json({ competition: competitionOut(updated) });
}

export async function listRegistrations(req, res) {
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  const level = req.query.level === undefined || req.query.level === '' ? undefined : Number(req.query.level);
  const slot = req.query.slot === undefined || req.query.slot === '' ? undefined : Number(req.query.slot);
  const paid = req.query.paid === 'true' ? true : req.query.paid === 'false' ? false : undefined;
  const rows = await competitionStore.listRegistrations(id, {
    search: typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '',
    academyId: req.query.academyId ? idParam(req.query.academyId, 'academy') : undefined,
    level: LEVELS.includes(level) ? level : undefined,
    slot: Number.isInteger(slot) ? slot : undefined,
    paid,
  });

  // Slot counts for S-17 filter dropdown.
  const slotCounts = {};
  for (const s of slotsFromCompetition(comp)) slotCounts[s.hour] = 0;
  for (const r of rows) slotCounts[r.slot] = (slotCounts[r.slot] ?? 0) + 1;

  res.json({
    registrations: rows.map(registrationOut),
    slotCounts,
    updatedAt: new Date().toISOString(),
  });
}

export async function registerStudentsOwner(req, res) {
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  const validSlots = new Set(slotsFromCompetition(comp).map((s) => s.hour));
  const items = Array.isArray(req.body?.registrations) ? req.body.registrations : [];
  if (!items.length) throw new AppError(400, 'REQUIRED', 'Pick at least one student.', 'registrations');
  const entries = items.map((item) => {
    const studentId = Number(item.studentId);
    const slot = Number(item.slot);
    if (!Number.isInteger(studentId)) throw new AppError(400, 'REQUIRED', 'Choose a student.', 'studentId');
    if (!validSlots.has(slot)) throw new AppError(400, 'INVALID_SLOT', 'Choose a valid exam slot.', 'slot');
    return { studentId, slot };
  });
  const created = await competitionStore.registerStudents(id, entries);
  if (comp.fee_per_student_paise === 0) {
    const all = await competitionStore.listRegistrations(id);
    const createdIds = new Set(created.map((c) => Number(c.id)));
    for (const r of all) {
      if (createdIds.has(Number(r.id))) {
        await sendCompetitionExamDetails(comp, r).catch(() => {});
      }
    }
  }
  res.status(201).json({ count: created.length });
}

export async function markRegistrationsPaid(req, res) {
  const id = idParam(req.params.id, 'competition');
  const regIds = Array.isArray(req.body?.registrationIds)
    ? req.body.registrationIds.map(Number).filter(Number.isInteger)
    : [];
  if (!regIds.length) {
    throw new AppError(400, 'REQUIRED', 'Select at least one unpaid registration.', 'registrationIds');
  }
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
  const comp = await competitionOr404(id);
  if (!['draft', 'registration_open'].includes(comp.status)) {
    throw new AppError(409, 'CLOSED', 'Cannot withdraw after registration has closed.');
  }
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
  const level = req.query.level === undefined || req.query.level === '' ? undefined : Number(req.query.level);
  const minMarks =
    req.query.minMarks === undefined || req.query.minMarks === '' ? undefined : Number(req.query.minMarks);
  const rows = await competitionStore.listResults(id, {
    search: typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '',
    level: LEVELS.includes(level) ? level : undefined,
    academyId: req.query.academyId ? idParam(req.query.academyId, 'academy') : undefined,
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
      outOf: outOf(r, comp),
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
  const comp = await competitionStore.setRelease(id, at);
  res.json({ competition: competitionOut(comp) });
}

export async function printCertificates(req, res) {
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  const level = req.body?.level === undefined || req.body?.level === '' ? undefined : Number(req.body.level);
  const minMarks =
    req.body?.minMarks === undefined || req.body?.minMarks === '' ? undefined : Number(req.body.minMarks);
  const rows = await competitionStore.listResults(id, {
    level: LEVELS.includes(level) ? level : undefined,
    academyId: req.body?.academyId ? idParam(req.body.academyId, 'academy') : undefined,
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
      outOf: outOf(m, comp),
      competitionName: comp.name,
      date: day,
    })),
  });
}

// ---- Academy routes (#10, #11, #12, #17; Academy app #13) -----------------

/**
 * One competition as the Academy app sees it (app #13): date, fee, seats
 * left and status, and this academy's own entries. No other academy's
 * counts or money.
 */
function academyCompetitionOut(row) {
  const start = dateToIstDayHour(row.exam_opens_at);
  const end = dateToIstDayHour(row.exam_closes_at);
  const seats = Number(row.seats);
  const seatsUsed = Number(row.seats_used ?? 0);
  const myCount = Number(row.my_count ?? 0);
  const myPaidCount = Number(row.my_paid_count ?? 0);
  const resultsOut = row.status === 'results_released';
  return {
    id: Number(row.id),
    code: row.public_code,
    name: row.name,
    description: row.description,
    examDay: start.day,
    fromHour: start.hour,
    toHour: end.hour,
    examOpensAt: row.exam_opens_at,
    slots: slotsFromCompetition(row),
    timeLimitMinutes: Number(row.time_limit_minutes),
    questionCount: Number(row.question_count ?? 100),
    feePerStudentPaise: Number(row.fee_per_student_paise),
    seats,
    seatsLeft: Math.max(0, seats - seatsUsed),
    status: row.status,
    statusWords: wordsFor(COMPETITION_STATUS_WORDS, row.status),
    canRegister: row.status === 'registration_open',
    myCount,
    myPaidCount,
    myUnpaidCount: myCount - myPaidCount,
    resultsReleasedAt: row.results_released_at,
    // The card's extra line (redesign): when registration closes, when results
    // come, or how this academy's students did.
    registrationClosesAt: row.status === 'registration_open' ? row.exam_opens_at : null,
    resultsDueAt: resultsOut ? null : row.results_release_at || null,
    mySatCount: Number(row.my_sat_count ?? 0),
    myBest:
      row.my_best_name == null
        ? null
        : {
            studentName: row.my_best_name,
            rank: Number(row.my_best_rank),
            level: Number(row.my_best_level),
            levelName: levelName(Number(row.my_best_level)),
          },
  };
}

/** This academy's entry, with its slot written out (app #13). */
function academyRegistrationOut(row) {
  return {
    id: Number(row.id),
    studentId: Number(row.student_id),
    studentName: row.student_name,
    rollNo: row.roll_no,
    level: Number(row.level),
    levelName: levelName(Number(row.level)),
    slot: Number(row.slot),
    slotLabel: formatSlot(Number(row.slot)),
    paid: Boolean(row.paid),
    paidWords: row.paid ? 'Paid' : 'Not paid',
    registeredAt: row.registered_at,
  };
}

/** Competitions keep working with an expired plan (D-64): no standing check. */
export async function listAcademyCompetitions(req, res) {
  const rows = await competitionStore.listForAcademy(academyOf(req));
  res.json({ competitions: rows.map(academyCompetitionOut) });
}

/** GET /api/academy/competitions/:id/registrations: only this academy's (app #13). */
export async function academyRegistrations(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  if (comp.status === 'draft') throw new AppError(404, 'NOT_FOUND', 'No such competition.');
  let rows = await competitionStore.listRegistrations(id, { academyId });
  const unpaidRegIds = rows.filter((r) => !r.paid && r.payment_id).map((r) => Number(r.id));
  if (unpaidRegIds.length) {
    let settled = false;
    for (const waiting of await waitingFeePayments(academyId, unpaidRegIds)) {
      if (await settleFromRazorpay(waiting)) settled = true;
    }
    if (settled) rows = await competitionStore.listRegistrations(id, { academyId });
  }
  const mine = (await competitionStore.listForAcademy(academyId)).find((c) => Number(c.id) === id);
  res.json({
    competition: academyCompetitionOut(mine ?? { ...comp, my_count: 0, my_paid_count: 0 }),
    registrations: rows.map(academyRegistrationOut),
    unpaidNote:
      comp.status === 'registration_open' && rows.some((r) => !r.paid)
        ? 'Unpaid entries are removed when the first slot opens.'
        : null,
  });
}

/**
 * GET /api/academy/competitions/:id/students (app #14): this academy's active
 * students with Pre-level to Level 8 chips; already registered ones are
 * marked so the app greys them out.
 */
export async function academyStudentsToRegister(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  if (comp.status === 'draft') throw new AppError(404, 'NOT_FOUND', 'No such competition.');
  const level = req.query.level === undefined || req.query.level === '' ? undefined : Number(req.query.level);
  const rows = await competitionStore.studentsForCompetition(academyId, id);
  res.json({
    students: rows
      .filter((s) => level === undefined || !LEVELS.includes(level) || Number(s.level) === level)
      .map((s) => ({
        id: Number(s.id),
        name: s.name,
        rollNo: s.roll_no,
        level: Number(s.level),
        levelName: levelName(Number(s.level)),
        registered: s.registration_id != null,
      })),
    levelChoices: LEVELS.map((value) => ({ value, words: levelName(value) })),
    competition: academyCompetitionOut({ ...comp, my_count: 0, my_paid_count: 0 }),
  });
}

/**
 * Register students (app #14). All entries and their slots are saved in one
 * transaction, with the seat check under a lock. At fee 0 they're paid at
 * once; otherwise they wait for Pay or Pay later. Works with an expired plan
 * (D-64).
 */
export async function academyRegisterStudents(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  const validSlots = new Set(slotsFromCompetition(comp).map((s) => s.hour));
  const items = Array.isArray(req.body?.registrations) ? req.body.registrations : [];
  if (!items.length) throw new AppError(400, 'REQUIRED', 'Pick at least one student.', 'registrations');
  if (new Set(items.map((i) => Number(i.studentId))).size !== items.length) {
    throw new AppError(400, 'INVALID', 'Each student can be registered once.', 'registrations');
  }

  for (const item of items) {
    if (!Number.isInteger(Number(item.studentId))) {
      throw new AppError(400, 'REQUIRED', 'Choose a student.', 'studentId');
    }
    if (!validSlots.has(Number(item.slot))) {
      throw new AppError(400, 'INVALID_SLOT', 'Choose a valid exam slot.', 'slot');
    }
  }
  const studentIds = items.map((i) => Number(i.studentId));
  if (!(await competitionStore.allStudentsOf(academyId, studentIds))) {
    throw new AppError(403, 'FORBIDDEN', 'You can only register your own students.');
  }
  const created = await competitionStore.registerStudents(
    id,
    items.map((i) => ({ studentId: Number(i.studentId), slot: Number(i.slot) })),
  );
  if (comp.fee_per_student_paise === 0) {
    const all = await competitionStore.listRegistrations(id, { academyId });
    const createdIds = new Set(created.map((c) => Number(c.id)));
    for (const r of all) {
      if (createdIds.has(Number(r.id))) {
        await sendCompetitionExamDetails(comp, r).catch(() => {});
      }
    }
  }
  const free = Number(comp.fee_per_student_paise) === 0;
  res.status(201).json({
    registrations: created.map((r) => ({ id: Number(r.id), paid: r.paid })),
    count: created.length,
    free,
    // What Pay would cost now, for these entries (fee x count).
    totalPaise: free ? 0 : created.length * Number(comp.fee_per_student_paise),
    unpaidNote: free ? null : 'Unpaid entries are removed when the first slot opens.',
  });
}

export async function academyMoveSlot(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const regId = idParam(req.params.regId, 'registration');
  const comp = await competitionOr404(id);
  if (comp.status !== 'registration_open') {
    throw new AppError(409, 'CLOSED', "Registration has closed, so the slot can't be changed now.");
  }
  const slot = Number(req.body?.slot);
  const validSlots = new Set(slotsFromCompetition(comp).map((s) => s.hour));
  if (!validSlots.has(slot)) throw new AppError(400, 'INVALID_SLOT', 'Choose a valid exam slot.', 'slot');

  if (!(await competitionStore.moveSlot(id, regId, slot, academyId))) {
    throw new AppError(404, 'NOT_FOUND', 'No such registration.');
  }
  res.json({ ok: true, slot });
}

export async function academyWithdrawRegistration(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const regId = idParam(req.params.regId, 'registration');
  const comp = await competitionOr404(id);
  if (comp.status !== 'registration_open') {
    throw new AppError(409, 'CLOSED', "Registration has closed, so entries can't be withdrawn now.");
  }
  await cancelRazorpayLinks(await competitionStore.withdrawRegistration(id, regId, academyId));
  res.status(204).end();
}

export async function academyPayRegistrations(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  if (comp.status !== 'registration_open') {
    throw new AppError(409, 'CLOSED', 'Registration has closed, so entries can no longer be paid for.');
  }
  if (!razorpayReady()) {
    throw new AppError(503, 'RAZORPAY_NOT_SET_UP', 'Online payment is not set up.');
  }
  const regIds = Array.isArray(req.body?.registrationIds)
    ? req.body.registrationIds.map(Number).filter(Number.isInteger)
    : [];
  if (!regIds.length) throw new AppError(400, 'REQUIRED', 'Pick at least one unpaid registration.');

  // Paying again replaces the older waiting payment for these students. If
  // its link was already paid on Razorpay, settle that one instead, so the
  // academy isn't charged twice.
  let settled = false;
  for (const old of await waitingFeePayments(academyId, regIds)) {
    if (await settleFromRazorpay(old)) settled = true;
  }
  if (settled) {
    throw new AppError(
      409,
      'ALREADY_PAID',
      'These students were already paid for on Razorpay. Refresh to see it.',
    );
  }

  const academy = await academyStore.findById(academyId);
  const { paymentId, amountPaise, oldLinkIds } = await inTransaction((client) =>
    openCompetitionFee(client, { academyId, comp, regIds }),
  );
  await cancelRazorpayLinks(oldLinkIds);
  const link = await razorpay.createLink({
    paymentId,
    amountPaise,
    description: `${comp.name} (${regIds.length} students)`,
    academy: { name: academy.name, email: academy.email, phone: academy.phone },
  });
  await paymentStore.saveRazorpayLink(paymentId, link);
  res.json({ paymentId: Number(paymentId), url: link.url, amountPaise });
}

export async function academyResults(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  if (comp.status === 'draft') throw new AppError(404, 'NOT_FOUND', 'No such competition.');
  const mine = (await competitionStore.listForAcademy(academyId)).find((c) => Number(c.id) === id);
  const competition = academyCompetitionOut(mine ?? { ...comp, my_count: 0, my_paid_count: 0 });
  if (comp.status !== 'results_released') {
    res.json({
      competition,
      summary: { totalEntries: 0, satCount: 0, absentCount: 0, topRank: null },
      results: [],
    });
    return;
  }
  const rows = await competitionStore.listResults(id, { academyId });
  const results = rows.map((r) => ({
    registrationId: Number(r.registration_id),
    studentId: Number(r.student_id),
    studentName: r.student_name,
    rollNo: r.roll_no,
    level: Number(r.level),
    levelName: levelName(Number(r.level)),
    slot: Number(r.slot),
    slotLabel: formatSlot(Number(r.slot)),
    score: r.score,
    outOf: outOf(r, comp),
    timeTakenSeconds: r.time_taken_seconds,
    rankInLevel: r.rank_in_level,
    absent: isAbsent(r.attempt_id),
  }));
  const satCount = results.filter((r) => !r.absent).length;
  const ranks = results.map((r) => r.rankInLevel).filter((r) => r != null);
  res.json({
    competition,
    summary: {
      totalEntries: results.length,
      satCount,
      absentCount: results.length - satCount,
      topRank: ranks.length ? Math.min(...ranks) : null,
    },
    results,
  });
}

// ---- Student routes (#15, #17) --------------------------------------------

export async function listStudentCompetitions(req, res) {
  const studentId = req.user.id;
  const { rows } = await query(
    `SELECT c.id, c.name, c.exam_opens_at, c.exam_closes_at, c.time_limit_minutes,
            c.question_count, c.status AS competition_status,
            r.id AS registration_id, r.slot, r.level, r.paid,
            ca.id AS attempt_id, ca.status AS attempt_status, ca.score, ca.rank_in_level
       FROM registrations r
       JOIN competitions c ON c.id = r.competition_id
       LEFT JOIN competition_attempts ca ON ca.registration_id = r.id
      WHERE r.student_id = $1 AND r.paid = true
      ORDER BY c.exam_opens_at DESC`,
    [studentId],
  );
  res.json({ competitions: rows });
}

export async function startStudentAttempt(req, res) {
  const now = new Date();
  await tickCompetitions(now);
  const competitionId = idParam(req.params.id, 'competition');
  res.json(await startAttempt({ competitionId, studentId: req.user.id, now }));
}

export async function saveStudentAnswer(req, res) {
  const now = new Date();
  await tickCompetitions(now);
  const competitionId = idParam(req.params.id, 'competition');
  res.json(await saveAnswer({ competitionId, studentId: req.user.id, body: req.body ?? {}, now }));
}

export async function submitStudentAttempt(req, res) {
  const now = new Date();
  await tickCompetitions(now);
  const competitionId = idParam(req.params.id, 'competition');
  res.json(await submitAttempt({ competitionId, studentId: req.user.id, now }));
}

export async function studentResults(req, res) {
  const competition = await competitionOr404(idParam(req.params.id, 'competition'));
  res.json({ result: await studentResult({ competition, studentId: req.user.id }) });
}

// ---- Cron endpoint (#14) --------------------------------------------------

export async function runCompetitionsFromCron(req, res) {
  const secret = config.reminders.cronSecret;
  if (!secret) throw new AppError(404, 'NOT_FOUND', 'No such endpoint.');
  const given = req.get('x-cron-secret') ?? '';
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid cron secret.');
  }
  const result = await tickCompetitionsSafely();
  if (result.busy) throw new AppError(409, 'BUSY', 'Competition clock is already running.');
  res.json({ ok: true });
}
