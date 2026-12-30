// AOS26: one Competition from Draft to Results out (card 10), with the time
// passed in, on a REAL Postgres. Each status is reached once, and only when due.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let life;
let owner;

before(async () => {
  if (skip) return;
  world = await testWorld('LIFE');
  life = await import('../services/competition.lifecycle.js');
  owner = await world.owner();
});

after(async () => world?.close());

const code = (promise) =>
  promise.then(
    () => 'ok',
    (err) => err.code,
  );

test('draft, open, live, marked, released: each move once, when it is due', { skip }, async () => {
  const academy = await world.academy();
  const [paid, unpaid] = await world.students(academy, 2);
  const id = await world.competition(owner); // a draft, opened by the Owner
  const read = async (sql) => (await world.query(sql, [id])).rows;
  const comp = async () => (await read(`SELECT * FROM competitions WHERE id = $1`))[0];
  const papers = () => read(`SELECT registration_id FROM competition_papers WHERE competition_id = $1`);

  const start = await comp();
  assert.equal(start.status, 'registration_open');
  assert.equal(await code(life.openRegistration(id)), 'NOT_DRAFT');
  for (const [student, isPaid] of [
    [paid, true],
    [unpaid, false],
  ]) {
    await world.insert('registrations', {
      competition_id: id,
      student_id: student,
      academy_id: academy,
      level: 2,
      slot: 10,
      paid: isPaid,
    });
  }
  const opens = new Date(start.exam_opens_at).getTime();
  const closes = new Date(start.exam_closes_at).getTime();
  const at = (ms) => new Date(ms);

  // A minute early: nothing moves, and nothing can be released.
  await life.tickCompetitions(at(opens - 60_000));
  assert.equal((await comp()).status, 'registration_open');
  assert.equal(await code(life.setRelease(id, 'now')), 'NOT_MARKED');

  // The first Slot opens: the unpaid entry goes, one Paper is drawn. Twice is the same as once.
  await life.tickCompetitions(at(opens));
  await life.tickCompetitions(at(opens + 60_000));
  assert.equal((await comp()).status, 'exam_live');
  const entries = await read(`SELECT id, student_id FROM registrations WHERE competition_id = $1`);
  assert.deepEqual(
    entries.map((r) => Number(r.student_id)),
    [paid],
  );
  assert.deepEqual(await papers(), [{ registration_id: entries[0].id }]);

  // The last Slot ends: marked, but not out yet.
  await life.tickCompetitions(at(closes));
  assert.equal((await comp()).status, 'marked');

  // The Owner sets a time: out at that time, not before.
  const release = closes + 3_600_000;
  await life.setRelease(id, at(release).toISOString());
  await life.tickCompetitions(at(release - 1000));
  assert.equal((await comp()).status, 'marked');
  await life.tickCompetitions(at(release));
  const out = await comp();
  assert.equal(out.status, 'results_released');
  assert.equal(new Date(out.results_released_at).getTime(), release);
  assert.equal(await code(life.setRelease(id, 'now')), 'ALREADY_RELEASED');
});
