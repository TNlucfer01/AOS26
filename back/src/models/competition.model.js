// AOS26: M10 Competitions data access.
// Covers owner competition management, registrations, manual payments,
// student paper inspection, results, release scheduling, and certificates.

import crypto from 'node:crypto';
import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { dateToIstDayHour } from '../utils/indiaTime.js';
import { openPayment } from './payment.model.js';
import { releaseRegistrationPayments } from './competitionPayment.model.js';
import { questionBank } from './questionBank.model.js';
import { pickStudents } from './student.model.js';
import {
  assertRegistrationOpen,
  assertSlot,
  assertSlotsKept,
  REGISTRATION_LEVEL_SQL,
  registrationIsOpen,
} from '../services/competition.rules.js';

const COMP_LIST_SQL = `
  SELECT c.*,
         (SELECT count(*)::int FROM registrations r WHERE r.competition_id = c.id) AS seats_used,
         (SELECT count(*)::int FROM registrations r WHERE r.competition_id = c.id AND r.paid) AS paid_count,
         (SELECT count(*)::int FROM registrations r WHERE r.competition_id = c.id AND NOT r.paid) AS unpaid_count,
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

function likeParam(text) {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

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

export const competitionStore = {
  async list({ search, status } = {}) {
    const where = [];
    const params = [];
    if (search) {
      params.push(likeParam(search));
      where.push(`(c.name ILIKE $${params.length} OR c.public_code ILIKE $${params.length})`);
    }
    if (status) {
      params.push(status);
      where.push(`c.status = $${params.length}`);
    }
    const sql = `${COMP_LIST_SQL} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY c.exam_opens_at DESC, c.id DESC`;
    return (await query(sql, params)).rows;
  },

  /**
   * The Academy app's Competitions tab (app #13): competitions open for
   * registration, and any later one this academy has entries in. Counts are
   * the seats used by everyone and this academy's own entries, never other
   * academies' details.
   */
  async listForAcademy(academyId) {
    const { rows } = await query(
      `SELECT c.*,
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
         ) best ON c.status = 'results_released'
        WHERE c.status = 'registration_open'
           OR (c.status <> 'draft'
               AND EXISTS (SELECT 1 FROM registrations r WHERE r.competition_id = c.id AND r.academy_id = $1))
        ORDER BY (c.status = 'registration_open') DESC, c.exam_opens_at DESC, c.id DESC`,
      [academyId],
    );
    return rows;
  },

  async findById(id) {
    return (await query(`${COMP_LIST_SQL} WHERE c.id = $1`, [id])).rows[0];
  },

  async create(c) {
    const { rows } = await query(
      `INSERT INTO competitions (public_code, name, description, question_count,
                                 exam_opens_at, exam_closes_at, time_limit_minutes,
                                 seats, fee_per_student_paise, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'draft')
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
      ],
    );
    return this.findById(rows[0].id);
  },

  /**
   * Saves an edit. Refused when new hours would drop a Slot a student is
   * registered in. Returns the competition and, when the exam day changed, the
   * paid registrations whose families must be told.
   */
  async update(id, c) {
    const toTell = await inTransaction(async (client) => {
      // Bank lock first, then the row: the same order as openRegistration (D-79).
      await questionBank.lock(client);
      const { rows } = await client.query(`SELECT * FROM competitions WHERE id = $1 FOR UPDATE`, [id]);
      const existing = rows[0];
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'No such competition.');
      if (!['draft', 'registration_open'].includes(existing.status)) {
        throw new AppError(409, 'LOCKED', 'This competition can no longer be edited.');
      }
      // Once registration is open the bank was already checked; re-check if the count goes up.
      if (existing.status === 'registration_open' && c.questionCount > existing.question_count) {
        await questionBank.assertEnough(client, c.questionCount);
      }
      const { rows: regs } = await client.query(
        `SELECT r.*, s.name AS student_name FROM registrations r JOIN students s ON s.id = r.student_id
          WHERE r.competition_id = $1`,
        [id],
      );
      const paid = regs.filter((r) => r.paid);
      if (paid.length > 0 && c.feePerStudentPaise !== existing.fee_per_student_paise) {
        throw new AppError(409, 'FEE_LOCKED', "Fee can't change after payments.", 'feePerStudentPaise');
      }
      assertSlotsKept(
        c,
        regs.map((r) => Number(r.slot)),
      );
      if (c.seats < regs.length) {
        throw new AppError(409, 'SEATS_TAKEN', `${regs.length} students are already registered.`, 'seats');
      }
      await client.query(
        `UPDATE competitions
            SET name = $2, description = $3, question_count = $4,
                exam_opens_at = $5, exam_closes_at = $6, time_limit_minutes = $7,
                seats = $8, fee_per_student_paise = $9
          WHERE id = $1`,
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
        ],
      );
      const dayBefore = dateToIstDayHour(existing.exam_opens_at).day;
      return dayBefore === dateToIstDayHour(c.examOpensAt).day ? [] : paid;
    });
    return { competition: await this.findById(id), toTell };
  },

  async removeDraft(id) {
    const { rowCount } = await query(`DELETE FROM competitions WHERE id = $1 AND status = 'draft'`, [id]);
    return rowCount > 0;
  },

  /**
   * Draft -> registration open, only if the exam is still ahead and every
   * level has enough questions (D-59). The check and the change happen under
   * the bank lock, so a count change or a question delete can't slip between.
   */
  async openRegistration(id, now = new Date()) {
    await inTransaction(async (client) => {
      await questionBank.lock(client);
      const { rows } = await client.query(`SELECT * FROM competitions WHERE id = $1 FOR UPDATE`, [id]);
      const comp = rows[0];
      if (!comp) throw new AppError(404, 'NOT_FOUND', 'No such competition.');
      if (comp.status !== 'draft') {
        throw new AppError(409, 'NOT_DRAFT', 'Registration is already open or finished.');
      }
      if (new Date(comp.exam_opens_at) <= now) {
        throw new AppError(409, 'IN_PAST', 'Exam must open in the future before opening registration.');
      }
      await questionBank.assertEnough(client, comp.question_count);
      await client.query(`UPDATE competitions SET status = 'registration_open' WHERE id = $1`, [id]);
    });
    return this.findById(id);
  },

  async listRegistrations(competitionId, f = {}) {
    const where = ['r.competition_id = $1'];
    const params = [competitionId];
    const add = (sql, value) => {
      params.push(value);
      where.push(sql.replaceAll('?', `$${params.length}`));
    };
    if (f.search) add('(s.name ILIKE ? OR s.roll_no ILIKE ? OR a.name ILIKE ?)', likeParam(f.search));
    if (f.academyId) add('r.academy_id = ?', f.academyId);
    if (f.level !== undefined) add(`${REGISTRATION_LEVEL_SQL} = ?`, f.level);
    if (f.slot !== undefined) add('r.slot = ?', f.slot);
    if (f.paid === true) where.push('r.paid = true');
    if (f.paid === false) where.push('r.paid = false');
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
        WHERE ${where.join(' AND ')}
        ORDER BY r.registered_at DESC, r.id DESC`,
      params,
    );
    return rows;
  },

  async registerStudents(competitionId, entries) {
    return inTransaction(async (client) => {
      const comp = await lockCompetition(client, competitionId);
      if (!registrationIsOpen(comp)) {
        throw new AppError(409, 'NOT_OPEN', 'Registration is not open for this competition.');
      }
      const used = (
        await client.query(`SELECT count(*)::int AS n FROM registrations WHERE competition_id = $1`, [
          competitionId,
        ])
      ).rows[0].n;
      // The competition row is locked above, so two academies registering at
      // once are counted one after the other (app #14).
      const left = Math.max(0, comp.seats - used);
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
        inserted.push(rows[0]);
      }
      return inserted;
    });
  },

  async markRegistrationsPaid(competitionId, regIds, paid) {
    return inTransaction(async (client) => {
      const comp = await lockCompetition(client, competitionId);
      assertRegistrationOpen(comp, 'pay');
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
      return { comp, regs, oldLinkIds };
    });
  },

  /**
   * Withdraws one unpaid registration (academyId limits it to that
   * academy's own). Cancels its waiting payment; returns Razorpay link ids
   * to cancel once saved.
   */
  async withdrawRegistration(competitionId, regId, academyId = null) {
    return inTransaction(async (client) => {
      assertRegistrationOpen(await lockCompetition(client, competitionId), 'withdraw');
      const { rows } = await client.query(
        `SELECT id, paid FROM registrations
          WHERE id = $1 AND competition_id = $2 AND ($3::bigint IS NULL OR academy_id = $3)
          FOR UPDATE`,
        [regId, competitionId, academyId],
      );
      if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such registration.');
      if (rows[0].paid) {
        throw new AppError(409, 'ALREADY_PAID', 'Paid registrations cannot be withdrawn.');
      }
      const linkIds = await releaseRegistrationPayments(
        client,
        [regId],
        'A student on this payment was withdrawn.',
      );
      await client.query(`DELETE FROM registrations WHERE id = $1`, [regId]);
      return linkIds;
    });
  },

  /**
   * Moves an academy's registration to another Slot (D-66). Returns the
   * competition and, when a paid one really moved, the registration whose
   * family must be told (else null).
   */
  async moveSlot(competitionId, regId, slot, academyId) {
    return inTransaction(async (client) => {
      const comp = await lockCompetition(client, competitionId);
      assertRegistrationOpen(comp, 'move');
      assertSlot(comp, slot);
      const reg = (
        await client.query(
          `SELECT r.*, s.name AS student_name FROM registrations r JOIN students s ON s.id = r.student_id
            WHERE r.id = $1 AND r.competition_id = $2 AND r.academy_id = $3 FOR UPDATE OF r`,
          [regId, competitionId, academyId],
        )
      ).rows[0];
      if (!reg) throw new AppError(404, 'NOT_FOUND', 'No such registration.');
      const moved = Number(reg.slot) !== slot;
      if (moved) await client.query(`UPDATE registrations SET slot = $2 WHERE id = $1`, [regId, slot]);
      return { comp, toTell: moved && reg.paid ? { ...reg, slot } : null };
    });
  },

  /**
   * This academy's active students for the Register screen (app #14), each
   * marked when already registered in the competition, so the app greys
   * them out.
   */
  async studentsForCompetition(academyId, competitionId) {
    const { rows } = await query(
      `SELECT s.id, s.name, s.roll_no, s.level, r.id AS registration_id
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
    const where = ['r.competition_id = $1', 'r.paid = true'];
    const params = [competitionId];
    const add = (sql, value) => {
      params.push(value);
      where.push(sql.replaceAll('?', `$${params.length}`));
    };
    if (f.search) add('(s.name ILIKE ? OR s.roll_no ILIKE ?)', likeParam(f.search));
    if (f.level !== undefined) add(`${REGISTRATION_LEVEL_SQL} = ?`, f.level);
    if (f.academyId) add('r.academy_id = ?', f.academyId);
    if (f.minMarks !== undefined) add('ca.score >= ?', f.minMarks);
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
        WHERE ${where.join(' AND ')}
        ORDER BY ${REGISTRATION_LEVEL_SQL} ASC, ca.rank_in_level ASC NULLS LAST, ca.score DESC NULLS LAST,
                 ca.time_taken_seconds ASC NULLS LAST, lower(s.name)`,
      params,
    );
    return rows;
  },

  async setRelease(competitionId, at) {
    const comp = await this.findById(competitionId);
    if (!comp) throw new AppError(404, 'NOT_FOUND', 'No such competition.');
    if (!['marked', 'results_released'].includes(comp.status)) {
      throw new AppError(409, 'NOT_MARKED', 'Results can only be released after the exam is marked.');
    }
    if (comp.results_released_at) {
      throw new AppError(409, 'ALREADY_RELEASED', 'Results are already released.');
    }
    if (at === 'now') {
      await query(
        `UPDATE competitions
            SET status = 'results_released', results_release_at = now(), results_released_at = now()
          WHERE id = $1`,
        [competitionId],
      );
    } else {
      await query(`UPDATE competitions SET results_release_at = $2 WHERE id = $1`, [competitionId, at]);
    }
    return this.findById(competitionId);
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
