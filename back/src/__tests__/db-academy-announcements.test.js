// AOS26: announcements (#129) on a REAL Postgres: migration 023's trigger,
// a send to all families or one level, each copy logged with the others, and
// an expired academy refused. Skipped unless AOS26_DB_TEST=1.
//
// Run it against a throwaway local database, never the live one:
//   AOS26_DB_TEST=1 DATABASE_URL="postgres://postgres@localhost:5433/aos26dev?sslmode=disable" \
//   DATABASE_SSL=false node --test src/__tests__/db-academy-announcements.test.js

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = Date.now() % 1_000_000;

let app;
let query;
let pool;
let signToken;

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  useTransports({ in_app: memoryTransport(), email: memoryTransport(), whatsapp: memoryTransport() });
  app = createApp();
}

async function makeAcademy(n, ends) {
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + $4::interval) RETURNING id`,
    [
      `Announce Academy ${stamp}-${n}`,
      `8${String(stamp * 10 + n).padStart(9, '4')}`,
      `announce${stamp}${n}@test.local`,
      ends,
    ],
  );
  return Number(rows[0].id);
}

async function makeStudent(academyId, name, level, status = 'active') {
  const { rows } = await query(
    `INSERT INTO students (academy_id, name, level, roll_no, status)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [academyId, name, level, `ANN${stamp}${academyId}${name}`, status],
  );
  return Number(rows[0].id);
}

const as = (academyId) => `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`;

after(async () => pool?.end());

test('send to all or one level, logged under announcement; expired refused', { skip }, async () => {
  await setup();
  const A = await makeAcademy(1, '30 days');
  const ended = await makeAcademy(2, '-1 day');
  const asha = await makeStudent(A, 'Asha', 2);
  const bala = await makeStudent(A, 'Bala', 3);
  await makeStudent(A, 'Wait', 3, 'waiting_approval');
  await makeStudent(ended, 'Gone', 1);

  const all = await request(app)
    .post('/api/academy/announcements')
    .set('Authorization', as(A))
    .send({ text: 'Holiday on Friday.' });
  assert.equal(all.status, 201, JSON.stringify(all.body));
  assert.deepEqual(all.body, { sent: 2, about: 'All families' });

  const one = await request(app)
    .post('/api/academy/announcements')
    .set('Authorization', as(A))
    .send({ text: 'Level 3 test on Monday.', level: 3 });
  assert.deepEqual(one.body, { sent: 1, about: 'Level 3' });

  const { rows } = await query(
    `SELECT student_id, trigger, body, about FROM notification_logs
      WHERE academy_id = $1 ORDER BY id`,
    [A],
  );
  assert.deepEqual(
    rows.map((r) => [Number(r.student_id), r.trigger, r.body, r.about]),
    [
      [asha, 'announcement', 'Holiday on Friday.', 'All families'],
      [bala, 'announcement', 'Holiday on Friday.', 'All families'],
      [bala, 'announcement', 'Level 3 test on Monday.', 'Level 3'],
    ],
  );

  const listed = await request(app).get('/api/academy/promote/messages').set('Authorization', as(A));
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.length, 3);
  assert.ok(listed.body.data.every((m) => m.triggerWords === 'Announcement'));

  const refused = await request(app)
    .post('/api/academy/announcements')
    .set('Authorization', as(ended))
    .send({ text: 'Hello' });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'NOT_ACTIVE');
  const none = await query(`SELECT count(*)::int AS n FROM notification_logs WHERE academy_id = $1`, [ended]);
  assert.equal(none.rows[0].n, 0);
});
