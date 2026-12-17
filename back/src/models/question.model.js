// AOS26: the question bank (M08). Questions are plain sums the owner types
// (D-4, D-23). Assessments copy each question when they are sent (D-27,
// D-30), so editing or deleting one here never changes a past result.
// While a competition is open for registration, a delete or a move to another
// level that would leave its level short is refused (D-79).

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { questionBank } from './questionBank.model.js';

const COLUMNS = `id, level, type, numbers, answer::text AS answer, created_at, updated_at`;

export const questionStore = {
  /** How many questions each level has, and of each type. */
  async levelCounts() {
    return (
      await query(
        `SELECT level, count(*)::int AS total,
                count(*) FILTER (WHERE type = 'add_sub')::int AS add_sub,
                count(*) FILTER (WHERE type = 'multiply')::int AS multiply,
                count(*) FILTER (WHERE type = 'divide')::int AS divide
           FROM questions GROUP BY level ORDER BY level`,
      )
    ).rows;
  },

  /** One level's questions, oldest first (so # stays the same). */
  async list(level, f = {}) {
    const params = [level];
    let where = 'level = $1';
    if (f.type) {
      params.push(f.type);
      where += ` AND type = $${params.length}`;
    }
    if (f.search) {
      // Search by any number in the sum or by the answer.
      params.push(f.search);
      where += ` AND (array_to_string(numbers, ' ') ~ ('(^| |-)' || $${params.length} || '( |$)')
                      OR answer = $${params.length}::numeric)`;
    }
    return (await query(`SELECT ${COLUMNS} FROM questions WHERE ${where} ORDER BY id`, params)).rows;
  },

  async findById(id) {
    return (await query(`SELECT ${COLUMNS} FROM questions WHERE id = $1`, [id])).rows[0];
  },

  /** Same sum already at this level? (stops typing one twice) */
  async findSame(q, exceptId = null) {
    return (
      await query(
        `SELECT id FROM questions WHERE level = $1 AND type = $2 AND numbers = $3::numeric[]
           AND ($4::bigint IS NULL OR id <> $4) LIMIT 1`,
        [q.level, q.type, q.numbers, exceptId],
      )
    ).rows[0];
  },

  async create(q) {
    const { rows } = await query(
      `INSERT INTO questions (level, type, numbers, answer) VALUES ($1, $2, $3::numeric[], $4) RETURNING id`,
      [q.level, q.type, q.numbers, q.answer],
    );
    return this.findById(rows[0].id);
  },

  async update(id, q) {
    await inTransaction(async (client) => {
      await questionBank.lock(client);
      const { rows } = await client.query(`SELECT level FROM questions WHERE id = $1 FOR UPDATE`, [id]);
      if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such question.');
      if (Number(rows[0].level) !== q.level) await questionBank.assertCanLoseOne(client, rows[0].level);
      await client.query(
        `UPDATE questions SET level = $2, type = $3, numbers = $4::numeric[], answer = $5, updated_at = now()
          WHERE id = $1`,
        [id, q.level, q.type, q.numbers, q.answer],
      );
    });
    return this.findById(id);
  },

  async remove(id) {
    return inTransaction(async (client) => {
      await questionBank.lock(client);
      const { rows } = await client.query(`SELECT level FROM questions WHERE id = $1 FOR UPDATE`, [id]);
      if (!rows[0]) return undefined;
      await questionBank.assertCanLoseOne(client, rows[0].level);
      const removed = await client.query(`DELETE FROM questions WHERE id = $1 RETURNING ${COLUMNS}`, [id]);
      return removed.rows[0];
    });
  },
};
