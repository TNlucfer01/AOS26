// AOS26: add or remove students after Send (app #20, AD-14) on a REAL
// Postgres, called the way the app calls the routes: adding holds a credit
// per student (refused when short) and messages their parents; removing works
// only for a student who hasn't started, and their credit comes back.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 11;

let app;
let query;
let pool;
let signToken;
let mail;
let whatsapp;
let inApp;

async function setup() {
  if (app) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  mail = memoryTransport();
  whatsapp = memoryTransport();
  inApp = memoryTransport(); // Send goes in-app only (#98)
  useTransports({ email: mail, whatsapp, in_app: inApp });
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  app = createApp();
  for (const level of [2, 3]) {
    await query(
      `INSERT INTO questions (level, type, numbers, answer)
       SELECT $1::smallint, 'add_sub', ARRAY[1, 2]::numeric[], 3
        WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = $1 AND type = 'add_sub')`,
      [level],
    );
  }
}

async function makeAcademy(n, credits) {
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, credits_total)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days', $4) RETURNING id`,
    [
      `Add Academy ${stamp}-${n}`,
      `5${String(stamp * 10 + n).padStart(9, '6')}`,
      `add${stamp}${n}@test.local`,
      credits,
    ],
  );
  return Number(rows[0].id);
}

let kids = 0;
async function makeStudents(academyId, count, level = 2) {
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    const { rows } = await query(
      `INSERT INTO students (academy_id, name, level, roll_no, status, email)
       VALUES ($1, $2, $3, $4, 'active', $5) RETURNING id`,
      [academyId, `Add kid ${kids}`, level, `ADD${stamp}-${kids}`, `addkid${stamp}-${kids}@test.local`],
    );
    ids.push(Number(rows[0].id));
    kids += 1;
  }
  return ids;
}

function api(academyId) {
  const token = signToken({ sub: String(academyId), role: 'academy', academyId }, null);
  const as = (req) => req.set('Authorization', `Bearer ${token}`);
  return {
    get: (path) => as(request(app).get(`/api/academy${path}`)),
    post: (path, body = {}) => as(request(app).post(`/api/academy${path}`)).send(body),
    delete: (path) => as(request(app).delete(`/api/academy${path}`)),
  };
}

/** A sent Level 2 assessment for `count` new students. */
async function sent(academyId, count) {
  const ids = await makeStudents(academyId, count);
  const made = await api(academyId).post('/assessments', {
    name: 'Add test',
    timeLimitMinutes: 10,
    endsAt: new Date(Date.now() + 864e5).toISOString(),
    studentIds: ids,
    countsByLevel: { 2: { addSub: 1 } },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.assessment.id;
  const res = await api(academyId).post(`/assessments/${id}/send`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { id, ids };
}

/** Credits the New assessment form says are left (pool less used and held). */
async function creditsLeft(academyId) {
  return (await api(academyId).get('/assessments/new')).body.creditsLeft;
}

after(async () => pool?.end());

test('adding after Send holds a credit per student and messages their parents', { skip }, async () => {
  await setup();
  const A = await makeAcademy(1, 10);
  const { id } = await sent(A, 2);
  assert.equal(await creditsLeft(A), 8);
  const added = await makeStudents(A, 3);
  const before = inApp.sent.length;

  const res = await api(A).post(`/assessments/${id}/students`, { studentIds: added });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.added, 3);
  assert.equal(res.body.assessment.studentCount, 5);
  assert.equal(await creditsLeft(A), 5);
  // Each added student's parent gets the Send message, nobody else again.
  const to = inApp.sent
    .slice(before)
    .map((m) => m.studentId)
    .sort();
  assert.deepEqual(to, [...added].sort());
  assert.equal(mail.sent.length, 0, 'no email to families');
  assert.match(inApp.sent.at(-1).text, /has sent .* a test: Add test/);

  const results = await api(A).get(`/assessments/${id}/results`);
  assert.equal(results.body.assigned, 5);
});

test('adding is refused when credits are short, and nothing changes', { skip }, async () => {
  await setup();
  const A = await makeAcademy(2, 4);
  const { id } = await sent(A, 2);
  const added = await makeStudents(A, 3);
  const before = inApp.sent.length;

  const res = await api(A).post(`/assessments/${id}/students`, { studentIds: added });
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'CREDITS_SHORT');
  assert.equal(res.body.error.message, 'You need 3 credits and have 2. Remove 1 student or buy an add-on.');
  assert.equal(await creditsLeft(A), 2);
  assert.equal((await api(A).get(`/assessments/${id}/results`)).body.assigned, 2);
  assert.equal(inApp.sent.length, before, 'no parent is messaged');
});

test(
  "removing works only for a student who hasn't started, and their credit comes back",
  { skip },
  async () => {
    await setup();
    const A = await makeAcademy(3, 10);
    const { id, ids } = await sent(A, 3);
    await query(
      `UPDATE attempts SET status = 'started', started_at = now() WHERE assessment_id = $1 AND student_id = $2`,
      [id, ids[1]],
    );
    await query(
      `UPDATE attempts SET status = 'submitted', started_at = now(), submitted_at = now(), score = 1
      WHERE assessment_id = $1 AND student_id = $2`,
      [id, ids[2]],
    );
    assert.equal(await creditsLeft(A), 7);

    const res = await api(A).delete(`/assessments/${id}/students/${ids[0]}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.creditsReturned, 1);
    assert.equal(res.body.assessment.studentCount, 2);
    assert.equal(await creditsLeft(A), 8);

    for (const started of [ids[1], ids[2]]) {
      const no = await api(A).delete(`/assessments/${id}/students/${started}`);
      assert.equal(no.status, 409, JSON.stringify(no.body));
      assert.equal(no.body.error.code, 'ALREADY_STARTED');
    }
    assert.equal(await creditsLeft(A), 8);
    const results = (await api(A).get(`/assessments/${id}/results`)).body;
    assert.equal(results.assigned, 2);
    // The app offers Remove only to those who haven't started.
    assert.deepEqual(
      results.notTaken.map((n) => [n.studentId, n.started]),
      [[ids[1], true]],
    );

    // Removed again, or never in it: not found.
    assert.equal((await api(A).delete(`/assessments/${id}/students/${ids[0]}`)).status, 404);
  },
);

test(
  "tenant isolation: another academy's token can't see, add to or remove from this assessment",
  { skip },
  async () => {
    await setup();
    const A = await makeAcademy(4, 10);
    const B = await makeAcademy(5, 10);
    const { id, ids } = await sent(A, 1);
    const theirs = await makeStudents(B, 1);
    const mine = await makeStudents(A, 1);

    assert.equal((await api(B).get(`/assessments/${id}/results`)).status, 404);
    assert.equal((await api(B).post(`/assessments/${id}/students`, { studentIds: theirs })).status, 404);
    assert.equal((await api(B).delete(`/assessments/${id}/students/${ids[0]}`)).status, 404);
    // Nor can A add B's student to its own assessment.
    const foreign = await api(A).post(`/assessments/${id}/students`, { studentIds: theirs });
    assert.equal(foreign.status, 400, JSON.stringify(foreign.body));
    assert.equal(foreign.body.error.field, 'studentIds');

    assert.equal((await api(A).get(`/assessments/${id}/results`)).body.assigned, 1);
    assert.deepEqual([await creditsLeft(A), await creditsLeft(B)], [9, 10]);
    const ok = await api(A).post(`/assessments/${id}/students`, { studentIds: mine });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  },
);

test(
  'adding is refused for a student already in it, a level without a paper, or once it has closed',
  { skip },
  async () => {
    await setup();
    const A = await makeAcademy(6, 10);
    const { id, ids } = await sent(A, 1);

    const again = await api(A).post(`/assessments/${id}/students`, { studentIds: ids });
    assert.equal(again.status, 400, JSON.stringify(again.body));
    assert.equal(again.body.error.message, 'A picked student is already in it.');

    const level3 = await makeStudents(A, 1, 3);
    const noPaper = await api(A).post(`/assessments/${id}/students`, { studentIds: level3 });
    assert.equal(noPaper.status, 409, JSON.stringify(noPaper.body));
    assert.equal(noPaper.body.error.code, 'LEVEL_WITHOUT_QUESTIONS');
    assert.match(noPaper.body.error.message, /Only students in Level 2 can be added\.$/);

    // Past the end time, before the clock has closed it: too late to add.
    await query(`UPDATE assessments SET ends_at = now() - interval '1 minute' WHERE id = $1`, [id]);
    const late = await api(A).post(`/assessments/${id}/students`, { studentIds: await makeStudents(A, 1) });
    assert.equal(late.status, 409, JSON.stringify(late.body));
    assert.equal(late.body.error.code, 'NOT_RUNNING');
    assert.equal(await creditsLeft(A), 9);
    await query(`UPDATE assessments SET ends_at = now() + interval '1 day' WHERE id = $1`, [id]);

    assert.equal((await api(A).post(`/assessments/${id}/close`)).status, 200);
    const later = await makeStudents(A, 1);
    const closed = await api(A).post(`/assessments/${id}/students`, { studentIds: later });
    assert.equal(closed.status, 409, JSON.stringify(closed.body));
    assert.equal(closed.body.error.code, 'NOT_RUNNING');
    const gone = await api(A).delete(`/assessments/${id}/students/${ids[0]}`);
    assert.equal(gone.body.error.code, 'NOT_RUNNING');
    // Closed with nobody started: every held credit came back.
    assert.equal(await creditsLeft(A), 10);
  },
);
