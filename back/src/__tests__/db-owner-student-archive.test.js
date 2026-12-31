// AOS26: the Owner archives and unarchives a student on the Markitech website
// (Academy app #95, AD-21) on a REAL Postgres, called the way the website calls
// the routes. Both the website and the Academy app use the student lifecycle
// (D-72), so the rules and the reasons are the same.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { skip, testWorld } from './helpers/world.js';

let world;
let owner;

before(async () => {
  if (skip) return;
  world = await testWorld('OAR');
  owner = world.asOwner(await world.owner());
});

after(async () => world?.close());

const makeAcademy = (limit = 100) => world.academy({ student_limit: limit });
const makeStudent = (academyId, name, status = 'active') => world.student(academyId, { name, status });
const get = (path) => owner.get(path);
const post = (path) => owner.post(path);

test('the Owner archives a student, finds them under Archived, and unarchives them', { skip }, async () => {
  const A = await makeAcademy();
  const ravi = await makeStudent(A, 'Ravi O.');

  const before = await get(`/students/${ravi}`);
  assert.equal(before.status, 200, JSON.stringify(before.body));
  assert.deepEqual(before.body.canArchive, { ok: true });
  assert.equal(before.body.canUnarchive.ok, false);

  const archived = await post(`/students/${ravi}/archive`);
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  assert.equal(archived.body.student.status, 'archived');
  assert.equal(archived.body.student.statusWords, 'Inactive');
  assert.ok(archived.body.student.archivedAt);

  const list = await get(`/students?status=archived&academyId=${A}`);
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.deepEqual(
    list.body.students.map((s) => [s.id, s.statusWords]),
    [[ravi, 'Inactive']],
  );

  const page = await get(`/students/${ravi}`);
  assert.equal(page.body.canArchive.code, 'ALREADY_ARCHIVED');
  assert.deepEqual(page.body.canUnarchive, { ok: true });

  const back = await post(`/students/${ravi}/unarchive`);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.student.status, 'active');
  assert.equal(back.body.student.archivedAt, null);
});

test('a student says whether they may get a login or be approved, and why not', { skip }, async () => {
  const A = await makeAcademy();
  const asked = async (id) => {
    const page = (await get(`/students/${id}`)).body;
    const row = (await get(`/students?academyId=${A}`)).body.students.find((s) => s.id === id);
    assert.deepEqual(row.canSendLogin, page.student.canSendLogin, 'the list and the page agree');
    return page;
  };
  const active = await makeStudent(A, 'Anu O.');
  assert.deepEqual((await asked(active)).student.canSendLogin, { ok: true });

  const inactive = await makeStudent(A, 'Bala O.');
  await post(`/students/${inactive}/archive`);
  const refused = await owner.post(`/students/${inactive}/new-login`, { channels: ['email'] });
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.equal((await asked(inactive)).student.canSendLogin.reason, refused.body.error.message);

  const waiting = await makeStudent(A, 'Chitra O.', 'waiting_approval');
  assert.equal((await asked(waiting)).student.canSendLogin.ok, false);
  assert.equal((await asked(waiting)).canApprove.ok, true);
  await world.query(`UPDATE academies SET plan_ends_at = now() - interval '1 day' WHERE id = $1`, [A]);
  const { canApprove } = await asked(waiting);
  const notNow = await post(`/students/${waiting}/approve`);
  assert.equal(notNow.status, 409, JSON.stringify(notNow.body));
  assert.deepEqual([canApprove.ok, canApprove.reason], [false, notNow.body.error.message]);
});

test('the Owner gets the same refusals as the Academy app, in words for the Owner', { skip }, async () => {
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
  assert.equal(
    full.body.error.message,
    'This academy is at 1 of 1 students. Make someone inactive, raise the limit or change its package first.',
  );
  assert.equal((await get(`/students/${ravi}`)).body.student.status, 'archived');

  assert.equal((await post('/students/999999999/archive')).status, 404);
});

test("the archive routes are the Owner's only: an academy token is refused", { skip }, async () => {
  const A = await makeAcademy();
  const ravi = await makeStudent(A, 'Ravi Z.');
  const { signToken } = await import('../middlewares/auth.js');
  const token = signToken({ sub: String(A), role: 'academy', academyId: A }, null);
  const res = await request(world.app)
    .post(`/api/owner/students/${ravi}/archive`)
    .set('Authorization', `Bearer ${token}`);
  assert.ok([401, 403].includes(res.status), `got ${res.status}`);
  assert.equal((await get(`/students/${ravi}`)).body.student.status, 'active');
});
