// AOS26: registering students for a Competition, the same for the Owner and an
// Academy: the entries are saved, and at fee 0 their families are told at once.

import { competitionStore } from '../models/competition.model.js';
import { sendCompetitionExamDetails } from './competition.messages.js';

/**
 * @param {object} comp the competition row
 * @param {{ studentId: number, slot: number }[]} entries from registrationEntries()
 * @returns {Promise<object[]>} the new registrations
 */
export async function registerEntries(comp, entries) {
  const id = Number(comp.id);
  const created = await competitionStore.registerStudents(id, entries);
  // At fee 0 a registration is paid at once, so its family gets the exam details now.
  if (Number(comp.fee_per_student_paise) === 0) {
    const isNew = new Set(created.map((c) => Number(c.id)));
    for (const r of await competitionStore.listRegistrations(id)) {
      if (isNew.has(Number(r.id))) await sendCompetitionExamDetails(comp, r).catch(() => {});
    }
  }
  return created;
}
