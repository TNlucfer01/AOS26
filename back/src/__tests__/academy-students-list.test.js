// AOS26: Academy app Students list (app ticket #8). A pretend student store
// stands in for Postgres; the route is called the way the app does (seam 1).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { studentStore } from '../models/student.model.js';
import { sessionLookups } from '../services/session.service.js';

const students = [
  { id: 1, academy_id: 1, name: 'Anu', level: 1, status: 'active', roll_no: 'A1-001' },
  { id: 2, academy_id: 1, name: 'Kavin', level: 2, status: 'waiting_approval', roll_no: 'A1-002' },
  { id: 3, academy_id: 1, name: 'Anitha', level: 2, status: 'active', roll_no: 'A1-003' },
  { id: 4, academy_id: 2, name: 'Arun', level: 1, status: 'active', roll_no: 'A2-001' },
];

let lastFilter;
studentStore.list = async (f) => {
  lastFilter = f;
  const rows = students.filter(
    (s) =>
      s.academy_id === f.academyId &&
      (!f.search || s.name.toLowerCase().includes(f.search.toLowerCase())) &&
      (f.level === undefined || s.level === f.level) &&
      (!f.status || s.status === f.status),
  );
  return { rows, total: rows.length };
};
studentStore.countByStatus = async (academyId) => {
  const counts = {};
  for (const s of students.filter((x) => x.academy_id === academyId))
    counts[s.status] = (counts[s.status] ?? 0) + 1;
  return counts;
};
studentStore.countByLevel = async (academyId) => {
  const counts = {};
  for (const s of students.filter((x) => x.academy_id === academyId && x.status !== 'archived'))
    counts[s.level] = (counts[s.level] ?? 0) + 1;
  return counts;
};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const get = (id, query = '') =>
  request(app)
    .get(`/api/academy/students${query}`)
    .set('Authorization', `Bearer ${signToken({ sub: String(id), role: 'academy', academyId: id }, null)}`);

test("lists the academy's own students with name, level and the server's status words", async () => {
  const res = await get(1);
  assert.equal(res.status, 200);
  assert.equal(res.body.total, 3);
  assert.deepEqual(res.body.students[1], {
    id: 2,
    name: 'Kavin',
    level: 2,
    levelName: 'Level 2',
    status: 'waiting_approval',
    statusWords: 'Waiting approval',
    rollNo: 'A1-002',
  });
  assert.equal(res.body.allCount, 3);
  assert.deepEqual(res.body.statusChoices, [
    { value: 'waiting_approval', words: 'Waiting approval', count: 1 },
    { value: 'active', words: 'Active', count: 2 },
    { value: 'archived', words: 'Archived', count: 0 },
  ]);
  assert.equal(res.body.levelChoices.length, 9);
  assert.deepEqual(res.body.levelChoices[0], { value: 0, words: 'Pre-level', count: 0 });
  assert.deepEqual(res.body.levelChoices[8], { value: 8, words: 'Level 8', count: 0 });
});

test('each level chip counts the academy students at that level, whatever the filters (#126)', async () => {
  students.push({ id: 5, academy_id: 1, name: 'Old', level: 2, status: 'archived', roll_no: 'A1-005' });
  try {
    const res = await get(1, '?level=1&search=Anu');
    assert.deepEqual(
      res.body.levelChoices.map((c) => [c.value, c.count]),
      [
        [0, 0],
        [1, 1],
        [2, 2],
        [3, 0],
        [4, 0],
        [5, 0],
        [6, 0],
        [7, 0],
        [8, 0],
      ],
      'archived Old is left out, and the level=1 filter does not narrow the counts',
    );
  } finally {
    students.pop();
  }
});

test('the title and chip counts are for the whole academy, whatever the filters (A-07)', async () => {
  const res = await get(1, '?level=2&status=active');
  assert.equal(res.body.total, 1, 'total is the filtered rows');
  assert.equal(res.body.allCount, 3);
  assert.deepEqual(
    res.body.statusChoices.map((c) => c.count),
    [1, 2, 0],
  );
  const other = await get(2);
  assert.equal(other.body.allCount, 1, "another academy's students are never counted");
  assert.deepEqual(
    other.body.statusChoices.map((c) => c.count),
    [0, 1, 0],
  );
});

test('search, level and status filters', async () => {
  assert.deepEqual(
    (await get(1, '?search=ani')).body.students.map((s) => s.name),
    ['Anitha'],
  );
  assert.deepEqual(
    (await get(1, '?level=2&status=active')).body.students.map((s) => s.name),
    ['Anitha'],
  );
  assert.equal(lastFilter.level, 2);
});

test('a bad level or status is a clear field error', async () => {
  assert.equal((await get(1, '?level=0')).status, 200, 'Pre-level is level 0');
  const level = await get(1, '?level=9');
  assert.equal(level.status, 400);
  assert.equal(level.body.error.field, 'level');
  const status = await get(1, '?status=deleted');
  assert.equal(status.status, 400);
  assert.equal(status.body.error.field, 'status');
});

test("tenant isolation: academy 2's token only ever lists academy 2's students", async () => {
  const res = await get(2, '?academyId=1');
  assert.deepEqual(
    res.body.students.map((s) => s.name),
    ['Arun'],
  );
  assert.equal(lastFilter.academyId, 2);
});

test('needs an academy login', async () => {
  assert.equal((await request(app).get('/api/academy/students')).status, 401);
});
