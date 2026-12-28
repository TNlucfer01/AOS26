// AOS26: what each way of changing a Student's Level does, side by side
// (models/levelMove.model.js, D-86), called the way the website and the
// Academy app call it. Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let owner;

before(async () => {
  if (skip) return;
  world = await testWorld('LVL');
  owner = world.asOwner(await world.owner());
});

after(async () => world?.close());

/** The Owner's edit form sends every box, not only the Level. */
async function ownerEdit(studentId, level, levelNote) {
  const { student } = (await owner.get(`/students/${studentId}`)).body;
  return owner.put(`/students/${studentId}`, { ...student, level, levelNote });
}

const promote = (academy, studentIds) =>
  world.asAcademy(academy).post('/promote', { studentIds, reason: 'Term 1' });
const changeLevel = (academy, studentIds, toLevel) =>
  world.asAcademy(academy).post('/students/level', { studentIds, toLevel, reason: 'Term 1' });

/** The student's Level, history, certificates and messages after a move. */
async function whatHappened(studentId) {
  const { rows } = await world.query(
    `SELECT s.level,
            (SELECT json_agg(json_build_array(p.from_level, p.to_level, p.note) ORDER BY p.id)
               FROM promotions p WHERE p.student_id = s.id) AS history,
            (SELECT count(*)::int FROM certificates ce JOIN promotions p ON p.id = ce.promotion_id
              WHERE p.student_id = s.id) AS certificates
       FROM students s WHERE s.id = $1`,
    [studentId],
  );
  const messages = world.messages.in_app.sent.filter((m) => Number(m.studentId) === studentId).length;
  return { ...rows[0], messages };
}

const ways = [
  {
    name: "the Owner's edit up is a correction, not a Promotion",
    move: (academy, id) => ownerEdit(id, 3, 'Wrong Level typed'),
    expected: { level: 3, history: [[2, 3, 'Wrong Level typed']], certificates: 0, messages: 0 },
  },
  {
    name: "the Owner's edit down",
    move: (academy, id) => ownerEdit(id, 1),
    expected: { level: 1, history: [[2, 1, 'Changed by Markitech']], certificates: 0, messages: 0 },
  },
  {
    name: 'Change level in the Academy app',
    move: (academy, id) => changeLevel(academy, [id], 4),
    expected: { level: 4, history: [[2, 4, 'Term 1']], certificates: 0, messages: 0 },
  },
  {
    name: 'Promote in the Academy app',
    move: (academy, id) => promote(academy, [id]),
    expected: { level: 3, history: [[2, 3, 'Term 1']], certificates: 1, messages: 1 },
  },
];

for (const { name, move, expected } of ways) {
  test(name, { skip }, async () => {
    const academy = await world.academy();
    const student = await world.student(academy);
    const res = await move(academy, student);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(await whatHappened(student), expected);
  });
}

test('when the plan has ended, only the Owner can still correct a Level', { skip }, async () => {
  const academy = await world.academy({ plan_ends_at: '2026-01-02T00:00:00Z' });
  const student = await world.student(academy);
  assert.equal((await promote(academy, [student])).status, 409);
  assert.equal((await changeLevel(academy, [student], 3)).status, 409);
  assert.equal((await whatHappened(student)).level, 2);
  assert.equal((await ownerEdit(student, 3)).status, 200);
  assert.equal((await whatHappened(student)).level, 3);
});

test('saving the edit without another Level adds nothing to the history', { skip }, async () => {
  const student = await world.student(await world.academy());
  assert.equal((await ownerEdit(student, 2)).status, 200);
  assert.deepEqual(await whatHappened(student), { level: 2, history: null, certificates: 0, messages: 0 });
});

test('two promotes at the same moment move a student up once', { skip }, async () => {
  const academy = await world.academy();
  const student = await world.student(academy); // Level 2
  const press = () =>
    world.asAcademy(academy).post('/promote', {
      studentIds: [student],
      fromLevels: { [student]: 2 },
      reason: 'Term 1',
    });
  const both = await Promise.all([press(), press()]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const { error } = both.find((r) => r.status === 409).body;
  assert.equal(error.code, 'LEVEL_CHANGED');
  assert.match(error.message, /is now in Level 3\. Check the list and promote again\.$/);
  assert.deepEqual((await whatHappened(student)).history, [[2, 3, 'Term 1']]);
});

test('Change level leaves those already there as they are', { skip }, async () => {
  const academy = await world.academy();
  const [two, five] = [await world.student(academy), await world.student(academy, { level: 5 })];
  const res = await changeLevel(academy, [two, five], 5);
  assert.deepEqual([res.status, res.body.changed], [200, 1]);
  assert.equal((await whatHappened(five)).history, null);
});

/** The details as the website's Edit form had them when it was opened. */
async function openEdit(studentId) {
  const { student } = (await owner.get(`/students/${studentId}`)).body;
  const { level, ...details } = student;
  return { level, details };
}

test('an Edit form opened before a Promotion does not undo it', { skip }, async () => {
  const academy = await world.academy();
  const student = await world.student(academy); // Level 2
  const { details } = await openEdit(student);
  assert.equal((await promote(academy, [student])).status, 200);

  const saved = await owner.put(`/students/${student}`, { ...details, parentPhone: '9876500001' });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual([saved.body.student.parentPhone, saved.body.student.level], ['9876500001', 3]);
  assert.deepEqual((await whatHappened(student)).history, [[2, 3, 'Term 1']]);
});

test('correcting a Level that has changed since is refused, and saves nothing', { skip }, async () => {
  const academy = await world.academy();
  const student = await world.student(academy); // Level 2
  const { level, details } = await openEdit(student);
  assert.equal((await promote(academy, [student])).status, 200);

  const correction = { ...details, parentPhone: '9876500002', level: 1, fromLevel: level };
  const refused = await owner.put(`/students/${student}`, correction);
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.deepEqual([refused.body.error.code, refused.body.error.field], ['LEVEL_CHANGED', 'level']);
  assert.match(refused.body.error.message, /is now in Level 3/);
  const now = await openEdit(student);
  assert.deepEqual([now.level, now.details.parentPhone], [3, details.parentPhone]);

  const again = await owner.put(`/students/${student}`, { ...correction, fromLevel: 3 });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal((await whatHappened(student)).level, 1);
});

test("a Promotion in the middle of the Academy app's edit is kept", { skip }, async (t) => {
  const { studentStore } = await import('../models/student.model.js');
  const academy = await world.academy();
  const student = await world.student(academy); // Level 2
  const { details } = await openEdit(student);
  const findById = studentStore.findById;
  let promoted = null;
  t.mock.method(studentStore, 'findById', async function (id) {
    const row = await findById.call(this, id);
    promoted ??= promote(academy, [student]); // just after the edit read the student
    assert.equal((await promoted).status, 200);
    return row;
  });
  const saved = await world.asAcademy(academy).put(`/students/${student}`, details);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual((await whatHappened(student)).history, [[2, 3, 'Term 1']]);
});
