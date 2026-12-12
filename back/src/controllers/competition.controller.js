// AOS26: M10 Competitions controller (Owner, Academy, Student, and Cron).

import crypto from 'node:crypto';
import { inTransaction, query } from '../config/db.js';
import { config } from '../config/env.js';
import { AppError } from '../utils/httpError.js';
import { idParam, wholeNumber } from '../utils/validate.js';
import { paidInput } from './plan.controller.js';
import { LEVELS, levelName } from './student.controller.js';
import { competitionStore } from '../models/competition.model.js';
import {
  computeAttemptDeadline,
  dateToIstDayHour,
  istHourToDate,
  slotsFromCompetition,
  validateCompetitionInput,
} from '../services/competition.rules.js';
import {
  sendCompetitionExamDetails,
  tickCompetitions,
  tickCompetitionsSafely,
} from '../services/competition.clock.js';
import { razorpay, razorpayReady } from '../services/razorpay.service.js';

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
    timeLimitMinutes: Number(row.time_limit_minutes),
    seats: Number(row.seats),
    seatsUsed,
    paidCount,
    unpaidCount: Number(row.unpaid_count ?? 0),
    receivedPaise: Number(row.received_paise ?? 0),
    satCount,
    absentCount: Math.max(0, paidCount - satCount),
    feePerStudentPaise: Number(row.fee_per_student_paise),
    resultsReleaseAt: row.results_release_at,
    resultsReleasedAt: row.results_released_at,
    status: row.status,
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

async function competitionOr404(id) {
  const c = await competitionStore.findById(id);
  if (!c) throw new AppError(404, 'NOT_FOUND', 'No such competition.');
  return c;
}

// ---- Owner routes (#8, #9, #10, #11, #13, #16, #17, #18) ------------------

export async function listCompetitions(req, res) {
  await tickCompetitions();
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
  const status = COMP_STATUSES.includes(req.query.status) ? req.query.status : undefined;
  const rows = await competitionStore.list({ search, status });
  res.json({ competitions: rows.map(competitionOut) });
}

export async function getCompetition(req, res) {
  await tickCompetitions();
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  res.json({ competition: competitionOut(comp) });
}

export async function createCompetition(req, res) {
  const input = validateOrThrow(req.body);
  const comp = await competitionStore.create(input);
  res.status(201).json({ competition: competitionOut(comp) });
}

// Throws SHORT_BANK if any level has fewer bank questions than `questionCount`.
async function assertBankHasEnough(questionCount) {
  const counts = await competitionStore.questionCountsByLevel();
  const short = counts.find((c) => c.count < questionCount);
  if (short) {
    const label = short.level === 0 ? 'Pre-level' : `L${short.level}`;
    throw new AppError(
      409,
      'SHORT_BANK',
      `${label} has only ${short.count} questions, you asked for ${questionCount}.`,
      'questionCount',
    );
  }
}

export async function updateCompetition(req, res) {
  await tickCompetitions();
  const id = idParam(req.params.id, 'competition');
  const input = validateOrThrow(req.body);
  const existing = await competitionOr404(id);
  // Once registration is open the bank was already checked; re-check if the count goes up.
  if (existing.status === 'registration_open' && input.questionCount > existing.question_count) {
    await assertBankHasEnough(input.questionCount);
  }
  const comp = await competitionStore.update(id, input);
  res.json({ competition: competitionOut(comp) });
}

export async function deleteCompetition(req, res) {
  await tickCompetitions();
  const id = idParam(req.params.id, 'competition');
  await competitionOr404(id);
  const deleted = await competitionStore.removeDraft(id);
  if (!deleted) {
    throw new AppError(409, 'NOT_DRAFT', 'Only draft competitions can be deleted.');
  }
  res.status(204).end();
}

export async function openCompetition(req, res) {
  await tickCompetitions();
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  if (comp.status !== 'draft') {
    throw new AppError(409, 'NOT_DRAFT', 'Registration is already open or finished.');
  }
  if (new Date(comp.exam_opens_at) <= new Date()) {
    throw new AppError(409, 'IN_PAST', 'Exam must open in the future before opening registration.');
  }
  await assertBankHasEnough(comp.question_count);
  const updated = await competitionStore.openRegistration(id);
  res.json({ competition: competitionOut(updated) });
}

export async function listRegistrations(req, res) {
  await tickCompetitions();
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
  await tickCompetitions();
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
  await tickCompetitions();
  const id = idParam(req.params.id, 'competition');
  const regIds = Array.isArray(req.body?.registrationIds)
    ? req.body.registrationIds.map(Number).filter(Number.isInteger)
    : [];
  if (!regIds.length) {
    throw new AppError(400, 'REQUIRED', 'Select at least one unpaid registration.', 'registrationIds');
  }
  const paid = paidInput(req.body);
  const { comp, regs } = await competitionStore.markRegistrationsPaid(id, regIds, {
    ...paid,
    ownerId: req.user.id,
  });
  for (const r of regs) {
    await sendCompetitionExamDetails(comp, r).catch(() => {});
  }
  res.json({ paidCount: regs.length });
}

export async function withdrawRegistrationOwner(req, res) {
  await tickCompetitions();
  const id = idParam(req.params.id, 'competition');
  const regId = idParam(req.params.regId, 'registration');
  const comp = await competitionOr404(id);
  if (!['draft', 'registration_open'].includes(comp.status)) {
    throw new AppError(409, 'CLOSED', 'Cannot withdraw after registration has closed.');
  }
  await competitionStore.withdrawRegistration(id, regId);
  res.status(204).end();
}

export async function getRegistrationPaper(req, res) {
  await tickCompetitions();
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
  await tickCompetitions();
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  const level = req.query.level === undefined || req.query.level === '' ? undefined : Number(req.query.level);
  const minMarks =
    req.query.minMarks === undefined || req.query.minMarks === '' ? undefined : Number(req.query.minMarks);
  const rows = await competitionStore.listResults(id, {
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
      absent: !r.attempt_id || r.attempt_status === 'started',
      score: r.score,
      outOf: Number(comp.question_count),
      timeTakenSeconds: r.time_taken_seconds,
      rankInLevel: r.rank_in_level,
    })),
  });
}

export async function releaseResults(req, res) {
  await tickCompetitions();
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
  await tickCompetitions();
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
      outOf: Number(comp.question_count),
      competitionName: comp.name,
      date: day,
    })),
  });
}

// ---- Academy routes (#10, #11, #12, #17) ----------------------------------

export async function listAcademyCompetitions(req, res) {
  await tickCompetitions();
  const rows = await competitionStore.list({ status: 'registration_open' });
  res.json({ competitions: rows.map(competitionOut) });
}

export async function academyRegisterStudents(req, res) {
  await tickCompetitions();
  const academyId = req.user.id;
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  const validSlots = new Set(slotsFromCompetition(comp).map((s) => s.hour));
  const items = Array.isArray(req.body?.registrations) ? req.body.registrations : [];
  if (!items.length) throw new AppError(400, 'REQUIRED', 'Pick at least one student.', 'registrations');

  for (const item of items) {
    const studentId = Number(item.studentId);
    const slot = Number(item.slot);
    if (!Number.isInteger(studentId)) throw new AppError(400, 'REQUIRED', 'Choose a student.', 'studentId');
    if (!validSlots.has(slot)) throw new AppError(400, 'INVALID_SLOT', 'Choose a valid exam slot.', 'slot');
    const own = (await query(`SELECT academy_id FROM students WHERE id = $1`, [studentId])).rows[0];
    if (!own || Number(own.academy_id) !== Number(academyId)) {
      throw new AppError(403, 'FORBIDDEN', 'You can only register your own students.');
    }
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
  res.status(201).json({ registrations: created.map((r) => ({ id: Number(r.id), paid: r.paid })) });
}

export async function academyMoveSlot(req, res) {
  await tickCompetitions();
  const academyId = req.user.id;
  const id = idParam(req.params.id, 'competition');
  const regId = idParam(req.params.regId, 'registration');
  const comp = await competitionOr404(id);
  if (comp.status !== 'registration_open') {
    throw new AppError(409, 'CLOSED', 'Slot cannot be changed after registration closes.');
  }
  const slot = Number(req.body?.slot);
  const validSlots = new Set(slotsFromCompetition(comp).map((s) => s.hour));
  if (!validSlots.has(slot)) throw new AppError(400, 'INVALID_SLOT', 'Choose a valid exam slot.', 'slot');

  const { rowCount } = await query(
    `UPDATE registrations SET slot = $3 WHERE id = $1 AND competition_id = $2 AND academy_id = $4`,
    [regId, id, slot, academyId],
  );
  if (!rowCount) throw new AppError(404, 'NOT_FOUND', 'No such registration.');
  res.json({ ok: true, slot });
}

export async function academyWithdrawRegistration(req, res) {
  await tickCompetitions();
  const academyId = req.user.id;
  const id = idParam(req.params.id, 'competition');
  const regId = idParam(req.params.regId, 'registration');
  const comp = await competitionOr404(id);
  if (comp.status !== 'registration_open') {
    throw new AppError(409, 'CLOSED', 'Cannot withdraw after registration closes.');
  }
  const reg = (
    await query(`SELECT id, academy_id, paid FROM registrations WHERE id = $1 AND competition_id = $2`, [
      regId,
      id,
    ])
  ).rows[0];
  if (!reg || Number(reg.academy_id) !== Number(academyId)) {
    throw new AppError(404, 'NOT_FOUND', 'No such registration.');
  }
  if (reg.paid) throw new AppError(409, 'ALREADY_PAID', 'Paid registrations cannot be withdrawn.');
  await query(`DELETE FROM registrations WHERE id = $1`, [regId]);
  res.status(204).end();
}

export async function academyPayRegistrations(req, res) {
  await tickCompetitions();
  const academyId = req.user.id;
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  if (comp.status !== 'registration_open') {
    throw new AppError(409, 'CLOSED', 'Registration has closed.');
  }
  if (!razorpayReady()) {
    throw new AppError(503, 'RAZORPAY_NOT_SET_UP', 'Online payment is not set up.');
  }
  const regIds = Array.isArray(req.body?.registrationIds)
    ? req.body.registrationIds.map(Number).filter(Number.isInteger)
    : [];
  if (!regIds.length) throw new AppError(400, 'REQUIRED', 'Pick at least one unpaid registration.');

  const { rows: regs } = await query(
    `SELECT id FROM registrations
      WHERE competition_id = $1 AND academy_id = $2 AND id = ANY($3::bigint[]) AND NOT paid`,
    [id, academyId, regIds],
  );
  if (regs.length !== regIds.length) {
    throw new AppError(409, 'INVALID_REGISTRATIONS', 'Some registrations are already paid or invalid.');
  }
  const amountPaise = comp.fee_per_student_paise * regs.length;
  const academy = (await query(`SELECT name, email, phone FROM academies WHERE id = $1`, [academyId])).rows[0];
  const paymentId = await inTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO payments (academy_id, purpose, amount_paise, status, method, competition_id, registrations_count)
       VALUES ($1, 'competition_fee', $2, 'pending', 'razorpay', $3, $4)
       RETURNING id`,
      [academyId, amountPaise, id, regs.length],
    );
    await client.query(`UPDATE registrations SET payment_id = $2 WHERE id = ANY($1::bigint[])`, [
      regIds,
      rows[0].id,
    ]);
    return rows[0].id;
  });
  const link = await razorpay.createLink({
    paymentId,
    amountPaise,
    description: `${comp.name} (${regs.length} students)`,
    academy,
  });
  await query(`UPDATE payments SET razorpay_link_id = $2, razorpay_link_url = $3 WHERE id = $1`, [
    paymentId,
    link.id,
    link.url,
  ]);
  res.json({ paymentId: Number(paymentId), url: link.url, amountPaise });
}

export async function academyResults(req, res) {
  await tickCompetitions();
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  if (comp.status !== 'results_released') {
    res.json({ results: [] });
    return;
  }
  const rows = await competitionStore.listResults(id, { academyId: req.user.id });
  res.json({
    results: rows.map((r) => ({
      registrationId: Number(r.registration_id),
      studentId: Number(r.student_id),
      studentName: r.student_name,
      level: Number(r.level),
      score: r.score,
      outOf: Number(comp.question_count),
      timeTakenSeconds: r.time_taken_seconds,
      rankInLevel: r.rank_in_level,
      absent: !r.attempt_id || r.attempt_status === 'started',
    })),
  });
}

// ---- Student routes (#15, #17) --------------------------------------------

export async function listStudentCompetitions(req, res) {
  await tickCompetitions();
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

async function studentRegOr404(competitionId, studentId) {
  const { rows } = await query(
    `SELECT r.*, c.status AS competition_status, c.exam_opens_at, c.time_limit_minutes, c.question_count
       FROM registrations r
       JOIN competitions c ON c.id = r.competition_id
      WHERE r.competition_id = $1 AND r.student_id = $2 AND r.paid = true`,
    [competitionId, studentId],
  );
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No paid registration found.');
  return rows[0];
}

function slotWindowForReg(reg) {
  const { day } = dateToIstDayHour(reg.exam_opens_at);
  return {
    slotStart: istHourToDate(day, reg.slot),
    slotEnd: istHourToDate(day, reg.slot + 1),
  };
}

export async function startStudentAttempt(req, res) {
  const now = new Date();
  await tickCompetitions(now);
  const id = idParam(req.params.id, 'competition');
  const reg = await studentRegOr404(id, req.user.id);
  const { slotStart, slotEnd } = slotWindowForReg(reg);
  if (reg.competition_status !== 'exam_live' || now < slotStart || now >= slotEnd) {
    throw new AppError(403, 'NOT_YOUR_SLOT', 'Not your slot.');
  }

  let attempt = (
    await query(`SELECT * FROM competition_attempts WHERE registration_id = $1`, [reg.id])
  ).rows[0];
  if (!attempt) {
    attempt = (
      await query(
        `INSERT INTO competition_attempts (registration_id, status, started_at)
         VALUES ($1, 'started', $2)
         RETURNING *`,
        [reg.id, now],
      )
    ).rows[0];
  }
  // A submitted paper is final (FL-12): don't hand it back, even inside the slot.
  if (attempt.status !== 'started') {
    throw new AppError(409, 'SUBMITTED', 'Your exam is already submitted.');
  }
  const deadline = computeAttemptDeadline({
    startedAt: attempt.started_at,
    timeLimitMinutes: reg.time_limit_minutes,
    slotEndAt: slotEnd,
  });
  const papers = (
    await query(
      `SELECT cp.id, cp.position, cp.type, cp.numbers, ans.answer_given
         FROM competition_papers cp
         LEFT JOIN competition_answers ans
           ON ans.competition_paper_id = cp.id AND ans.competition_attempt_id = $2
        WHERE cp.registration_id = $1
        ORDER BY cp.position`,
      [reg.id, attempt.id],
    )
  ).rows;
  res.json({
    attempt: {
      id: Number(attempt.id),
      status: attempt.status,
      startedAt: attempt.started_at,
      deadline: deadline.toISOString(),
    },
    questions: papers.map((p) => ({
      id: Number(p.id),
      position: p.position,
      type: p.type,
      numbers: p.numbers,
      answerGiven: p.answer_given === null ? null : Number(p.answer_given),
    })),
  });
}

export async function saveStudentAnswer(req, res) {
  const now = new Date();
  await tickCompetitions(now);
  const id = idParam(req.params.id, 'competition');
  const reg = await studentRegOr404(id, req.user.id);
  const attempt = (
    await query(`SELECT * FROM competition_attempts WHERE registration_id = $1`, [reg.id])
  ).rows[0];
  if (!attempt || attempt.status !== 'started') {
    throw new AppError(409, 'SUBMITTED', 'Your exam is already submitted.');
  }
  const { slotEnd } = slotWindowForReg(reg);
  const deadline = computeAttemptDeadline({
    startedAt: attempt.started_at,
    timeLimitMinutes: reg.time_limit_minutes,
    slotEndAt: slotEnd,
  });
  if (now >= deadline) {
    throw new AppError(409, 'TIME_UP', 'Time is up.');
  }
  const paperId = Number(req.body?.paperId);
  const answerGiven = Number(req.body?.answerGiven);
  if (!Number.isInteger(paperId)) throw new AppError(400, 'REQUIRED', 'Missing question.', 'paperId');
  if (!Number.isFinite(answerGiven)) throw new AppError(400, 'INVALID', 'Enter a number.', 'answerGiven');
  const timeTakenMs = req.body?.timeTakenMs !== undefined ? wholeNumber(req.body.timeTakenMs, 'timeTakenMs') : null;

  const paper = (
    await query(`SELECT id, answer FROM competition_papers WHERE id = $1 AND registration_id = $2`, [
      paperId,
      reg.id,
    ])
  ).rows[0];
  if (!paper) throw new AppError(404, 'NOT_FOUND', 'No such question.');
  const isCorrect = Math.abs(answerGiven - Number(paper.answer)) <= 0.00005;

  await query(
    `INSERT INTO competition_answers (competition_attempt_id, competition_paper_id, answer_given, is_correct, time_taken_ms)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (competition_attempt_id, competition_paper_id) DO UPDATE
     SET answer_given = EXCLUDED.answer_given,
         is_correct = EXCLUDED.is_correct,
         time_taken_ms = EXCLUDED.time_taken_ms,
         answered_at = now()`,
    [attempt.id, paper.id, answerGiven, isCorrect, timeTakenMs],
  );
  res.json({ ok: true });
}

export async function submitStudentAttempt(req, res) {
  const now = new Date();
  await tickCompetitions(now);
  const id = idParam(req.params.id, 'competition');
  const reg = await studentRegOr404(id, req.user.id);
  const attempt = (
    await query(`SELECT * FROM competition_attempts WHERE registration_id = $1`, [reg.id])
  ).rows[0];
  if (!attempt) throw new AppError(409, 'NOT_STARTED', 'You have not started this exam.');
  if (attempt.status !== 'started') {
    res.json({ ok: true, status: attempt.status });
    return;
  }
  const seconds = Math.max(0, Math.floor((now.getTime() - new Date(attempt.started_at).getTime()) / 1000));
  await query(
    `UPDATE competition_attempts SET status = 'submitted', submitted_at = $2, time_taken_seconds = $3 WHERE id = $1`,
    [attempt.id, now, seconds],
  );
  res.json({ ok: true, status: 'submitted' });
}

export async function studentResults(req, res) {
  await tickCompetitions();
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  if (comp.status !== 'results_released') {
    res.json({ result: null });
    return;
  }
  const { rows } = await query(
    `SELECT r.level, ca.score, ca.time_taken_seconds, ca.rank_in_level, ca.status AS attempt_status
       FROM registrations r
       LEFT JOIN competition_attempts ca ON ca.registration_id = r.id
      WHERE r.competition_id = $1 AND r.student_id = $2 AND r.paid = true`,
    [id, req.user.id],
  );
  const row = rows[0];
  if (!row) throw new AppError(404, 'NOT_FOUND', 'No registration found.');
  res.json({
    result: {
      level: Number(row.level),
      score: row.score,
      outOf: Number(comp.question_count),
      timeTakenSeconds: row.time_taken_seconds,
      rankInLevel: row.rank_in_level,
      absent: !row.attempt_status || row.attempt_status === 'started',
    },
  });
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
