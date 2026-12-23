// AOS26: Academy app assessments (app #16 onward). Every query filters by
// academy_id, so another academy's assessment is never found (multi-tenant
// rule). No query here returns question text (D-46), except attemptReview:
// the paper inside one handed-in attempt (AD-22, app #82).

import crypto from 'node:crypto';
import { inTransaction, query } from '../config/db.js';
import {
  ATTEMPT_DEADLINE_SQL,
  closeCredits,
  creditsShort,
  HANDED_IN_SQL,
} from '../services/academy.assessment.js';
import { accuracySql, levelSatSql, paperLengthSql, rightCountSql } from '../services/attempt.result.js';
import { creditsHeldSql, creditsLeftOf } from '../services/credits.js';
import { lockAcademyFor } from '../services/academy.standing.js';
import { levelName, QUESTION_TYPES } from '../services/question.rules.js';
import { AppError } from '../utils/httpError.js';
import { useCredits } from './academyPlan.model.js';
import { pickStudents } from './student.model.js';

/** A picked id that isn't an active student of this academy (a draft, add after Send). */
function notYourActive() {
  return new AppError(400, 'INVALID', 'Pick active students of your academy.', 'studentIds');
}

function makeCode() {
  return `AST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

const LIST_SQL = `
  SELECT t.id, t.public_code, t.name, t.status, t.levels, t.time_limit_minutes, t.ends_at,
         t.sent_at, t.closed_at, t.created_at,
         CASE WHEN t.status = 'draft'
              THEN (SELECT count(*)::int FROM assessment_students x WHERE x.assessment_id = t.id)
              ELSE (SELECT count(*)::int FROM attempts at WHERE at.assessment_id = t.id AND at.academy_id = t.academy_id)
         END AS student_count,
         (SELECT count(*)::int FROM attempts at
           WHERE at.assessment_id = t.id AND at.academy_id = t.academy_id
             AND at.status IN ${HANDED_IN_SQL}) AS took_count
    FROM assessments t
   WHERE t.academy_id = $1`;

export const academyAssessmentStore = {
  /** Drafts, running and closed: running first, then drafts, then closed, newest first. */
  async list(academyId) {
    const { rows } = await query(
      `${LIST_SQL}
       ORDER BY CASE t.status WHEN 'sent' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
                coalesce(t.sent_at, t.created_at) DESC, t.id DESC`,
      [academyId],
    );
    return rows;
  },

  /** What the New assessment form starts from: credits, active students, bank sizes per level. */
  async formFacts(academyId) {
    const academy = (
      await query(
        `SELECT a.credits_total, a.credits_used, ${creditsHeldSql('a')} AS credits_held
           FROM academies a WHERE a.id = $1`,
        [academyId],
      )
    ).rows[0];
    const students = (
      await query(
        `SELECT id, name, roll_no, level FROM students
          WHERE academy_id = $1 AND status = 'active' ORDER BY level, lower(name), id`,
        [academyId],
      )
    ).rows;
    // #94: so a picker that was out of date gets a reason naming them.
    const archived = (
      await query(`SELECT id, name FROM students WHERE academy_id = $1 AND status = 'archived'`, [academyId])
    ).rows;
    const levelCounts = (
      await query(
        `SELECT level,
                count(*) FILTER (WHERE type = 'add_sub')::int AS add_sub,
                count(*) FILTER (WHERE type = 'multiply')::int AS multiply,
                count(*) FILTER (WHERE type = 'divide')::int AS divide
           FROM questions GROUP BY level`,
      )
    ).rows;
    return { academy, students, levelCounts, archived };
  },

  /** One assessment and the students picked for it. Null if not this academy's. */
  async find(academyId, id) {
    const row = (await query(`${LIST_SQL} AND t.id = $2`, [academyId, id])).rows[0];
    if (!row) return null;
    const extra = (await query(`SELECT counts_by_level FROM assessments WHERE id = $1`, [id])).rows[0];
    const students = (
      await query(
        `SELECT s.id, s.name, s.level FROM assessment_students x JOIN students s ON s.id = x.student_id
          WHERE x.assessment_id = $1 AND x.academy_id = $2 ORDER BY s.level, lower(s.name)`,
        [id, academyId],
      )
    ).rows;
    return { ...row, counts_by_level: extra.counts_by_level, students };
  },

  /**
   * Saves a draft (new when id is null). The plan must be running
   * (makeAssessment, D-26), the picked students must be the academy's own
   * active students, and a draft can only be changed while it is a draft.
   */
  async saveDraft(academyId, id, d, createdBy) {
    return inTransaction(async (client) => {
      await lockAcademyFor(client, academyId, { action: 'makeAssessment', lock: 'share' });
      await pickStudents(client, { academyId, studentIds: d.studentIds, invalid: notYourActive() });
      let assessmentId = id;
      if (id == null) {
        const made = await client.query(
          `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts,
                                    counts_by_level, ends_at, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [
            academyId,
            makeCode(),
            d.name,
            d.levels,
            d.timeLimitMinutes,
            JSON.stringify(d.questionCounts),
            JSON.stringify(d.countsByLevel),
            d.endsAt,
            createdBy,
          ],
        );
        assessmentId = made.rows[0].id;
      } else {
        const { rows } = await client.query(
          `SELECT status FROM assessments WHERE id = $1 AND academy_id = $2 FOR UPDATE`,
          [id, academyId],
        );
        if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such assessment.');
        if (rows[0].status !== 'draft') {
          throw new AppError(
            409,
            'NOT_DRAFT',
            'This assessment has been sent, so it can no longer be changed.',
          );
        }
        await client.query(
          `UPDATE assessments SET name = $3, levels = $4, time_limit_minutes = $5, question_counts = $6,
                  counts_by_level = $7, ends_at = $8
            WHERE id = $1 AND academy_id = $2`,
          [
            id,
            academyId,
            d.name,
            d.levels,
            d.timeLimitMinutes,
            JSON.stringify(d.questionCounts),
            JSON.stringify(d.countsByLevel),
            d.endsAt,
          ],
        );
        await client.query(`DELETE FROM assessment_students WHERE assessment_id = $1`, [id]);
      }
      await client.query(
        `INSERT INTO assessment_students (assessment_id, student_id, academy_id)
         SELECT $1::bigint, unnest($2::bigint[]), $3::bigint`,
        [assessmentId, d.studentIds, academyId],
      );
      return Number(assessmentId);
    });
  },

  /**
   * Send (app #17), all in one transaction:
   *  1. Lock the academy row, so two Sends count credits one after the other,
   *     and check the plan is running (sendAssessment, D-26).
   *  2. Refuse when credits left (total - used - held) are fewer than the
   *     students, with how many are missing.
   *  3. Copy the questions, one paper per level (D-27, D-30, D-47), at random
   *     from that level's bank.
   *  4. Make each student's attempt, hold 1 credit per student, mark it sent.
   * Returns the assessment and the students to message (with parents'
   * contacts), for after the commit.
   */
  async send(academyId, id, now = new Date()) {
    return inTransaction(async (client) => {
      const academy = await lockAcademyFor(client, academyId, {
        action: 'sendAssessment',
        columns: ['a.credits_total', 'a.credits_used'],
      });
      const t = await lockAssessment(client, academyId, id);
      if (t.status !== 'draft')
        throw new AppError(409, 'NOT_DRAFT', 'This assessment has already been sent.');
      if (!t.ends_at || new Date(t.ends_at) <= now) {
        throw new AppError(400, 'INVALID', 'The end time has passed. Choose a new end time first.', 'endsAt');
      }

      const students = (
        await client.query(
          `SELECT s.id, s.name, s.level, s.email, s.whatsapp, s.parent_phone
             FROM assessment_students x JOIN students s ON s.id = x.student_id
            WHERE x.assessment_id = $1 AND s.academy_id = $2 AND s.status = 'active'
            ORDER BY s.level, s.id`,
          [id, academyId],
        )
      ).rows;
      if (!students.length) throw new AppError(400, 'INVALID', 'Pick at least one student.', 'studentIds');

      await assertCreditsFor(client, academyId, academy, students.length);

      // A student may have changed level since the draft: every level needs counts.
      const counts = t.counts_by_level ?? {};
      const levels = [...new Set(students.map((s) => Number(s.level)))].sort((a, b) => a - b);
      for (const level of levels) {
        const c = counts[level] ?? counts[String(level)];
        if (!c || QUESTION_TYPES.every((type) => !Number(c[type] ?? 0))) {
          throw new AppError(
            409,
            'LEVEL_WITHOUT_QUESTIONS',
            `A student is now in ${levelName(level)}, which has no questions in this assessment. Open the draft and set them.`,
            `countsByLevel.${level}`,
          );
        }
      }

      for (const level of levels) {
        const c = counts[level] ?? counts[String(level)];
        let position = 0;
        for (const type of QUESTION_TYPES) {
          const n = Number(c[type] ?? 0);
          if (!n) continue;
          const picked = await client.query(
            `INSERT INTO assessment_questions (assessment_id, level, position, type, numbers, answer, copied_from_question_id)
             SELECT $1::bigint, q.level, ($5::int + row_number() OVER ())::smallint, q.type, q.numbers, q.answer, q.id
               FROM (SELECT * FROM questions WHERE level = $2 AND type = $3 ORDER BY random() LIMIT $4) q
             RETURNING id`,
            [id, level, type, n, position],
          );
          if (picked.rowCount < n) {
            throw new AppError(
              409,
              'BANK_SHORT',
              `${levelName(level)} has only ${picked.rowCount} ${type === 'add_sub' ? 'add and subtract' : type} questions. Lower the count and send again.`,
              `countsByLevel.${level}.${type === 'add_sub' ? 'addSub' : type}`,
            );
          }
          position += n;
        }
      }

      await insertAttempts(client, { assessmentId: id, academyId, students });
      const sent = (
        await client.query(
          `UPDATE assessments SET status = 'sent', sent_at = $3, levels = $4, credits_held = $5
            WHERE id = $1 AND academy_id = $2 RETURNING *`,
          [id, academyId, now, levels, students.length],
        )
      ).rows[0];
      return { assessment: sent, academyName: academy.name, students };
    });
  },

  /**
   * Close (app #19): at the end time, or by Close early. In one transaction:
   * lock the academy (its credits) and the assessment, refuse unless it is
   * running, give back the credits of students who never started and spend
   * the rest (closeCredits), then mark it closed. A student who started
   * keeps their full minutes and is auto-submitted by the clock afterwards.
   * Returns { creditsReturned }.
   */
  async close(academyId, id, now = new Date()) {
    return inTransaction(async (client) => {
      await lockAcademyFor(client, academyId);
      const t = await lockAssessment(client, academyId, id);
      if (t.status !== 'sent') throw notRunning(t.status);
      const notStarted = (
        await client.query(
          `SELECT count(*)::int AS n FROM attempts
            WHERE assessment_id = $1 AND academy_id = $2 AND status = 'assigned'`,
          [id, academyId],
        )
      ).rows[0].n;
      const { returned, used } = closeCredits({ held: t.credits_held, notStarted });
      await useCredits(client, { academyId, count: used, assessmentId: Number(id) });
      await client.query(
        `UPDATE assessments SET status = 'closed', closed_at = $3, credits_held = 0
          WHERE id = $1 AND academy_id = $2`,
        [id, academyId, now],
      );
      return { creditsReturned: returned };
    });
  },

  /** Moves the end time of a running assessment (app #19). */
  async moveEnd(academyId, id, endsAt) {
    const { rows } = await query(
      `UPDATE assessments SET ends_at = $3 WHERE id = $1 AND academy_id = $2 AND status = 'sent' RETURNING id`,
      [id, academyId, endsAt],
    );
    if (!rows[0]) {
      const t = (
        await query(`SELECT status FROM assessments WHERE id = $1 AND academy_id = $2`, [id, academyId])
      ).rows[0];
      if (!t) throw new AppError(404, 'NOT_FOUND', 'No such assessment.');
      throw notRunning(t.status);
    }
  },

  /**
   * Add students after Send (app #20, AD-14), in one transaction like Send:
   * lock the academy (its credits) and the assessment, refuse unless it is
   * running, check each student is this academy's, active, not in it yet and
   * in a level it has a paper for, refuse when credits left are fewer than
   * the students, then make their attempts and hold 1 credit each.
   * Returns the assessment and the added students to message.
   */
  async addStudents(academyId, id, studentIds, now = new Date()) {
    return inTransaction(async (client) => {
      const academy = await lockAcademyFor(client, academyId, {
        action: 'sendAssessment',
        columns: ['a.credits_total', 'a.credits_used'],
      });
      const t = await lockAssessment(client, academyId, id);
      if (t.status !== 'sent') throw notRunning(t.status);
      // Past the end, the clock closes it within a minute: too late to add.
      if (!t.ends_at || new Date(t.ends_at) <= now) {
        throw new AppError(
          409,
          'NOT_RUNNING',
          'The end time has passed, so students can no longer be added.',
        );
      }

      const students = (await pickStudents(client, { academyId, studentIds, invalid: notYourActive() })).sort(
        (a, b) => Number(a.level) - Number(b.level) || Number(a.id) - Number(b.id),
      );
      const already = (
        await client.query(
          `SELECT count(*)::int AS n FROM attempts
            WHERE assessment_id = $1 AND academy_id = $2 AND student_id = ANY($3::bigint[])`,
          [id, academyId, studentIds],
        )
      ).rows[0].n;
      if (already) {
        throw new AppError(
          400,
          'INVALID',
          already === 1
            ? 'A picked student is already in it.'
            : `${already} picked students are already in it.`,
          'studentIds',
        );
      }
      // Each level's paper was copied at Send; a new level has none.
      const papers = new Set(
        (
          await client.query(`SELECT DISTINCT level FROM assessment_questions WHERE assessment_id = $1`, [id])
        ).rows.map((r) => Number(r.level)),
      );
      const outside = students.find((s) => !papers.has(Number(s.level)));
      if (outside) {
        throw new AppError(
          409,
          'LEVEL_WITHOUT_QUESTIONS',
          `${outside.name} is in ${levelName(Number(outside.level))}, which has no questions in ${t.name}. Only students in ${[
            ...papers,
          ]
            .sort((a, b) => a - b)
            .map(levelName)
            .join(', ')} can be added.`,
          'studentIds',
        );
      }

      await assertCreditsFor(client, academyId, academy, students.length);

      await insertAttempts(client, { assessmentId: id, academyId, students });
      // Kept in step with the attempts, so the assessment page lists them.
      await client.query(
        `INSERT INTO assessment_students (assessment_id, student_id, academy_id)
         SELECT $1::bigint, unnest($2::bigint[]), $3::bigint
         ON CONFLICT DO NOTHING`,
        [id, students.map((s) => s.id), academyId],
      );
      const updated = (
        await client.query(
          `UPDATE assessments SET credits_held = credits_held + $3
            WHERE id = $1 AND academy_id = $2 RETURNING *`,
          [id, academyId, students.length],
        )
      ).rows[0];
      return { assessment: updated, academyName: academy.name, students };
    });
  },

  /**
   * Remove a student after Send (app #20, AD-14): only while it is running
   * and only if they haven't started. Their attempt goes and their held
   * credit comes back. Returns { creditsReturned }.
   */
  async removeStudent(academyId, id, studentId) {
    return inTransaction(async (client) => {
      await lockAcademyFor(client, academyId);
      const t = await lockAssessment(client, academyId, id);
      if (t.status !== 'sent') throw notRunning(t.status);
      const at = (
        await client.query(
          `SELECT id, status FROM attempts
            WHERE assessment_id = $1 AND academy_id = $2 AND student_id = $3 FOR UPDATE`,
          [id, academyId, studentId],
        )
      ).rows[0];
      if (!at) throw new AppError(404, 'NOT_FOUND', 'This student is not in the assessment.');
      if (at.status !== 'assigned') {
        throw new AppError(
          409,
          'ALREADY_STARTED',
          'This student has started, so they can no longer be removed.',
        );
      }
      await dropNotStartedAttempt(client, { attemptId: at.id, assessmentId: id, academyId, studentId });
      return { creditsReturned: 1 };
    });
  },

  /**
   * The assessment clock (app #19, AD-12), safe to run again and again:
   *  1. Close every running assessment whose end time has come (close()).
   *  2. Hand in every started attempt whose minutes are up
   *     (ATTEMPT_DEADLINE_SQL), marked from its saved answers, whether the
   *     assessment is still running or closed while they were in it.
   * Returns how many it closed and handed in.
   */
  async tick(now = new Date()) {
    const due = (
      await query(
        `SELECT id, academy_id, ends_at FROM assessments WHERE status = 'sent' AND ends_at <= $1 ORDER BY id`,
        [now],
      )
    ).rows;
    let closed = 0;
    for (const t of due) {
      try {
        await this.close(Number(t.academy_id), Number(t.id), new Date(t.ends_at ?? now));
        closed += 1;
      } catch (err) {
        // NOT_RUNNING: closed by Close early in the meantime. Any other error is
        // this assessment's own: the rest must still close and be handed in.
        if (err?.code !== 'NOT_RUNNING') {
          console.error(`Assessment ${t.id} could not be closed:`, err.message);
        }
      }
    }
    // Lock first, mark second: a student's last answer may be saving right now,
    // and the marks must count it.
    const handedIn = await inTransaction(async (client) => {
      const timeUp = await client.query(
        `SELECT at.id FROM attempts at JOIN assessments t ON t.id = at.assessment_id
          WHERE at.status = 'started' AND ${ATTEMPT_DEADLINE_SQL} <= $1
          ORDER BY at.id
            FOR UPDATE OF at`,
        [now],
      );
      return client.query(
        `UPDATE attempts at
          SET status = 'auto_submitted',
              submitted_at = ${ATTEMPT_DEADLINE_SQL},
              time_taken_seconds = t.time_limit_minutes::int * 60,
              score = marks.score,
              accuracy_percent = round(100.0 * marks.score / nullif(marks.out_of, 0), 2)
         FROM assessments t,
              LATERAL (SELECT x.id, ${paperLengthSql('x', 's')} AS out_of,
                              ${rightCountSql('x.id')} AS score
                         FROM attempts x JOIN students s ON s.id = x.student_id
                        WHERE x.assessment_id = t.id AND x.status = 'started') marks
        WHERE t.id = at.assessment_id
          AND marks.id = at.id
          AND at.id = ANY($1::bigint[])`,
        [timeUp.rows.map((r) => r.id)],
      );
    });
    return { closed, handedIn: handedIn.rowCount ?? 0 };
  },

  /**
   * Attempt review (app #82, AD-22): one handed-in attempt of this academy,
   * its paper's questions in order with the answer row if any, and every
   * handed-in attempt on the same paper (for the rank). Null if the attempt
   * isn't this academy's or hasn't been handed in, so the paper of a running
   * attempt stays hidden (D-46).
   */
  async attemptReview(academyId, attemptId) {
    const attempt = (
      await query(
        `SELECT at.id, at.assessment_id, t.name AS assessment_name, at.student_id, s.name AS student_name,
                ${levelSatSql('at', 's')} AS level, at.status, at.score, ${accuracySql('at', 's')} AS accuracy_percent,
                at.time_taken_seconds
           FROM attempts at
           JOIN assessments t ON t.id = at.assessment_id AND t.academy_id = at.academy_id
           JOIN students s ON s.id = at.student_id
          WHERE at.id = $1 AND at.academy_id = $2 AND at.status IN ${HANDED_IN_SQL}`,
        [attemptId, academyId],
      )
    ).rows[0];
    if (!attempt) return null;
    const questions = (
      await query(
        `SELECT q.position, q.type, q.numbers, q.answer, a.answer_given, a.is_correct, a.time_taken_ms
           FROM assessment_questions q
           LEFT JOIN answers a ON a.assessment_question_id = q.id AND a.attempt_id = $3
          WHERE q.assessment_id = $1 AND q.level = $2
          ORDER BY q.position`,
        [attempt.assessment_id, attempt.level, attemptId],
      )
    ).rows;
    const levelAttempts = (
      await query(
        `SELECT at.id, at.score, at.time_taken_seconds
           FROM attempts at JOIN students s ON s.id = at.student_id
          WHERE at.assessment_id = $1 AND at.academy_id = $2
            AND ${levelSatSql('at', 's')} = $3 AND at.status IN ${HANDED_IN_SQL}`,
        [attempt.assessment_id, academyId, attempt.level],
      )
    ).rows;
    return { attempt, questions, levelAttempts };
  },

  /**
   * Results (app #18): every attempt with its paper's level, marks and time,
   * and each level's paper length.
   * Null if not this academy's.
   */
  async results(academyId, id) {
    const t = (
      await query(
        `SELECT t.id, t.public_code, t.name, t.status, t.ends_at, t.time_limit_minutes, t.levels,
                a.name AS academy_name
           FROM assessments t JOIN academies a ON a.id = t.academy_id
          WHERE t.id = $1 AND t.academy_id = $2`,
        [id, academyId],
      )
    ).rows[0];
    if (!t) return null;
    const attempts = (
      await query(
        `SELECT at.id, at.student_id, s.name, s.roll_no, ${levelSatSql('at', 's')} AS level, at.status, at.score,
                at.time_taken_seconds, at.submitted_at, s.email, s.whatsapp, s.parent_phone,
                s.status AS student_status
           FROM attempts at JOIN students s ON s.id = at.student_id
          WHERE at.assessment_id = $1 AND at.academy_id = $2
          ORDER BY lower(s.name), s.id`,
        [id, academyId],
      )
    ).rows;
    const papers = (
      await query(
        `SELECT level, count(*)::int AS n FROM assessment_questions WHERE assessment_id = $1 GROUP BY level`,
        [id],
      )
    ).rows;
    return {
      assessment: t,
      attempts,
      outOfByLevel: Object.fromEntries(papers.map((p) => [Number(p.level), p.n])),
    };
  },
};

/**
 * Refuses (409 CREDITS_SHORT, with how many are missing) when the academy's
 * credits left (total - used - held by running assessments) are fewer than
 * `needed`. Used by Send and Add students (app #17, #20); call it inside the
 * transaction after locking the academy row, so two calls count one by one.
 */
async function assertCreditsFor(client, academyId, academy, needed) {
  const held = (
    await client.query(`SELECT ${creditsHeldSql('a')} AS n FROM academies a WHERE a.id = $1`, [academyId])
  ).rows[0].n;
  const have = creditsLeftOf({ ...academy, credits_held: held });
  const short = creditsShort(needed, have);
  if (short) {
    throw new AppError(409, 'CREDITS_SHORT', short.message, null, {
      needed: short.needed,
      have: short.have,
      missing: short.missing,
      offers: ['remove_students', 'buy_addon'],
    });
  }
}

/**
 * The one NOT_RUNNING refusal (409) for a step that needs a running
 * assessment: "Send it first" for a draft, `closedWords` for a closed one.
 */
export function notRunning(status, closedWords = 'This assessment has already closed.') {
  return new AppError(409, 'NOT_RUNNING', status === 'draft' ? 'Send the assessment first.' : closedWords);
}

/** Locks this academy's assessment for a change, or 404. Call after locking the academy row. */
async function lockAssessment(client, academyId, id) {
  const t = (
    await client.query(`SELECT * FROM assessments WHERE id = $1 AND academy_id = $2 FOR UPDATE`, [
      id,
      academyId,
    ])
  ).rows[0];
  if (!t) throw new AppError(404, 'NOT_FOUND', 'No such assessment.');
  return t;
}

/**
 * Makes one attempt per student (Send and add after Send). Each attempt
 * keeps the level of the paper it got (#18).
 */
async function insertAttempts(client, { assessmentId, academyId, students }) {
  await client.query(
    `INSERT INTO attempts (assessment_id, student_id, academy_id, level)
     SELECT $1::bigint, x.student_id, $3::bigint, x.level
       FROM unnest($2::bigint[], $4::smallint[]) AS x (student_id, level)`,
    [assessmentId, students.map((s) => s.id), academyId, students.map((s) => Number(s.level))],
  );
}

/**
 * Takes a student who hasn't started out of a running assessment: their
 * attempt and their place go, and the credit held for them comes back
 * (remove after Send, app #20; archive, #93). The caller has locked the
 * academy and checked the attempt is still 'assigned'.
 */
export async function dropNotStartedAttempt(client, { attemptId, assessmentId, academyId, studentId }) {
  await client.query(`DELETE FROM attempts WHERE id = $1`, [attemptId]);
  await client.query(
    `DELETE FROM assessment_students WHERE assessment_id = $1 AND academy_id = $2 AND student_id = $3`,
    [assessmentId, academyId, studentId],
  );
  await client.query(
    `UPDATE assessments SET credits_held = greatest(credits_held - 1, 0) WHERE id = $1 AND academy_id = $2`,
    [assessmentId, academyId],
  );
}
