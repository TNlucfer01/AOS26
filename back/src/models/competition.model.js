// AOS26: M10 Competitions data access.
// Covers owner competition management, registrations, manual payments,
// student paper inspection, results, release scheduling, and certificates.

import crypto from 'node:crypto';
import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { listFilter } from '../utils/listFilter.js';
import { dateToIstDayHour } from '../utils/indiaTime.js';
import { openPayment } from './payment.model.js';
import { releaseRegistrationPayments } from './competitionPayment.model.js';
import { questionBank } from './questionBank.model.js';
import { pickStudents } from './student.model.js';
import { assertSlot, assertSlotsKept, REGISTRATION_LEVEL_SQL } from '../services/competition.rules.js';
import { assertCompetitionCan, seatsLeft } from '../services/competition.standing.js';
import { examDetailsMessage } from '../services/competition.messages.js';
import { queueFamilyMessages } from '../services/familyMessage.service.js';

const COMP_LIST_SQL = `
  SELECT c.*,
         (SELECT count(*)::int FROM registrations r WHERE r.competition_id = c.id) AS seats_used,
         (SELECT count(*)::int FROM registrations r WHERE r.competition_id = c.id AND r.paid) AS paid_count,
         (SELECT count(*)::int FROM registrations r WHERE r.competition_id = c.id AND NOT r.paid) AS unpaid_count,
         (SELECT count(*)::int FROM registrations r JOIN payments wp ON wp.id = r.payment_id
           WHERE r.competition_id = c.id AND wp.status = 'pending') AS waiting_count,
         (SELECT coalesce(sum(pm.amount_paise), 0)::bigint
            FROM payments pm
           WHERE pm.competition_id = c.id AND pm.status = 'paid') AS received_paise,
         (SELECT count(*)::int
            FROM competition_attempts ca
            JOIN registrations r ON r.id = ca.registration_id
           WHERE r.competition_id = c.id AND ca.status IN ('submitted', 'auto_submitted', 'marked')) AS sat_count,
         (SELECT count(*)::int
            FROM competition_attempts ca
            JOIN registrations r ON r.id = ca.registration_id
           WHERE r.competition_id = c.id AND ca.status = 'started') AS inside_count,
         -- Papers drawn shorter than the question count (D-79): should stay 0.
         (SELECT count(*)::int
            FROM registrations r
           WHERE r.competition_id = c.id AND r.paid
             AND c.status NOT IN ('draft', 'registration_open')
             AND (SELECT count(*) FROM competition_papers p WHERE p.registration_id = r.id) < c.question_count
         ) AS short_paper_count
    FROM competitions c`;

// A competition as academy $1 sees it: the seats used by everyone, and this
// academy's own entries, never other academies' details.
const FOR_ACADEMY_SQL = `
  SELECT c.*,
         (SELECT count(*)::int FROM registrations r WHERE r.competition_id = c.id) AS seats_used,
         (SELECT count(*)::int FROM registrations r
           WHERE r.competition_id = c.id AND r.academy_id = $1) AS my_count,
         (SELECT count(*)::int FROM registrations r
           WHERE r.competition_id = c.id AND r.academy_id = $1 AND r.paid) AS my_paid_count,
         (SELECT count(*)::int FROM registrations r
            JOIN competition_attempts ca ON ca.registration_id = r.id
           WHERE r.competition_id = c.id AND r.academy_id = $1 AND r.paid) AS my_sat_count,
         best.student_name AS my_best_name, best.rank_in_level AS my_best_rank,
         best.level AS my_best_level
    FROM competitions c
    -- This academy's best rank, only once results are out (the card's "Best:" line).
    LEFT JOIN LATERAL (
         SELECT s.name AS student_name, ca.rank_in_level, r.level
           FROM registrations r
           JOIN students s ON s.id = r.student_id
           JOIN competition_attempts ca ON ca.registration_id = r.id
          WHERE r.competition_id = c.id AND r.academy_id = $1 AND r.paid
            AND ca.rank_in_level IS NOT NULL
          ORDER BY ca.rank_in_level ASC, ca.score DESC NULLS LAST,
                   ca.time_taken_seconds ASC NULLS LAST, lower(s.name)
          LIMIT 1
    ) best ON c.status = 'results_released'`;

function makeCode() {
  return `CMP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

/**
 * The competition, locked until the transaction ends. Every change to its
 * registrations takes this lock first, so an edit of the exam times, a move
 * and the clock closing registration wait for each other.
 */
export async function lockCompetition(client, id) {
  const { rows } = await client.query(`SELECT * FROM competitions WHERE id = $1 FOR UPDATE`, [id]);
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such competition.');
  return rows[0];
}

/**
 * The release time to save with an edit. An older website doesn't send it: then it
 * stays, unless the exam now ends after it. Then the Owner decides again.
 */
function releaseTimeKept(c, existing) {
  if (c.resultsReleaseAt !== undefined) return c.resultsReleaseAt;
  const at = existing.results_release_at;
  return at && new Date(at) > new Date(c.examClosesAt) ? at : null;
}

export const competitionStore = {
  async list({ search, status } = {}) {
    const filter = listFilter();
    filter.search(search, ['c.name', 'c.public_code']);
    filter.is('c.status', status);
    return (
      await query(
        `${COMP_LIST_SQL} ${filter.where()} ORDER BY c.exam_opens_at DESC, c.id DESC`,
        filter.params,
      )
    ).rows;
  },

  /**
   * The Academy app's Competitions tab (app #13): competitions open for
   * registration, and any later one this academy has entries in.
   */
  async listForAcademy(academyId) {
    const { rows } = await query(
      `${FOR_ACADEMY_SQL}
        WHERE c.status = 'registration_open'
           OR (c.status <> 'draft'
               AND EXISTS (SELECT 1 FROM registrations r WHERE r.competition_id = c.id AND r.academy_id = $1))
        ORDER BY (c.status = 'registration_open') DESC, c.exam_opens_at DESC, c.id DESC`,
      [academyId],
    );
    return rows;
  },

  /** One competition as this academy sees it, or undefined for a draft. */
  async findForAcademy(id, academyId) {
    return (await query(`${FOR_ACADEMY_SQL} WHERE c.id = $2 AND c.status <> 'draft'`, [academyId, id]))
      .rows[0];
  },

  async findById(id) {
    return (await query(`${COMP_LIST_SQL} WHERE c.id = $1`, [id])).rows[0];
  },

  async create(c) {
    const { rows } = await query(
      `INSERT INTO competitions (public_code, name, description, question_count,
                                 exam_opens_at, exam_closes_at, time_limit_minutes,
                                 seats, fee_per_student_paise, results_release_at, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'draft')
       RETURNING id`,
      [
        makeCode(),
        c.name,
        c.description,
        c.questionCount,
        c.examOpensAt,
        c.examClosesAt,
        c.timeLimitMinutes,
        c.seats,
        c.feePerStudentPaise,
        c.resultsReleaseAt ?? null,
      ],
    );
    return this.findById(rows[0].id);
  },

  /**
   * Saves an edit. Refused when new hours would drop a Slot a student is
   * registered in. Returns the competition and `tell`, for the families who must be
   * told: the paid ones when the exam day changed, and those a fee changed to 0 has
   * just made paid (#206).
   */
  async update(id, c) {
    const tell = await inTransaction(async (client) => {
      // Bank lock first, then the row: the same order as openRegistration (competition.lifecycle.js, D-79).
      await questionBank.lock(client);
      const { rows } = await client.query(`SELECT * FROM competitions WHERE id = $1 FOR UPDATE`, [id]);
      const existing = rows[0];
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'No such competition.');
      assertCompetitionCan(existing, 'edit');
      // Once registration is open the bank was already checked; re-check if the count goes up.
      if (existing.status === 'registration_open' && c.questionCount > existing.question_count) {
        await questionBank.assertEnough(client, c.questionCount);
      }
      const { rows: regs } = await client.query(
        `SELECT r.*, s.name AS student_name, coalesce(p.status = 'pending', false) AS payment_waiting
           FROM registrations r JOIN students s ON s.id = r.student_id
           LEFT JOIN payments p ON p.id = r.payment_id
          WHERE r.competition_id = $1`,
        [id],
      );
      const paid = regs.filter((r) => r.paid);
      let nowPaid = [];
      if (c.feePerStudentPaise !== existing.fee_per_student_paise) {
        const waiting = regs.filter((r) => r.payment_waiting);
        assertCompetitionCan(
          { ...existing, paid_count: paid.length, waiting_count: waiting.length },
          'changeFee',
        );
        // After a failed try the link can still be paid, at the old fee. Off
        // that payment, late money is kept as "Needs a look" and adds nothing.
        // At fee 0 an entry counts as paid at once (D-58), these ones too.
        const free = c.feePerStudentPaise === 0;
        await client.query(
          `UPDATE registrations SET payment_id = NULL, paid = $2 WHERE competition_id = $1 AND NOT paid`,
          [id, free],
        );
        if (free) nowPaid = regs; // none was paid before, or the fee could not change
      }
      assertSlotsKept(
        c,
        regs.map((r) => Number(r.slot)),
      );
      if (c.seats < regs.length) {
        throw new AppError(
          409,
          'SEATS_TAKEN',
          `${regs.length} ${regs.length === 1 ? 'student is' : 'students are'} already registered.`,
          'seats',
        );
      }
      const { rows: saved } = await client.query(
        `UPDATE competitions
            SET name = $2, description = $3, question_count = $4,
                exam_opens_at = $5, exam_closes_at = $6, time_limit_minutes = $7,
                seats = $8, fee_per_student_paise = $9, results_release_at = $10
          WHERE id = $1 RETURNING *`,
        [
          id,
          c.name,
          c.description,
          c.questionCount,
          c.examOpensAt,
          c.examClosesAt,
          c.timeLimitMinutes,
          c.seats,
          c.feePerStudentPaise,
          releaseTimeKept(c, existing),
        ],
      );
      const dayBefore = dateToIstDayHour(existing.exam_opens_at).day;
      const toTell = dayBefore === dateToIstDayHour(c.examOpensAt).day ? [] : paid;
      return queueFamilyMessages(client, [
        // Families told the old day get the new one.
        ...toTell.map((r) => examDetailsMessage(saved[0], r, { changed: true })),
        // The fee became 0, so these entries are paid now (#206): their first message.
        ...nowPaid.map((r) => examDetailsMessage(saved[0], r)),
      ]);
    });
    return { competition: await this.findById(id), tell };
  },

  async removeDraft(id) {
    const { rowCount } = await query(`DELETE FROM competitions WHERE id = $1 AND status = 'draft'`, [id]);
    return rowCount > 0;
  },

  async listRegistrations(competitionId, f = {}) {
    const filter = listFilter();
    filter.is('r.competition_id', competitionId);
    filter.search(f.search, ['s.name', 's.roll_no', 'a.name']);
    filter.is('r.academy_id', f.academyId);
    filter.is(REGISTRATION_LEVEL_SQL, f.level);
    filter.is('r.paid', f.paid);
    const { rows } = await query(
      // The Level comes after r.*, so it replaces the saved one.
      `SELECT r.*, ${REGISTRATION_LEVEL_SQL} AS level,
              s.name AS student_name, s.roll_no, s.email AS student_email,
              s.whatsapp AS student_whatsapp, s.parent_phone, a.name AS academy_name,
              ca.status AS attempt_status, ca.score, ca.time_taken_seconds, ca.rank_in_level
         FROM registrations r
         JOIN competitions c ON c.id = r.competition_id
         JOIN students s ON s.id = r.student_id
         JOIN academies a ON a.id = r.academy_id
         LEFT JOIN competition_attempts ca ON ca.registration_id = r.id
        ${filter.where()}
        ORDER BY r.registered_at DESC, r.id DESC`,
      filter.params,
    );
    return rows;
  },

  async registerStudents(competitionId, entries) {
    return inTransaction(async (client) => {
      const comp = await lockCompetition(client, competitionId);
      assertCompetitionCan(comp, 'register');
      const used = (
        await client.query(`SELECT count(*)::int AS n FROM registrations WHERE competition_id = $1`, [
          competitionId,
        ])
      ).rows[0].n;
      // The competition row is locked above, so two academies registering at
      // once are counted one after the other (app #14).
      const left = seatsLeft({ ...comp, seats_used: used });
      if (entries.length > left) {
        const seats = left === 1 ? '1 seat' : `${left} seats`;
        throw new AppError(
          409,
          'SEATS_FULL',
          left === 0
            ? 'No seats are left in this competition.'
            : `Only ${seats} left. Untick some students to register the rest.`,
          null,
          { seatsLeft: left },
        );
      }

      const free = comp.fee_per_student_paise === 0;
      // Any academy's students (the owner registers for many); the academy
      // route has already checked they are all its own.
      const picked = await pickStudents(client, {
        academyId: null,
        studentIds: [...new Set(entries.map((e) => Number(e.studentId)))],
        invalid: new AppError(400, 'INVALID_STUDENT', 'Choose an active student.', 'studentId'),
      });
      const byId = new Map(picked.map((s) => [Number(s.id), s]));
      const inserted = [];
      for (const e of entries) {
        const student = byId.get(Number(e.studentId));
        const { rows } = await client
          .query(
            `INSERT INTO registrations (competition_id, student_id, academy_id, level, slot, paid)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING *`,
            [competitionId, student.id, student.academy_id, student.level, e.slot, free],
          )
          .catch((err) => {
            if (err.code === '23505') {
              throw new AppError(
                409,
                'ALREADY_REGISTERED',
                'One of the chosen students is already registered.',
              );
            }
            throw err;
          });
        inserted.push({ ...rows[0], student_name: student.name });
      }
      // At fee 0 a registration is paid at once, so its family gets the exam details now.
      const messages = free ? inserted.map((r) => examDetailsMessage(comp, r)) : [];
      return { created: inserted, tell: await queueFamilyMessages(client, messages) };
    });
  },

  async markRegistrationsPaid(competitionId, regIds, paid) {
    return inTransaction(async (client) => {
      const comp = await lockCompetition(client, competitionId);
      assertCompetitionCan(comp, 'pay');
      const { rows: regs } = await client.query(
        `SELECT r.*, s.name AS student_name, s.email AS student_email,
                s.whatsapp AS student_whatsapp, s.parent_phone, s.roll_no,
                a.name AS academy_name
           FROM registrations r
           JOIN students s ON s.id = r.student_id
           JOIN academies a ON a.id = r.academy_id
          WHERE r.competition_id = $1 AND r.id = ANY($2::bigint[]) AND NOT r.paid
          FOR UPDATE OF r`,
        [competitionId, regIds],
      );
      if (!regs.length) {
        throw new AppError(409, 'NONE_UNPAID', 'None of the selected registrations are unpaid.');
      }

      // Group by academy so each academy gets one payment row for its students.
      const byAcademy = new Map();
      for (const r of regs) {
        const list = byAcademy.get(r.academy_id) ?? [];
        list.push(r);
        byAcademy.set(r.academy_id, list);
      }

      // A registration paid by hand may also sit on a waiting online
      // payment: cancel that one, so its link can't be paid as well.
      const oldLinkIds = await releaseRegistrationPayments(
        client,
        regs.map((r) => r.id),
        'Marked paid by hand instead.',
      );
      for (const [academyId, group] of byAcademy.entries()) {
        // The fee is fee x students, GST inside (decision Q2): the Payment
        // module splits it. The registrations are marked paid right here.
        const { id: paymentId } = await openPayment(client, {
          academyId,
          purpose: 'competition_fee',
          amountPaise: comp.fee_per_student_paise * group.length,
          competitionId,
          registrationsCount: group.length,
          paid,
          settle: false,
        });
        await client.query(
          `UPDATE registrations SET paid = true, payment_id = $2 WHERE id = ANY($1::bigint[])`,
          [group.map((g) => g.id), paymentId],
        );
      }
      const messages = regs.map((r) => examDetailsMessage(comp, r));
      return { count: regs.length, oldLinkIds, tell: await queueFamilyMessages(client, messages) };
    });
  },

  /**
   * Withdraws one unpaid registration (academyId limits it to that
   * academy's own). Cancels its waiting payment; returns Razorpay link ids
   * to cancel once saved.
   */
  async withdrawRegistration(competitionId, regId, academyId = null) {
    return inTransaction(
      async (client) => {
        assertCompetitionCan(await lockCompetition(client, competitionId), 'withdraw');
        const { rows } = await client.query(
          `SELECT id, paid FROM registrations
          WHERE id = $1 AND competition_id = $2 AND ($3::bigint IS NULL OR academy_id = $3)
          FOR UPDATE`,
          [regId, competitionId, academyId],
        );
        if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such registration.');
        if (rows[0].paid) {
          throw new AppError(409, 'ALREADY_PAID', "A student you have paid for can't be removed.");
        }
        const linkIds = await releaseRegistrationPayments(
          client,
          [regId],
          'A student on this payment was withdrawn.',
        );
        await client.query(`DELETE FROM registrations WHERE id = $1`, [regId]);
        return linkIds;
      },
      { again: true },
    );
  },

  /**
   * Moves registrations to another Slot (D-66), all of them or none: an academy's
   * own, or anyone's when the Owner does it (academyId null, D-105). Returns how many
   * really moved, and `tell` for the families of the paid ones among them.
   */
  async moveSlots(competitionId, regIds, slot, academyId = null) {
    return inTransaction(async (client) => {
      const comp = await lockCompetition(client, competitionId);
      assertCompetitionCan(comp, 'move');
      assertSlot(comp, slot);
      const { rows } = await client.query(
        `SELECT r.*, s.name AS student_name FROM registrations r JOIN students s ON s.id = r.student_id
          WHERE r.id = ANY($1::bigint[]) AND r.competition_id = $2
            AND ($3::bigint IS NULL OR r.academy_id = $3)
          ORDER BY r.id FOR UPDATE OF r`,
        [regIds, competitionId, academyId],
      );
      if (rows.length !== new Set(regIds).size) throw new AppError(404, 'NOT_FOUND', 'No such registration.');
      const moving = rows.filter((r) => Number(r.slot) !== slot);
      if (moving.length) {
        await client.query(`UPDATE registrations SET slot = $2 WHERE id = ANY($1::bigint[])`, [
          moving.map((r) => r.id),
          slot,
        ]);
      }
      const messages = moving
        .filter((r) => r.paid)
        .map((r) => examDetailsMessage(comp, { ...r, slot }, { changed: true }));
      return { moved: moving.length, tell: await queueFamilyMessages(client, messages) };
    });
  },

  /**
   * This academy's active students for the Register screen (app #14), each
   * marked when already registered in the competition, so the app greys
   * them out.
   */
  async studentsForCompetition(academyId, competitionId) {
    const { rows } = await query(
      `SELECT s.id, s.name, s.roll_no, s.level, s.group_id, r.id AS registration_id
         FROM students s
         LEFT JOIN registrations r ON r.student_id = s.id AND r.competition_id = $2
        WHERE s.academy_id = $1 AND s.status = 'active'
        ORDER BY s.level, s.name, s.id`,
      [academyId, competitionId],
    );
    return rows;
  },

  /** True when every one of these students belongs to the academy. */
  async allStudentsOf(academyId, studentIds) {
    const { rows } = await query(
      `SELECT count(*)::int AS n FROM students WHERE academy_id = $1 AND id = ANY($2::bigint[])`,
      [academyId, studentIds],
    );
    return rows[0].n === new Set(studentIds).size;
  },

  async getRegistrationPaper(competitionId, regId) {
    const reg = (
      await query(
        `SELECT r.*, ${REGISTRATION_LEVEL_SQL} AS level, s.name AS student_name, s.roll_no,
                a.name AS academy_name, ca.id AS attempt_id, ca.status AS attempt_status, ca.score,
                ca.time_taken_seconds
           FROM registrations r
           JOIN competitions c ON c.id = r.competition_id
           JOIN students s ON s.id = r.student_id
           JOIN academies a ON a.id = r.academy_id
           LEFT JOIN competition_attempts ca ON ca.registration_id = r.id
          WHERE r.id = $1 AND r.competition_id = $2`,
        [regId, competitionId],
      )
    ).rows[0];
    if (!reg) throw new AppError(404, 'NOT_FOUND', 'No such registration.');
    const questions = (
      await query(
        `SELECT cp.id, cp.position, cp.type, cp.numbers, cp.answer,
                ans.answer_given, ans.is_correct, ans.time_taken_ms
           FROM competition_papers cp
           LEFT JOIN competition_answers ans
             ON ans.competition_paper_id = cp.id AND ans.competition_attempt_id = $2
          WHERE cp.registration_id = $1
          ORDER BY cp.position`,
        [regId, reg.attempt_id ?? null],
      )
    ).rows;
    return { registration: reg, questions };
  },

  async listResults(competitionId, f = {}) {
    const filter = listFilter();
    filter.is('r.competition_id', competitionId);
    filter.add('r.paid = true');
    filter.search(f.search, ['s.name', 's.roll_no']);
    filter.is(REGISTRATION_LEVEL_SQL, f.level);
    filter.is('r.academy_id', f.academyId);
    if (f.minMarks !== undefined) filter.add('ca.score >= ?', f.minMarks);
    const { rows } = await query(
      `SELECT r.id AS registration_id, r.student_id, r.academy_id, ${REGISTRATION_LEVEL_SQL} AS level, r.slot,
              s.name AS student_name, s.roll_no, a.name AS academy_name,
              ca.id AS attempt_id, ca.status AS attempt_status, ca.score,
              ca.time_taken_seconds, ca.rank_in_level,
              (SELECT count(*)::int FROM competition_papers p WHERE p.registration_id = r.id) AS paper_length
         FROM registrations r
         JOIN competitions c ON c.id = r.competition_id
         JOIN students s ON s.id = r.student_id
         JOIN academies a ON a.id = r.academy_id
         LEFT JOIN competition_attempts ca ON ca.registration_id = r.id
        ${filter.where()}
        ORDER BY ${REGISTRATION_LEVEL_SQL} ASC, ca.rank_in_level ASC NULLS LAST, ca.score DESC NULLS LAST,
                 ca.time_taken_seconds ASC NULLS LAST, lower(s.name)`,
      filter.params,
    );
    return rows;
  },

  async ensureCertificates(competitionId, attemptIds) {
    if (!attemptIds.length) return;
    await query(
      `INSERT INTO certificates (competition_attempt_id)
       SELECT unnest($1::bigint[])
       ON CONFLICT (competition_attempt_id) DO NOTHING`,
      [attemptIds],
    );
  },
};
