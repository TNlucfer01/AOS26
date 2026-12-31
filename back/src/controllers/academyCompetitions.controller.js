// AOS26: Competitions in the Academy app (#10, #11, #12, #17; app #13 to #15): the
// list, this academy's entries, register, move, withdraw, pay and results. A
// competition is always read as this academy sees it (findForAcademy), so no other
// academy's numbers can slip in.

import { AppError } from '../utils/httpError.js';
import { dateToIstDayHour } from '../utils/indiaTime.js';
import { idParam } from '../utils/validate.js';
import { levelParam, pickedIds } from '../utils/listParams.js';
import { academyOf } from '../middlewares/auth.js';
import { academyStore } from '../models/academy.model.js';
import { competitionStore } from '../models/competition.model.js';
import { waitingFeePayments } from '../models/competitionPayment.model.js';
import { cancelRazorpayLinks } from '../models/payment.model.js';
import { assertCompetitionCan, competitionCan, seatsLeft } from '../services/competition.standing.js';
import {
  formatSlot,
  isAbsent,
  markedOutOf,
  registrationEntries,
  slotsFromCompetition,
} from '../services/competition.rules.js';
import { EXAM_DAY_WORDS, examDayStatus } from '../services/academy.today.js';
import { slotWindow } from '../services/competition.attempt.js';
import { sendCompetitionExamDetails } from '../services/competition.messages.js';
import { registerEntries } from '../services/competition.register.js';
import { payCompetitionFee } from '../services/academyPay.service.js';
import { settleFromRazorpay } from '../services/paymentLink.service.js';
import { LEVELS, levelName } from '../services/question.rules.js';
import { COMPETITION_STATUS_WORDS, wordsFor } from '../services/words.js';
import { competitionOr404 } from './competitionOr404.js';

const UNPAID_NOTE = 'Unpaid students are removed when the first exam starts.';

/**
 * One competition as the Academy app sees it (app #13): date, fee, seats
 * left and status, and this academy's own entries. No other academy's
 * counts or money.
 */
function academyCompetitionOut(row) {
  const start = dateToIstDayHour(row.exam_opens_at);
  const end = dateToIstDayHour(row.exam_closes_at);
  const seats = Number(row.seats);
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
    seatsLeft: seatsLeft(row),
    status: row.status,
    statusWords: wordsFor(COMPETITION_STATUS_WORDS, row.status),
    // The app reads this as "registration is open": it also shows Pay, Change exam
    // time and Remove by it, which a full Competition still allows. seatsLeft
    // says whether more students can enter.
    canRegister: competitionCan(row, 'withdraw').ok,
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

/** The competition as this academy sees it. A draft is not there for them yet. */
async function forAcademy(id, academyId) {
  const comp = await competitionStore.findForAcademy(id, academyId);
  if (!comp) throw new AppError(404, 'NOT_FOUND', 'No such competition.');
  return comp;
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
  let comp = await forAcademy(id, academyId);
  let rows = await competitionStore.listRegistrations(id, { academyId });
  const unpaidRegIds = rows.filter((r) => !r.paid && r.payment_id).map((r) => Number(r.id));
  if (unpaidRegIds.length) {
    let settled = false;
    for (const waiting of await waitingFeePayments(academyId, unpaidRegIds)) {
      if (await settleFromRazorpay(waiting)) settled = true;
    }
    if (settled) {
      rows = await competitionStore.listRegistrations(id, { academyId });
      comp = await forAcademy(id, academyId); // what is paid has changed
    }
  }
  res.json({
    competition: academyCompetitionOut(comp),
    registrations: rows.map(academyRegistrationOut),
    unpaidNote: comp.status === 'registration_open' && rows.some((r) => !r.paid) ? UNPAID_NOTE : null,
  });
}

/**
 * GET /api/academy/competitions/:id/exam-day (D-95): while the exam is on, where
 * each of this academy's paid students is, Slot by Slot, with the parent's phone
 * so the academy can call the ones who haven't started.
 */
export async function academyExamDay(req, res) {
  const academyId = academyOf(req);
  const comp = await forAcademy(idParam(req.params.id, 'competition'), academyId);
  const live = comp.status === 'exam_live';
  const rows = live ? await competitionStore.listRegistrations(comp.id, { academyId, paid: true }) : [];
  const slots = new Map();
  for (const r of rows.sort((a, b) => a.slot - b.slot || a.student_name.localeCompare(b.student_name))) {
    const slot = Number(r.slot);
    const window = slotWindow({ exam_opens_at: comp.exam_opens_at, slot });
    if (!slots.has(slot)) {
      slots.set(slot, {
        slot,
        slotLabel: formatSlot(slot),
        open: req.now >= window.slotStart && req.now < window.slotEnd,
        students: [],
      });
    }
    const status = examDayStatus(r, window, req.now);
    slots.get(slot).students.push({
      studentId: Number(r.student_id),
      name: r.student_name,
      status,
      statusWords: EXAM_DAY_WORDS[status],
      parentPhone: r.parent_phone ?? r.student_whatsapp ?? null,
    });
  }
  res.json({ examDay: { live, slots: [...slots.values()] } });
}

/**
 * GET /api/academy/competitions/:id/students (app #14): this academy's active
 * students with Pre-level to Level 8 chips; already registered ones are
 * marked so the app greys them out.
 */
export async function academyStudentsToRegister(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const comp = await forAcademy(id, academyId);
  const level = levelParam(req.query);
  const rows = await competitionStore.studentsForCompetition(academyId, id);
  res.json({
    students: rows
      .filter((s) => level === undefined || Number(s.level) === level)
      .map((s) => ({
        id: Number(s.id),
        name: s.name,
        rollNo: s.roll_no,
        level: Number(s.level),
        levelName: levelName(Number(s.level)),
        registered: s.registration_id != null,
      })),
    levelChoices: LEVELS.map((value) => ({ value, words: levelName(value) })),
    competition: academyCompetitionOut(comp),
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
  const entries = registrationEntries(comp, req.body?.registrations);
  const studentIds = entries.map((e) => e.studentId);
  if (!(await competitionStore.allStudentsOf(academyId, studentIds))) {
    throw new AppError(403, 'FORBIDDEN', 'You can only register your own students.');
  }
  const created = await registerEntries(comp, entries);
  const free = Number(comp.fee_per_student_paise) === 0;
  res.status(201).json({
    registrations: created.map((r) => ({ id: Number(r.id), paid: r.paid })),
    count: created.length,
    free,
    // What Pay would cost now, for these entries (fee x count).
    totalPaise: free ? 0 : created.length * Number(comp.fee_per_student_paise),
    unpaidNote: free ? null : UNPAID_NOTE,
  });
}

export async function academyMoveSlot(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const regId = idParam(req.params.regId, 'registration');
  const slot = Number(req.body?.slot);
  const { comp, toTell } = await competitionStore.moveSlot(id, regId, slot, academyId);
  if (toTell) await sendCompetitionExamDetails(comp, toTell, { changed: true }).catch(() => {});
  res.json({ ok: true, slot });
}

/** One new exam time for many entries at once, all of them or none. */
export async function academyMoveSlots(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const regIds = pickedIds(req.body?.registrationIds, {
    message: 'Choose at least one student.',
    field: 'registrationIds',
  });
  const slot = Number(req.body?.slot);
  const { comp, moved, toTell } = await competitionStore.moveSlots(id, regIds, slot, academyId);
  for (const reg of toTell) {
    await sendCompetitionExamDetails(comp, reg, { changed: true }).catch(() => {});
  }
  res.json({ ok: true, moved, slot });
}

export async function academyWithdrawRegistration(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const regId = idParam(req.params.regId, 'registration');
  await cancelRazorpayLinks(await competitionStore.withdrawRegistration(id, regId, academyId));
  res.status(204).end();
}

export async function academyPayRegistrations(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const comp = await competitionOr404(id);
  assertCompetitionCan(comp, 'pay');
  const regIds = pickedIds(req.body?.registrationIds, { message: 'Pick at least one unpaid registration.' });
  const academy = await academyStore.findById(academyId);
  res.json(await payCompetitionFee(academy, comp, regIds, { inApp: req.body.inApp === true }));
}

export async function academyResults(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'competition');
  const comp = await forAcademy(id, academyId);
  const competition = academyCompetitionOut(comp);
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
    outOf: markedOutOf(r, comp),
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
