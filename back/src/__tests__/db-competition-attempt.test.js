// AOS26: the Competition attempt module with a fake clock (spec #55, ticket #56, D-71).
// Runs on a real Postgres or in-memory PGlite (npm run test:db). Skipped unless AOS26_DB_TEST=1.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;

after(async () => world?.close());

// A fixed exam day far ahead, so nothing else in the database touches it.
// Slot 10 = 10:00 to 11:00 India time; the time limit is 30 minutes.
const IST = (hhmm) => new Date(`2031-01-10T${hhmm}:00+05:30`);

async function rejects(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code, err.message);
    return true;
  });
}

test('competition attempt: slot window, deadline, auto-submit and Absent', { skip }, async (t) => {
  world = await testWorld('ATT');
  const { query } = world;
  const { tickCompetitions } = await import('../services/competition.lifecycle.js');
  const attempt = await import('../services/competition.attempt.js');

  // Owner, academy and two paid students, one competition with a 1-question paper.
  const ownerId = await world.owner();
  const owner = world.asOwner(ownerId);
  const academyId = await world.academy();
  const [sitter, stayedHome] = await world.students(academyId, 2);
  const C = await world.competition(ownerId);
  const reg = await owner.post(`/competitions/${C}/registrations`, {
    registrations: [
      { studentId: sitter, slot: 10 },
      { studentId: stayedHome, slot: 10 },
    ],
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  // Paid in SQL so no exam-details message is sent; then move the exam to the fixed day.
  await query(`UPDATE registrations SET paid = true WHERE competition_id = $1`, [C]);
  await query(`UPDATE competitions SET exam_opens_at = $2, exam_closes_at = $3 WHERE id = $1`, [
    C,
    IST('10:00'),
    IST('12:00'),
  ]);
  await tickCompetitions(IST('10:00'));
  // The Paper is drawn from the whole Question Bank: make its sum a known one.
  await query(
    `UPDATE competition_papers SET type = 'add_sub', numbers = '{4,5}', answer = 9 WHERE competition_id = $1`,
    [C],
  );

  const phoneKey = 'phone-a';
  const who = { competitionId: C, studentId: sitter, body: { phoneKey } };

  await t.test('start is refused outside the student’s own Slot', async () => {
    await rejects(attempt.startAttempt({ ...who, now: IST('11:00') }), 'NOT_YOUR_SLOT');
  });

  await t.test('the deadline is the earlier of time limit and Slot end', async () => {
    const started = await attempt.startAttempt({ ...who, now: IST('10:40') });
    // 10:40 + 30 min = 11:10, but the Slot ends at 11:00.
    assert.equal(started.test.secondsLeft, 20 * 60);
    assert.equal(started.questions.length, 1);

    const paperId = started.questions[0].id;
    const saved = await attempt.saveAnswer({
      ...who,
      body: { phoneKey, paperId, answerGiven: 9 },
      now: IST('10:50'),
    });
    assert.deepEqual(saved, { ok: true });
    await rejects(
      attempt.saveAnswer({ ...who, body: { phoneKey, paperId, answerGiven: 9 }, now: IST('11:00') }),
      'TIME_UP',
    );
    await rejects(
      attempt.saveAnswers({
        ...who,
        body: { phoneKey, answers: [{ paperId, answerGiven: 9 }] },
        now: IST('11:00'),
      }),
      'TIME_UP',
    );
  });

  await t.test('a student inside the exam is not Absent; one with no attempt is', async () => {
    const res = await owner.get(`/competitions/${C}/results`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const byId = new Map(res.body.results.map((r) => [r.studentId, r]));
    assert.equal(byId.get(sitter).absent, false);
    assert.equal(byId.get(stayedHome).absent, true);
  });

  await t.test('the clock hands the paper in at the same deadline', async () => {
    await attempt.autoSubmitExpired(IST('10:59'));
    let row = (
      await query(
        `SELECT ca.* FROM competition_attempts ca JOIN registrations r ON r.id = ca.registration_id
          WHERE r.competition_id = $1 AND r.student_id = $2`,
        [C, sitter],
      )
    ).rows[0];
    assert.equal(row.status, 'started');

    await attempt.autoSubmitExpired(IST('11:00'));
    row = (await query(`SELECT * FROM competition_attempts WHERE id = $1`, [row.id])).rows[0];
    assert.equal(row.status, 'auto_submitted');
    assert.equal(new Date(row.submitted_at).toISOString(), IST('11:00').toISOString());
    assert.equal(row.time_taken_seconds, 20 * 60);

    await rejects(attempt.startAttempt({ ...who, now: IST('10:59') }), 'SUBMITTED');
    const again = await attempt.submitAttempt({ ...who, now: IST('11:05') });
    assert.deepEqual(again, { ok: true, status: 'auto_submitted', timeUp: true });
  });

  await t.test('results: the sitter is marked right, the other is Absent', async () => {
    await tickCompetitions(IST('12:00'));
    await query(`UPDATE competitions SET status = 'results_released' WHERE id = $1`, [C]);
    const mine = async (studentId) =>
      (await attempt.studentCompetitions({ studentId, now: IST('12:00') })).find((c) => c.id === C);
    assert.equal((await mine(sitter)).result.score, 1);
    assert.equal((await mine(stayedHome)).state, 'absent');
  });
});
