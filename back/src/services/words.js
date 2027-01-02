// AOS26: the words for every code the API sends in a row (spec #55, ticket #59, D-74).
//
// The server sends the words with the code, and the website shows them as
// they are, so the same code always reads the same on every page. Colours and
// icons stay on the website; only the words live here.

/** What a message in the message log was. Reminders use the Settings page's words. */
export const TRIGGER_WORDS = {
  login_details: 'Login details',
  manual_whatsapp: 'Renewal reminder',
  owner_message: 'Message from you',
  usage_80: 'Usage at 80%',
  usage_100: 'Usage at 100%',
  days_7: 'Plan ends in 7 days',
  days_3: 'Plan ends in 3 days',
  days_1: 'Plan ends in 1 day',
  expired: 'Plan expired',
  competition_exam_details: 'Competition exam details', // registration and slot, in-app (#99)
  competition_results: 'Competition results', // they are out, in-app (student app #26)
  // Phone alerts to an academy (Academy app #184).
  competition_opened: 'Registration opened',
  competition_unpaid: 'Unpaid students',
  competition_results_academy: 'Results out',
  assessment_sent: 'Test sent',
  assessment_reminder: 'Test reminder',
  promotion: 'Level change', // #99: a promotion and its certificate, in-app
  owner_morning: 'What needs you today', // to the Owner (D-102)
  assessment_ended: 'Test ended', // to an academy's phones (D-108)
  answers_ready: 'Right answers ready', // to a family, once they may see them (D-108)
  announcement: 'Announcement', // #129: written by the academy, to all families or one level
};

/** Who an announcement went to when it went to every family (#129). */
export const ALL_FAMILIES_WORDS = 'All families';

/** When each automatic reminder goes (Settings page). */
export const REMINDER_WHEN = {
  usage_80: 'Students or credits reach 80% of the limit',
  usage_100: 'Students or credits reach the limit',
  days_7: '7 days before the end date',
  days_3: '3 days before the end date',
  days_1: '1 day before the end date',
  expired: 'On the day the plan ends',
  owner_morning: 'Every morning from 7, when something needs you',
};

/** How a message went (Messages sent, app #98). */
export const CHANNEL_WORDS = {
  email: 'Email',
  whatsapp: 'WhatsApp',
  in_app: 'Student app',
  phone_alert: 'Phone alert',
};

/** Has the family opened an in-app message in the Student app? (#98, #86 sets it) */
export const SEEN_WORDS = {
  seen: 'Seen',
  not_seen: 'Not seen',
};

/** A student's status. */
export const STUDENT_STATUS_WORDS = {
  waiting_approval: 'Waiting approval',
  active: 'Active',
  archived: 'Inactive', // AD-21: can't log in, holds no place in the limit
};

/** An assessment's status (Academy app, #7 onward). "sent" is running until it closes. */
export const ASSESSMENT_STATUS_WORDS = {
  draft: 'Draft',
  sent: 'Running',
  closed: 'Ended',
};

/** Why a student sent an assessment has no marks for it (the Owner's results page). */
export const NOT_TAKEN_WORDS = {
  started: 'Taking it now',
  not_started: 'Not started',
  missed: 'Missed',
};

/** The Academy app's Assessments chips, in their order (#125, app #137). */
export const ASSESSMENT_CHIP_WORDS = {
  sent: 'Running',
  draft: 'Drafts',
  closed: 'Ended',
};

/** A question's type, as Attempt review totals it (app #82, AD-22). */
export const QUESTION_TYPE_WORDS = {
  add_sub: 'Add / subtract',
  multiply: 'Multiply',
  divide: 'Divide',
};

/** A competition's status (the badge on the list and detail pages). */
export const COMPETITION_STATUS_WORDS = {
  draft: 'Draft',
  registration_open: 'Registration',
  exam_live: 'Exam live',
  marked: 'Marked',
  results_released: 'Results out',
};

const PURPOSE_WORDS = {
  new: 'New',
  renew: 'Renew',
  upgrade: 'Change package',
  downgrade: 'Change package',
  addon: 'Add-on',
  competition_fee: 'Competition fee',
};

/** What a payment was for: "Renew · Standard", "Add-on · +500 credits", ... as on the Figma tables. */
export function paymentWords(row) {
  const what = row.addon_name ?? row.competition_name ?? row.package_name;
  return what ? `${PURPOSE_WORDS[row.purpose]} · ${what}` : PURPOSE_WORDS[row.purpose];
}

/** How a payment made by hand came in; the same words as front/src/lib/paid.js. */
export const PAID_BY_WORDS = {
  upi: 'UPI',
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  other: 'Other',
};

/** How a paid payment was paid: "Razorpay", "By hand · UPI". */
export function paidWithWords(row) {
  if (row.method === 'razorpay') return 'Razorpay';
  return row.paid_by ? `By hand · ${PAID_BY_WORDS[row.paid_by]}` : 'By hand';
}

const CREDIT_REASON_WORDS = {
  plan_grant: 'Plan started',
  plan_ended: 'Plan ended',
  top_up: 'Extra credits bought',
  owner_change: 'Changed by Markitech',
  assessment: 'Test',
};

/**
 * Why the credits changed. An assessment row names its assessment (#140). A
 * package change is saved as plan_grant too, so its payment tells them apart.
 */
export function creditReasonWords(row) {
  if (row.reason === 'assessment' && row.assessment_name) return `Test: ${row.assessment_name}`;
  if (row.reason === 'plan_grant' && ['upgrade', 'downgrade'].includes(row.payment_purpose)) {
    return 'Package changed';
  }
  return CREDIT_REASON_WORDS[row.reason];
}

/** The words for a code, or the code itself if it has none yet. */
export function wordsFor(map, code) {
  return map[code] ?? code;
}
