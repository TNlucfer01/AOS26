// AOS26: registering students for a Competition, the same for the Owner and an
// Academy: the entries are saved, and at fee 0 their families are told at once.

import { competitionStore } from '../models/competition.model.js';

/**
 * @param {object} comp the competition row
 * @param {{ studentId: number, slot: number }[]} entries from registrationEntries()
 * @returns {Promise<object[]>} the new registrations
 */
export async function registerEntries(comp, entries) {
  const { created, tell } = await competitionStore.registerStudents(Number(comp.id), entries);
  await tell();
  return created;
}
