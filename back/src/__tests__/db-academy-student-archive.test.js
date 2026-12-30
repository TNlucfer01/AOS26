// AOS26: archive and unarchive a student (Academy app #92 and #93, AD-21, ADR
// AOS26-0002) on a REAL Postgres, called the way the app calls the routes
// (seam 1). An Archived student can't log in, frees a place in the student
// limit, shows only under the Archived chip, and keeps every attempt,
// promotion and certificate. Archiving drops tests not started and unpaid
// entries, and waits while a paid place's results aren't out (#93).
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 13;

let app;
let query;
let pool;
let signToken;

after(async () => pool?.end());

async function setup() {
  if (app) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  useTransports({ email: memoryTransport(), whatsapp: memoryTransport() });
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  app = createApp();
}

let academies = 0;
async function makeAcademy(limit = 100) {
  academies += 1;
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, student_limit)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days', $4) RETURNING id`,
    [
      `Archive Academy ${stamp}-${academies}`,
      `4${String(stamp * 10 + academies).padStart(9, '7')}`,
      `arch${stamp}${academies}@test.local`,
      limit,
    ],
  );
  return Number(rows[0].id);
}

let kids = 0;
async function makeStudent(academyId, name = 'Ravi M.', status = 'active') {
  kids += 1;
  const roll = `AR${stamp}${kids}`;
  const { rows } = await query(
    `INSERT INTO students (academy_id, name, level, roll_no, login_username, status, email)
     VALUES ($1, $2, 1, $3, $3, $4, $5) RETURNING id`,
    [academyId, name, roll, status, `${roll.toLowerCase()}@test.local`],
  );
  return Number(rows[0].id);
}

function as(academyId) {
  const token = signToken({ sub: `user-of-${academyId}`, role: 'academy', academyId }, null);
  return {
    get: (path) => request(app).get(`/api/academy${path}`).set('Authorization', `Bearer ${token}`),
    post: (path, body = {}) =>
      request(app).post(`/api/academy${path}`).set('Authorization', `Bearer ${token}`).send(body),
  };
}

test('archive a student with nothing in progress, then unarchive them', { skip }, async () => {
  await setup();
  const academy = await makeAcademy();
  const ravi = await makeStudent(academy);
  const api = as(academy);

  const before = await api.get(`/students/${ravi}`);
  assert.equal(before.status, 200);
  assert.deepEqual(before.body.canArchive, { ok: true });
  assert.equal(before.body.canUnarchive.ok, false);

  const archived = await api.post(`/students/${ravi}/archive`);
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  assert.equal(archived.body.student.status, 'archived');
  assert.equal(archived.body.student.statusWords, 'Inactive');
  assert.ok(archived.body.student.archivedAt);

  const page = await api.get(`/students/${ravi}`);
  assert.equal(page.body.student.status, 'archived');
  assert.equal(page.body.canArchive.ok, false);
  assert.deepEqual(page.body.canUnarchive, { ok: true });

  const back = await api.post(`/students/${ravi}/unarchive`);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.student.status, 'active');
  assert.equal(back.body.student.archivedAt, null);
});

test('Students hides Archived students unless the Archived chip is on', { skip }, async () => {
  await setup();
  const academy = await makeAcademy();
  const api = as(academy);
  const asha = await makeStudent(academy, 'Asha');
  const ravi = await makeStudent(academy, 'Ravi M.');
  await makeStudent(academy, 'Devi', 'waiting_approval');
  assert.equal((await api.post(`/students/${ravi}/archive`)).status, 200);

  const all = await api.get('/students');
  assert.deepEqual(all.body.students.map((s) => s.name).sort(), ['Asha', 'Devi']);
  assert.equal(all.body.allCount, 2, 'the title counts students who hold a place');
  const chip = all.body.statusChoices.find((c) => c.value === 'archived');
  assert.deepEqual(chip, { value: 'archived', words: 'Inactive', count: 1 });

  const archived = await api.get('/students?status=archived');
  assert.deepEqual(
    archived.body.students.map((s) => [s.name, s.statusWords]),
    [['Ravi M.', 'Inactive']],
  );
  // Search still finds only what the chip shows.
  assert.equal((await api.get('/students?search=Ravi')).body.students.length, 0);
  assert.ok(asha);
});

test('an Archived student frees a place: the Home tile and Add leave them out', { skip }, async () => {
  await setup();
  const academy = await makeAcademy(2);
  const api = as(academy);
  await makeStudent(academy, 'Asha');
  const ravi = await makeStudent(academy, 'Ravi M.');
  const add = {
    name: 'Meena',
    fatherName: 'Kumar',
    motherName: 'Lata',
    parentPhone: '9876543210',
    whatsapp: '9876543210',
    email: 'meena.parent@example.com',
    level: 1,
  };

  assert.equal((await api.get('/home')).body.home.studentsUsed, 2);
  const full = await api.post('/students', add);
  assert.equal(full.status, 409);
  assert.equal(full.body.error.code, 'STUDENT_LIMIT');

  assert.equal((await api.post(`/students/${ravi}/archive`)).status, 200);
  assert.equal((await api.get('/home')).body.home.studentsUsed, 1);
  assert.equal((await api.post('/students', add)).status, 201);
});

test('unarchive is refused at the student limit, with the server reason and ways out', { skip }, async () => {
  await setup();
  const academy = await makeAcademy(1);
  const api = as(academy);
  const ravi = await makeStudent(academy, 'Ravi M.');
  assert.equal((await api.post(`/students/${ravi}/archive`)).status, 200);
  await makeStudent(academy, 'Asha');

  const page = await api.get(`/students/${ravi}`);
  assert.deepEqual(page.body.canUnarchive, {
    ok: false,
    code: 'STUDENT_LIMIT',
    reason: "You're at 1 of 1 students. Make someone inactive or buy extras first.",
  });
  const refused = await api.post(`/students/${ravi}/unarchive`);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'STUDENT_LIMIT');
  assert.equal(
    refused.body.error.message,
    "You're at 1 of 1 students. Make someone inactive or buy extras first.",
  );
  assert.deepEqual(refused.body.error.offers, ['buy_addon', 'change_package']);
  assert.equal((await api.get(`/students/${ravi}`)).body.student.status, 'archived');
});

async function sentTest(academy, name, credits = 0) {
  const { rows } = await query(
    `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts,
                              status, sent_at, credits_held)
     VALUES ($1, $2, $3, '{1}', 10, '{"add_sub": 5}', 'sent', now(), $4) RETURNING id`,
    [academy, `ARC${stamp}${name.replace(/\W/g, '')}`, name, credits],
  );
  return Number(rows[0].id);
}

let competitions = 0;
async function competition(status) {
  competitions += 1;
  const { rows } = await query(
    `INSERT INTO competitions (public_code, name, exam_opens_at, exam_closes_at,
                               seats, fee_per_student_paise, time_limit_minutes, question_count, status)
     VALUES ($1, $2,
             (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') + interval '3 days 10 hours') AT TIME ZONE 'Asia/Kolkata',
             (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') + interval '3 days 13 hours') AT TIME ZONE 'Asia/Kolkata',
             10, 10000, 30, 10, $3)
     RETURNING id`,
    [`ARC-C${stamp}-${competitions}`, `Winter Cup ${competitions}`, status],
  );
  return { id: Number(rows[0].id), name: `Winter Cup ${competitions}` };
}

async function register(competitionId, studentId, academy, paid) {
  const { rows } = await query(
    `INSERT INTO registrations (competition_id, student_id, academy_id, level, slot, paid)
     VALUES ($1, $2, $3, 1, 10, $4) RETURNING id`,
    [competitionId, studentId, academy, paid],
  );
  return Number(rows[0].id);
}

test(
  'archive drops tests not started (credit back) and keeps a started attempt (#93)',
  { skip },
  async () => {
    await setup();
    const academy = await makeAcademy();
    const api = as(academy);
    const ravi = await makeStudent(academy, 'Ravi M.');
    const notStarted = await sentTest(academy, 'Weekly A', 2);
    const started = await sentTest(academy, 'Weekly B', 1);
    for (const [id, status] of [
      [notStarted, 'assigned'],
      [started, 'started'],
    ]) {
      await query(
        `INSERT INTO assessment_students (assessment_id, student_id, academy_id) VALUES ($1, $2, $3)`,
        [id, ravi, academy],
      );
      await query(
        `INSERT INTO attempts (assessment_id, student_id, academy_id, level, status, started_at)
       VALUES ($1, $2, $3, 1, $4, CASE WHEN $4 = 'started' THEN now() END)`,
        [id, ravi, academy, status],
      );
    }

    const page = await api.get(`/students/${ravi}`);
    assert.deepEqual(page.body.canArchive, { ok: true }, 'a running test no longer blocks the archive');
    const archived = await api.post(`/students/${ravi}/archive`);
    assert.equal(archived.status, 200, JSON.stringify(archived.body));
    assert.equal(archived.body.student.status, 'archived');

    const attempts = await query(`SELECT assessment_id, status FROM attempts WHERE student_id = $1`, [ravi]);
    assert.deepEqual(
      attempts.rows.map((r) => [Number(r.assessment_id), r.status]),
      [[started, 'started']],
      'only the started attempt is kept',
    );
    const held = await query(`SELECT id, credits_held FROM assessments WHERE id = ANY($1) ORDER BY id`, [
      [notStarted, started],
    ]);
    assert.deepEqual(
      held.rows.map((r) => Number(r.credits_held)),
      [1, 1],
      'the not-started test gave its credit back; the started one keeps it',
    );
    const listed = await query(
      `SELECT count(*)::int AS n FROM assessment_students WHERE assessment_id = $1 AND student_id = $2`,
      [notStarted, ravi],
    );
    assert.equal(listed.rows[0].n, 0);
  },
);

test("archive withdraws unpaid entries and waits for a paid place's results (#93)", { skip }, async () => {
  await setup();
  const academy = await makeAcademy();
  const api = as(academy);
  const ravi = await makeStudent(academy, 'Ravi K.');
  const open = await competition('registration_open');
  const unpaid = await register(open.id, ravi, academy, false);
  const running = await competition('exam_live');
  await register(running.id, ravi, academy, true);

  const page = await api.get(`/students/${ravi}`);
  assert.equal(page.body.canArchive.ok, false);
  assert.equal(page.body.canArchive.code, 'STUDENT_IN_PROGRESS');
  assert.equal(
    page.body.canArchive.reason,
    `Ravi K. has a paid place in ${running.name}. You can make them inactive after its results are out.`,
  );
  const refused = await api.post(`/students/${ravi}/archive`);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.message, page.body.canArchive.reason);
  const kept = await query(`SELECT count(*)::int AS n FROM registrations WHERE id = $1`, [unpaid]);
  assert.equal(kept.rows[0].n, 1, 'a refused archive changes nothing');
  assert.equal((await api.get(`/students/${ravi}`)).body.student.status, 'active');

  await query(`UPDATE competitions SET status = 'results_released' WHERE id = $1`, [running.id]);
  const archived = await api.post(`/students/${ravi}/archive`);
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  const left = await query(`SELECT competition_id, paid FROM registrations WHERE student_id = $1`, [ravi]);
  assert.deepEqual(
    left.rows.map((r) => [Number(r.competition_id), r.paid]),
    [[running.id, true]],
    'the unpaid entry is withdrawn and its seat freed; the paid result stays',
  );
});

test('archive is refused before approval', { skip }, async () => {
  await setup();
  const academy = await makeAcademy();
  const devi = await makeStudent(academy, 'Devi', 'waiting_approval');
  const waiting = await as(academy).post(`/students/${devi}/archive`);
  assert.equal(waiting.status, 409);
  assert.equal(waiting.body.error.code, 'NOT_APPROVED');
});

test('attempts, promotions and certificates are kept', { skip }, async () => {
  await setup();
  const academy = await makeAcademy();
  const api = as(academy);
  const ravi = await makeStudent(academy, 'Ravi M.');
  const t = await query(
    `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts, status, sent_at, closed_at)
     VALUES ($1, $2, 'Old test', '{1}', 10, '{"add_sub": 5}', 'closed', now(), now()) RETURNING id`,
    [academy, `ARC${stamp}K`],
  );
  await query(
    `INSERT INTO attempts (assessment_id, student_id, academy_id, level, status, score, submitted_at)
     VALUES ($1, $2, $3, 1, 'submitted', 4, now())`,
    [t.rows[0].id, ravi, academy],
  );
  const p = await query(
    `INSERT INTO promotions (student_id, academy_id, from_level, to_level, note)
     VALUES ($1, $2, 1, 2, 'Passed') RETURNING id`,
    [ravi, academy],
  );
  await query(`INSERT INTO certificates (promotion_id) VALUES ($1)`, [p.rows[0].id]);
  const before = (await api.get(`/students/${ravi}`)).body;

  assert.equal((await api.post(`/students/${ravi}/archive`)).status, 200);
  const after = (await api.get(`/students/${ravi}`)).body;
  assert.equal(after.results.length, 1);
  assert.deepEqual(after.results, before.results);
  assert.deepEqual(after.levelHistory, before.levelHistory);
  assert.equal(after.certificates.length, 1);
  assert.deepEqual(after.certificates, before.certificates);
});

test("another academy's token can't see, archive or unarchive the student", { skip }, async () => {
  await setup();
  const mine = await makeAcademy();
  const theirs = as(await makeAcademy());
  const ravi = await makeStudent(mine, 'Ravi M.');

  assert.equal((await theirs.get(`/students/${ravi}`)).status, 404);
  assert.equal((await theirs.post(`/students/${ravi}/archive`)).status, 404);
  assert.equal((await as(mine).post(`/students/${ravi}/archive`)).status, 200);
  assert.equal((await theirs.post(`/students/${ravi}/unarchive`)).status, 404);
  assert.equal((await theirs.get('/students?status=archived')).body.students.length, 0);
  assert.equal((await as(mine).get(`/students/${ravi}`)).body.student.status, 'archived');
});

test("an Archived student's login is refused with the family's message", { skip }, async () => {
  await setup();
  const academy = await makeAcademy();
  const ravi = await makeStudent(academy, 'Ravi M.');
  const token = signToken({ sub: String(ravi), role: 'student', academyId: academy, studentId: ravi });
  const asRavi = () => request(app).get('/api/student/competitions').set('Authorization', `Bearer ${token}`);

  assert.equal((await asRavi()).status, 200);
  assert.equal((await as(academy).post(`/students/${ravi}/archive`)).status, 200);
  const refused = await asRavi();
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'STUDENT_ARCHIVED');
  assert.equal(
    refused.body.error.message,
    'Your academy has archived this login. Please contact your academy.',
  );

  assert.equal((await as(academy).post(`/students/${ravi}/unarchive`)).status, 200);
  assert.equal((await asRavi()).status, 200);
});
