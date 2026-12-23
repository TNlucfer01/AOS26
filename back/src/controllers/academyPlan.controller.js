// AOS26: Academy app Plan and payments (app tickets #22 to #24).
//
//   GET  /api/academy/plan    the package, end date, students used and limit,
//                             credits with their history, and the payments (#22)
//   GET  /api/academy/plan/renew   the Quote for 1, 3, 6 and 12 months (#23)
//   POST /api/academy/plan/renew   open the renewal and its payment link (#23)
//   GET  /api/academy/plan/packages        packages with the Quote to change now (#24)
//   POST /api/academy/plan/change-package  change package now (#24)
//   GET  /api/academy/plan/addons          add-ons on offer with their price (#24)
//   POST /api/academy/plan/addons          buy an add-on through its payment link (#24)
//
// Every read is the signed-in academy's own (academyOf). Prices come from
// the Quote (services/plan.quote.js), the same as on the owner website.

import { AppError } from '../utils/httpError.js';
import { academyOf } from '../middlewares/auth.js';
import { academyPlanViewStore } from '../models/academyPlanView.model.js';
import { homeSummary } from '../services/academy.home.js';
import { assertCan } from '../services/academy.standing.js';
import {
  isUsablePackage,
  planEndsAfter,
  quoteAddon,
  quoteChange,
  quoteRenew,
} from '../services/plan.quote.js';
import { razorpayReady } from '../services/razorpay.service.js';
import { makePaymentLink } from '../services/paymentLink.service.js';
import { PLAN_MONTHS, todayInIndia } from '../utils/paymentInput.js';
import { wholeNumber } from '../utils/validate.js';
import { REASON_WORDS, describe } from './plan.controller.js';

const PAYMENT_STATUS_WORDS = { pending: 'Waiting for payment', paid: 'Paid', failed: 'Not paid' };

const iso = (v) => (v ? new Date(v).toISOString() : null);

/** A payment as the academy sees it: what it was for, how much, and where it stands. */
export function academyPaymentRow(row) {
  return {
    id: Number(row.id),
    purpose: row.purpose,
    description: describe(row),
    amountPaise: Number(row.amount_paise),
    status: row.status, // pending | paid | failed
    statusWords: PAYMENT_STATUS_WORDS[row.status] ?? row.status,
    createdAt: iso(row.created_at),
    paidAt: iso(row.paid_at),
  };
}

export function creditRow(h) {
  return {
    id: Number(h.id),
    change: Number(h.change),
    reasonText:
      h.reason === 'assessment' && h.assessment_name
        ? `Assessment: ${h.assessment_name}`
        : REASON_WORDS[h.reason],
    // The test a row can open: null for other changes and for a deleted test.
    assessmentId: h.assessment_id && h.assessment_name ? Number(h.assessment_id) : null,
    balanceAfter: Number(h.balance_after),
    createdAt: iso(h.created_at),
  };
}

export async function getPlan(req, res) {
  const academyId = academyOf(req);
  const [row, pkg, history, payments] = await Promise.all([
    academyPlanViewStore.summaryRow(academyId),
    academyPlanViewStore.currentPackage(academyId),
    academyPlanViewStore.creditHistory(academyId),
    academyPlanViewStore.payments(academyId),
  ]);
  if (!row) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  const summary = homeSummary(row);
  res.json({
    plan: {
      packageId: pkg ? Number(pkg.id) : null,
      packageName: pkg?.name ?? null,
      standing: summary.standing,
      planEndsAt: summary.planEndsAt,
      daysLeft: summary.daysLeft,
      studentsUsed: summary.studentsUsed,
      studentLimit: summary.studentLimit,
      creditsTotal: summary.creditsTotal,
      creditsUsed: Number(row.credits_used ?? 0),
      creditsHeld: Number(row.credits_held ?? 0),
      creditsLeft: summary.creditsLeft,
      planWarning: summary.planWarning,
      expiredMessage: summary.expiredMessage,
    },
    creditHistory: history.map(creditRow),
    payments: payments.map(academyPaymentRow),
  });
}

// ---- renew (#23) --------------------------------------------------------------

async function academyOrSessionEnded(academyId) {
  const academy = await academyPlanViewStore.academy(academyId);
  if (!academy) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  return academy;
}

/**
 * The package a renewal is on: the one Markitech set for the next renewal,
 * if any, otherwise the package the academy is on now.
 */
async function renewalPackage(academy) {
  const id = academy.next_package_id ?? academy.package_id;
  const pkg = id ? await academyPlanViewStore.findPackage(Number(id)) : undefined;
  if (!pkg) throw new AppError(409, 'NOT_STARTED', "You don't have a plan to renew yet. Contact Markitech.");
  if (!isUsablePackage(pkg)) {
    throw new AppError(
      409,
      'PACKAGE_NOT_OFFERED',
      `${pkg.name} is no longer offered. Contact Markitech to choose another.`,
    );
  }
  return pkg;
}

/** Credits left to spend now (held credits are already promised to running assessments). */
async function creditsLeftNow(academyId) {
  const row = await academyPlanViewStore.summaryRow(academyId);
  return row ? homeSummary(row) : null;
}

/** "Your 340 credits left will end", when renewing early leaves credits behind. */
export function creditsEndWarning(summary) {
  if (!summary || summary.standing !== 'active' || summary.creditsLeft <= 0) return null;
  const n = summary.creditsLeft;
  return `Your ${n} ${n === 1 ? 'credit' : 'credits'} left will end when the new plan starts.`;
}

/**
 * One renewal choice. startsAt and endsAt say when the new plan would run if
 * paid now: it starts at once and the days left carry over (startPlan).
 */
function renewOption(quote, { now, daysLeft }) {
  return {
    months: quote.months,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
    credits: quote.credits,
    studentLimit: quote.studentLimit,
    startsAt: now.toISOString(),
    endsAt: planEndsAfter(now, quote.months, daysLeft).toISOString(),
  };
}

export async function renewQuote(req, res) {
  const academyId = academyOf(req);
  const academy = await academyOrSessionEnded(academyId);
  const pkg = await renewalPackage(academy);
  const summary = await creditsLeftNow(academyId);
  const daysLeft = summary?.daysLeft ?? 0;
  const now = new Date();
  res.json({
    packageId: Number(pkg.id),
    packageName: pkg.name,
    options: PLAN_MONTHS.map((months) => renewOption(quoteRenew({ pkg, months }), { now, daysLeft })),
    daysLeft,
    creditsLeft: summary?.creditsLeft ?? 0,
    creditsWarning: creditsEndWarning(summary),
  });
}

/** A payment link the app opens, then the Waiting / Paid screen follows the payment. */
async function payLinkFor(paymentId, academy) {
  const payment = await academyPlanViewStore.findPayment(paymentId);
  let link;
  try {
    link = await makePaymentLink(payment, academy, describe(payment));
  } catch (err) {
    // No link, so nothing can be paid: don't leave a payment waiting.
    await academyPlanViewStore.linkNotMade(paymentId);
    throw err;
  }
  return { paymentId: Number(paymentId), url: link.url, amountPaise: Number(payment.amount_paise) };
}

/**
 * Opens a plan payment. When one is already waiting, the same purchase gets
 * its link again (pressing Pay twice), and anything else is refused in words.
 */
async function openPlanPayment(academy, p, samePurchase) {
  try {
    return await payLinkFor(await academyPlanViewStore.openPayment(p), academy);
  } catch (err) {
    if (!(err instanceof AppError) || err.code !== 'PENDING_EXISTS') throw err;
    const waiting = await academyPlanViewStore.pendingPlanPayment(Number(academy.id));
    if (waiting && waiting.razorpay_link_url && samePurchase(waiting)) {
      return {
        paymentId: Number(waiting.id),
        url: waiting.razorpay_link_url,
        amountPaise: Number(waiting.amount_paise),
      };
    }
    throw new AppError(
      409,
      'PENDING_EXISTS',
      'You already have a renewal or package change waiting for payment. Pay that one, or ask Markitech to cancel it.',
    );
  }
}

export async function renew(req, res) {
  const academyId = academyOf(req);
  const academy = await academyOrSessionEnded(academyId);
  assertCan(academy, 'renew'); // works with an ended plan too (D-26)
  const b = req.body ?? {};
  const pkg = await renewalPackage(academy);
  const quote = quoteRenew({ pkg, months: b.months });
  assertSamePrice(quote, b.expectedAmountPaise);
  if (!razorpayReady()) throw new AppError(503, 'RAZORPAY_NOT_SET_UP', 'Online payment is not set up.');
  const link = await openPlanPayment(
    academy,
    {
      academyId,
      purpose: 'renew',
      packageId: pkg.id,
      months: quote.months,
      baseAmountPaise: quote.baseAmountPaise,
      gstPaise: quote.gstPaise,
      amountPaise: quote.amountPaise,
      ownerId: null,
    },
    (w) =>
      w.purpose === 'renew' &&
      Number(w.months) === quote.months &&
      Number(w.package_id) === Number(pkg.id) &&
      Number(w.amount_paise) === quote.amountPaise,
  );
  res.status(201).json(link);
}

/** The app sends the total it showed; a different Quote now is refused. */
export function assertSamePrice(quote, expected) {
  const shown = wholeNumber(expected, 'expectedAmountPaise', { label: 'Amount shown' });
  if (shown !== quote.amountPaise) {
    throw new AppError(409, 'PRICE_CHANGED', 'The price changed, check it again.', 'expectedAmountPaise');
  }
}

// ---- change package and add-ons (#24) ------------------------------------------

/**
 * "You have 40 students and Starter allows 10. ..." when the academy's
 * students don't fit a package. Changing to it now is refused (Figma D-23,
 * the same rule as on the owner website): adding students would stay
 * blocked until the academy had fewer than the new limit.
 */
export function overLimitWarning(used, pkg) {
  if (used <= pkg.student_limit) return null;
  return (
    `You have ${used} students and ${pkg.name} allows ${pkg.student_limit}. ` +
    `Move to ${pkg.name} once you have ${pkg.student_limit} or fewer, or ask Markitech to change it at your next renewal.`
  );
}

async function currentPackageOf(academyId) {
  const from = await academyPlanViewStore.currentPackage(academyId);
  if (!from) throw new AppError(409, 'NOT_STARTED', "You don't have a plan yet. Contact Markitech.");
  return from;
}

function changeOption(pkg, from, days, used) {
  const quote = quoteChange({ fromPackage: from, toPackage: pkg, days, studentsUsed: used });
  return {
    id: Number(pkg.id),
    name: pkg.name,
    studentLimit: pkg.student_limit,
    creditsPerMonth: pkg.credits_per_month,
    pricePerMonthPaise: pkg.price_per_month_paise,
    current: Number(pkg.id) === Number(from.id),
    quote: {
      baseAmountPaise: quote.baseAmountPaise,
      gstPaise: quote.gstPaise,
      amountPaise: quote.amountPaise,
      creditsChange: quote.credits,
      studentsFit: quote.studentsFit,
    },
    overLimitWarning: overLimitWarning(used, pkg),
  };
}

export async function listChangePackages(req, res) {
  const academyId = academyOf(req);
  const academy = await academyOrSessionEnded(academyId);
  const from = await currentPackageOf(academyId);
  const days = await academyPlanViewStore.daysLeft(academyId);
  const used = Number(academy.students_used ?? 0);
  const packages = (await academyPlanViewStore.listPackages()).filter(
    (p) => isUsablePackage(p) || Number(p.id) === Number(from.id),
  );
  res.json({
    planEndsAt: iso(academy.plan_ends_at),
    daysLeft: days,
    studentsUsed: used,
    packages: packages.map((p) => changeOption(p, from, days, used)),
  });
}

export async function changePackageNow(req, res) {
  const academyId = academyOf(req);
  const academy = await academyOrSessionEnded(academyId);
  assertCan(academy, 'changePackageNow', { audience: 'academy' });
  const b = req.body ?? {};
  const id = Number(b.packageId);
  const to = Number.isInteger(id) ? await academyPlanViewStore.findPackage(id) : undefined;
  if (!to || !isUsablePackage(to)) throw new AppError(400, 'REQUIRED', 'Choose a package.', 'packageId');
  const from = await currentPackageOf(academyId);
  if (Number(from.id) === Number(to.id)) {
    throw new AppError(400, 'SAME', `You are already on ${to.name}.`, 'packageId');
  }
  const days = await academyPlanViewStore.daysLeft(academyId);
  const used = Number(academy.students_used ?? 0);
  const quote = quoteChange({ fromPackage: from, toPackage: to, days, studentsUsed: used });
  const tooMany = (n) => new AppError(409, 'STUDENTS_DONT_FIT', overLimitWarning(n, to), 'packageId');
  if (!quote.studentsFit) throw tooMany(used);
  assertSamePrice(quote, b.expectedAmountPaise);
  const p = {
    academyId,
    purpose: quote.isUpgrade ? 'upgrade' : 'downgrade',
    packageId: to.id,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
    creditsDelta: quote.credits,
    ownerId: null,
    // Checked again with the academy locked, so a student added meanwhile counts.
    mustFit: { pkg: to, fail: tooMany },
  };
  // Nothing to pay (a smaller package): it happens at once, with no refund.
  if (quote.amountPaise === 0) {
    const paymentId = await academyPlanViewStore.openPayment({
      ...p,
      paid: { paidOn: todayInIndia(), paidBy: null, reference: null, note: 'Nothing to pay.' },
    });
    res.status(201).json({ paymentId: Number(paymentId), url: null, amountPaise: 0, applied: true });
    return;
  }
  if (!razorpayReady()) throw new AppError(503, 'RAZORPAY_NOT_SET_UP', 'Online payment is not set up.');
  const link = await openPlanPayment(
    academy,
    p,
    (w) =>
      ['upgrade', 'downgrade'].includes(w.purpose) &&
      Number(w.package_id) === Number(to.id) &&
      Number(w.amount_paise) === quote.amountPaise,
  );
  res.status(201).json({ ...link, applied: false });
}

function addonOption(addon) {
  const quote = quoteAddon({ addon });
  return {
    id: Number(addon.id),
    name: addon.name,
    extraStudents: quote.extraStudents,
    extraCredits: quote.credits,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
  };
}

export async function listAddons(req, res) {
  const addons = (await academyPlanViewStore.listAddons()).filter((a) => a.is_offered);
  res.json({ addons: addons.map(addonOption) });
}

export async function buyAddon(req, res) {
  const academyId = academyOf(req);
  const academy = await academyOrSessionEnded(academyId);
  assertCan(academy, 'buyAddon', { audience: 'academy' });
  const b = req.body ?? {};
  const id = Number(b.addonId);
  const addon = Number.isInteger(id) ? await academyPlanViewStore.findAddon(id) : undefined;
  const quote = quoteAddon({ addon }); // refuses an add-on that isn't on offer
  assertSamePrice(quote, b.expectedAmountPaise);
  if (!razorpayReady()) throw new AppError(503, 'RAZORPAY_NOT_SET_UP', 'Online payment is not set up.');
  // Pressing Pay twice for the same add-on gets the same link.
  const waiting = await academyPlanViewStore.pendingAddonPayment(academyId, addon.id);
  if (waiting?.razorpay_link_url && Number(waiting.amount_paise) === quote.amountPaise) {
    res.status(201).json({
      paymentId: Number(waiting.id),
      url: waiting.razorpay_link_url,
      amountPaise: Number(waiting.amount_paise),
    });
    return;
  }
  const paymentId = await academyPlanViewStore.openPayment({
    academyId,
    purpose: 'addon',
    addonId: addon.id,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
    ownerId: null,
  });
  res.status(201).json(await payLinkFor(paymentId, academy));
}
