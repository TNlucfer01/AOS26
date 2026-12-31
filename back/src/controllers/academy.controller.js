// AOS26: M04 Academies (owner only; mounted on the owner group).
//
//   GET  /api/owner/academies?search=&status=   the Academies table
//   GET  /api/owner/academies/:id               one academy (for Edit)
//   POST /api/owner/academies                   "Add academy"
//   PUT  /api/owner/academies/:id               "Edit academy" (contact details)
//   POST /api/owner/academies/:id/first-payment mark the first payment as paid
//   POST /api/owner/academies/:id/first-payment-link
//                                               first payment by payment link, emailed
//   GET  /api/owner/academies/:id/assessments   Assessments tab: all it has run
//   GET  /api/owner/academies/:id/assessments/:assessmentId
//                                               one assessment's results: summary, levels,
//                                               students (rank, marks, accuracy, time), notTaken
//   GET  /api/owner/academies/:id/assessments/:assessmentId/attempts/:attemptId
//                                               one student's answers, question by question
//   GET  /api/owner/academies/export.csv        the Academies table as CSV
//   GET  /api/owner/academies/names             id + name for pick lists
//   POST /api/owner/academies/:id/new-login     Reset password / Send login
//   POST /api/owner/academies/:id/pause         Pause login (with a reason)
//   POST /api/owner/academies/:id/unpause       Let the academy log in again
//   GET  /api/owner/academies/:id/students      Students tab
//   GET  /api/owner/academies/:id/messages      Emails and history tab
//
// There is no public sign-up (11 Dec call): the owner adds every academy.
// The owner takes the first payment outside the system (cash, UPI, bank)
// and marks it as paid here. That starts the plan: limits, credit pool and
// the academy's login, which is shown once to the owner and sent.
//
// Later payments (renew, change package, add-ons) are in plan.controller.js:
// marked paid by hand OR paid online through Razorpay (12 Dec: both).
// The academy's username is its email for now; phone vs email is still to
// be discussed (12 Dec).

import { AppError } from '../utils/httpError.js';
import { quoteFirstPlan } from '../services/plan.quote.js';
import { email, idParam, mobileNumber, optionalText, requiredText, wholeNumber } from '../utils/validate.js';
import { choiceParam, searchParam } from '../utils/listParams.js';
import { academyStore, STATUS_FILTER_NAMES } from '../models/academy.model.js';
import { packageStore } from '../models/package.model.js';
import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { assessmentStore } from '../models/assessment.model.js';
import { notificationStore, messageOut } from '../models/notification.model.js';
import { studentStore } from '../models/student.model.js';
import {
  channelsInput,
  makeLogin,
  studentLoginChannels,
  sendLogin as sendLoginOn,
} from '../services/login.service.js';
import { sendCsv } from '../utils/csv.js';
import { indiaDay } from '../utils/indiaTime.js';
import { creditsLeftOf } from '../services/credits.js';
import { PLAN_MONTHS, paidInput } from '../utils/paymentInput.js';
import { paymentStore } from '../models/payment.model.js';
import { planStore } from '../models/plan.model.js';
import { paymentOut } from '../services/payment.view.js';
import { academyOr404 } from './academyOr404.js';
import { messageResultOut } from '../services/messageResult.js';
import { ASSESSMENT_STATUS_WORDS, paymentWords, wordsFor } from '../services/words.js';
import { assertRazorpayReady } from '../services/razorpay.service.js';
import {
  cancelLinkOrRefuse,
  emailPaymentLink,
  openWithPaymentLink,
} from '../services/paymentLink.service.js';
import { studentOut } from './student.controller.js';
import { assertCan, standingOut } from '../services/academy.standing.js';
import { attemptReview } from '../services/academy.assessment.js';
import { ownerResults } from '../services/assessment.results.js';

export { PLAN_MONTHS };

// ---- input checks --------------------------------------------------------

// A logo is sent as a small picture in a data URL ("data:image/png;base64,...")
// and kept in academies.logo_url. 200 KB is plenty for a logo and keeps
// the database small. A real file store can replace this later.
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const LOGO_MAX_BYTES = 200 * 1024;

function logoInput(value) {
  if (value === undefined) return undefined; // keep the logo as it is
  if (value === null || value === '') return null; // remove it
  const match = typeof value === 'string' && /^data:([a-z/]+);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match || !LOGO_TYPES.includes(match[1])) {
    throw new AppError(400, 'INVALID', 'The logo must be a PNG, JPG or WebP picture.', 'logo');
  }
  if (Buffer.byteLength(match[2], 'base64') > LOGO_MAX_BYTES) {
    throw new AppError(400, 'TOO_BIG', 'The logo must be 200 KB or smaller.', 'logo');
  }
  return value;
}

function profileInput(b = {}) {
  return {
    logoUrl: logoInput(b.logo),
    name: requiredText(b.name, 'name', { label: 'Academy name', max: 80 }),
    ownerName: requiredText(b.ownerName, 'ownerName', { label: "Owner's name", max: 80 }),
    phone: mobileNumber(b.phone, 'phone'),
    whatsapp: mobileNumber(b.whatsapp, 'whatsapp', { required: false }),
    email: email(b.email, 'email'),
    address: optionalText(b.address, 'address', { max: 300 }),
    description: optionalText(b.description, 'description', { max: 300 }),
  };
}

/** Checks the first payment and fills in the package's price and limits (the Quote). */
/**
 * The package, months and total the owner picked for a first plan, priced
 * by the server (D-76). The total is the amount to be received (includes
 * 18% GST): the website fills in the Quote's total, and the owner can
 * change it, e.g. for a discount.
 */
async function planChoice(b) {
  if (!b || typeof b !== 'object') throw new AppError(400, 'REQUIRED', 'Choose a package.', 'packageId');
  const packageId = Number(b.packageId);
  const pkg = Number.isInteger(packageId) ? await packageStore.findPackage(packageId) : undefined;
  quoteFirstPlan({ pkg, months: b.months }); // the package and months are checked first
  return { pkg, packageId, b };
}

function pricedPlan({ pkg, packageId, b }) {
  const typedTotalPaise = wholeNumber(b.amountPaise, 'amountPaise', { label: 'Amount' });
  const quote = quoteFirstPlan({ pkg, months: b.months, typedTotalPaise });
  return {
    packageId,
    months: quote.months,
    amountPaise: quote.amountPaise,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
  };
}

/** A first plan marked paid by hand: the plan and how it was paid. */
async function planInput(b, ownerId) {
  const choice = await planChoice(b);
  const paid = paidInput(b);
  return {
    ...pricedPlan(choice),
    ...paid,
    note: paid.note ?? optionalText(b.note, 'note', { max: 300 }),
    ownerId,
  };
}

/** Stops a duplicate before it reaches the database, with a clear message (D-33). */
async function assertNotTaken(profile, exceptId = null) {
  const taken = await academyStore.findTaken({ phone: profile.phone, email: profile.email, exceptId });
  if (taken.phone)
    throw new AppError(409, 'DUPLICATE', 'Another academy already uses this phone number.', 'phone');
  if (taken.email) throw new AppError(409, 'DUPLICATE', 'Another academy already uses this email.', 'email');
}

// ---- the academy's login -------------------------------------------------

/** The login is the academy's email and a new random password. */
function newLogin(profile) {
  return makeLogin(profile.email);
}

/**
 * Sends the login on the chosen channels. A failed message doesn't undo
 * anything: the owner sees the login on screen and can pass it on.
 */
async function sendLogin(academy, login, channels) {
  return sendLoginOn(
    {
      greeting: academy.owner_name,
      label: academy.name,
      email: academy.email,
      whatsapp: academy.whatsapp ?? academy.phone,
      academyId: Number(academy.id),
    },
    login,
    channels,
  );
}

/** What the website shows after a login is made: the password, once. */
function loginOut(login, results) {
  return {
    username: login.username,
    password: login.password,
    emailed: results.some((r) => r.channel === 'email' && r.status === 'sent'),
    sent: results.map(messageResultOut),
  };
}

// ---- database row -> what the website gets -------------------------------

export function academyOut(row) {
  return {
    id: Number(row.id),
    name: row.name,
    ownerName: row.owner_name,
    phone: row.phone,
    whatsapp: row.whatsapp,
    email: row.email,
    address: row.address,
    description: row.description,
    loginUsername: row.login_username,
    status: row.status, // pending_payment | active | expired
    packageId: row.package_id === null || row.package_id === undefined ? null : Number(row.package_id),
    packageName: row.package_name ?? null,
    months: row.months ?? null,
    studentsUsed: Number(row.students_used ?? 0),
    assessmentsRun: Number(row.assessments_run ?? 0),
    studentLimit: row.student_limit,
    creditsUsed: row.credits_used,
    creditsTotal: row.credits_total,
    // Held by running assessments; credits left is what the Academy app shows (one rule, services/credits.js).
    creditsHeld: Number(row.credits_held ?? 0),
    creditsLeft: creditsLeftOf(row),
    planEndsAt: row.plan_ends_at,
    planStartedAt: row.plan_started_at ?? null,
    hasLogo: Boolean(row.has_logo),
    // Only the one-academy read (findById) carries the picture itself.
    logo: row.logo_url ?? null,
    loginPausedAt: row.login_paused_at ?? null,
    loginPausedReason: row.login_paused_reason ?? null,
    archivedAt: row.archived_at ?? null, // D-77: only moves it to the bottom of the list
    nextPackageId: row.next_package_id ? Number(row.next_package_id) : null,
    nextPackageName: row.next_package_name ?? null,
    paymentsPending: Number(row.payments_pending ?? 0),
    createdAt: row.created_at,
    // The server decides what the academy can do now (D-26); pages only show it.
    ...standingOut(row),
  };
}

/** What a started plan sends back: the academy, and its login once. */
async function planStarted(res, status, academy, login, channels) {
  const results = await sendLogin(academy, login, channels);
  res.status(status).json({
    academy: academyOut(academy),
    // Shown once on the owner's screen and never stored in plain text.
    login: loginOut(login, results),
  });
}

/** sendBy on Add academy / first payment. Every channel that is set up when not given. */
function startChannels(body) {
  return body?.sendBy === undefined ? studentLoginChannels() : channelsInput(body.sendBy);
}

// ---- routes --------------------------------------------------------------

const academyFilters = (q) => ({
  search: searchParam(q),
  status: choiceParam(q.status, STATUS_FILTER_NAMES),
});

export async function listAcademies(req, res) {
  const rows = await academyStore.list(academyFilters(req.query));
  res.json({ academies: rows.map(academyOut) });
}

export async function getAcademy(req, res) {
  const academy = await academyStore.findById(idParam(req.params.id, 'academy'));
  if (!academy) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  res.json({ academy: academyOut(academy) });
}

export async function createAcademy(req, res) {
  const body = req.body ?? {};
  const profile = profileInput(body);
  // `plan` missing or null = "not paid yet": the academy waits, with no login.
  const plan = body.plan ? await planInput(body.plan, req.user.id) : null;
  const channels = startChannels(body);
  await assertNotTaken(profile);

  if (!plan) {
    const academy = await academyStore.create(profile, null, null);
    res.status(201).json({ academy: academyOut(academy), login: null });
    return;
  }
  const login = await newLogin(profile);
  const academy = await academyStore.create(profile, plan, login);
  await planStarted(res, 201, academy, login, channels);
}

export async function updateAcademy(req, res) {
  const id = idParam(req.params.id, 'academy');
  const profile = profileInput(req.body);
  await assertNotTaken(profile, id);
  const academy = await academyStore.update(id, profile);
  if (!academy) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  res.json({ academy: academyOut(academy) });
}

export async function recordFirstPayment(req, res) {
  const id = idParam(req.params.id, 'academy');
  const existing = await academyOr404(id);
  assertCan(existing, 'recordFirstPayment');
  const plan = await planInput(req.body, req.user.id);
  const channels = startChannels(req.body);
  // A first payment waiting with a payment link is the one marked paid:
  // cancel its link first, so it can't also be paid online.
  const waiting = await paymentStore.waitingFirst(id);
  if (waiting) {
    await cancelLinkOrRefuse(waiting);
    await paymentStore.clearRazorpayLink(waiting.id);
  }
  const login = await newLogin({ email: existing.email });
  const academy = await academyStore.recordFirstPayment(id, plan, login);
  await planStarted(res, 200, academy, login, channels);
}

/**
 * First payment by payment link (ADR AOS26-0002, issue #74): opens the
 * waiting first payment for the package, months and total the owner
 * picked, makes its Razorpay link and emails it to the academy. When
 * Razorpay says it is paid, the plan starts and the login is emailed.
 */
export async function sendFirstPaymentLink(req, res) {
  const id = idParam(req.params.id, 'academy');
  const existing = await academyOr404(id);
  assertCan(existing, 'recordFirstPayment');
  assertRazorpayReady();
  const plan = pricedPlan(await planChoice(req.body));
  if (plan.amountPaise < 100) {
    throw new AppError(400, 'TOO_SMALL', 'Razorpay needs at least ₹1.', 'amountPaise');
  }
  const { payment, link } = await openWithPaymentLink({
    open: async () => planStore.findPayment(await academyStore.openFirstPayment(id, plan)),
    academy: existing,
    what: paymentWords,
  });
  const email = await emailPaymentLink(existing, payment, { url: link.url, what: paymentWords(payment) });
  res.status(201).json({
    payment: paymentOut(await planStore.findPayment(payment.id)),
    email: messageResultOut(email),
  });
}

// ---- academy detail: Assessments tab (read only) --------------------------

export function assessmentOut(row) {
  const average = row.average_score === null ? null : Number(row.average_score);
  return {
    id: Number(row.id),
    code: row.public_code,
    name: row.name,
    // sent = open for students now; closed = finished
    status: row.status,
    statusWords: wordsFor(ASSESSMENT_STATUS_WORDS, row.status),
    sentAt: row.sent_at,
    closedAt: row.closed_at,
    levels: row.levels,
    // null when the levels had papers of different lengths
    outOf: row.out_of === null ? null : Number(row.out_of),
    studentsTook: Number(row.students_took),
    studentsAssigned: Number(row.students_assigned),
    averageScore: average,
    // Who made it is stored (created_by) but not sent: it is kept for a
    // future Reports tab (11 Dec call).
  };
}

export async function listAssessments(req, res) {
  const id = idParam(req.params.id, 'academy');
  await academyOr404(id);
  const rows = await assessmentStore.listForAcademy(id);
  res.json({ assessments: rows.map(assessmentOut) });
}

export async function getAssessment(req, res) {
  const id = idParam(req.params.id, 'academy');
  const assessmentId = idParam(req.params.assessmentId, 'assessment');
  const academy = await academyOr404(id);
  const assessment = await assessmentStore.find(id, assessmentId);
  if (!assessment) throw new AppError(404, 'NOT_FOUND', 'No such test.');
  const attempts = await assessmentStore.attempts(id, assessmentId);
  res.json({
    academy: { id: Number(academy.id), name: academy.name },
    assessment: {
      ...assessmentOut(assessment),
      timeLimitMinutes: Number(assessment.time_limit_minutes),
      endsAt: assessment.ends_at,
    },
    // summary, levels, students and notTaken
    ...ownerResults(attempts, { closed: assessment.status === 'closed' }),
  });
}

/** One student's handed-in answers, the same as the Academy app's Attempt review (D-98). */
export async function getAssessmentAttempt(req, res) {
  const id = idParam(req.params.id, 'academy');
  const assessmentId = idParam(req.params.assessmentId, 'assessment');
  const attemptId = idParam(req.params.attemptId, 'attempt');
  const found = await academyAssessmentStore.attemptReview(id, attemptId);
  if (!found || Number(found.attempt.assessment_id) !== assessmentId)
    throw new AppError(404, 'NOT_FOUND', 'No such attempt.');
  res.json(attemptReview(found));
}

// ---- login: reset, send, pause ----------------------------------------------

/**
 * Reset password and Send login are one action: a new password is made
 * (the old one can't be read back) and sent on the chosen channels.
 * sendBy = [] means "show it to me only".
 */
export async function newAcademyLogin(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  assertCan(academy, 'newLogin');
  const channels = channelsInput(req.body?.sendBy);
  const login = await newLogin({ email: academy.email });
  await academyStore.setLogin(id, login);
  const results = await sendLogin(academy, login, channels);
  res.json({ login: loginOut(login, results) });
}

export async function pauseAcademy(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  assertCan(academy, 'pauseLogin');
  const reason = requiredText(req.body?.reason, 'reason', { label: 'Reason', max: 300 });
  res.json({ academy: academyOut(await academyStore.setPaused(id, reason)) });
}

export async function unpauseAcademy(req, res) {
  const id = idParam(req.params.id, 'academy');
  await academyOr404(id);
  res.json({ academy: academyOut(await academyStore.setPaused(id, null)) });
}

/** D-77 Archive: only moves the academy to the bottom of the list. Logins keep working. */
export async function archiveAcademy(req, res) {
  const id = idParam(req.params.id, 'academy');
  await academyOr404(id);
  res.json({ academy: academyOut(await academyStore.setArchived(id, true)) });
}

export async function unarchiveAcademy(req, res) {
  const id = idParam(req.params.id, 'academy');
  await academyOr404(id);
  res.json({ academy: academyOut(await academyStore.setArchived(id, false)) });
}

// ---- lists for other pages ---------------------------------------------------

export async function academyNames(req, res) {
  const rows = await academyStore.names();
  res.json({
    academies: rows.map((r) => ({ id: Number(r.id), name: r.name, status: r.status, ...standingOut(r) })),
  });
}

export async function exportAcademies(req, res) {
  const rows = await academyStore.list(academyFilters(req.query));
  const day = (d) => (d ? indiaDay(d) : '');
  sendCsv(
    res,
    'aos26-academies.csv',
    [
      ['Academy', (r) => r.name],
      ["Owner's name", (r) => r.owner_name],
      ['Phone', (r) => r.phone],
      ['WhatsApp', (r) => r.whatsapp],
      ['Email', (r) => r.email],
      ['Status', (r) => standingOut(r).standingWords],
      ['Package', (r) => r.package_name],
      ['Students', (r) => `${r.students_used ?? 0} / ${r.student_limit ?? 0}`],
      ['Credits left', (r) => creditsLeftOf(r)],
      ['Plan ends', (r) => day(r.plan_ends_at)],
      ['Added', (r) => day(r.created_at)],
    ],
    rows,
  );
}

// ---- academy detail: Students and Emails and history tabs ----------------

export async function listAcademyStudents(req, res) {
  const id = idParam(req.params.id, 'academy');
  await academyOr404(id);
  const { rows } = await studentStore.list({ academyId: id });
  res.json({ students: rows.map(studentOut) });
}

export async function listAcademyMessages(req, res) {
  const id = idParam(req.params.id, 'academy');
  await academyOr404(id);
  const rows = await notificationStore.listForAcademy(id);
  res.json({ messages: rows.map(messageOut) });
}
