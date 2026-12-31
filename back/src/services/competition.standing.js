// AOS26: what may be done with a Competition now, and why not: the same idea
// as services/academy.standing.js (D-70), for Competitions (architecture
// review 24 Dec 2026, card 26).
//
// The stores ask assertCompetitionCan() with the competition row locked, so
// the clock can't close registration half way. The website gets every answer
// from competitionActions() and only shows it, so it never offers something
// that would be refused.
//
// Everything here is pure: no HTTP, no SQL, and the time is passed in.

import { AppError } from '../utils/httpError.js';
import { dateToIstDayHour, dayTimeWords } from '../utils/indiaTime.js';
import { COMPETITION_STATUS_WORDS, wordsFor } from './words.js';

const no = (code, reason, field = null) => ({ ok: false, code, reason, field });
const YES = { ok: true };

const isDraft = (c) => c.status === 'draft';
const isOpen = (c) => c.status === 'registration_open';

/**
 * Seats nobody has taken, for every page and for registering itself. Null when
 * the row came without seats_used, so it isn't known.
 */
export function seatsLeft(c) {
  if (c.seats_used === undefined || c.seats_used === null) return null;
  return Math.max(0, Number(c.seats) - Number(c.seats_used));
}

/** After the exam: the page shows results instead of registrations. */
export const isAfterExam = (c) => ['marked', 'results_released'].includes(c.status);

/** A step on a registration, for the Owner and the Academy alike (D-62, D-66). */
const whileOpen = (reason) => (c) => (isOpen(c) ? YES : no('CLOSED', reason));

const edit = (c) =>
  isDraft(c) || isOpen(c) ? YES : no('LOCKED', 'This competition can no longer be edited.');

const RULES = {
  edit,
  changeFee: (c) => {
    if (!edit(c).ok) return edit(c);
    if (Number(c.paid_count ?? 0) > 0) {
      return no('FEE_LOCKED', "Fee can't change after payments.", 'feePerStudentPaise');
    }
    // A link already sent still takes the old fee.
    return Number(c.waiting_count ?? 0) === 0
      ? YES
      : no('FEE_LOCKED', "Fee can't change while a payment is waiting.", 'feePerStudentPaise');
  },
  deleteDraft: (c) => (isDraft(c) ? YES : no('NOT_DRAFT', 'Only draft competitions can be deleted.')),
  openRegistration: (c, now) => {
    if (!isDraft(c)) return no('NOT_DRAFT', 'Registration is already open or finished.');
    return new Date(c.exam_opens_at) > now
      ? YES
      : no('IN_PAST', 'Exam must open in the future before opening registration.');
  },
  register: (c) => {
    if (!isOpen(c)) return no('NOT_OPEN', 'Registration is not open for this competition.');
    return seatsLeft(c) === 0 ? no('SEATS_FULL', 'No seats are left in this competition.') : YES;
  },
  move: whileOpen("Registration has closed, so the exam time can't be changed now."),
  withdraw: whileOpen("Registration has closed, so students can't be removed now."),
  pay: whileOpen('Registration has closed, so you can no longer pay for students.'),
  viewPapers: (c) =>
    isDraft(c) || isOpen(c) ? no('NOT_DRAWN', 'The papers are drawn when registration closes.') : YES,
  // They say the rank, so not before families may know it.
  certificates: (c) =>
    c.status === 'results_released'
      ? YES
      : no('NOT_RELEASED', 'Certificates can be printed after the results are released.'),
  releaseResults: (c) => {
    if (!isAfterExam(c)) {
      return no('NOT_MARKED', 'Results can only be released after the exam is marked.');
    }
    return c.results_released_at ? no('ALREADY_RELEASED', 'Results are already released.') : YES;
  },
};

/**
 * May this be done with this competition now? `competition` is its row; the
 * fee rule also needs paid_count and waiting_count (entries on a waiting payment).
 * @returns {{ ok: true } | { ok: false, code: string, reason: string, field: string | null }}
 */
export function competitionCan(competition, action, now = new Date()) {
  const rule = RULES[action];
  if (!rule) throw new Error(`Unknown competition action: ${action}`);
  return rule(competition, now);
}

/** Like competitionCan(), but throws the API's 409 when the answer is no. */
export function assertCompetitionCan(competition, action, now = new Date()) {
  const answer = competitionCan(competition, action, now);
  if (!answer.ok) throw new AppError(409, answer.code, answer.reason, answer.field);
}

/** Every action's answer, as the website gets it. */
export function competitionActions(competition, now = new Date()) {
  return Object.fromEntries(
    Object.keys(RULES).map((action) => {
      const answer = competitionCan(competition, action, now);
      return [action, answer.ok ? { ok: true } : { ok: false, reason: answer.reason }];
    }),
  );
}

/**
 * The status in one line for the competition's own page: the usual word
 * (D-74), with the running Slot, who is still inside, or when results come.
 */
export function competitionStatusLine(competition, now = new Date()) {
  const words = wordsFor(COMPETITION_STATUS_WORDS, competition.status);
  if (competition.status === 'exam_live') {
    const [exam, today] = [dateToIstDayHour(competition.exam_opens_at), dateToIstDayHour(now)];
    const last = dateToIstDayHour(competition.exam_closes_at).hour;
    if (exam.day !== today.day || today.hour < exam.hour || today.hour >= last) return words;
    const slot = `${String(today.hour).padStart(2, '0')}:00`;
    return `${words} · slot ${slot} · ${Number(competition.inside_count ?? 0)} still inside`;
  }
  if (competition.status === 'marked') {
    return competition.results_release_at
      ? `Results out on ${dayTimeWords(competition.results_release_at)}`
      : `${words} · results not released`;
  }
  return words;
}
