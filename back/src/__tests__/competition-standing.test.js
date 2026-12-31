// AOS26: what may be done with a Competition in each status, and why not
// (services/competition.standing.js). The stores and the website both use it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertCompetitionCan,
  competitionActions,
  competitionCan,
  competitionStatusLine,
  seatsLeft,
} from '../services/competition.standing.js';

const NOW = new Date('2027-03-10T10:30:00+05:30');
const comp = (status, more = {}) => ({
  status,
  exam_opens_at: '2027-03-12T09:00:00+05:30',
  exam_closes_at: '2027-03-12T12:00:00+05:30',
  paid_count: 0,
  ...more,
});

const ALLOWED = {
  draft: ['edit', 'changeFee', 'deleteDraft', 'openRegistration'],
  registration_open: ['edit', 'changeFee', 'register', 'move', 'withdraw', 'pay'],
  exam_live: ['viewPapers'],
  marked: ['viewPapers', 'releaseResults'],
  results_released: ['viewPapers', 'certificates'],
};

for (const [status, allowed] of Object.entries(ALLOWED)) {
  test(`${status}: only its own steps, and a reason for every other one`, () => {
    const released = status === 'results_released' ? { results_released_at: NOW } : {};
    const actions = competitionActions(comp(status, released), NOW);
    assert.deepEqual(
      Object.keys(actions).filter((a) => actions[a].ok),
      allowed,
    );
    for (const answer of Object.values(actions)) assert.ok(answer.ok || answer.reason.endsWith('.'));
  });
}

test('a full competition takes no more students, and everything else stays allowed', () => {
  const seats = (used) => comp('registration_open', { seats: 1, seats_used: used });
  assert.equal(competitionCan(seats(0), 'register').ok, true);
  assert.equal(competitionCan(seats(1), 'register').code, 'SEATS_FULL');
  assert.equal(seatsLeft(seats(1)), 0);
  assert.equal(seatsLeft(comp('registration_open')), null);
  for (const action of ['pay', 'move', 'withdraw']) assert.equal(competitionCan(seats(1), action).ok, true);
});

test('the fee is fixed after the first payment, other details are not', () => {
  const paid = comp('registration_open', { paid_count: 1 });
  assert.equal(competitionCan(paid, 'edit').ok, true);
  assert.deepEqual(competitionCan(paid, 'changeFee'), {
    ok: false,
    code: 'FEE_LOCKED',
    reason: "Fee can't change after payments.",
    field: 'feePerStudentPaise',
  });
});

test('the fee is fixed while a payment is waiting', () => {
  const waiting = comp('registration_open', { waiting_count: 1 });
  assert.equal(competitionCan(waiting, 'changeFee').reason, "Fee can't change while a payment is waiting.");
  assert.equal(competitionCan(waiting, 'edit').ok, true);
});

test('a draft whose exam time has passed cannot open', () => {
  const late = comp('draft', { exam_opens_at: '2027-03-10T10:00:00+05:30' });
  assert.equal(competitionCan(late, 'openRegistration', NOW).code, 'IN_PAST');
  assert.throws(() => assertCompetitionCan(late, 'openRegistration', NOW), {
    status: 409,
    code: 'IN_PAST',
  });
  assert.throws(() => competitionCan(late, 'fly'), /Unknown competition action/);
});

test('the status line: the running Slot, who is inside, and when results come', () => {
  const live = comp('exam_live', { inside_count: 3 });
  assert.equal(
    competitionStatusLine(live, new Date('2027-03-12T10:20:00+05:30')),
    'Exam live · slot 10:00 · 3 still inside',
  );
  assert.equal(competitionStatusLine(live, new Date('2027-03-12T12:01:00+05:30')), 'Exam live');
  assert.equal(competitionStatusLine(comp('marked')), 'Marked · results not released');
  assert.equal(
    competitionStatusLine(comp('marked', { results_release_at: '2027-03-15T18:00:00+05:30' })),
    'Results out on 15 Mar, 6:00 pm',
  );
  assert.equal(competitionStatusLine(comp('results_released')), 'Results out');
});
