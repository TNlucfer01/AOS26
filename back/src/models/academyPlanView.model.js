// AOS26: what the Academy app's Plan and payments screen reads (app ticket
// #22): the plan facts, the package, the credit history and the payments.
// Each read is the signed-in academy's own. Tests swap these for pretend ones.

import { academyHomeStore } from './academyHome.model.js';
import { creditHistoryStore } from './creditHistory.model.js';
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
};
