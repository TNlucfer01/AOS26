// AOS26: Announcements (#129) on a REAL Postgres: the new trigger, a send to
// all families or one Level's, what the family reads, and a plan that has ended.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
after(() => world?.close());

test('an announcement reaches all families or one Level, and is logged', { skip }, async () => {
  world = await testWorld('ANN');
  const { useTransports } = await import('../services/transport.js');
  useTransports({ in_app: undefined }); // the real inbox

  const academy = await world.academy();
  const asha = await world.student(academy, { level: 2 });
  const bala = await world.student(academy, { level: 3 });
  await world.student(academy, { level: 3, status: 'waiting_approval' });
  await world.student(await world.academy(), { level: 3 }); // another academy's
  const api = world.asAcademy(academy);

  const all = await api.post('/announcements', { text: ' Holiday on Friday. ' });
  assert.equal(all.status, 201, JSON.stringify(all.body));
  assert.deepEqual(all.body, { sent: 2, failed: 0, about: 'All families' });
  const one = await api.post('/announcements', { text: 'Level 3 test on Monday.', level: 3 });
  assert.deepEqual(one.body, { sent: 1, failed: 0, about: 'Level 3' });

  const { rows } = await world.query(
    `SELECT student_id, body, about FROM notification_logs
      WHERE academy_id = $1 AND trigger = 'announcement' ORDER BY about, student_id`,
    [academy],
  );
  assert.deepEqual(
    rows.map((r) => [Number(r.student_id), r.body, r.about]),
    [
      [asha, 'Holiday on Friday.', 'All families'],
      [bala, 'Holiday on Friday.', 'All families'],
      [bala, 'Level 3 test on Monday.', 'Level 3'],
    ],
  );

  const listed = (await api.get('/promote/messages')).body.data;
  assert.deepEqual(
    listed.map((m) => [m.triggerWords, m.channelWords, m.status]),
    Array(3).fill(['Announcement', 'Student app', 'sent']),
  );

  const { messages } = (await world.asStudent(academy, asha).get('/messages')).body;
  assert.deepEqual(
    messages.map((m) => [m.title, m.text, m.seen]),
    [['Announcement', 'Holiday on Friday.', false]],
  );
});

test('an academy whose plan has ended sends nothing', { skip }, async () => {
  const academy = await world.academy({ plan_ends_at: new Date(Date.now() - 864e5).toISOString() });
  await world.student(academy);
  const res = await world.asAcademy(academy).post('/announcements', { text: 'Hello' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_ACTIVE');
  const { rows } = await world.query('SELECT 1 FROM notification_logs WHERE academy_id = $1', [academy]);
  assert.equal(rows.length, 0);
});
