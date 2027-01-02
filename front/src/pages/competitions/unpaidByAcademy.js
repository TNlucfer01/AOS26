// AOS26: the unpaid registrations of a competition, academy by academy, so one tick
// takes a whole academy's (D-103): an academy pays for all its students at once.

/**
 * @param {{ id: number, academyId: number, academyName: string, paid: boolean }[]} registrations
 * @returns {{ academyId: number, academyName: string, ids: number[] }[]} by name
 */
export function unpaidByAcademy(registrations) {
  const groups = new Map();
  for (const { id, academyId, academyName, paid } of registrations) {
    if (paid) continue;
    if (!groups.has(academyId)) groups.set(academyId, { academyId, academyName, ids: [] });
    groups.get(academyId).ids.push(id);
  }
  return [...groups.values()].sort((a, b) => a.academyName.localeCompare(b.academyName));
}

/** The selected ids after an academy's box is ticked: all of its, or none when all were. */
export function tickAcademy(selected, ids) {
  const others = selected.filter((id) => !ids.includes(id));
  return ids.every((id) => selected.includes(id)) ? others : [...others, ...ids];
}
