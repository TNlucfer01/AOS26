// AOS26: the counts in the Slot filter of a Competition's registrations stay
// true whichever Slot is picked (review of 31 Dec 2026, card 27). Skipped unless
// AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
before(async () => {
  if (!skip) world = await testWorld('SLOT');
});
after(() => world?.close());

test('picking one Slot does not empty the count of the others', { skip }, async () => {
  const ownerId = await world.owner();
  const owner = world.asOwner(ownerId);
  const compId = await world.competition(ownerId);
  const [anu, ravi, meena] = await world.students(await world.academy(), 3);
  const entered = await owner.post(`/competitions/${compId}/registrations`, {
    registrations: [
      { studentId: anu, slot: 10 },
      { studentId: ravi, slot: 11 },
      { studentId: meena, slot: 11 },
    ],
  });
  assert.equal(entered.status, 201, JSON.stringify(entered.body));

  const list = async (query) => (await owner.get(`/competitions/${compId}/registrations${query}`)).body;
  for (const query of ['', '?slot=10', '?slot=11']) {
    assert.deepEqual((await list(query)).slotCounts, { 10: 1, 11: 2 }, query);
  }
  assert.deepEqual(
    (await list('?slot=10')).registrations.map((r) => r.studentId),
    [anu],
  );
  // The other filters still narrow the counts.
  assert.deepEqual((await list('?paid=true')).slotCounts, { 10: 0, 11: 0 });
});
