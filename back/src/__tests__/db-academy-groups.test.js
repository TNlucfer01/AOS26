// AOS26: student groups (D-96) on a REAL Postgres through the Academy app's own
// routes (seam 1): make one, change it, move a student, delete it, and see how
// it is doing.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

const daysAgo = (days) => new Date(Date.now() - days * 864e5).toISOString();
let world;
let academyId;
let api;
let other;
let anu;
let ravi;
let zoya;

const ok = async (call, status = 200) => {
  const res = await call;
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const refused = async (call, status, code) => {
  const res = await call;
  assert.deepEqual([res.status, res.body.error?.code], [status, code], JSON.stringify(res.body));
  return res.body.error;
};
const groupOf = async (id) => (await ok(api.get('/groups'))).students.find((s) => s.id === id)?.groupId;

before(async () => {
  if (skip) return;
  world = await testWorld('GRP');
  academyId = await world.academy();
  api = world.asAcademy(academyId);
  other = world.asAcademy(await world.academy());
  anu = await world.student(academyId, { name: 'Anu' });
  ravi = await world.student(academyId, { name: 'Ravi' });
  zoya = await world.student(academyId, { name: 'Zoya', status: 'waiting_approval' });
});
after(async () => world?.close());

test('make a group, change who is in it, and a student is in one group at a time', { skip }, async () => {
  assert.deepEqual((await ok(api.get('/groups'))).groups, []);
  const sat = (await ok(api.post('/groups', { name: 'Saturday 4 pm', studentIds: [anu, ravi] }), 201)).group;
  const sun = (await ok(api.post('/groups', { name: 'Sunday' }), 201)).group;
  assert.deepEqual([await groupOf(anu), await groupOf(ravi), await groupOf(zoya)], [sat.id, sat.id, null]);

  // Ravi moves with the new group; Zoya, still waiting for approval, can be in one.
  await ok(api.put(`/groups/${sun.id}`, { name: 'Sunday 10 am', studentIds: [ravi, zoya] }));
  const { groups } = await ok(api.get('/groups'));
  assert.deepEqual(
    groups.map((g) => [g.name, g.students]),
    [
      ['Saturday 4 pm', 1],
      ['Sunday 10 am', 2],
    ],
  );

  // From the student's page: into another group, and out of every one.
  await ok(api.put(`/students/${ravi}/group`, { groupId: sat.id }));
  assert.equal(await groupOf(ravi), sat.id);
  await ok(api.put(`/students/${ravi}/group`, { groupId: null }));
  assert.equal(await groupOf(ravi), null);

  // An unticked student leaves.
  await ok(api.put(`/groups/${sat.id}`, { name: 'Saturday 4 pm', studentIds: [] }));
  assert.equal(await groupOf(anu), null);
});

test('Edit group moves only the students changed in it', { skip }, async () => {
  const one = (await ok(api.post('/groups', { name: 'One', studentIds: [anu] }), 201)).group;
  const two = (await ok(api.post('/groups', { name: 'Two' }), 201)).group;
  // Phone A opens Edit group "One" (Anu). Meanwhile phone B moves Ravi into it, and Anu to "Two".
  await ok(api.put(`/students/${ravi}/group`, { groupId: one.id }));
  await ok(api.put(`/students/${anu}/group`, { groupId: two.id }));

  // A saves a new name: nobody moves.
  await ok(api.put(`/groups/${one.id}`, { name: 'One, 4 pm' }));
  assert.deepEqual([await groupOf(anu), await groupOf(ravi)], [two.id, one.id]);

  // A unticked Anu and ticked Zoya. Anu is in "Two" by now, and stays there.
  const changes = { name: 'One, 4 pm', addStudentIds: [zoya], removeStudentIds: [anu] };
  await ok(api.put(`/groups/${one.id}`, changes));
  assert.deepEqual([await groupOf(anu), await groupOf(ravi), await groupOf(zoya)], [two.id, one.id, one.id]);
  await ok(
    api.put(`/groups/${one.id}`, { name: 'One', addStudentIds: [anu], removeStudentIds: [ravi, zoya] }),
  );
  assert.deepEqual([await groupOf(anu), await groupOf(ravi), await groupOf(zoya)], [one.id, null, null]);

  const wrong = { name: 'One', removeStudentIds: 'x' };
  assert.equal(
    (await refused(api.put(`/groups/${one.id}`, wrong), 400, 'INVALID')).field,
    'removeStudentIds',
  );
  await ok(api.delete(`/groups/${one.id}`), 204);
  await ok(api.delete(`/groups/${two.id}`), 204);
});

test('the same name twice is refused, but another academy may use it', { skip }, async () => {
  await ok(api.post('/groups', { name: 'Evening' }), 201);
  const error = await refused(api.post('/groups', { name: ' evening ' }), 409, 'DUPLICATE');
  assert.equal(error.field, 'name');
  await ok(other.post('/groups', { name: 'Evening' }), 201);
});

test('another academy can not see, change or fill a group', { skip }, async () => {
  const mine = (await ok(api.post('/groups', { name: 'Mine', studentIds: [anu] }), 201)).group;
  await refused(other.get(`/groups/${mine.id}`), 404, 'NOT_FOUND');
  await refused(other.put(`/groups/${mine.id}`, { name: 'Theirs', studentIds: [] }), 404, 'NOT_FOUND');
  await refused(other.delete(`/groups/${mine.id}`), 404, 'NOT_FOUND');
  await refused(other.put(`/students/${anu}/group`, { groupId: null }), 404, 'NOT_FOUND');
  await refused(other.post('/groups', { name: 'Taking Anu', studentIds: [anu] }), 404, 'NOT_FOUND');
  assert.deepEqual(
    (await ok(other.get('/groups'))).groups.map((g) => g.name),
    ['Evening'], // the refused one was not kept
  );
  assert.equal(await groupOf(anu), mine.id);
});

test('how a group is doing, and deleting it keeps its students and their tests', { skip }, async () => {
  const group = (await ok(api.post('/groups', { name: 'Marks', studentIds: [anu, ravi] }), 201)).group;
  async function took(studentId, days, accuracy) {
    const id = await world.insert('assessments', {
      academy_id: academyId,
      public_code: `${world.stamp}T${studentId}${days}`,
      name: 'Weekly',
      levels: '{2}',
      time_limit_minutes: 10,
      question_counts: '{"add_sub": 1}',
      status: 'closed',
      sent_at: daysAgo(days + 1),
      ends_at: daysAgo(days),
      closed_at: daysAgo(days),
    });
    await world.insert('attempts', {
      assessment_id: id,
      student_id: studentId,
      academy_id: academyId,
      level: 2,
      ...(accuracy === null
        ? { status: 'assigned' }
        : {
            status: 'submitted',
            started_at: daysAgo(days),
            submitted_at: daysAgo(days),
            score: 1,
            accuracy_percent: accuracy,
          }),
    });
  }
  await took(anu, 3, 90);
  await took(anu, 40, 70);
  await took(ravi, 3, 50);
  await took(ravi, 4, null); // Missed
  await took(ravi, 70, 10); // too long ago

  const out = (await ok(api.get(`/groups/${group.id}`))).group;
  assert.deepEqual([out.averagePercent, out.beforePercent, out.taken, out.missed], [70, 70, 2, 1]);
  assert.deepEqual(
    out.students.map((s) => [s.name, s.averagePercent, s.missed]),
    [
      ['Ravi', 50, 1],
      ['Anu', 90, 0],
    ],
  );

  await ok(api.delete(`/groups/${group.id}`), 204);
  await refused(api.get(`/groups/${group.id}`), 404, 'NOT_FOUND');
  assert.equal(await groupOf(anu), null);
  const { rows } = await world.query('SELECT count(*)::int AS n FROM attempts WHERE student_id = $1', [anu]);
  assert.equal(rows[0].n, 2);
});

test('an inactive student is refused by name, and leaves the lists', { skip }, async () => {
  const gone = await world.student(academyId, {
    name: 'Gone',
    status: 'archived',
    archived_at: daysAgo(1),
  });
  const error = await refused(
    api.post('/groups', { name: 'With Gone', studentIds: [gone] }),
    409,
    'STUDENT_ARCHIVED',
  );
  assert.match(error.message, /^Gone is inactive/);
  assert.equal(await groupOf(gone), undefined);
});
