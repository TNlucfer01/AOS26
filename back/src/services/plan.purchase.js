// AOS26: the Plan purchase (glossary). One place that decides whether a
// renewal, a Package change now or an Add-on may be bought, for the owner
// website and the Academy app alike. It returns the payment to open (for
// planStore.createPayment), or throws the refusal in words for the audience:
// 'owner' (Markitech) or 'academy', as in academy.standing.js.
//
// No database here: the callers read the academy, package and add-on, ask
// Academy standing first, and choose how it is paid (marked paid by hand or
// a Payment link). Prices come from the Quote (plan.quote.js).

import { AppError } from '../utils/httpError.js';
import { todayInIndia } from '../utils/indiaTime.js';
import { wholeNumber } from '../utils/validate.js';
import { quoteAddon, quoteChange, quoteRenew } from './plan.quote.js';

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

const WORDS = {
  owner: {
    notStarted: 'This academy has no plan yet.',
    same: (academy, to) => `${academy.name} is already on ${to.name}.`,
    dontFit: (academy, to, used) =>
      `${academy.name} has ${used} students and ${to.name} allows ${to.student_limit}.`,
    dontFitNow: (academy, to, used) =>
      `${WORDS.owner.dontFit(academy, to, used)} Pick a bigger package, or make students inactive first.`,
    dontFitRenewal: (academy, to, used) => WORDS.owner.dontFitNow(academy, to, used),
  },
  academy: {
    notStarted: "You don't have a plan yet. Contact Markitech.",
    same: (academy, to) => `You are already on ${to.name}.`,
    dontFitNow: (academy, to, used) => overLimitWarning(used, to),
    dontFitRenewal: (academy, to, used) =>
      `You have ${used} students and your next package, ${to.name}, allows ${to.student_limit}. ` +
      'Contact Markitech to renew on another package, or make some students inactive first.',
  },
};

function dontFit(message) {
  return new AppError(409, 'STUDENTS_DONT_FIT', message, 'packageId');
}

/**
 * A fixed-price purchase must be saved at the price that was shown: the
 * website or app sends that total, and a different Quote now is refused (D-76).
 */
function assertSamePrice(quote, expected) {
  const shown = wholeNumber(expected, 'expectedAmountPaise', { label: 'Amount shown' });
  if (shown !== quote.amountPaise) {
    throw new AppError(409, 'PRICE_CHANGED', 'The price changed, check it again.', 'expectedAmountPaise');
  }
}

function amountsOf(quote) {
  return {
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
  };
}

/** The academy's current package, refused when it has none yet. */
export function assertStarted(from, audience = 'owner') {
  if (!from) throw new AppError(409, 'NOT_STARTED', WORDS[audience].notStarted);
  return from;
}

/** A package change (now or at next renewal) needs a plan, and another package than today's. */
export function assertOtherPackage({ academy, from, to, audience = 'owner' }) {
  assertStarted(from, audience);
  if (Number(from.id) === Number(to.id)) {
    throw new AppError(400, 'SAME', WORDS[audience].same(academy, to), 'packageId');
  }
}

/** "At next renewal" (owner only): nothing to pay, but the students must fit already. */
export function assertFitsAtRenewal({ academy, to }) {
  const used = Number(academy.students_used ?? 0);
  if (used > to.student_limit) throw dontFit(WORDS.owner.dontFit(academy, to, used));
}

/**
 * True when renewing on `pkg` moves the academy to another package, so its
 * students must fit it, as in a Package change. Renewing on the package it has
 * is always allowed: places from Add-ons end with the plan and are bought again.
 */
export function movesPackage(academy, pkg) {
  return Boolean(pkg && academy.package_id) && Number(academy.package_id) !== Number(pkg.id);
}

/** Refuses a renewal that moves the academy to a package its students don't fit. */
export function assertRenewalFits({ academy, pkg, audience = 'owner' }) {
  const used = Number(academy.students_used ?? 0);
  if (movesPackage(academy, pkg) && used > pkg.student_limit) {
    throw dontFit(WORDS[audience].dontFitRenewal(academy, pkg, used));
  }
}

/** Renewal on `pkg` for `months`, at the list price. */
export function renewPurchase({ academyId, academy, pkg, months, expectedAmountPaise, audience = 'owner' }) {
  const quote = quoteRenew({ pkg, months });
  assertRenewalFits({ academy, pkg, audience });
  assertSamePrice(quote, expectedAmountPaise);
  return {
    academyId,
    purpose: 'renew',
    packageId: pkg.id,
    months: quote.months,
    ...amountsOf(quote),
    gives: { students: quote.studentLimit, credits: quote.credits },
    // Checked again with the academy locked, so a student added meanwhile counts.
    mustFit: movesPackage(academy, pkg)
      ? { pkg, fail: (n) => dontFit(WORDS[audience].dontFitRenewal(academy, pkg, n)) }
      : null,
  };
}

/**
 * Package change now. `paid` is filled in when there is nothing to pay (a
 * smaller package): it happens at once, with no refund.
 */
export function changePurchase({
  academyId,
  academy,
  from,
  to,
  days,
  expectedAmountPaise,
  audience = 'owner',
}) {
  assertOtherPackage({ academy, from, to, audience });
  const used = Number(academy.students_used ?? 0);
  const quote = quoteChange({ fromPackage: from, toPackage: to, days, studentsUsed: used });
  const fail = (n) => dontFit(WORDS[audience].dontFitNow(academy, to, n));
  if (!quote.studentsFit) throw fail(used);
  assertSamePrice(quote, expectedAmountPaise);
  return {
    academyId,
    purpose: quote.isUpgrade ? 'upgrade' : 'downgrade',
    packageId: to.id,
    ...amountsOf(quote),
    creditsDelta: quote.credits,
    gives: { students: quote.studentLimit, credits: quote.credits },
    // Checked again with the academy locked, so a student added meanwhile counts.
    mustFit: { pkg: to, fail },
    paid:
      quote.amountPaise === 0
        ? { paidOn: todayInIndia(), paidBy: null, reference: null, note: 'Nothing to pay.' }
        : null,
  };
}

/**
 * Add-on at its list price, or at the total the owner typed when recording it
 * by hand (then there is no shown price to compare).
 */
export function addonPurchase({ academyId, addon, typedTotalPaise, expectedAmountPaise }) {
  const quote = quoteAddon({ addon, typedTotalPaise });
  if (typedTotalPaise === undefined) assertSamePrice(quote, expectedAmountPaise);
  return {
    academyId,
    purpose: 'addon',
    addonId: addon.id,
    ...amountsOf(quote),
    gives: { students: quote.extraStudents, credits: quote.credits },
  };
}
