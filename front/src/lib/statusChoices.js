// AOS26: the Status filter choices on the Students, Assessments and Competitions
// pages (D-80). The words are the same ones the server sends on each row
// (back/src/services/words.js, D-74), so a filter reads the same as the badge
// it picks. statusChoices.test.js checks them word for word; change both
// files together.
//
// Later: the Academies and Payments filters still keep their own words on their
// pages.

const ALL = { value: '', label: 'All statuses' };

/** Students page: Active first, because that is what the owner looks for. */
export const STUDENT_STATUS_CHOICES = [
  ALL,
  { value: 'active', label: 'Active' },
  { value: 'waiting_approval', label: 'Waiting approval' },
  { value: 'archived', label: 'Inactive' },
];

/** Assessments page. A draft is the academy's own until it is sent, so there is no choice for it. */
export const ASSESSMENT_STATUS_CHOICES = [
  ALL,
  { value: 'sent', label: 'Running' },
  { value: 'closed', label: 'Ended' },
];

/** Competitions page, in the order a competition moves through. */
export const COMPETITION_STATUS_CHOICES = [
  ALL,
  { value: 'draft', label: 'Draft' },
  { value: 'registration_open', label: 'Registration' },
  { value: 'exam_live', label: 'Exam live' },
  { value: 'marked', label: 'Marked' },
  { value: 'results_released', label: 'Results out' },
];
