// AOS26: what the page says after something was done with a student. Pure, so
// it is tested without a browser; the dialogs are in useStudentActions.jsx
// (card 28).

/** @param {'saved' | 'deleted' | 'archive'} kind */
export function studentDone(kind, student) {
  if (kind === 'deleted') return `${student.name} deleted.`;
  if (kind === 'archive') {
    return student.status === 'archived'
      ? `${student.name} is now inactive.`
      : `${student.name} is active again.`;
  }
  return `${student.name} saved.`;
}
