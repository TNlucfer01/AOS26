// AOS26: Ticket #37 — Remove Archived student status and enforce guarded Delete Student.
// Runs against an in-memory PGlite database with all SQL migrations applied.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { PGlite } from '@electric-sql/pglite';
import { _setTestPool, query } from '../config/db.js';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, '..', '..', 'migrations');

let pg;
let app;
let auth;
let OWNER;
let ACADEMY;

const get = (p) => auth(request(app).get(`/api/owner${p}`));
const post = (p, body = {}) => auth(request(app).post(`/api/owner${p}`).send(body));
const del = (p) => auth(request(app).delete(`/api/owner${p}`));

before(async () => {
  pg = new PGlite();
  await pg.exec('CREATE SCHEMA IF NOT EXISTS aos26');
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await readFile(path.join(migrationsDir, file), 'utf8');
    await pg.exec(sql);
  }

  // Wrap PGlite in a pg.Pool-compatible adapter so db.js query() and inTransaction() work.
  const clientAdapter = {
    query: (text, params) => pg.query(text, params),
    release: () => {},
  };
  _setTestPool({
    connect: async () => clientAdapter,
    end: async () => {},
  });

  const { rows: ownerRows } = await query(
    `INSERT INTO owners (name, email, password_hash) VALUES ('Test Owner', 'owner-del@test.local', 'x') RETURNING id`,
  );
  OWNER = ownerRows[0].id;
  sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: OWNER, role: 'owner' });
  auth = (req) => req.set('Authorization', `Bearer ${token}`);
  app = createApp();

  const { rows: acadRows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, student_limit, credits_total, credits_used, plan_ends_at)
     VALUES ('Guarded Academy', 'Owner A', '9876543210', 'acad-del@test.local', 'active', 1, 100, 0, now() + interval '30 days')
     RETURNING id`,
  );
  ACADEMY = Number(acadRows[0].id);
});

after(async () => {
  _setTestPool(null);
  await pg?.close();
});

test('archived status and archive/restore routes are removed', async () => {
  const created = await post('/students', {
    academyId: ACADEMY,
    name: 'Arjun',
    fatherName: 'Ravi',
    motherName: 'Sita',
    parentPhone: '9876500011',
    whatsapp: '9876500011',
    email: 'arjun@test.local',
    level: 1,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const studentId = created.body.student.id;

  const arch = await post(`/students/${studentId}/archive`);
  assert.equal(arch.status, 404);

  const rest = await post(`/students/${studentId}/restore`);
  assert.equal(rest.status, 404);

  // Database CHECK constraint rejects 'archived'.
  await assert.rejects(
    () => query(`UPDATE students SET status = 'archived' WHERE id = $1`, [studentId]),
    /students_status_check|check constraint/i,
  );

  // Clean up so academy seat is free for subsequent tests.
  assert.equal((await del(`/students/${studentId}`)).status, 204);
});

test('deleting an unused student succeeds and frees the academy seat', async () => {
  const s1 = await post('/students', {
    academyId: ACADEMY,
    name: 'Meera',
    fatherName: 'Suresh',
    motherName: 'Lakshmi',
    parentPhone: '9876500021',
    whatsapp: '9876500021',
    email: 'meera@test.local',
    level: 1,
  });
  assert.equal(s1.status, 201, JSON.stringify(s1.body));
  const id1 = s1.body.student.id;

  // Seat is full (limit 1).
  const acadBefore = await get(`/academies/${ACADEMY}`);
  assert.equal(acadBefore.body.academy.studentsUsed, 1);

  const blocked = await post('/students', {
    academyId: ACADEMY,
    name: 'Kiran',
    fatherName: 'Mohan',
    motherName: 'Divya',
    parentPhone: '9876500022',
    whatsapp: '9876500022',
    email: 'kiran@test.local',
    level: 1,
  });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error.code, 'STUDENT_LIMIT');

  // Deleting unused student succeeds and frees the seat.
  const deleted = await del(`/students/${id1}`);
  assert.equal(deleted.status, 204);
  assert.equal((await get(`/students/${id1}`)).status, 404);

  const acadAfter = await get(`/academies/${ACADEMY}`);
  assert.equal(acadAfter.body.academy.studentsUsed, 0);

  const s2 = await post('/students', {
    academyId: ACADEMY,
    name: 'Kiran',
    fatherName: 'Mohan',
    motherName: 'Divya',
    parentPhone: '9876500022',
    whatsapp: '9876500022',
    email: 'kiran@test.local',
    level: 1,
  });
  assert.equal(s2.status, 201);
  assert.equal((await del(`/students/${s2.body.student.id}`)).status, 204);
});

test('deleting a student with an assessment attempt is rejected with a clear error', async () => {
  const { rows: ac2 } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, student_limit, credits_total, credits_used, plan_ends_at)
     VALUES ('Attempt Academy', 'Owner B', '9876543211', 'acad-att@test.local', 'active', 5, 100, 0, now() + interval '30 days')
     RETURNING id`,
  );
  const s = await post('/students', {
    academyId: Number(ac2[0].id),
    name: 'Dev',
    fatherName: 'Ramesh',
    motherName: 'Anita',
    parentPhone: '9876500031',
    whatsapp: '9876500031',
    email: 'dev@test.local',
    level: 1,
  });
  assert.equal(s.status, 201);
  const studentId = s.body.student.id;

  const { rows: aRows } = await query(
    `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts, status, sent_at)
     VALUES ($1, 'ASM-DEL-1', 'Sample Test', '{1}', 10, '{"add_sub": 10}', 'sent', now())
     RETURNING id`,
    [Number(ac2[0].id)],
  );
  await query(
    `INSERT INTO attempts (assessment_id, student_id, academy_id, status, started_at, submitted_at, score, accuracy_percent, time_taken_seconds)
     VALUES ($1, $2, $3, 'submitted', now() - interval '10 minutes', now(), 9, 90, 300)`,
    [aRows[0].id, studentId, Number(ac2[0].id)],
  );

  const res = await del(`/students/${studentId}`);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(res.body.error.message, /attempt/i);

  // Student still exists.
  assert.equal((await get(`/students/${studentId}`)).status, 200);
});

test('deleting a student with a competition registration is rejected with a clear error', async () => {
  const { rows: ac3 } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, student_limit, credits_total, credits_used, plan_ends_at)
     VALUES ('Comp Academy', 'Owner C', '9876543212', 'acad-comp@test.local', 'active', 5, 100, 0, now() + interval '30 days')
     RETURNING id`,
  );
  const s = await post('/students', {
    academyId: Number(ac3[0].id),
    name: 'Neha',
    fatherName: 'Vijay',
    motherName: 'Pooja',
    parentPhone: '9876500041',
    whatsapp: '9876500041',
    email: 'neha@test.local',
    level: 1,
  });
  assert.equal(s.status, 201);
  const studentId = s.body.student.id;

  const { rows: cRows } = await query(
    `INSERT INTO competitions (public_code, name, exam_opens_at, exam_closes_at,
                               seats, fee_per_student_paise, time_limit_minutes, question_count, status)
     VALUES ('COMP-DEL-1', 'Winter Open', '2026-12-20T03:30:00Z', '2026-12-20T06:30:00Z',
             100, 0, 30, 50, 'results_released')
     RETURNING id`,
  );
  await query(
    `INSERT INTO registrations (competition_id, student_id, academy_id, level, slot, paid)
     VALUES ($1, $2, $3, 1, 9, false)`,
    [cRows[0].id, studentId, Number(ac3[0].id)],
  );

  const res = await del(`/students/${studentId}`);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(res.body.error.message, /competition registration/i);

  // Student still exists.
  assert.equal((await get(`/students/${studentId}`)).status, 200);
});

test('approving a waiting_approval student succeeds when academy is at 100% seat capacity (used === limit)', async () => {
  const s = await post('/students', {
    academyId: ACADEMY,
    name: 'Asha',
    fatherName: 'Manoj',
    motherName: 'Kavita',
    parentPhone: '9876500051',
    whatsapp: '9876500051',
    email: 'asha@test.local',
    level: 1,
  });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  const studentId = s.body.student.id;
  assert.equal(s.body.student.status, 'waiting_approval');

  const acad = await get(`/academies/${ACADEMY}`);
  assert.equal(acad.body.academy.studentsUsed, 1);
  assert.equal(acad.body.academy.studentLimit, 1);

  const approved = await post(`/students/${studentId}/approve`, { sendBy: [] });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.student.status, 'active');

  assert.equal((await del(`/students/${studentId}`)).status, 204);
});
