// AOS26: the Competition attempt module with a fake clock (spec #55, ticket #56, D-71).
// Runs on a real Postgres or in-memory PGlite (npm run test:db). Skipped unless AOS26_DB_TEST=1.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';

let query;
let pool;
const stamp = (Date.now() % 1_000_000) + 7;

after(async () => pool?.end());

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
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');
  const { tickCompetitions } = await import('../services/competition.clock.js');
  const attempt = await import('../services/competition.attempt.js');

  // Owner, academy and two paid students, one competition with a 1-question paper.
  const ownerId = (
    await query(
      `INSERT INTO owners (name, email, password_hash) VALUES ('Att owner', $1, 'x') RETURNING id`,
      [`attowner${stamp}@test.local`],
    )
  ).rows[0].id;
  sessionLookups.owner = async (id) => (id === ownerId ? new Date('2026-01-01T00:00:00Z') : undefined);
  const ownerToken = signToken({ sub: ownerId, role: 'owner' });
  const app = createApp();
  const owner = (method, path, body = {}) =>
    request(app)[method](`/api/owner${path}`).set('Authorization', `Bearer ${ownerToken}`).send(body);

  const academyId = (
    await query(
      `INSERT INTO academies (name, owner_name, phone, email, status)
       VALUES ($1, 'Ravi', $2, $3, 'active') RETURNING id`,
      [`Att Academy ${stamp}`, `7${String(stamp).padStart(9, '3')}`, `att${stamp}@test.local`],
    )
  ).rows[0].id;
  const addStudent = async (name, roll) =>
    Number(
      (
        await query(
          `INSERT INTO students (academy_id, name, level, roll_no, status)
           VALUES ($1, $2, 1, $3, 'active') RETURNING id`,
          [academyId, name, roll],
        )
      ).rows[0].id,
    );
  const sitter = await addStudent('Kavya', `ATT${stamp}A`);
  const stayedHome = await addStudent('Nila', `ATT${stamp}B`);
  await query(
    `INSERT INTO questions (level, type, numbers, answer)
     SELECT 1, 'add_sub', ARRAY[4, 5], 9 WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = 1)`,
  );
  for (const level of [0, 2, 3, 4, 5, 6, 7, 8]) {
    await query(
      `INSERT INTO questions (level, type, numbers, answer)
       SELECT $1, 'add_sub', ARRAY[1, 2], 3 WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = $1)`,
      [level],
    );
  }

  const day = new Date(Date.now() + 3 * 864e5 + 5.5 * 3600e3).toISOString().slice(0, 10);
  const made = await owner('post', '/competitions', {
    name: `Attempt Cup ${stamp}`,
    questionCount: 1,
    examDay: day,
    fromHour: 10,
    toHour: 12,
    timeLimitMinutes: 30,
    seats: 10,
    feePerStudentPaise: 10000,
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const C = made.body.competition.id;
  assert.equal((await owner('post', `/competitions/${C}/open`)).status, 200);
  const reg = await owner('post', `/competitions/${C}/registrations`, {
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
  });

  await t.test('a student inside the exam is not Absent; one with no attempt is', async () => {
    const res = await owner('get', `/competitions/${C}/results`);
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
    const competition = (await query(`SELECT * FROM competitions WHERE id = $1`, [C])).rows[0];
    const mine = await attempt.studentResult({ competition, studentId: sitter });
    assert.equal(mine.score, 1);
    assert.equal(mine.absent, false);
    const theirs = await attempt.studentResult({ competition, studentId: stayedHome });
    assert.equal(theirs.absent, true);
  });
});
