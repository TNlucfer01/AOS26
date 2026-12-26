// AOS26: saving an answer works the same in an Assessment and in a Competition
// (services/answering.js): one set of cases, run against both. And an Attempt
// gets the same marks whoever hands it in (services/assessment.attempt.js).
// On a real Postgres with a fake clock. Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { answerReplies } from '../services/answering.js';
import { skip, testWorld } from './helpers/world.js';

// 10:00 on a fixed day far ahead, so nothing else in the database touches it.
const at = (minutes) => new Date(new Date('2035-02-05T10:00:00+05:30').getTime() + minutes * 60_000);
const QUESTIONS = 3;
const RIGHT = 88;

let world;
let query;
let academy;
let assessments;
let competitions;

before(async () => {
  if (skip) return;
  world = await testWorld('ANS');
  ({ query } = world);
  academy = await world.academy();
  assessments = await import('../services/assessment.attempt.js');
  competitions = await import('../services/competition.attempt.js');
});

after(async () => world?.close());

const code = (promise) =>
  promise.then(
    () => 'ok',
    (err) => err.code,
  );

/** A 30 minute test with 3 sums, given to a new student. */
async function assessment() {
  const assessmentId = await world.insert('assessments', {
    academy_id: academy,
    public_code: `ANS${Math.random()}`,
    name: 'Weekly 15',
    levels: '{2}',
    time_limit_minutes: 30,
    question_counts: '{"add_sub": 3}',
    status: 'sent',
    ends_at: at(60),
  });
  for (let position = 1; position <= QUESTIONS; position += 1) {
    await world.insert('assessment_questions', {
      assessment_id: assessmentId,
      level: 2,
      position,
      type: 'add_sub',
      numbers: '{77,11}',
      answer: RIGHT,
    });
  }
  const studentId = await world.student(academy);
  const attemptId = Number(
    await world.insert('attempts', {
      assessment_id: assessmentId,
      student_id: studentId,
      academy_id: academy,
      level: 2,
    }),
  );
  const who = { studentId, attemptId };
  return {
    attemptId,
    start: (phoneKey, now, takeOver = true) => assessments.startAttempt({ ...who, phoneKey, takeOver, now }),
    save: (phoneKey, questionId, answer, now) =>
      assessments.saveAnswer({
        ...who,
        phoneKey,
        questionId,
        answer,
        timeTakenMs: 1500,
        secondsLeft: null,
        now,
      }),
    saveAll: async (phoneKey, given, now) =>
      answerReplies(
        await assessments.saveAnswers({
          ...who,
          phoneKey,
          answers: given.map(([questionId, answer]) => ({
            questionId,
            answer,
            timeTakenMs: 1500,
            secondsLeft: null,
          })),
          now,
        }),
      ),
    handIn: (phoneKey, now) => assessments.handInAttempt({ ...who, phoneKey, secondsLeft: null, now }),
    saved: async () =>
      (
        await query(
          `SELECT a.answer_given::float AS given, a.is_correct AS right, a.time_taken_ms AS ms
             FROM answers a JOIN assessment_questions q ON q.id = a.assessment_question_id
            WHERE a.attempt_id = $1 ORDER BY q.position`,
          [attemptId],
        )
      ).rows,
  };
}

/** The same 3 sums as a Competition's Paper, in the 10 o'clock Slot. */
async function competition() {
  const competitionId = Number(
    await world.insert('competitions', {
      public_code: `ANS${Math.random()}`,
      name: 'State Open',
      exam_opens_at: at(0),
      exam_closes_at: at(60),
      time_limit_minutes: 30,
      seats: 10,
      question_count: QUESTIONS,
      status: 'exam_live',
    }),
  );
  const studentId = await world.student(academy);
  const registration = {
    competition_id: competitionId,
    student_id: studentId,
    academy_id: academy,
    level: 2,
    slot: 10,
    paid: true,
  };
  const registrationId = await world.insert('registrations', registration);
  for (let position = 1; position <= QUESTIONS; position += 1) {
    await world.insert('competition_papers', {
      competition_id: competitionId,
      registration_id: registrationId,
      level: 2,
      position,
      type: 'add_sub',
      numbers: '{77,11}',
      answer: RIGHT,
    });
  }
  const who = { competitionId, studentId };
  return {
    start: (phoneKey, now, takeOver = true) =>
      competitions.startAttempt({ ...who, body: { phoneKey, takeOver }, now }),
    save: (phoneKey, paperId, answerGiven, now) =>
      competitions.saveAnswer({ ...who, body: { phoneKey, paperId, answerGiven, timeTakenMs: 1500 }, now }),
    saveAll: (phoneKey, given, now) =>
      competitions.saveAnswers({
        ...who,
        body: {
          phoneKey,
          answers: given.map(([paperId, answerGiven]) => ({ paperId, answerGiven, timeTakenMs: 1500 })),
        },
        now,
      }),
    handIn: (phoneKey, now) => competitions.submitAttempt({ ...who, body: { phoneKey }, now }),
    saved: async () =>
      (
        await query(
          `SELECT a.answer_given::float AS given, a.is_correct AS right, a.time_taken_ms AS ms
             FROM competition_answers a JOIN competition_papers p ON p.id = a.competition_paper_id
            WHERE p.registration_id = $1 ORDER BY p.position`,
          [registrationId],
        )
      ).rows,
  };
}

for (const [kind, make] of Object.entries({ assessment, competition })) {
  test(`${kind}: the questions come in order, with no right answer`, { skip }, async () => {
    const sitting = await make();
    const { questions } = await sitting.start('A', at(0));
    assert.deepEqual(
      questions.map(({ id, ...q }) => [typeof id, q]),
      [1, 2, 3].map((position) => [
        'number',
        { position, type: 'add_sub', numbers: [77, 11], answerGiven: null, skipped: false },
      ]),
    );
  });

  test(`${kind}: only a Skip can change, a given answer stays, and the time adds up`, { skip }, async () => {
    const sitting = await make();
    const [q1, q2] = (await sitting.start('A', at(0))).questions.map((q) => q.id);
    await sitting.save('A', q1, null, at(1));
    await sitting.save('A', q1, null, at(1)); // skipped twice is fine
    assert.equal((await sitting.start('A', at(1))).questions[0].skipped, true);
    await sitting.save('A', q1, RIGHT, at(2));
    await sitting.save('A', q1, RIGHT, at(2)); // the phone sends it again
    assert.equal(await code(sitting.save('A', q1, 80, at(2))), 'ALREADY_ANSWERED');
    assert.equal(await code(sitting.save('A', q1, null, at(2))), 'ALREADY_ANSWERED');
    await sitting.save('A', q2, 80, at(3));
    assert.deepEqual(await sitting.saved(), [
      { given: RIGHT, right: true, ms: 3000 },
      { given: 80, right: false, ms: 1500 },
    ]);
  });

  test(`${kind}: the phone that opened it last holds it`, { skip }, async () => {
    const sitting = await make();
    const [q1] = (await sitting.start('A', at(0))).questions.map((q) => q.id);
    await sitting.start('B', at(1));
    assert.equal(await code(sitting.save('A', q1, RIGHT, at(1))), 'TEST_MOVED');
    assert.equal(await code(sitting.start('A', at(1), false)), 'TEST_MOVED');
    assert.equal(await code(sitting.handIn('A', at(1))), 'TEST_MOVED');
    assert.equal(await code(sitting.save('B', q1, RIGHT, at(1))), 'ok');
  });

  test(`${kind}: answers sent together follow the same rules, each on its own`, { skip }, async () => {
    const sitting = await make();
    const [q1, q2, q3] = (await sitting.start('A', at(0))).questions.map((q) => q.id);
    const list = [
      [q1, null],
      [q2, 80],
      [q1, RIGHT], // the Skip above, answered
      [q2, RIGHT], // refused: a given answer stays
      [999999999, RIGHT], // refused: not on this paper
      [q3, null],
    ];
    const codes = async (now) =>
      (await sitting.saveAll('A', list, now)).results.map((r) => (r.ok ? 'ok' : r.error.code));
    assert.deepEqual(await codes(at(1)), ['ok', 'ok', 'ok', 'ALREADY_ANSWERED', 'NOT_FOUND', 'ok']);
    const saved = [
      { given: RIGHT, right: true, ms: 3000 },
      { given: 80, right: false, ms: 1500 },
      { given: null, right: null, ms: 1500 },
    ];
    assert.deepEqual(await sitting.saved(), saved);

    // The reply got lost, so the phone sends the list again. The Skip of q1 is old news now.
    assert.equal((await codes(at(2)))[0], 'ALREADY_ANSWERED');
    assert.deepEqual(await sitting.saved(), saved);

    await sitting.saveAll('A', [[q3, RIGHT]], at(3)); // Skipped in an earlier request
    assert.deepEqual((await sitting.saved())[2], { given: RIGHT, right: true, ms: 3000 });

    await sitting.start('B', at(4));
    assert.equal(await code(sitting.saveAll('A', list, at(4))), 'TEST_MOVED');
  });

  test(`${kind}: a question from another paper is not found`, { skip }, async () => {
    const [mine, other] = [await make(), await make()];
    await mine.start('A', at(0));
    const [theirs] = (await other.start('A', at(0))).questions.map((q) => q.id);
    assert.equal(await code(mine.save('A', theirs, RIGHT, at(1))), 'NOT_FOUND');
  });
}

test('the same answers get the same marks, handed in by the student or by the clock', { skip }, async () => {
  const marks = async (finish) => {
    const sitting = await assessment();
    const [q1, q2] = (await sitting.start('A', at(0))).questions.map((q) => q.id);
    await sitting.save('A', q1, RIGHT, at(1));
    await sitting.save('A', q2, 80, at(2));
    await finish(sitting);
    const { rows } = await query(
      `SELECT status, score, accuracy_percent::float AS accuracy, time_taken_seconds AS seconds
         FROM attempts WHERE id = $1`,
      [sitting.attemptId],
    );
    return rows[0];
  };
  const same = { score: 1, accuracy: 33.33 };
  assert.deepEqual(await marks((s) => s.handIn('A', at(12))), {
    status: 'submitted',
    ...same,
    seconds: 720,
  });
  const byClock = { status: 'auto_submitted', ...same, seconds: 1800 };
  assert.deepEqual(await marks(() => assessments.autoSubmitExpired(at(30))), byClock);
  // The student's own hand-in, after the time ran out and before the clock got to it.
  assert.deepEqual(await marks((s) => s.handIn('A', at(31))), byClock);
});
