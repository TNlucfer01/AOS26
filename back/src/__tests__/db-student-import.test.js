// AOS26: import students from Excel (#217) and approve several at once (#218)
// on a REAL Postgres, called the way the Academy app calls the routes.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { skip, testWorld } from './helpers/world.js';
import { xlsxFile } from './helpers/xlsx.js';

let world;
after(async () => world?.close());
const start = async () => {
  world ??= await testWorld('IMP');
};

const HEADINGS = [
  "Student's name",
  "Father's name",
  "Mother's name",
  'Parent phone',
  'WhatsApp',
  'Email',
  'Level',
];
const kid = (name, phone = 9876543210, level = 'Level 2') => [
  name,
  'Ravi',
  'Meena',
  phone,
  '',
  'ravi@test.local',
  level,
];
const file = (...rows) => ({ file: xlsxFile([HEADINGS, ...rows]).toString('base64') });
const studentsOf = async (academyId) =>
  (
    await world.query(
      `SELECT name, whatsapp, level, status, roll_no, login_username, password_hash IS NULL AS no_login
         FROM students WHERE academy_id = $1 ORDER BY id`,
      [academyId],
    )
  ).rows;

test('check saves nothing; import adds the good rows and lists the rest', { skip }, async () => {
  await start();
  const academy = await world.academy();
  const api = world.asAcademy(academy);
  const body = file(kid('Priya R'), kid('Arun R', '98765'), kid('Zoya R', 9876543210, 0), kid('priya r'));

  const check = await api.post('/students/import/check', body);
  assert.equal(check.status, 200, JSON.stringify(check.body));
  assert.deepEqual(check.body, {
    ready: [
      { row: 2, name: 'Priya R', levelName: 'Level 2' },
      { row: 4, name: 'Zoya R', levelName: 'Pre-level' },
    ],
    toFix: [{ row: 3, name: 'Arun R', reasons: ['Parent phone: Enter a 10-digit mobile number.'] }],
    skipped: [{ row: 5, name: 'priya r', reason: 'The same student as row 2.' }],
    places: { used: 0, limit: 100, free: 100 },
    refusal: null,
  });
  assert.deepEqual(await studentsOf(academy), []);

  const done = await api.post('/students/import', body);
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.deepEqual(
    done.body.added.map((s) => [s.name, s.level, s.status]),
    [
      ['Priya R', 2, 'waiting_approval'],
      ['Zoya R', 0, 'waiting_approval'],
    ],
  );
  const saved = await studentsOf(academy);
  assert.equal(saved.length, 2);
  for (const [i, s] of saved.entries()) {
    assert.equal(s.roll_no, `AB${10000 + done.body.added[i].id}`);
    assert.equal(s.login_username, s.roll_no);
    assert.equal(s.whatsapp, '9876543210');
    assert.equal(s.no_login, true);
  }
  assert.equal(world.messages.email.sent.length, 0);

  // The corrected file again: only the corrected row is new.
  const again = await api.post(
    '/students/import',
    file(kid('Priya R'), kid('Arun R'), kid('Zoya R', 9876543210, 0)),
  );
  assert.deepEqual(
    again.body.added.map((s) => s.name),
    ['Arun R'],
  );
  assert.deepEqual(
    again.body.skipped.map((s) => s.reason),
    saved.map((s) => `Already in your academy (${s.roll_no}).`),
  );
});

test('a file that does not fit adds nobody, also when two arrive at once', { skip }, async () => {
  await start();
  const academy = await world.academy({ student_limit: 3 });
  const api = world.asAcademy(academy);
  await world.student(academy, { status: 'archived', archived_at: new Date() }); // holds no place

  const four = file(kid('Kid A'), kid('Kid B'), kid('Kid C'), kid('Kid D'));
  const check = await api.post('/students/import/check', four);
  assert.equal(check.status, 200);
  assert.equal(check.body.refusal.code, 'STUDENT_LIMIT');
  assert.deepEqual(check.body.refusal.offers, ['buy_addon', 'change_package']);
  const refused = await api.post('/students/import', four);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'STUDENT_LIMIT');
  assert.equal((await studentsOf(academy)).length, 1);

  const both = await Promise.all([
    api.post('/students/import', file(kid('Kid A'), kid('Kid B'))),
    api.post('/students/import', file(kid('Kid C'), kid('Kid D'))),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await studentsOf(academy)).length, 3);
});

test('an ended plan can check a file but not import it', { skip }, async () => {
  await start();
  const academy = await world.academy({ plan_ends_at: '2026-01-02T00:00:00Z' });
  const api = world.asAcademy(academy);
  const check = await api.post('/students/import/check', file(kid('Priya R')));
  assert.equal(check.body.refusal.code, 'NOT_ACTIVE');
  assert.deepEqual(check.body.refusal.offers, ['renew']);
  const res = await api.post('/students/import', file(kid('Priya R')));
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_ACTIVE');
  assert.deepEqual(res.body.error.offers, ['renew']);
});

test("another academy's student is not a double, and is never named", { skip }, async () => {
  await start();
  const other = await world.academy();
  await world.student(other, { name: 'Priya R', parent_phone: '9876543210' });
  const academy = await world.academy();
  const res = await world.asAcademy(academy).post('/students/import/check', file(kid('Priya R')));
  assert.equal(res.body.ready.length, 1);
  assert.deepEqual(res.body.skipped, []);
});

test('the template downloads without a login, and a bad file says what to do', { skip }, async () => {
  await start();
  const template = await request(world.app).get('/api/public/student-import-template.xlsx');
  assert.equal(template.status, 200);
  assert.match(
    template.headers['content-disposition'],
    /attachment; filename="Abacus Online students\.xlsx"/,
  );

  const api = world.asAcademy(await world.academy());
  const res = await api.post('/students/import/check', { file: Buffer.from('a,b,c').toString('base64') });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'NOT_EXCEL');
  assert.equal(res.body.error.field, 'file');
});

test('approve several: each gets a login, and one refusal stops nobody else', { skip }, async () => {
  await start();
  const academy = await world.academy();
  const api = world.asAcademy(academy);
  const { body } = await api.post('/students/import', file(kid('Priya R'), kid('Arun R')));
  const [priya, arun] = body.added.map((s) => s.id);
  const active = await world.student(academy, { name: 'Zoya' });
  const stranger = await world.student(await world.academy(), { status: 'waiting_approval' });
  const before = world.messages.email.sent.length;

  const res = await api.post('/students/approve', { studentIds: [priya, active, stranger, arun] });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [one, two, three, four] = res.body.results;
  assert.equal(one.ok, true);
  assert.equal(one.student.status, 'active');
  assert.equal(one.username, `AB${10000 + priya}`);
  assert.equal(one.sent[0].status, 'sent');
  assert.equal(two.ok, false);
  assert.equal(two.name, 'Zoya');
  assert.equal(two.code, 'ALREADY_APPROVED');
  assert.deepEqual(three, {
    id: stranger,
    ok: false,
    name: null,
    code: 'NOT_FOUND',
    message: 'No such student.',
    offers: [],
  });
  assert.equal(four.ok, true);
  assert.equal(world.messages.email.sent.length, before + 2);
  assert.deepEqual(
    one.sent.map((s) => s.channel),
    ['email', 'whatsapp'],
    'both are set up here (D-93)',
  );
  assert.ok(!JSON.stringify(res.body).includes('priy3210'), 'no password in the answer');
  assert.deepEqual(
    (await studentsOf(academy)).map((s) => [s.name, s.status]),
    [
      ['Priya R', 'active'],
      ['Arun R', 'active'],
      ['Zoya', 'active'],
    ],
  );

  for (const studentIds of [[], [1, 2, 3, 4, 5, 6], undefined]) {
    assert.equal((await api.post('/students/approve', { studentIds })).status, 400);
  }
});

test('the Owner imports for the academy they chose, in the words of the website', { skip }, async () => {
  await start();
  const academyId = await world.academy({ student_limit: 2 });
  const owner = world.asOwner(await world.owner());
  const three = { academyId, ...file(kid('Priya R'), kid('Arun R'), kid('Zoya R')) };

  const check = await owner.post('/students/import/check', three);
  assert.equal(check.status, 200, JSON.stringify(check.body));
  assert.equal(check.body.ready.length, 3);
  assert.equal(check.body.refusal.code, 'STUDENT_LIMIT');
  assert.match(check.body.refusal.message, /this academy has only 2 student places left/);
  assert.deepEqual(check.body.refusal.offers, []);
  assert.equal((await owner.post('/students/import', three)).status, 409);

  const two = { academyId, ...file(kid('Priya R'), kid('Arun R')) };
  const done = await owner.post('/students/import', two);
  assert.equal(done.status, 201, JSON.stringify(done.body));
  const [priya, arun] = done.body.added;
  assert.deepEqual([priya.academyId, priya.status], [academyId, 'waiting_approval']);
  const again = await owner.post('/students/import/check', two);
  assert.equal(again.body.skipped[0].reason, `Already in this academy (${priya.rollNo}).`);

  const stranger = await world.student(await world.academy(), { status: 'waiting_approval' });
  const res = await owner.post('/students/approve', {
    academyId,
    studentIds: [priya.id, arun.id, stranger],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(
    res.body.results.map((r) => [r.id, r.ok]),
    [
      [priya.id, true],
      [arun.id, true],
      [stranger, false],
    ],
  );

  for (const path of ['/students/import/check', '/students/import', '/students/approve']) {
    const missing = await owner.post(path, { file: two.file, studentIds: [priya.id] });
    assert.equal(missing.status, 400, path);
    assert.equal(missing.body.error.field, 'academyId', path);
  }
});
