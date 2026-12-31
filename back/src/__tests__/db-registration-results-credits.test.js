// AOS26: Registration edits (D-82), one Attempt result (D-83) and held credits
// (D-84) on a REAL Postgres. Skipped unless AOS26_DB_TEST=1 (npm run test:db
// uses in-memory PGlite).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 11;

let app;
let query;
let pool;
let signToken;
let ownerId;
let academyId;

const send = (token, method, path, body) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${token}`).send(body);
const owner = (method, path, body) =>
  send(signToken({ sub: ownerId, role: 'owner' }), method, `/owner${path}`, body);
const academy = (method, path, body) =>
  send(
    signToken({ sub: String(academyId), role: 'academy', academyId }, null),
    method,
    `/academy${path}`,
    body,
  );
const one = async (sql, params) => (await query(sql, params)).rows[0];

let kids = 0;
async function makeStudent(level) {
  kids += 1;
  const { id } = await one(
    `INSERT INTO students (academy_id, name, level, roll_no, status)
     VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
    [academyId, `Kid ${kids}`, level, `RRC${stamp}-${kids}`],
  );
  return Number(id);
}

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  ({ signToken } = await import('../middlewares/auth.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  useTransports({ email: memoryTransport(), whatsapp: memoryTransport() });
  sessionLookups.owner = async () => new Date('2026-01-01T00:00:00Z');
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  app = (await import('../app.js')).createApp();
  ownerId = (
    await one(`INSERT INTO owners (name, email, password_hash) VALUES ('O', $1, 'x') RETURNING id`, [
      `rrc-owner${stamp}@test.local`,
    ])
  ).id;
  academyId = Number(
    (
      await one(
        `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, student_limit, credits_total)
         VALUES ('RRC Academy', 'Ravi', $1, $2, 'active', now() + interval '30 days', 100, 10) RETURNING id`,
        [`7${String(stamp).padStart(9, '3')}`, `rrc${stamp}@test.local`],
      )
    ).id,
  );
});
after(async () => pool?.end());

test(
  'Registration: hours that drop a held Slot are refused; families hear of a new day or Slot',
  { skip },
  async () => {
    for (let level = 0; level <= 8; level += 1) {
      await query(
        `INSERT INTO questions (level, type, numbers, answer)
       SELECT $1::smallint, 'add_sub', ARRAY[1, 2]::numeric[], 3
        WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = $1)`,
        [level],
      );
    }
    const day = (n) => new Date(Date.now() + n * 864e5 + 5.5 * 3600e3).toISOString().slice(0, 10);
    const form = (extra = {}) => ({
      name: `Cup ${stamp}`,
      questionCount: 1,
      examDay: day(3),
      fromHour: 10,
      toHour: 14,
      timeLimitMinutes: 30,
      seats: 10,
      feePerStudentPaise: 10000,
      ...extra,
    });
    const made = await owner('post', '/competitions', form());
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const C = made.body.competition.id;
    assert.equal((await owner('post', `/competitions/${C}/open`)).status, 200);

    const paidKid = await makeStudent(1);
    const unpaidKid = await makeStudent(1);
    const twice = await owner('post', `/competitions/${C}/registrations`, {
      registrations: [
        { studentId: paidKid, slot: 13 },
        { studentId: paidKid, slot: 12 },
      ],
    });
    assert.equal(twice.body.error.message, 'Each student can be registered once.');
    const both = await owner('post', `/competitions/${C}/registrations`, {
      registrations: [
        { studentId: paidKid, slot: 13 },
        { studentId: unpaidKid, slot: 10 },
      ],
    });
    assert.equal(both.status, 201, JSON.stringify(both.body));
    const regOf = async (s) =>
      one(`SELECT * FROM registrations WHERE competition_id = $1 AND student_id = $2`, [C, s]);
    const paidReg = Number((await regOf(paidKid)).id);
    const unpaidReg = Number((await regOf(unpaidKid)).id);
    await query(`UPDATE registrations SET paid = true WHERE id = $1`, [paidReg]);

    const shorter = await owner('put', `/competitions/${C}`, form({ toHour: 13 }));
    assert.equal(shorter.status, 409, JSON.stringify(shorter.body));
    assert.equal(shorter.body.error.code, 'SLOTS_TAKEN');
    assert.equal(shorter.body.error.field, 'toHour');
    const later = await owner('put', `/competitions/${C}`, form({ fromHour: 11 }));
    assert.equal(later.body.error.field, 'fromHour', 'an unpaid entry holds its Slot too');
    assert.equal((await owner('get', `/competitions/${C}`)).body.competition.toHour, 14, 'nothing was saved');

    const inbox = async (s) =>
      (
        await query(
          `SELECT body FROM notification_logs WHERE student_id = $1 AND trigger = 'competition_exam_details' ORDER BY id`,
          [s],
        )
      ).rows.map((r) => r.body);

    // Same day, more hours: nothing the family was told has changed.
    assert.equal((await owner('put', `/competitions/${C}`, form({ toHour: 15 }))).status, 200);
    assert.equal((await inbox(paidKid)).length, 0);

    assert.equal((await owner('put', `/competitions/${C}`, form({ examDay: day(5) }))).status, 200);
    assert.equal((await inbox(paidKid)).length, 1);
    assert.match((await inbox(paidKid))[0], /have changed/);
    assert.equal((await inbox(unpaidKid)).length, 0, 'an unpaid family was never told the old day');

    const move = (reg, slot) => academy('put', `/competitions/${C}/registrations/${reg}`, { slot });
    assert.equal((await move(paidReg, 11)).status, 200);
    assert.equal((await move(paidReg, 11)).status, 200, 'the same Slot again is fine');
    assert.equal((await move(paidReg, 12)).status, 200);
    assert.equal((await move(unpaidReg, 11)).status, 200);
    assert.equal((await inbox(paidKid)).length, 3, 'one message per real change');
    assert.equal((await inbox(unpaidKid)).length, 0);

    // Moved out of the way, the same edit goes through.
    assert.equal(
      (await owner('put', `/competitions/${C}`, form({ toHour: 13, examDay: day(5) }))).status,
      200,
    );
  },
);

test(
  'One result: every page agrees on level, total and accuracy, also after a promotion',
  { skip },
  async () => {
    const { academyAssessmentStore } = await import('../models/academyAssessment.model.js');
    const long = await makeStudent(2); // 4 questions
    const short = await makeStudent(3); // 2 questions
    const T = Number(
      (
        await one(
          `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts, status, sent_at)
         VALUES ($1, $2, 'Mixed', '{2,3}', 10, '{"add_sub": 4}', 'sent', now()) RETURNING id`,
          [academyId, `RRC-${stamp}`],
        )
      ).id,
    );
    await query(
      `INSERT INTO assessment_questions (assessment_id, level, position, type, numbers, answer)
     SELECT $1, l, p, 'add_sub', ARRAY[1, 2]::numeric[], 3
       FROM (VALUES (2, 1), (2, 2), (2, 3), (2, 4), (3, 1), (3, 2)) q(l, p)`,
      [T],
    );
    const attempts = {};
    for (const [student, level] of [
      [long, 2],
      [short, 3],
    ]) {
      attempts[student] = Number(
        (
          await one(
            `INSERT INTO attempts (assessment_id, student_id, academy_id, level, status, started_at)
           VALUES ($1, $2, $3, $4, 'started', now() - interval '1 hour') RETURNING id`,
            [T, student, academyId, level],
          )
        ).id,
      );
    }
    // One right answer each; the rest are left empty.
    await query(
      `INSERT INTO answers (attempt_id, assessment_question_id, answer_given, is_correct)
     SELECT at.id, q.id, 3, true FROM attempts at
       JOIN assessment_questions q ON q.assessment_id = at.assessment_id AND q.level = at.level AND q.position = 1
      WHERE at.assessment_id = $1`,
      [T],
    );
    await academyAssessmentStore.tick(new Date());
    const stored = async (s) =>
      Number((await one(`SELECT accuracy_percent AS a FROM attempts WHERE id = $1`, [attempts[s]])).a);
    assert.equal(await stored(long), 25, 'the clock saves the accuracy');
    assert.equal(await stored(short), 50);

    // An old row the clock handed in without an accuracy, and a promotion after the test.
    await query(`UPDATE attempts SET accuracy_percent = NULL WHERE id = $1`, [attempts[short]]);
    await query(`UPDATE students SET level = 4 WHERE id = $1`, [short]);

    const page = (await owner('get', `/academies/${academyId}/assessments/${T}`)).body;
    assert.equal(page.assessment.outOf, null, 'the two papers have no shared total');
    const row = page.students.find((s) => s.id === short);
    assert.deepEqual([row.level, row.score, row.outOf, row.accuracyPercent], [3, 1, 2, 50]);
    assert.equal(page.students.find((s) => s.id === long).outOf, 4);

    const portfolio = (await owner('get', `/students/${short}`)).body.results[0];
    assert.deepEqual([portfolio.score, portfolio.outOf, portfolio.accuracyPercent], [1, 2, 50]);
    const appPage = (await academy('get', `/students/${short}`)).body.results[0];
    assert.deepEqual([appPage.level, appPage.outOf, appPage.accuracyPercent], [3, 2, 50]);
    const review = (await academy('get', `/attempts/${attempts[short]}`)).body;
    assert.deepEqual([review.attempt.level, review.attempt.accuracyPercent], [3, 50]);

    const { academyHomeStore } = await import('../models/academyHome.model.js');
    assert.deepEqual(
      (await academyHomeStore.lastTestByLevel(academyId)).map((r) => [r.level, Number(r.average_accuracy)]),
      [
        [2, 25],
        [3, 50],
      ],
    );
    const top = await academyHomeStore.topStudents(academyId);
    assert.equal(Number(top.find((r) => r.level === 4).average_accuracy), 50);
    const { academyPromoteStore } = await import('../models/academyPromote.model.js');
    const list = await academyPromoteStore.list(academyId, { limit: 50 });
    assert.equal(Number(list.find((r) => Number(r.id) === short).avg_accuracy), 50);
  },
);

test(
  'Held credits count: in the usage alert, and as the least a package change can leave',
  { skip },
  async () => {
    const { creditsSpokenFor } = await import('../services/credits.js');
    const { usageTriggerDue } = await import('../services/reminder.service.js');
    const { reminderStore } = await import('../models/reminder.model.js');
    const { changePackage } = await import('../models/academyPlan.model.js');
    const { inTransaction } = await import('../config/db.js');
    await query(`UPDATE academies SET credits_used = 3 WHERE id = $1`, [academyId]);
    await query(`UPDATE assessments SET status = 'sent', credits_held = 7 WHERE academy_id = $1`, [
      academyId,
    ]);

    const row = (await reminderStore.listForCheck()).find((a) => Number(a.id) === academyId);
    assert.equal(usageTriggerDue(creditsSpokenFor(row), row.credits_total), 'usage_100');

    const pkg = async (name, credits) =>
      (
        await one(
          `INSERT INTO packages (name, price_per_month_paise, student_limit, credits_per_month, sort_order)
         VALUES ($1, 10000, 100, $2, (SELECT coalesce(max(sort_order), 0) + 1 FROM packages)) RETURNING id`,
          [`${name} ${stamp}`, credits],
        )
      ).id;
    const [big, small] = [await pkg('Big', 500), await pkg('Small', 10)];
    await query(
      `INSERT INTO subscriptions (academy_id, package_id, months, price_per_month_paise, total_paise, starts_at, ends_at, credits_granted)
     VALUES ($1, $2, 1, 10000, 10000, now(), now() + interval '30 days', 0)`,
      [academyId, big],
    );
    await inTransaction((client) =>
      changePackage(client, {
        id: null,
        academy_id: academyId,
        package_id: small,
        amount_paise: 0,
        sold_students: 100,
        sold_credits: -490,
        sold_credits_per_month: 10,
        sold_price_per_month_paise: 10000,
      }),
    );
    const after = await one(`SELECT credits_total FROM academies WHERE id = $1`, [academyId]);
    assert.equal(after.credits_total, 10, '3 used and 7 held stay covered');
  },
);
