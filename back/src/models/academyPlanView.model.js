// AOS26: what the Academy app's Plan and payments screen reads and opens
// (app tickets #22 to #24): the plan facts, the package, the credit history,
// the payments, and the plan payments it opens. Each read is the signed-in
// academy's own. Tests swap these for pretend ones.

import { query } from '../config/db.js';
import { academyStore } from './academy.model.js';
import { academyHomeStore } from './academyHome.model.js';
import { creditHistoryStore } from './creditHistory.model.js';
import { packageStore } from './package.model.js';
import { paymentStore } from './payment.model.js';
import { planStore } from './plan.model.js';

const PAYMENT_ROWS = 100;

export const academyPlanViewStore = {
  /** Plan end, limits, credits and the students holding a seat. */
  summaryRow: (academyId) => academyHomeStore.summaryRow(academyId),

  /** The package the academy is on now (its latest plan). */
  currentPackage: (academyId) => planStore.currentPackage(academyId),

  /** Credit changes, newest first. */
  creditHistory: (academyId) => creditHistoryStore.listForAcademy(academyId),

  /** The academy's payments, newest first. */
  async payments(academyId) {
    return (await planStore.listPayments({ academyId, limit: PAYMENT_ROWS })).rows;
  },

  /** The academy row with its standing, students_used and next package. */
  academy: (academyId) => academyStore.findById(academyId),

  findPackage: (packageId) => packageStore.findPackage(packageId),

  /** Opens a plan payment with the academy locked (planStore.createPayment). */
  openPayment: (p) => planStore.createPayment(p),

  /** A payment with its package and add-on names. */
  findPayment: (paymentId) => planStore.findPayment(paymentId),

  /** No Razorpay link could be made: the payment fails at once. */
  linkNotMade: (paymentId) => paymentStore.linkNotMade(paymentId),

  /**
   * The academy's plan payment still waiting (renew or package change), with
   * its Razorpay link, or undefined. There is at most one (migration 007).
   */
  async pendingPlanPayment(academyId) {
    const { rows } = await query(
      `SELECT id, purpose, package_id, months, amount_paise, razorpay_link_url
         FROM payments
        WHERE academy_id = $1 AND status = 'pending' AND purpose IN ('renew', 'upgrade', 'downgrade')`,
      [academyId],
    );
    return rows[0];
  },

  /** Days (rounded up) left on the plan; 0 when it has ended. */
  daysLeft: (academyId) => planStore.daysLeft(academyId),

  /** Packages and add-ons; the controller keeps the ones on offer. */
  listPackages: () => packageStore.listPackages(),
  listAddons: () => packageStore.listAddons(),
  findAddon: (addonId) => packageStore.findAddon(addonId),

  /** An add-on payment of this academy still waiting, with its link, or undefined. */
  async pendingAddonPayment(academyId, addonId) {
    const { rows } = await query(
      `SELECT id, addon_id, amount_paise, razorpay_link_url
         FROM payments
        WHERE academy_id = $1 AND addon_id = $2 AND purpose = 'addon' AND status = 'pending'
        ORDER BY id DESC LIMIT 1`,
      [academyId, addonId],
    );
    return rows[0];
  },
};
