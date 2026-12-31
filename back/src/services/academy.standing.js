// AOS26: Academy standing (spec #44).
//
// One place answers "what state is this Academy in, and what may it do?".
// Every controller, model and (through the API) website page asks here,
// so D-26 ("no grace period": read-only the moment the plan ends) holds everywhere.
//
// Why "work it out each time": no code writes status = 'expired' into the
// academies row, so the row still says 'active' after the plan ends. The plan
// end date is the truth. Nothing is stored and no daily job is needed.
//
// The core is pure (no database). `now` is passed in, so tests can use a fake
// clock (an idea taken from the old, unused billing.js). lockAcademyFor is the
// one step that touches a row: it takes the caller's transaction client, so
// this file still opens no connection of its own.

import { AppError } from '../utils/httpError.js';
import { dayWords } from '../utils/indiaTime.js';

/** The standings the website shows, in the words the badge uses. */
export const STANDING_WORDS = {
  pending_payment: 'Not paid yet',
  active: 'Active',
  expired: 'Expired',
  paused: 'Login paused',
};

/**
 * Where the plan stands, ignoring a paused login.
 * @param {{ status: string, plan_ends_at?: Date|string|null }} academy  an academies row
 * @returns {'pending_payment'|'active'|'expired'}
 */
export function planState(academy, now = new Date()) {
  if (academy.status === 'pending_payment') return 'pending_payment';
  const ends = academy.plan_ends_at ? new Date(academy.plan_ends_at) : null;
  if (academy.status === 'active' && ends && ends > now) return 'active';
  return 'expired';
}

/**
 * The one word the badge shows. A paused login shows first,
 * but the plan rules (below) still apply underneath.
 * @returns {'pending_payment'|'active'|'expired'|'paused'}
 */
export function standingOf(academy, now = new Date()) {
  if (academy.login_paused_at) return 'paused';
  return planState(academy, now);
}

function endedOn(academy) {
  if (!academy.plan_ends_at) return 'its plan has ended';
  return `its plan ended on ${dayWords(academy.plan_ends_at)}`;
}

// What each action needs. "running" = the plan must be active (D-26).
// "started" = anything but Not paid yet. "notStarted" = only Not paid yet.
// "always" = allowed whatever the plan (edit, delete, view).
// takesPlace = also needs a free student place, when the row says how many are
// used (students_used, counted with holdsSeatSql).
const ACTIONS = {
  addStudent: { needs: 'running', words: 'add students', takesPlace: true },
  approveStudent: { needs: 'running', words: 'approve students' },
  buyAddon: { needs: 'running', words: 'buy extras' },
  changePackageNow: { needs: 'running', words: 'change package now' },
  sendAssessment: { needs: 'running', words: 'send tests' },
  makeAssessment: { needs: 'running', words: 'make tests' }, // Academy app #16
  changeLevel: { needs: 'running', words: 'change levels' }, // Academy app #12
  sendAnnouncement: { needs: 'running', words: 'send announcements' }, // #129
  renew: { needs: 'started', words: 'renew' },
  changeLimits: { needs: 'started', words: 'change its limits' },
  pauseLogin: { needs: 'started', words: 'pause its login' },
  newLogin: { needs: 'started', words: 'get a new login' },
  recordFirstPayment: { needs: 'notStarted', words: 'record a first payment' },
  editStudent: { needs: 'always', words: 'edit students' },
  deleteStudent: { needs: 'always', words: 'delete students' },
};
export const ACTION_NAMES = Object.keys(ACTIONS);

/**
 * May this academy do `action` now?
 * @returns {{ ok: true } | { ok: false, code: string, reason: string }}
 */
export function can(academy, action, now = new Date()) {
  const rule = ACTIONS[action];
  if (!rule) throw new Error(`Unknown academy action: ${action}`);
  const plan = planState(academy, now);
  const name = academy.name ?? 'This academy';

  if (rule.needs === 'always') return { ok: true };
  if (rule.needs === 'notStarted') {
    return plan === 'pending_payment'
      ? { ok: true }
      : { ok: false, code: 'ALREADY_PAID', reason: `${name} has already paid for its first plan.` };
  }
  if (plan === 'pending_payment') {
    return {
      ok: false,
      code: 'NOT_STARTED',
      reason: `${name} hasn't paid for its first plan yet, so it can't ${rule.words}. Mark its first payment as paid.`,
    };
  }
  if (rule.needs === 'running' && plan === 'expired') {
    return {
      ok: false,
      code: 'NOT_ACTIVE',
      reason: `${name} can't ${rule.words}: ${endedOn(academy)}. Renew the plan first.`,
    };
  }
  if (rule.takesPlace && Number(academy.students_used ?? -1) >= academy.student_limit) {
    return {
      ok: false,
      code: 'STUDENT_LIMIT',
      reason: `${name} has used all ${academy.student_limit} student places. Raise the limit or change package first.`,
    };
  }
  return { ok: true };
}

/**
 * Like can(), but throws the API's 409 error when the answer is no. The
 * owner website gets the reason as can() words it ("Renew the plan first");
 * audience 'academy' gets the Academy app's words (inAppWords).
 */
export function assertCan(academy, action, { now = new Date(), field = null, audience = 'owner' } = {}) {
  const answer = can(academy, action, now);
  if (answer.ok) return;
  const err = new AppError(409, answer.code, answer.reason, field);
  err.action = action;
  throw audience === 'academy' ? inAppWords(err) : err;
}

const STANDING_COLUMNS = ['a.name', 'a.status', 'a.plan_ends_at', 'a.login_paused_at'];

/**
 * The one way a change loads and locks an academy row: inside the caller's
 * transaction, lock the row (FOR UPDATE when the change counts credits or
 * seats, so two changes go one after the other; FOR SHARE when it only needs
 * the plan to stay as it is), then refuse unless it may do `action` now.
 * Returns the row: the standing columns plus `columns` (SQL on alias `a`,
 * e.g. 'a.credits_total', or 'a.*' for the whole row).
 * @param {{ query: Function }} client a client inside the caller's transaction
 */
export async function lockAcademyFor(
  client,
  academyId,
  {
    action = null,
    lock = 'update',
    columns = [],
    field = null,
    audience = 'owner',
    missing = () => new AppError(404, 'NOT_FOUND', 'No such academy.'),
    now = new Date(),
  } = {},
) {
  const select = columns.includes('a.*') ? columns : [...STANDING_COLUMNS, ...columns];
  const { rows } = await client.query(
    `SELECT ${select.join(', ')} FROM academies a WHERE a.id = $1 FOR ${lock === 'share' ? 'SHARE' : 'UPDATE'}`,
    [academyId],
  );
  if (!rows[0]) throw missing();
  if (action) assertCan(rows[0], action, { now, field, audience });
  return rows[0];
}

// ---- The Academy app's words ------------------------------------------------
// The website's refusals speak to Markitech ("Raise the limit", "Renew the
// plan first"); the app's speak to the academy, and say which way out to offer.

/**
 * The same refusal in the Academy app's words, or `err` unchanged when it
 * has none. `words` names what was refused ("promote students"); it defaults
 * to the action's own words.
 */
export function inAppWords(err, words) {
  if (!(err instanceof AppError)) return err;
  if (err.code === 'STUDENT_LIMIT') {
    return new AppError(
      409,
      'STUDENT_LIMIT',
      'You have used all your student places. Buy extras or change your package to add more.',
      null,
      { offers: ['buy_addon', 'change_package'] },
    );
  }
  if (err.code === 'NOT_ACTIVE') {
    const what = words ?? ACTIONS[err.action]?.words ?? 'do that';
    return new AppError(
      409,
      'NOT_ACTIVE',
      `Your plan has ended, so you can't ${what}. Renew your plan to keep going.`,
      null,
      { offers: ['renew'] },
    );
  }
  return err;
}

/** Runs `action` and rewrites its refusal in the Academy app's words. */
export async function asAcademy(action, words) {
  try {
    return await action();
  } catch (err) {
    throw inAppWords(err, words);
  }
}

/**
 * What the API sends to the website: the standing, whether the plan has ended
 * (read-only, D-26) and every action's answer,
 * so pages only show it and never work it out again.
 */
export function standingOut(academy, now = new Date()) {
  const actions = {};
  for (const action of ACTION_NAMES) {
    const a = can(academy, action, now);
    actions[action] = a.ok ? { ok: true } : { ok: false, reason: a.reason };
  }
  const standing = standingOf(academy, now);
  // A paused login hides "Expired" in the standing, so the plan's end is said apart.
  const planEnded = planState(academy, now) === 'expired';
  return { standing, standingWords: STANDING_WORDS[standing], planEnded, actions };
}

// ---- SQL fragments (the same rule, for lists and counts) ----------------------
// `a` is the academies table alias. These use the database clock (now()).

/** True while the plan is running (D-26). */
export const planActiveSql = (a = 'a') => `(${a}.status = 'active' AND ${a}.plan_ends_at > now())`;

/** True once a started plan has ended (or the row was ever marked expired). */
export const planExpiredSql = (a = 'a') =>
  `(${a}.status = 'expired' OR (${a}.status = 'active' AND (${a}.plan_ends_at IS NULL OR ${a}.plan_ends_at <= now())))`;

/** The plan state as a column: pending_payment | active | expired. */
export const planStateSql = (a = 'a') =>
  `(CASE WHEN ${a}.status = 'pending_payment' THEN 'pending_payment' WHEN ${planActiveSql(a)} THEN 'active' ELSE 'expired' END)`;
