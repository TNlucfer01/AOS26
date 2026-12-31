// AOS26: what the Owner should look at before it becomes a problem (D-94), on a
// REAL Postgres, through the Owner's routes (seam 1). Other files' rows are in the
// same database, so each check looks for this file's own.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let owner;
let ownerId;

const daysAgo = (days) => new Date(Date.now() - days * 864e5).toISOString();
const get = async (path) => {
  const res = await owner.get(path);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const insights = () => get('/dashboard/insights');

let made = 0;
const sentTest = (academyId, days, columns = {}) =>
  world.insert('assessments', {
    academy_id: academyId,
    public_code: `${world.stamp}T${(made += 1)}`,
    name: 'Weekly test',
    levels: '{2}',
    time_limit_minutes: 10,
    question_counts: '{"add_sub": 1}',
    status: 'closed',
    sent_at: daysAgo(days),
    ends_at: daysAgo(days - 1),
    closed_at: daysAgo(days - 1),
    ...columns,
  });

before(async () => {
  if (skip) return;
  world = await testWorld('INS');
  ownerId = await world.owner();
  owner = world.asOwner(ownerId);
});
after(async () => world?.close());

test('quiet: no assessment for 30 days, or never one a week after joining', { skip }, async () => {
  const quiet = await world.academy();
  await sentTest(quiet, 40);
  const busy = await world.academy();
  await sentTest(busy, 40);
  await sentTest(busy, 3);
  const draftOnly = await world.academy({ created_at: daysAgo(10) });
  await sentTest(draftOnly, 1, { status: 'draft', sent_at: null, closed_at: null });
  const brandNew = await world.academy();
  const ended = await world.academy({ plan_ends_at: daysAgo(1), created_at: daysAgo(90) });
  const archived = await world.academy({ archived_at: daysAgo(1), created_at: daysAgo(90) });

  const found = new Map((await insights()).quietAcademies.map((a) => [a.academyId, a]));
  assert.ok(found.get(quiet).lastTestAt);
  assert.equal(found.get(quiet).creditsLeft, 100);
  assert.equal(found.get(draftOnly).lastTestAt, null);
  for (const id of [busy, brandNew, ended, archived]) assert.equal(found.has(id), false);

  const res = await owner.post(`/academies/${quiet}/quiet-reminder`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.sent.length, 2); // the email, and the Phone alert (no phone yet)
  assert.match(world.messages.email.sent.at(-1).text, /last sent a test on .* 100 test credits left/);
  const refused = await owner.post(`/academies/${ended}/quiet-reminder`);
  assert.equal(refused.body.error.code, 'PLAN_ENDED');
});

test('messages that failed in the last 7 days, with the academy and the reason', { skip }, async () => {
  const academyId = await world.academy({ name: `Failed ${world.stamp}` });
  const log = (columns) =>
    world.insert('notification_logs', {
      academy_id: academyId,
      trigger: 'owner_message',
      channel: 'email',
      recipient: 'wrong@test.local',
      subject: 'Hello',
      body: 'Text',
      status: 'failed',
      error: 'No such mailbox.',
      ...columns,
    });
  const failed = Number(await log({}));
  await log({ status: 'sent', error: null });
  await log({ created_at: daysAgo(8) });

  const mine = (await insights()).failedMessages.filter((m) => m.academyId === academyId);
  assert.deepEqual(
    mine.map((m) => [m.id, m.academyName, m.error, m.canResend]),
    [[failed, `Failed ${world.stamp}`, 'No such mailbox.', true]],
  );
});

test('renewals: kept, lost, and what the next 30 days should bring', { skip }, async () => {
  const before = (await insights()).renewals;
  const packageId = Number(
    await world.insert('packages', {
      name: `Pack ${world.stamp}`,
      student_limit: 50,
      price_per_month_paise: 100000,
      sort_order: 20000 + (made += 1),
    }),
  );
  const plan = (academyId, columns) =>
    world.insert('subscriptions', {
      academy_id: academyId,
      package_id: packageId,
      months: 3,
      price_per_month_paise: 100000,
      total_paise: 300000,
      starts_at: daysAgo(80),
      ends_at: daysAgo(-10),
      ...columns,
    });
  const renewed = (academyId, days) =>
    world.insert('payments', {
      academy_id: academyId,
      purpose: 'renew',
      amount_paise: 354000,
      status: 'paid',
      method: 'manual',
      paid_at: daysAgo(days),
      recorded_by_owner_id: ownerId,
    });
  const kept = await world.academy({ plan_ends_at: daysAgo(-60) });
  await renewed(kept, 20);
  const lost = await world.academy({ plan_ends_at: daysAgo(5) });
  await renewed(lost, 80); // renewed once, then left: lost, not both
  await world.academy({ plan_ends_at: daysAgo(200) }); // long gone
  const ending = await world.academy({ plan_ends_at: daysAgo(-10) });
  await plan(ending);

  const after = (await insights()).renewals;
  assert.equal(after.kept - before.kept, 1);
  assert.equal(after.lost - before.lost, 1);
  assert.equal(after.endingSoon - before.endingSoon, 1);
  assert.equal(after.expectedPaise - before.expectedPaise, 354000); // 3 months and 18% GST
});

test('academies with nobody entered, only while registration is open', { skip }, async () => {
  const competitionId = await world.competition(ownerId);
  const entered = await world.academy();
  const [anu] = await world.students(entered, 1);
  await world.insert('registrations', {
    competition_id: competitionId,
    student_id: anu,
    academy_id: entered,
    level: 2,
    slot: 10,
  });
  const notYet = await world.academy();
  await world.students(notYet, 3);
  const noStudents = await world.academy();

  const list = await get(`/competitions/${competitionId}/not-entered`);
  assert.deepEqual([list.open, list.seatsLeft], [true, 49]);
  const found = new Map(list.academies.map((a) => [a.academyId, a.students]));
  assert.deepEqual([found.get(notYet), found.has(entered), found.has(noStudents)], [3, false, false]);

  const path = (id) => `/competitions/${competitionId}/not-entered/${id}/remind`;
  assert.equal((await owner.post(path(notYet))).status, 200);
  assert.match(world.messages.email.sent.at(-1).text, /has no students in .* 49 seats are left/);
  assert.equal((await owner.post(path(entered))).body.error.code, 'ALREADY_ENTERED');

  // Full: nobody is asked to enter any more, and an academy that has entered can still pay.
  await world.query('UPDATE competitions SET seats = 1 WHERE id = $1', [competitionId]);
  const full = await owner.post(path(notYet));
  assert.deepEqual([full.status, full.body.error?.code], [409, 'SEATS_FULL']);
  const page = (await get(`/competitions/${competitionId}`)).competition;
  assert.deepEqual(page.actions.register, { ok: false, reason: 'No seats are left in this competition.' });
  const { competitions } = (await world.asAcademy(entered).get('/competitions')).body;
  const mine = competitions.find((c) => c.id === Number(competitionId));
  assert.deepEqual([mine.seatsLeft, mine.canRegister], [0, true]);

  await world.query("UPDATE competitions SET status = 'marked' WHERE id = $1", [competitionId]);
  assert.deepEqual((await get(`/competitions/${competitionId}/not-entered`)).academies, []);
});

test(
  'questions most students got wrong, counted only while the copy is still the same',
  { skip },
  async () => {
    const question = async (numbers) =>
      Number(
        await world.insert('questions', {
          level: 7,
          type: 'multiply',
          numbers,
          answer: numbers[0] * numbers[1],
        }),
      );
    const hard = await question([8123, 77]);
    const easy = await question([8123, 2]);
    const edited = await question([8123, 3]);
    const academyId = await world.academy();
    const assessmentId = await sentTest(academyId, 5, { levels: '{7}', question_counts: '{"multiply": 3}' });
    const copies = [];
    for (const [i, id] of [hard, easy, edited].entries()) {
      copies.push(
        Number(
          (
            await world.query(
              `INSERT INTO assessment_questions (assessment_id, level, position, type, numbers, answer, copied_from_question_id)
             SELECT $1, level, $2, type, numbers, answer, id FROM questions WHERE id = $3 RETURNING id`,
              [assessmentId, i + 1, id],
            )
          ).rows[0].id,
        ),
      );
    }
    for (const [n, studentId] of (await world.students(academyId, 5, { level: 7 })).entries()) {
      const attemptId = await world.insert('attempts', {
        assessment_id: assessmentId,
        student_id: studentId,
        academy_id: academyId,
        status: 'submitted',
        level: 7,
        started_at: daysAgo(5),
        submitted_at: daysAgo(5),
        score: 1,
      });
      const answer = (copy, right, given = 1) =>
        world.insert('answers', {
          attempt_id: attemptId,
          assessment_question_id: copy,
          answer_given: given,
          is_correct: right,
        });
      // hard: 1 right, 2 wrong, 1 skipped, 1 never reached.
      if (n === 0) await answer(copies[0], true);
      if (n === 1 || n === 2) await answer(copies[0], false);
      if (n === 3) await answer(copies[0], false, null);
      await answer(copies[1], true);
      await answer(copies[2], false);
    }
    await world.query('UPDATE questions SET numbers = $2, answer = 40615 WHERE id = $1', [edited, [8123, 5]]);

    const { questions } = await get('/questions/to-check?level=7');
    const found = new Map(questions.map((q) => [q.id, q]));
    const { tried, notRight, skipped, notRightPercent } = found.get(hard);
    assert.deepEqual([tried, notRight, skipped, notRightPercent], [5, 4, 2, 80]);
    assert.equal(found.has(easy), false);
    assert.equal(found.has(edited), false);
    assert.equal((await owner.get('/questions/to-check')).status, 400);
  },
);
