// AOS26: the question bank's guard for competitions (D-59, D-79).
//
// A competition's Paper has its question count at every level, so the bank
// must keep at least that many questions at each level from the moment
// registration opens until the papers are drawn. Four things can change
// that: opening registration, raising the count, deleting a question and
// moving one to another level. Each takes the same lock first, so two of
// them can't both pass their check and together leave a level short.

import { AppError } from '../utils/httpError.js';
import { LEVELS } from '../services/question.rules.js';

// Any fixed number works; it only has to be the same everywhere.
const BANK_LOCK_KEY = 260059;

// The short level names the competition messages use (S-16 wording: "L8 has only 12 questions").
const label = (level) => (level === 0 ? 'Pre-level' : `L${level}`);

export const questionBank = {
  /** Takes the bank lock until the end of the client's transaction. */
  async lock(client) {
    await client.query(`SELECT pg_advisory_xact_lock($1)`, [BANK_LOCK_KEY]);
  },

  /** How many questions each level has, every level listed. */
  async countsByLevel(client) {
    const { rows } = await client.query(
      `SELECT level, count(*)::int AS count FROM questions GROUP BY level ORDER BY level`,
    );
    const map = new Map(rows.map((r) => [Number(r.level), r.count]));
    return LEVELS.map((level) => ({ level, count: map.get(level) ?? 0 }));
  },

  /** Throws SHORT_BANK if any level has fewer questions than `questionCount`. */
  async assertEnough(client, questionCount) {
    const short = (await this.countsByLevel(client)).find((c) => c.count < questionCount);
    if (short) {
      throw new AppError(
        409,
        'SHORT_BANK',
        `${label(short.level)} has only ${short.count} ${short.count === 1 ? 'question' : 'questions'}, you asked for ${questionCount}.`,
        'questionCount',
      );
    }
  },

  /**
   * Throws BANK_IN_USE if taking one question out of `level` would leave
   * fewer than a competition open for registration needs.
   */
  async assertCanLoseOne(client, level) {
    const { rows } = await client.query(
      `SELECT name, question_count FROM competitions
        WHERE status = 'registration_open'
        ORDER BY question_count DESC, id
        LIMIT 1`,
    );
    const needs = rows[0];
    if (!needs) return;
    const { rows: counted } = await client.query(
      `SELECT count(*)::int AS n FROM questions WHERE level = $1`,
      [level],
    );
    const left = counted[0].n - 1;
    if (left < needs.question_count) {
      throw new AppError(
        409,
        'BANK_IN_USE',
        `${label(Number(level))} would have ${left} question${left === 1 ? '' : 's'}, and ${needs.name} needs ${needs.question_count}.`,
      );
    }
  },
};
