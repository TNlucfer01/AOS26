// AOS26: M04 Academies (owner only; mounted on the owner group).
//
//   GET  /api/owner/academies?search=&status=   the Academies table
//   GET  /api/owner/academies/:id               one academy (for Edit)
//   POST /api/owner/academies                   "Add academy"
//   PUT  /api/owner/academies/:id               "Edit academy" (contact details)
//   POST /api/owner/academies/:id/first-payment mark the first payment as paid
//   GET  /api/owner/academies/:id/assessments   Assessments tab: all it has run
//   GET  /api/owner/academies/:id/assessments/:assessmentId
//                                               one assessment and the students
//                                               who wrote it (name, marks, time)
//
// There is no public sign-up (11 Dec call): the owner adds every academy.
// The owner takes the first payment outside the system (cash, UPI, bank)
// and marks it as paid here. That starts the plan: limits, credit pool and
// the academy's login, which is shown once to the owner and emailed.
//
// Still open with the manager: whether renewals, add-ons and competition
// fees are paid online (Razorpay) or marked by hand. Both stay possible.

import { randomInt } from 'node:crypto';
import { AppError } from '../utils/httpError.js';
import {
  email,
  idParam,
  indianMobile,
  isoDate,
  optionalText,
  requiredText,
  wholeNumber,
} from '../utils/validate.js';
import { academyStore, STATUS_FILTER_NAMES } from '../models/academy.model.js';
import { packageStore } from '../models/package.model.js';
import { assessmentStore } from '../models/assessment.model.js';
import { hashPassword } from '../services/password.service.js';
import { mailer } from '../services/mail.service.js';
import { notificationStore } from '../models/notification.model.js';
import { config } from '../config/env.js';

export const PLAN_MONTHS = [1, 3, 6, 12]; // D-36

// ---- input checks --------------------------------------------------------

function profileInput(b = {}) {
  return {
    name: requiredText(b.name, 'name', { label: 'Academy name', max: 80 }),
    ownerName: requiredText(b.ownerName, 'ownerName', { label: "Owner's name", max: 80 }),
    phone: indianMobile(b.phone, 'phone'),
    whatsapp: indianMobile(b.whatsapp, 'whatsapp', { required: false }),
    email: email(b.email, 'email'),
    address: optionalText(b.address, 'address', { max: 300 }),
    description: optionalText(b.description, 'description', { max: 300 }),
  };
}

/** Today's date in India, as YYYY-MM-DD. */
function todayInIndia() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Checks the first payment and fills in the package's price and limits. */
async function planInput(b, ownerId) {
  if (!b || typeof b !== 'object') throw new AppError(400, 'REQUIRED', 'Choose a package.', 'packageId');
  const packageId = Number(b.packageId);
  const pkg = Number.isInteger(packageId) ? await packageStore.findPackage(packageId) : undefined;
  if (!pkg) throw new AppError(400, 'REQUIRED', 'Choose a package.', 'packageId');
  if (pkg.price_per_month_paise === null || !pkg.student_limit || !pkg.credits_per_month) {
    throw new AppError(
      400,
      'PACKAGE_NOT_SET',
      `Set the price and limits of ${pkg.name} on the Packages page first.`,
      'packageId',
    );
  }
  if (!PLAN_MONTHS.includes(b.months)) {
    throw new AppError(400, 'INVALID', 'Choose 1, 3, 6 or 12 months.', 'months');
  }
  const paidOn = isoDate(b.paidOn, 'paidOn', { label: 'Date paid' });
  if (paidOn > todayInIndia()) {
    throw new AppError(400, 'INVALID_DATE', "The date paid can't be in the future.", 'paidOn');
  }
  return {
    packageId,
    months: b.months,
    pricePerMonthPaise: pkg.price_per_month_paise,
    studentLimit: pkg.student_limit,
    creditsPerMonth: pkg.credits_per_month,
    // The amount actually received. The website fills in price x months,
    // and the owner can change it, e.g. for a discount.
    amountPaise: wholeNumber(b.amountPaise, 'amountPaise', { label: 'Amount' }),
    paidOn,
    reference: optionalText(b.reference, 'reference', { max: 100 }),
    note: optionalText(b.note, 'note', { max: 300 }),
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

// No 0/O or 1/l/I, so it can be read out over the phone without mistakes.
const PASSWORD_LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';

function newPassword(length = 12) {
  let password = '';
  for (let i = 0; i < length; i += 1) password += PASSWORD_LETTERS[randomInt(PASSWORD_LETTERS.length)];
  return password;
}

/** The login is the academy's email and a new random password. */
async function newLogin(profile) {
  const password = newPassword();
  return { username: profile.email, password, passwordHash: await hashPassword(password) };
}

/**
 * Emails the login to the academy. A failed email doesn't undo the
 * academy: the owner sees the login on screen and can pass it on.
 * Returns true only when it really went out.
 */
async function sendLogin(academy, login) {
  const message = {
    to: academy.email,
    subject: 'Your Abacus Online login',
    text:
      `Hello ${academy.owner_name},\n\n${academy.name} is set up on Abacus Online.\n\n` +
      `Login: ${login.username}\nPassword: ${login.password}\n\n` +
      `Please change the password after you first log in.\n\nMarkitech`,
    secrets: [login.password],
  };
  // The message log keeps who it went to and its subject, never the text,
  // because the text holds the password.
  const logId = await logStep(() =>
    notificationStore.start({
      academyId: academy.id,
      trigger: 'login_details',
      channel: 'email',
      recipient: message.to,
      subject: message.subject,
    }),
  );
  let result;
  try {
    // With no email provider yet (MAIL_PROVIDER=log) this only prints the
    // email to the log, with the password hidden.
    await mailer.send(message);
    result =
      config.mailProvider === 'log'
        ? { status: 'failed', error: 'Not sent: no email provider set up yet.' }
        : { status: 'sent' };
  } catch (err) {
    console.error('Login email failed:', err.message);
    result = { status: 'failed', error: err.message };
  }
  if (logId) await logStep(() => notificationStore.finish(logId, result));
  return result.status === 'sent';
}

/** Runs a message-log write. If the log fails, the email still goes. */
async function logStep(fn) {
  try {
    return await fn();
  } catch (err) {
    console.error('Message log failed:', err.message);
    return undefined;
  }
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
    planEndsAt: row.plan_ends_at,
    createdAt: row.created_at,
  };
}

/** What a started plan sends back: the academy, and its login once. */
async function planStarted(res, status, academy, login) {
  const loginEmailed = await sendLogin(academy, login);
  res.status(status).json({
    academy: academyOut(academy),
    // Shown once on the owner's screen and never stored in plain text.
    login: { username: login.username, password: login.password, emailed: loginEmailed },
  });
}

// ---- routes --------------------------------------------------------------

export async function listAcademies(req, res) {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
  const status = STATUS_FILTER_NAMES.includes(req.query.status) ? req.query.status : undefined;
  const rows = await academyStore.list({ search, status });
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
  await assertNotTaken(profile);

  if (!plan) {
    const academy = await academyStore.create(profile, null, null);
    res.status(201).json({ academy: academyOut(academy), login: null });
    return;
  }
  const login = await newLogin(profile);
  const academy = await academyStore.create(profile, plan, login);
  await planStarted(res, 201, academy, login);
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
  const existing = await academyStore.findById(id);
  if (!existing) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  if (existing.status !== 'pending_payment') {
    throw new AppError(409, 'ALREADY_PAID', 'This academy has already paid for its first plan.');
  }
  const plan = await planInput(req.body, req.user.id);
  const login = await newLogin({ email: existing.email });
  const academy = await academyStore.recordFirstPayment(id, plan, login);
  await planStarted(res, 200, academy, login);
}

// ---- academy detail: Assessments tab (read only) --------------------------

function assessmentOut(row) {
  const average = row.average_score === null ? null : Number(row.average_score);
  return {
    id: Number(row.id),
    code: row.public_code,
    name: row.name,
    // sent = open for students now; closed = finished
    status: row.status,
    sentAt: row.sent_at,
    closedAt: row.closed_at,
    levels: row.levels,
    outOf: Number(row.out_of),
    studentsTook: Number(row.students_took),
    studentsAssigned: Number(row.students_assigned),
    averageScore: average,
    // Who made it is stored (created_by) but not sent: it is kept for a
    // future Reports tab (11 Dec call).
  };
}

async function academyOr404(id) {
  const academy = await academyStore.findById(id);
  if (!academy) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  return academy;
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
  if (!assessment) throw new AppError(404, 'NOT_FOUND', 'No such assessment.');
  const students = await assessmentStore.studentsWhoTook(id, assessmentId);
  res.json({
    academy: { id: Number(academy.id), name: academy.name },
    assessment: assessmentOut(assessment),
    // Each student's answers and time per question are stored too; the
    // screen that shows them is planned for version 2.
    students: students.map((s) => ({
      id: Number(s.student_id),
      name: s.name,
      rollNo: s.roll_no,
      level: s.level,
      score: s.score,
      timeTakenSeconds: s.time_taken_seconds,
      submittedAt: s.submitted_at,
      // auto_submitted = time ran out and the app handed it in
      autoSubmitted: s.status === 'auto_submitted',
    })),
  });
}
