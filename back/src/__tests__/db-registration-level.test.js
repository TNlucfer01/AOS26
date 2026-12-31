// AOS26: which Level a Registration is in (D-60), on a REAL Postgres. It
// follows the student while registration is open, and stays locked after that.
// One student changes Level, and every reader must give the same answer.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 377;
// Far ahead, so nothing else in the database is touched.
const at = (hour) => new Date(`2033-03-20T${hour}:00:00+05:30`);

let pool;
after(async () => pool?.end());

test('a Registration follows the student, then keeps the Level it was locked at', { skip }, async (t) => {
  let query;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');
  const { tickCompetitions } = await import('../services/competition.lifecycle.js');
  const one = async (sql, params) => (await query(sql, params)).rows[0].id;

  const ownerId = await one(
    `INSERT INTO owners (name, email, password_hash) VALUES ('Level owner', $1, 'x') RETURNING id`,
    [`levelowner${stamp}@test.local`],
  );
  sessionLookups.owner = async (id) => (id === ownerId ? new Date('2026-01-01T00:00:00Z') : undefined);
  for (const level of [2, 3, 4]) {
    await query(`INSERT INTO questions (level, type, numbers, answer) VALUES ($1, 'add_sub', '{4,5}', 9)`, [
      level,
    ]);
  }
  const academyId = Number(
    await one(
      `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, student_limit)
       VALUES ('Level Academy', 'Sri', $1, $2, 'active', now() + interval '30 days', 10) RETURNING id`,
      [`5${String(stamp).padStart(9, '7')}`, `levelacademy${stamp}@test.local`],
    ),
  );
  const studentId = Number(
    await one(
      `INSERT INTO students (academy_id, name, level, roll_no, status)
       VALUES ($1, 'Asha', 2, $2, 'active') RETURNING id`,
      [academyId, `LV${stamp}`],
    ),
  );
  const C = Number(
    await one(
      `INSERT INTO competitions (public_code, name, exam_opens_at, exam_closes_at, time_limit_minutes, seats,
                                 question_count, fee_per_student_paise, status)
       VALUES ($1, 'Level Cup', $2, $3, 30, 100, 1, 0, 'registration_open') RETURNING id`,
      [`LV${stamp}`, at('10'), at('12')],
    ),
  );

  const app = createApp();
  const as = async (claims, path) => {
    const res = await request(app)
      .get(path)
      .set('Authorization', `Bearer ${signToken(claims, null)}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  const owner = (path) => as({ sub: ownerId, role: 'owner' }, `/api/owner${path}`);
  const academy = (path) => as({ sub: String(academyId), role: 'academy', academyId }, `/api/academy${path}`);
  const student = (path) =>
    as({ sub: String(studentId), role: 'student', academyId, studentId }, `/api/student${path}`);

  const { competitionStore } = await import('../models/competition.model.js');
  const {
    created: [reg],
  } = await competitionStore.registerStudents(C, [{ studentId, slot: 10 }]);

  /** What every reader says now. */
  async function levels() {
    const list = `/competitions/${C}/registrations`;
    return {
      owner: (await owner(list)).registrations.map((r) => r.level),
      ownerFilter3: (await owner(`${list}?level=3`)).registrations.length,
      ownerPaper: (await owner(`${list}/${reg.id}/paper`)).registration.level,
      academy: (await academy(list)).registrations.map((r) => r.level),
      studentApp: (await student('/competitions')).competitions.map((c) => c.levelName),
    };
  }

  await t.test('open: every list and filter follows the student', async () => {
    assert.deepEqual(await levels(), {
      owner: [2],
      ownerFilter3: 0,
      ownerPaper: 2,
      academy: [2],
      studentApp: ['Level 2'],
    });
    await query(`UPDATE students SET level = 3 WHERE id = $1`, [studentId]);
    assert.deepEqual(await levels(), {
      owner: [3],
      ownerFilter3: 1,
      ownerPaper: 3,
      academy: [3],
      studentApp: ['Level 3'],
    });
  });

  await t.test('closed: the Level, the Paper and the results stay where they were locked', async () => {
    await tickCompetitions(at('10'));
    await query(`UPDATE students SET level = 4 WHERE id = $1`, [studentId]);
    assert.deepEqual(await levels(), {
      owner: [3],
      ownerFilter3: 1,
      ownerPaper: 3,
      academy: [3],
      studentApp: ['Level 3'],
    });
    const paper = await query(`SELECT level FROM competition_papers WHERE registration_id = $1`, [reg.id]);
    assert.deepEqual(
      paper.rows.map((p) => p.level),
      [3],
    );
    await tickCompetitions(at('12'));
    const results = await owner(`/competitions/${C}/results?level=3`);
    assert.deepEqual(
      results.results.map((r) => [r.studentName, r.level, r.absent]),
      [['Asha', 3, true]],
    );
  });
});
