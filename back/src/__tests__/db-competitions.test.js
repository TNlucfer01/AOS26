// AOS26: M10 competition rules that need a REAL Postgres (all migrations applied):
// the question-bank check on edit, a submitted paper staying closed, and the
// S-17 "Exam live · slot · still inside" numbers. Skipped unless AOS26_DB_TEST=1.
//
// Run it against a throwaway local database, never the live one:
//   AOS26_DB_TEST=1 DATABASE_URL="postgres://postgres@localhost:5433/aos26dev?sslmode=disable" \
//   DATABASE_SSL=false node --test src/__tests__/db-competitions.test.js

import { test, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';

// Imported lazily so a skipped run never touches the database code.
let app;
let query;
let pool;
let ownerAuth;
let academyAuth;
let studentAuth;
let LEVELS;
let dateToIstDayHour;
let istHourToDate;
const stamp = Date.now() % 1_000_000;

/** Half past 12 today in India: the tests make a Slot of "this hour", which can't be the day's last one. */
const setClock = () => {
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  mock.timers.enable({ apis: ['Date'], now: new Date(`${day}T12:30:00+05:30`) });
};

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  ({ LEVELS } = await import('../services/question.rules.js'));
  ({ dateToIstDayHour, istHourToDate } = await import('../utils/indiaTime.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');

  const owner = (
    await query(
      `INSERT INTO owners (name, email, password_hash) VALUES ('Comp owner', $1, 'x') RETURNING id`,
      [`compowner${stamp}@test.local`],
    )
  ).rows[0].id;
  sessionLookups.owner = async (id) => (id === owner ? new Date('2026-01-01T00:00:00Z') : undefined);
  const ownerToken = signToken({ sub: owner, role: 'owner' });
  ownerAuth = (req) => req.set('Authorization', `Bearer ${ownerToken}`);
  app = createApp();
}

/**
 * An academy and one active student, made straight in the database. Their
 * passwords are old: the database has the real time, so after half past 12 a
 * new one would be later than a token made by setClock's clock, and refused.
 */
async function makeStudent() {
  const academy = (
    await query(
      `INSERT INTO academies (name, owner_name, phone, email, status, password_changed_at)
       VALUES ($1, 'Ravi', $2, $3, 'active', '2026-01-01') RETURNING id`,
      [`Comp Academy ${stamp}`, `8${String(stamp).padStart(9, '2')}`, `comp${stamp}@test.local`],
    )
  ).rows[0].id;
  const student = (
    await query(
      `INSERT INTO students (academy_id, name, level, roll_no, status, password_changed_at)
       VALUES ($1, 'Meena', 1, $2, 'active', '2026-01-01') RETURNING id`,
      [academy, `CMPT${stamp}`],
    )
  ).rows[0];
  return { academyId: Number(academy), studentId: Number(student.id) };
}

/** Makes sure every level has at least one bank question, so 1-question competitions can open. */
async function ensureOneQuestionPerLevel() {
  for (const level of LEVELS) {
    await query(
      `INSERT INTO questions (level, type, numbers, answer)
       SELECT $1, 'add_sub', ARRAY[1, 2], 3
        WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = $1)`,
      [level],
    );
  }
}

const owner = {
  get: (path) => ownerAuth(request(app).get(`/api/owner${path}`)),
  post: (path, body = {}) => ownerAuth(request(app).post(`/api/owner${path}`).send(body)),
  put: (path, body = {}) => ownerAuth(request(app).put(`/api/owner${path}`).send(body)),
  del: (path) => ownerAuth(request(app).delete(`/api/owner${path}`)),
};
const academy = {
  get: (path) => academyAuth(request(app).get(`/api/academy${path}`)),
};
const student = {
  get: (path) => studentAuth(request(app).get(`/api/student${path}`)),
  post: (path, body = {}) => studentAuth(request(app).post(`/api/student${path}`).send(body)),
};

// A competition form 3 days ahead, so validation accepts it.
function form(extra = {}) {
  const day = new Date(Date.now() + 3 * 864e5 + 5.5 * 3600e3).toISOString().slice(0, 10);
  return {
    name: `Cup ${stamp}`,
    questionCount: 1,
    examDay: day,
    fromHour: 10,
    toHour: 12,
    timeLimitMinutes: 30,
    seats: 10,
    feePerStudentPaise: 10000,
    ...extra,
  };
}

after(async () => {
  mock.timers.reset();
  await pool?.end();
});

test('competition rules on a real database', { skip }, async (t) => {
  setClock();
  await setup();
  await ensureOneQuestionPerLevel();
  const { academyId, studentId } = await makeStudent();
  const { signToken } = await import('../middlewares/auth.js');
  // The academy comes from academyId, not sub (#2), so sub is deliberately something else.
  const academyToken = signToken({ sub: `user-of-${academyId}`, role: 'academy', academyId });
  academyAuth = (req) => req.set('Authorization', `Bearer ${academyToken}`);
  const studentToken = signToken({ sub: String(studentId), role: 'student', studentId });
  studentAuth = (req) => req.set('Authorization', `Bearer ${studentToken}`);

  const made = await owner.post('/competitions', form());
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const C = made.body.competition.id;
  assert.equal((await owner.post(`/competitions/${C}/open`)).status, 200);

  await t.test('raising questionCount past the bank is blocked once registration is open', async () => {
    const counts = (
      await query(`SELECT min(n)::int AS n FROM (SELECT count(*) AS n FROM questions GROUP BY level) x`)
    ).rows[0].n;
    if (counts >= 500) return t.skip('every level already has 500+ questions');
    const tooMany = await owner.put(`/competitions/${C}`, form({ questionCount: counts + 1 }));
    assert.equal(tooMany.status, 409, JSON.stringify(tooMany.body));
    assert.equal(tooMany.body.error.code, 'SHORT_BANK');

    // Keeping the same count is still fine.
    assert.equal((await owner.put(`/competitions/${C}`, form())).status, 200);
  });

  await t.test('a submitted paper cannot be started again; S-17 shows the live slot', async () => {
    const reg = await owner.post(`/competitions/${C}/registrations`, {
      registrations: [{ studentId, slot: 10 }],
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    const { id: registrationId } = (
      await query(`SELECT id FROM registrations WHERE competition_id = $1`, [C])
    ).rows[0];
    const { config } = await import('../config/env.js');
    config.fcm.serviceAccount = ''; // inbox only, no push
    const paid = await owner.post(`/competitions/${C}/registrations/mark-paid`, {
      registrationIds: [Number(registrationId)],
      paidBy: 'cash',
      paidOn: new Date().toISOString().slice(0, 10),
    });
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    assert.equal(paid.body.paidCount, 1);

    // Move the exam to "now": the current IST hour becomes the only slot.
    const now = dateToIstDayHour(new Date());
    await query(`UPDATE competitions SET exam_opens_at = $2, exam_closes_at = $3 WHERE id = $1`, [
      C,
      istHourToDate(now.day, now.hour),
      new Date(istHourToDate(now.day, now.hour).getTime() + 3600e3),
    ]);
    await query(`UPDATE registrations SET slot = $2 WHERE competition_id = $1`, [C, now.hour]);

    const started = await student.post(`/competitions/${C}/start`, { phoneKey: 'phone-a' });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(started.body.questions.length, 1);

    const live = (await owner.get(`/competitions/${C}`)).body.competition;
    assert.equal(live.status, 'exam_live');
    const slot = `${String(now.hour).padStart(2, '0')}:00`;
    assert.equal(live.statusLine, `Exam live · slot ${slot} · 1 still inside`);
    assert.equal(live.insideCount, 1);

    assert.equal((await student.post(`/competitions/${C}/submit`, { phoneKey: 'phone-a' })).status, 200);
    const again = await student.post(`/competitions/${C}/start`, { phoneKey: 'phone-a' });
    assert.equal(again.status, 409, JSON.stringify(again.body));
    assert.equal(again.body.error.code, 'SUBMITTED');

    assert.equal((await owner.get(`/competitions/${C}`)).body.competition.insideCount, 0);

    // The owner's paper view now uses the glossary word "questions".
    const regId = (await query(`SELECT id FROM registrations WHERE competition_id = $1`, [C])).rows[0].id;
    const paper = await owner.get(`/competitions/${C}/registrations/${regId}/paper`);
    assert.equal(paper.status, 200, JSON.stringify(paper.body));
    assert.equal(paper.body.questions.length, 1);
  });

  await t.test('owner results search by name/rollNo and results_released visibility gate (#42)', async () => {
    const { tickCompetitions } = await import('../services/competition.lifecycle.js');
    await tickCompetitions(new Date(Date.now() + 2 * 3600e3));

    // At status = 'marked', Owner sees results and can filter by name, rollNo, level, minMarks, academyId.
    const ownerAll = await owner.get(`/competitions/${C}/results`);
    assert.equal(ownerAll.status, 200, JSON.stringify(ownerAll.body));
    assert.equal(ownerAll.body.competition.status, 'marked');
    assert.equal(ownerAll.body.results.length, 1);

    const byName = await owner.get(`/competitions/${C}/results?search=meena`);
    assert.equal(byName.status, 200);
    assert.equal(byName.body.results.length, 1);

    const byRoll = await owner.get(`/competitions/${C}/results?search=CMPT${stamp}`);
    assert.equal(byRoll.status, 200);
    assert.equal(byRoll.body.results.length, 1);

    const combined = await owner.get(
      `/competitions/${C}/results?search=Meena&level=1&minMarks=0&academyId=${academyId}`,
    );
    assert.equal(combined.status, 200);
    assert.equal(combined.body.results.length, 1);

    const noMatch = await owner.get(`/competitions/${C}/results?search=nobody`);
    assert.equal(noMatch.status, 200);
    assert.equal(noMatch.body.results.length, 0);

    // Academy and Student endpoints return empty/null until results_released.
    const acadBefore = await academy.get(`/competitions/${C}/results`);
    assert.equal(acadBefore.status, 200);
    assert.deepEqual(acadBefore.body.results, []);
    assert.equal(acadBefore.body.competition.id, C);
    assert.deepEqual(acadBefore.body.summary, {
      totalEntries: 0,
      satCount: 0,
      absentCount: 0,
      topRank: null,
    });

    const studentBefore = await student.get(`/competitions/${C}/result`);
    assert.equal(studentBefore.status, 200);
    assert.deepEqual(studentBefore.body, { result: null });

    // Release results now -> Academy and Student endpoints return the results.
    const released = await owner.put(`/competitions/${C}/release`, { at: 'now' });
    assert.equal(released.status, 200, JSON.stringify(released.body));
    assert.equal(released.body.competition.status, 'results_released');

    const acadAfter = await academy.get(`/competitions/${C}/results`);
    assert.equal(acadAfter.status, 200);
    assert.equal(acadAfter.body.results.length, 1);
    assert.equal(acadAfter.body.results[0].studentName, 'Meena');

    // The Competitions card's line: how many sat and the best rank, from the same rows.
    const list = await academy.get('/competitions');
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const card = list.body.competitions.find((c) => c.id === C);
    assert.equal(card.mySatCount, acadAfter.body.summary.satCount);
    assert.equal(card.registrationClosesAt, null);
    assert.equal(card.resultsDueAt, null);
    const best = acadAfter.body.results.find((r) => r.rankInLevel != null);
    assert.deepEqual(
      card.myBest,
      best
        ? {
            studentName: best.studentName,
            rank: best.rankInLevel,
            level: best.level,
            levelName: best.levelName,
          }
        : null,
    );

    const studentAfter = await student.get(`/competitions/${C}/result`);
    assert.equal(studentAfter.status, 200);
    assert.ok(studentAfter.body.result);
    assert.equal(studentAfter.body.result.level, 1);
  });

  // ---- Short papers (D-79) -------------------------------------------------
  const levelCounts = async () =>
    (
      await query(`SELECT level, count(*)::int AS n FROM questions GROUP BY level ORDER BY n, level`)
    ).rows.map((r) => ({ level: Number(r.level), n: r.n }));

  await t.test(
    'opening registration on a short bank is refused and the competition stays a draft',
    async () => {
      const [smallest] = await levelCounts();
      const made = await owner.post(
        '/competitions',
        form({ name: `Short ${stamp}`, questionCount: smallest.n + 1 }),
      );
      assert.equal(made.status, 201, JSON.stringify(made.body));
      const id = made.body.competition.id;
      const open = await owner.post(`/competitions/${id}/open`);
      assert.equal(open.status, 409, JSON.stringify(open.body));
      assert.equal(open.body.error.code, 'SHORT_BANK');
      assert.equal((await owner.get(`/competitions/${id}`)).body.competition.status, 'draft');
      assert.equal((await owner.post(`/competitions/${id}/open`)).status, 409, 'still short');
    },
  );

  await t.test(
    'a question delete or level move that would shorten an open competition is refused',
    async () => {
      const counts = await levelCounts();
      const smallest = counts[0];
      const other = counts.find((c) => c.level !== smallest.level);
      const made = await owner.post(
        '/competitions',
        form({ name: `Guard ${stamp}`, questionCount: smallest.n }),
      );
      assert.equal(made.status, 201, JSON.stringify(made.body));
      const G = made.body.competition.id;
      assert.equal((await owner.post(`/competitions/${G}/open`)).status, 200);

      const { questionStore } = await import('../models/question.model.js');
      const one = (
        await query(
          `SELECT id, type, numbers, answer::text AS answer FROM questions WHERE level = $1 LIMIT 1`,
          [smallest.level],
        )
      ).rows[0];

      const del = await owner.del(`/questions/${one.id}`);
      assert.equal(del.status, 409, JSON.stringify(del.body));
      assert.equal(del.body.error.code, 'BANK_IN_USE');
      assert.match(
        del.body.error.message,
        new RegExp(`would have ${smallest.n - 1} questions, and Guard ${stamp} needs ${smallest.n}`),
      );

      await assert.rejects(
        questionStore.update(one.id, {
          level: other.level,
          type: one.type,
          numbers: one.numbers.map(Number),
          answer: Number(one.answer),
        }),
        (err) => err.code === 'BANK_IN_USE',
      );
      const still = (await query(`SELECT level FROM questions WHERE id = $1`, [one.id])).rows[0];
      assert.equal(Number(still.level), smallest.level, 'the question stayed in its level');

      // With one spare question in that level, the delete goes through.
      await query(
        `INSERT INTO questions (level, type, numbers, answer) VALUES ($1, 'add_sub', ARRAY[7, 5], 12)`,
        [smallest.level],
      );
      assert.equal((await owner.del(`/questions/${one.id}`)).status, 200);

      // Back to draft so it doesn't hold the bank for the rest of this file.
      await query(`UPDATE competitions SET status = 'draft' WHERE id = $1`, [G]);
    },
  );

  await t.test(
    'a paper drawn short is marked out of its own length and counted on the competition',
    async () => {
      const made = await owner.post('/competitions', form({ name: `Backstop ${stamp}` }));
      assert.equal(made.status, 201, JSON.stringify(made.body));
      const B = made.body.competition.id;
      assert.equal((await owner.post(`/competitions/${B}/open`)).status, 200);
      const reg = await owner.post(`/competitions/${B}/registrations`, {
        registrations: [{ studentId, slot: 10 }],
      });
      assert.equal(reg.status, 201, JSON.stringify(reg.body));
      await query(`UPDATE registrations SET paid = true WHERE competition_id = $1`, [B]);

      // Something slipped past the guard: the count is now one more than Level 1 holds.
      const level1 = (await query(`SELECT count(*)::int AS n FROM questions WHERE level = 1`)).rows[0].n;
      const now = dateToIstDayHour(new Date());
      await query(
        `UPDATE competitions SET question_count = $2, exam_opens_at = $3, exam_closes_at = $4 WHERE id = $1`,
        [
          B,
          level1 + 1,
          istHourToDate(now.day, now.hour),
          new Date(istHourToDate(now.day, now.hour).getTime() + 3600e3),
        ],
      );
      await query(`UPDATE registrations SET slot = $2 WHERE competition_id = $1`, [B, now.hour]);

      const started = await student.post(`/competitions/${B}/start`, { phoneKey: 'phone-a' });
      assert.equal(started.status, 200, JSON.stringify(started.body));
      assert.equal(started.body.questions.length, level1, 'the paper has what the bank could give');
      assert.equal((await owner.get(`/competitions/${B}`)).body.competition.shortPapers, 1);
      assert.equal((await student.post(`/competitions/${B}/submit`, { phoneKey: 'phone-a' })).status, 200);

      const { tickCompetitions } = await import('../services/competition.lifecycle.js');
      await tickCompetitions(new Date(Date.now() + 2 * 3600e3));
      const results = await owner.get(`/competitions/${B}/results`);
      assert.equal(results.status, 200, JSON.stringify(results.body));
      assert.equal(results.body.results[0].outOf, level1);

      assert.equal((await owner.put(`/competitions/${B}/release`, { at: 'now' })).status, 200);
      assert.equal((await student.get(`/competitions/${B}/result`)).body.result.outOf, level1);
      assert.equal((await academy.get(`/competitions/${B}/results`)).body.results[0].outOf, level1);
    },
  );

  await t.test('a full paper is still marked out of the question count', async () => {
    const results = await owner.get(`/competitions/${C}/results`);
    assert.equal(results.body.results[0].outOf, 1);
    assert.equal((await owner.get(`/competitions/${C}`)).body.competition.shortPapers, 0);
  });
});
