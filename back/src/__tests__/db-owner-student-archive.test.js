// AOS26: the Owner archives and unarchives a student on the Markitech website
// (Academy app #95, AD-21) on a REAL Postgres, called the way the website calls
// the routes. Both the website and the Academy app use the student lifecycle
// (D-72), so the rules and the reasons are the same.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 19;

let app;
let query;
let pool;
let ownerToken;

after(async () => pool?.end());

async function setup() {
  if (app) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  useTransports({ email: memoryTransport(), whatsapp: memoryTransport(), in_app: memoryTransport() });
  const owner = (
    await query(
      `INSERT INTO owners (name, email, password_hash) VALUES ('Archive owner', $1, 'x') RETURNING id`,
      [`archowner${stamp}@test.local`],
    )
  ).rows[0].id;
  sessionLookups.owner = async (id) => (id === owner ? new Date('2026-01-01T00:00:00Z') : undefined);
  ownerToken = signToken({ sub: owner, role: 'owner' });
  app = createApp();
}

let academies = 0;
async function makeAcademy(limit = 100) {
  academies += 1;
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, student_limit)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days', $4) RETURNING id`,
    [
      `Owner Archive Academy ${stamp}-${academies}`,
      `2${String(stamp * 10 + academies).padStart(9, '9')}`,
      `oarch${stamp}${academies}@test.local`,
      limit,
    ],
  );
  return Number(rows[0].id);
}

let kids = 0;
async function makeStudent(academyId, name, status = 'active') {
  kids += 1;
  const roll = `OA${stamp}${kids}`;
  const { rows } = await query(
    `INSERT INTO students (academy_id, name, level, roll_no, login_username, status, email)
     VALUES ($1, $2, 1, $3, $3, $4, $5) RETURNING id`,
    [academyId, name, roll, status, `${roll.toLowerCase()}@test.local`],
  );
  return Number(rows[0].id);
}

const asOwner = (req) => req.set('Authorization', `Bearer ${ownerToken}`);
const get = (path) => asOwner(request(app).get(`/api/owner${path}`));
const post = (path) => asOwner(request(app).post(`/api/owner${path}`));

test('the Owner archives a student, finds them under Archived, and unarchives them', { skip }, async () => {
  await setup();
  const A = await makeAcademy();
  const ravi = await makeStudent(A, 'Ravi O.');

  const before = await get(`/students/${ravi}`);
  assert.equal(before.status, 200, JSON.stringify(before.body));
  assert.deepEqual(before.body.canArchive, { ok: true });
  assert.equal(before.body.canUnarchive.ok, false);

  const archived = await post(`/students/${ravi}/archive`);
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  assert.equal(archived.body.student.status, 'archived');
  assert.equal(archived.body.student.statusWords, 'Archived');
  assert.ok(archived.body.student.archivedAt);

  const list = await get(`/students?status=archived&academyId=${A}`);
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.deepEqual(
    list.body.students.map((s) => [s.id, s.statusWords]),
    [[ravi, 'Archived']],
  );

  const page = await get(`/students/${ravi}`);
  assert.equal(page.body.canArchive.code, 'ALREADY_ARCHIVED');
  assert.deepEqual(page.body.canUnarchive, { ok: true });

  const back = await post(`/students/${ravi}/unarchive`);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.student.status, 'active');
  assert.equal(back.body.student.archivedAt, null);
});

test('the Owner gets the same refusals and reasons as the Academy app', { skip }, async () => {
  await setup();
  const A = await makeAcademy(1);
  const ravi = await makeStudent(A, 'Ravi Q.');
  const devi = await makeStudent(await makeAcademy(), 'Devi Q.', 'waiting_approval');

  const waiting = await post(`/students/${devi}/archive`);
  assert.equal(waiting.status, 409);
  assert.equal(waiting.body.error.code, 'NOT_APPROVED');
  assert.equal(
    waiting.body.error.message,
    'Devi Q. is waiting for approval. Approve them first, or delete them.',
  );

  assert.equal((await post(`/students/${ravi}/archive`)).status, 200);
  await makeStudent(A, 'Kavin Q.'); // takes the one free place
  const full = await post(`/students/${ravi}/unarchive`);
  assert.equal(full.status, 409, JSON.stringify(full.body));
  assert.equal(full.body.error.code, 'STUDENT_LIMIT');
  assert.equal(full.body.error.message, "You're at 1 of 1 students. Archive someone or buy an add-on first.");
  assert.equal((await get(`/students/${ravi}`)).body.student.status, 'archived');

  assert.equal((await post('/students/999999999/archive')).status, 404);
});

test("the archive routes are the Owner's only: an academy token is refused", { skip }, async () => {
  await setup();
  const { signToken } = await import('../middlewares/auth.js');
  const A = await makeAcademy();
  const ravi = await makeStudent(A, 'Ravi Z.');
  const academyToken = signToken({ sub: String(A), role: 'academy', academyId: A }, null);
  const res = await request(app)
    .post(`/api/owner/students/${ravi}/archive`)
    .set('Authorization', `Bearer ${academyToken}`);
  assert.ok([401, 403].includes(res.status), `got ${res.status}`);
  assert.equal((await get(`/students/${ravi}`)).body.student.status, 'active');
});
