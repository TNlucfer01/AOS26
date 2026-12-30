// AOS26: Archive and Unarchive on the website's student page (Academy app
// #95, AD-21). The server decides (the student lifecycle, D-72, the same rules
// the Academy app uses) and words every refusal; this file only picks which
// button shows and the words around it, so the page and its test agree.

/** What archiving does, said in the confirm dialog (the app's A-07 words). */
export const ARCHIVE_EXPLAIN =
  "They can't log in, and one student place is freed. They leave tests they " +
  "haven't started (the credits come back) and competitions that aren't paid for. " +
  'Their results and certificates are kept.';

/**
 * The archive button for a student page: { action, label, blockedReason } or
 * null when there is none (a student waiting for approval is approved or
 * deleted, not archived). blockedReason is the server's reason when the
 * action is refused; the dialog shows it instead of the confirm.
 */
export function archiveButton(student, canArchive, canUnarchive) {
  if (student.status === 'archived') {
    return {
      action: 'unarchive',
      label: 'Make active again',
      blockedReason: canUnarchive?.ok === false ? canUnarchive.reason : null,
    };
  }
  if (student.status === 'active') {
    return {
      action: 'archive',
      label: 'Make inactive',
      blockedReason: canArchive?.ok === false ? canArchive.reason : null,
    };
  }
  return null;
}

/** "Archived on 20 Dec 2026", for the banner on an Archived student's page. */
export function archivedOnWords(archivedAt, formatDate) {
  return archivedAt ? `Inactive since ${formatDate(archivedAt)}` : 'Inactive';
}
