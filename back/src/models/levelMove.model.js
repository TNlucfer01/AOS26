// AOS26: the one place a Student's Level changes (architecture review 24 Dec
// 2026, card 7). Three things move a Level, and they are not the same; the
// table below says how they differ, and nothing else decides it.
//
// Every move is saved in the Level history (the promotions table) with its
// reason, in the same transaction as the new Level.

import { lockAcademyFor } from '../services/academy.standing.js';
import { sendFamilyMessages } from '../services/familyMessage.service.js';
import { levelName } from '../services/question.rules.js';

/**
 * runningPlan  the Academy's plan must be running (changeLevel, D-26)
 * certificate  the Student gets a promotion certificate
 * tellFamily   the family gets an in-app message (AD-20)
 */
export const LEVEL_MOVES = Object.freeze({
  // The Owner edits a student on the website: a correction, never a
  // Promotion, even when the Level goes up (D-86).
  ownerEdit: { runningPlan: false, certificate: false, tellFamily: false },
  // Change level in the Academy app, up or down (app #12).
  changeLevel: { runningPlan: true, certificate: false, tellFamily: false },
  // Promote in the Academy app, one Level up (app #21).
  promote: { runningPlan: true, certificate: true, tellFamily: true },
});

/**
 * Moves these students. `pick` gives their rows, locked: it runs after the
 * Academy is locked, the lock order every caller uses. `toLevel` gives one
 * student's new Level; a student already in it is left as they are.
 * Returns those who moved: [{ id, name, fromLevel, toLevel }].
 */
export async function moveLevels(client, kind, { academyId, pick, toLevel, reason }) {
  const move = LEVEL_MOVES[kind];
  if (move.runningPlan) await lockAcademyFor(client, academyId, { action: 'changeLevel', lock: 'share' });
  const moved = (await pick())
    .map((s) => ({ id: Number(s.id), name: s.name, fromLevel: Number(s.level), toLevel: toLevel(s) }))
    .filter((s) => s.fromLevel !== s.toLevel);
  for (const s of moved) {
    const { rows } = await client.query(
      `INSERT INTO promotions (student_id, academy_id, from_level, to_level, note)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [s.id, academyId, s.fromLevel, s.toLevel, reason],
    );
    if (move.certificate) {
      await client.query(`INSERT INTO certificates (promotion_id) VALUES ($1)`, [rows[0].id]);
    }
    await client.query(`UPDATE students SET level = $2, updated_at = now() WHERE id = $1`, [s.id, s.toLevel]);
  }
  return moved;
}

/**
 * Tells the families, when this kind of move does. Call it once the move is
 * saved: a message that fails never undoes it (#99). No certificate is
 * promised, as the Student app has none for now (SD-1).
 */
export async function tellFamilies(kind, academyId, moved) {
  if (!LEVEL_MOVES[kind].tellFamily) return;
  await sendFamilyMessages(
    moved.map((s) => ({
      trigger: 'promotion',
      academyId,
      studentId: s.id,
      subject: `Moved up to ${levelName(s.toLevel)}`,
      text: `${s.name} has moved up to ${levelName(s.toLevel)}.`,
      about: levelName(s.toLevel),
    })),
  );
}
