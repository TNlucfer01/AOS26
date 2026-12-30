// AOS26: Archived students are left out of every student picker (Academy app
// #94, AD-21) on a REAL Postgres, called the way the app calls the routes
// (seam 1). The pickers (New assessment step 2, add after Send, Promote,
// Change level, Register students) never list an Archived student, and the
// server refuses one if a picker that was out of date sends it anyway, naming
// the student. All of them go through one Student picker (pickStudents).
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 17;

let app;
let query;
let pool;
let signToken;
let ownerToken;

after(async () => pool?.end());

async function setup() {
  if (app) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  useTransports({ email: memoryTransport(), whatsapp: memoryTransport(), in_app: memoryTransport() });
  const owner = (
    await query(
      `INSERT INTO owners (name, email, password_hash) VALUES ('Picker owner', $1, 'x') RETURNING id`,
      [`pickowner${stamp}@test.local`],
    )
  ).rows[0].id;
  sessionLookups.owner = async (id) => (id === owner ? new Date('2026-01-01T00:00:00Z') : undefined);
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  ownerToken = signToken({ sub: owner, role: 'owner' });
  app = createApp();
  // The same seed questions as db-academy-register.test.js (4 + 5 at Level
  // 1), because the DB tests share one database.
  for (let level = 0; level <= 8; level += 1) {
    const [a, b] = level === 1 ? [4, 5] : [1, 2];
    await query(
      `INSERT INTO questions (level, type, numbers, answer)
       SELECT $1::smallint, 'add_sub', ARRAY[$2::numeric, $3::numeric], $4::numeric
        WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = $1::smallint)`,
      [level, a, b, a + b],
    );
  }
}

let academies = 0;
async function makeAcademy() {
  academies += 1;
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, credits_total)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days', 50) RETURNING id`,
    [
      `Picker Academy ${stamp}-${academies}`,
      `3${String(stamp * 10 + academies).padStart(9, '8')}`,
      `pick${stamp}${academies}@test.local`,
    ],
  );
  return Number(rows[0].id);
}

let kids = 0;
async function makeStudent(academyId, name, status = 'active') {
  kids += 1;
  const roll = `PK${stamp}${kids}`;
  const { rows } = await query(
    `INSERT INTO students (academy_id, name, level, roll_no, login_username, status, archived_at, email)
     VALUES ($1, $2, 1, $3, $3, $4, CASE WHEN $4 = 'archived' THEN now() END, $5) RETURNING id`,
    [academyId, name, roll, status, `${roll.toLowerCase()}@test.local`],
  );
  return Number(rows[0].id);
}

function api(academyId) {
  const token = signToken({ sub: String(academyId), role: 'academy', academyId }, null);
  const as = (req) => req.set('Authorization', `Bearer ${token}`);
  return {
    get: (path) => as(request(app).get(`/api/academy${path}`)),
    post: (path, body = {}) => as(request(app).post(`/api/academy${path}`)).send(body),
  };
}

const draft = (studentIds) => ({
  name: 'Picker test',
  timeLimitMinutes: 10,
  endsAt: new Date(Date.now() + 864e5).toISOString(),
  studentIds,
  countsByLevel: { 1: { addSub: 1 } },
});

async function openCompetition() {
  const day = new Date(Date.now() + 3 * 864e5 + 5.5 * 3600e3).toISOString().slice(0, 10);
  const asOwner = (req) => req.set('Authorization', `Bearer ${ownerToken}`);
  const made = await asOwner(request(app).post('/api/owner/competitions')).send({
    name: `Picker Cup ${stamp}`,
    questionCount: 1,
    examDay: day,
    fromHour: 10,
    toHour: 12,
    timeLimitMinutes: 30,
    seats: 10,
    feePerStudentPaise: 10000,
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.competition.id;
  assert.equal((await asOwner(request(app).post(`/api/owner/competitions/${id}/open`))).status, 200);
  return id;
}

function assertArchivedRefusal(res, studentId, name) {
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'STUDENT_ARCHIVED');
  assert.equal(res.body.error.message, `${name} is inactive. Make them active first to pick them.`);
  assert.deepEqual(res.body.error.studentIds, [studentId]);
}

test('New assessment and add after Send leave Archived students out and refuse them', { skip }, async () => {
  await setup();
  const A = await makeAcademy();
  const asha = await makeStudent(A, 'Asha K.');
  const ravi = await makeStudent(A, 'Ravi M.', 'archived');

  const form = await api(A).get('/assessments/new');
  assert.equal(form.status, 200, JSON.stringify(form.body));
  const offered = form.body.students.map((s) => s.id);
  assert.ok(offered.includes(asha));
  assert.ok(!offered.includes(ravi), 'step 2 never lists an Archived student');

  assertArchivedRefusal(await api(A).post('/assessments', draft([asha, ravi])), ravi, 'Ravi M.');

  const made = await api(A).post('/assessments', draft([asha]));
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.assessment.id;
  assert.equal((await api(A).post(`/assessments/${id}/send`)).status, 200);
  assertArchivedRefusal(
    await api(A).post(`/assessments/${id}/students`, { studentIds: [ravi] }),
    ravi,
    'Ravi M.',
  );
  const { rows } = await query(`SELECT count(*)::int AS n FROM attempts WHERE student_id = $1`, [ravi]);
  assert.equal(rows[0].n, 0, 'nothing was added for the Archived student');
});

test('Promote leaves Archived students out and refuses them', { skip }, async () => {
  await setup();
  const A = await makeAcademy();
  const asha = await makeStudent(A, 'Asha P.');
  const ravi = await makeStudent(A, 'Ravi P.', 'archived');

  const list = await api(A).get('/promote');
  assert.equal(list.status, 200, JSON.stringify(list.body));
  const offered = list.body.data.map((s) => s.id);
  assert.ok(offered.includes(asha));
  assert.ok(!offered.includes(ravi));

  assertArchivedRefusal(
    await api(A).post('/promote', { studentIds: [asha, ravi], reason: 'Term 1' }),
    ravi,
    'Ravi P.',
  );
  const { rows } = await query(`SELECT count(*)::int AS n FROM promotions WHERE student_id = ANY($1)`, [
    [asha, ravi],
  ]);
  assert.equal(rows[0].n, 0, 'nobody moved');
});

test('Register students leaves Archived students out and refuses them', { skip }, async () => {
  await setup();
  const A = await makeAcademy();
  const asha = await makeStudent(A, 'Asha R.');
  const ravi = await makeStudent(A, 'Ravi R.', 'archived');
  const C = await openCompetition();

  const choices = await api(A).get(`/competitions/${C}/students`);
  assert.equal(choices.status, 200, JSON.stringify(choices.body));
  const offered = choices.body.students.map((s) => s.id);
  assert.ok(offered.includes(asha));
  assert.ok(!offered.includes(ravi));

  const res = await api(A).post(`/competitions/${C}/registrations`, {
    registrations: [
      { studentId: asha, slot: 10 },
      { studentId: ravi, slot: 10 },
    ],
  });
  assertArchivedRefusal(res, ravi, 'Ravi R.');
  const { rows } = await query(`SELECT count(*)::int AS n FROM registrations WHERE competition_id = $1`, [C]);
  assert.equal(rows[0].n, 0, 'the refused request saved nothing');
});

test('Change level refuses an Archived student and moves nobody', { skip }, async () => {
  await setup();
  const A = await makeAcademy();
  const asha = await makeStudent(A, 'Asha L.');
  const ravi = await makeStudent(A, 'Ravi L.', 'archived');

  assertArchivedRefusal(
    await api(A).post('/students/level', { studentIds: [asha, ravi], toLevel: 3, reason: 'Term 1' }),
    ravi,
    'Ravi L.',
  );
  const { rows } = await query(`SELECT id, level FROM students WHERE id = ANY($1) ORDER BY id`, [
    [asha, ravi],
  ]);
  assert.deepEqual(
    rows.map((r) => Number(r.level)),
    [1, 1],
    'neither level changed',
  );
  const moved = await query(`SELECT count(*)::int AS n FROM promotions WHERE student_id = ANY($1)`, [
    [asha, ravi],
  ]);
  assert.equal(moved.rows[0].n, 0);

  const ok = await api(A).post('/students/level', { studentIds: [asha], toLevel: 3, reason: 'Term 1' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.changed, 1);
});

test("another academy's token can't pick or learn about the Archived student", { skip }, async () => {
  await setup();
  const A = await makeAcademy();
  const B = await makeAcademy();
  const ravi = await makeStudent(A, 'Ravi T.', 'archived');
  const res = await api(B).post('/assessments', draft([ravi]));
  assert.equal(res.status, 400, JSON.stringify(res.body));
  assert.notEqual(res.body.error.code, 'STUDENT_ARCHIVED', "B isn't told A's student is archived");
  const promote = await api(B).post('/promote', { studentIds: [ravi], reason: 'Not mine' });
  assert.equal(promote.status, 404);
  const level = await api(B).post('/students/level', { studentIds: [ravi], toLevel: 2, reason: 'Not mine' });
  assert.equal(level.status, 404);
});
