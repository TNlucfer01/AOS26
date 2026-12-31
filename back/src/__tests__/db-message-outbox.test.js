// AOS26: a family's message is saved with the change it is about, so a server that
// stops right after the change can't lose it (review of 31 Dec 2026, cards 6 and 7).
// Each test stops before `tell`, as a restart would. Skipped unless AOS26_DB_TEST=1.

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let academyId;
let anu;
let ravi;
let rescueStuckMessages;
let inTransaction;
let queueFamilyMessages;

before(async () => {
  if (skip) return;
  world = await testWorld('OBX');
  ({ rescueStuckMessages } = await import('../services/messaging.service.js'));
  ({ inTransaction } = await import('../config/db.js'));
  ({ queueFamilyMessages } = await import('../services/familyMessage.service.js'));
  await world.questions();
  academyId = await world.academy();
  [anu, ravi] = await world.students(academyId, 2, { level: 2 });
});
beforeEach(() => {
  if (!skip) world.messages.in_app.sent.length = 0;
});
after(() => world?.close());

const rows = async (trigger) =>
  (
    await world.query(
      `SELECT id, student_id, status, assessment_id, competition_id FROM notification_logs
        WHERE academy_id = $1 AND trigger = $2 ORDER BY id`,
      [academyId, trigger],
    )
  ).rows.map((r) => ({
    ...r,
    ...Object.fromEntries(
      ['id', 'student_id', 'assessment_id', 'competition_id'].map((k) => [k, r[k] && Number(r[k])]),
    ),
  }));
const sentTo = () => world.messages.in_app.sent.map((m) => Number(m.studentId)).sort((a, b) => a - b);

test('Send, then the server stops: the next minute the families still get it, once', { skip }, async () => {
  const { academyAssessmentStore } = await import('../models/academyAssessment.model.js');
  const { body } = await world.asAcademy(academyId).post('/assessments', {
    name: 'Weekly 14',
    timeLimitMinutes: 10,
    endsAt: new Date(Date.now() + 2 * 864e5).toISOString(),
    studentIds: [anu, ravi].map(Number),
    countsByLevel: { 2: { add_sub: 1 } },
  });
  const id = body.assessment.id;
  await academyAssessmentStore.send(academyId, id);

  const saved = await rows('assessment_sent');
  assert.deepEqual(
    saved.map((r) => [r.student_id, r.status, r.assessment_id]),
    [anu, ravi].map((s) => [Number(s), 'sending', id]),
  );
  assert.deepEqual(sentTo(), [], 'the server stopped before it told anybody');

  await rescueStuckMessages();
  assert.deepEqual(sentTo(), [], 'for two minutes it may be on its way');
  await world.query(
    `UPDATE notification_logs SET created_at = now() - interval '3 minutes' WHERE id = ANY($1)`,
    [saved.map((r) => r.id)],
  );
  await rescueStuckMessages();
  await rescueStuckMessages();
  assert.deepEqual(sentTo(), [anu, ravi].map(Number), 'once each');
});

test('Promote and a paid Competition entry save their messages too', { skip }, async () => {
  const { academyPromoteStore } = await import('../models/academyPromote.model.js');
  await academyPromoteStore.promote(academyId, [Number(anu)], 'Term 1');
  assert.deepEqual(
    (await rows('promotion')).map((r) => [r.student_id, r.status]),
    [[Number(anu), 'sending']],
  );

  const { competitionStore } = await import('../models/competition.model.js');
  const competitionId = Number(await world.competition(await world.owner(), { feePerStudentPaise: 0 }));
  const { rows: found } = await world.query(
    `SELECT extract(hour FROM exam_opens_at AT TIME ZONE 'Asia/Kolkata')::int AS slot FROM competitions WHERE id = $1`,
    [competitionId],
  );
  await competitionStore.registerStudents(competitionId, [{ studentId: Number(ravi), slot: found[0].slot }]);
  assert.deepEqual(
    (await rows('competition_exam_details')).map((r) => [r.student_id, r.status, r.competition_id]),
    [[Number(ravi), 'sending', competitionId]],
  );
  assert.deepEqual(sentTo(), []);
});

test('a change that is undone tells nobody; a message that fails undoes nothing', { skip }, async () => {
  const message = (more) => ({
    trigger: 'announcement',
    academyId,
    studentId: anu,
    subject: 'Holiday',
    text: 'Closed on Monday.',
    about: 'All families',
    ...more,
  });
  await assert.rejects(
    inTransaction(async (client) => {
      await queueFamilyMessages(client, [message()]);
      throw new Error('the change failed');
    }),
    /the change failed/,
  );
  assert.deepEqual(await rows('announcement'), []);

  const tell = await inTransaction(async (client) => {
    await client.query(`UPDATE students SET name = 'Anu K' WHERE id = $1`, [anu]);
    return queueFamilyMessages(client, [message({ trigger: 'no such kind' })]);
  });
  assert.deepEqual(await tell(), { sent: 0, failed: 1 });
  const { rows: kept } = await world.query('SELECT name FROM students WHERE id = $1', [anu]);
  assert.equal(kept[0].name, 'Anu K');
});
