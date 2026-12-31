// AOS26: database access for packages and add-ons (M05).
//
// Kept apart from the routes so the tests can swap these functions for
// pretend ones and run without Postgres (same idea as owner.model.js).

import { inTransaction, query } from '../config/db.js';
import { planActiveSql } from '../services/academy.standing.js';
import { AppError } from '../utils/httpError.js';

// "Academies using it" = academies with a running plan on that package or
// add-on. Shown on the Packages page so the owner knows who an edit affects.
// A plan row stays 'active' until the next plan starts, so whether it still
// runs is asked of the Academy standing (D-70).
const RUNNING_PLANS = 'subscriptions s JOIN academies ac ON ac.id = s.academy_id';
const RUNNING = `s.status = 'active' AND ${planActiveSql('ac')}`;

const PACKAGES_SQL = `
  SELECT p.*,
         (SELECT count(DISTINCT s.academy_id) FROM ${RUNNING_PLANS}
           WHERE s.package_id = p.id AND ${RUNNING}) AS academies_using
    FROM packages p`;

const ADDONS_SQL = `
  SELECT a.*,
         (SELECT count(DISTINCT s.academy_id)
            FROM ${RUNNING_PLANS} JOIN subscription_addons sa ON sa.subscription_id = s.id
           WHERE sa.addon_id = a.id AND ${RUNNING}) AS academies_using
    FROM addons a`;

export const packageStore = {
  async listPackages() {
    // Packages in use first, retired ones last; each group in their order.
    return (await query(`${PACKAGES_SQL} ORDER BY p.retired_at IS NOT NULL, p.sort_order`)).rows;
  },

  async listAddons() {
    // Offered ones first, then hidden ones; each group by name.
    return (await query(`${ADDONS_SQL} ORDER BY a.is_offered DESC, a.name`)).rows;
  },

  async findPackage(id) {
    return (await query(`${PACKAGES_SQL} WHERE p.id = $1`, [id])).rows[0];
  },

  async findAddon(id) {
    return (await query(`${ADDONS_SQL} WHERE a.id = $1`, [id])).rows[0];
  },

  /** p = { name, pricePerMonthPaise, studentLimit, creditsPerMonth } */
  async updatePackage(id, p) {
    await query(
      `UPDATE packages
          SET name = $2, price_per_month_paise = $3, student_limit = $4, credits_per_month = $5
        WHERE id = $1`,
      [id, p.name, p.pricePerMonthPaise, p.studentLimit, p.creditsPerMonth],
    );
    return this.findPackage(id);
  },

  /** A new package goes at the end of the list. p as for updatePackage. */
  async createPackage(p) {
    const { rows } = await query(
      `INSERT INTO packages (sort_order, name, price_per_month_paise, student_limit, credits_per_month)
       SELECT coalesce(max(sort_order), 0) + 1, $1, $2, $3, $4 FROM packages
       RETURNING id`,
      [p.name, p.pricePerMonthPaise, p.studentLimit, p.creditsPerMonth],
    );
    return this.findPackage(rows[0].id);
  },

  /**
   * Retire (retired = true) or bring back a package. A retired package
   * can't be picked for new academies, renewals or changes; academies on it
   * keep it until their plan ends.
   */
  async setRetired(id, retired) {
    const found = await inTransaction(async (client) => {
      // Locked, so two packages retired in the same moment can't both be "not the last one".
      const { rows } = await client.query(
        `SELECT id FROM packages WHERE retired_at IS NULL ORDER BY id FOR UPDATE`,
      );
      if (retired && rows.every((p) => Number(p.id) === id)) {
        throw new AppError(409, 'LAST_PACKAGE', "You can't retire the last package. Add another one first.");
      }
      const { rowCount } = await client.query(
        `UPDATE packages SET retired_at = CASE WHEN $2 THEN coalesce(retired_at, now()) END, updated_at = now()
          WHERE id = $1`,
        [id, retired],
      );
      return rowCount > 0;
    });
    return found ? this.findPackage(id) : undefined;
  },

  /** a = { name, pricePaise, extraStudents, extraCredits, isOffered } */
  async createAddon(a) {
    const { rows } = await query(
      `INSERT INTO addons (name, price_paise, extra_students, extra_credits, is_offered)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [a.name, a.pricePaise, a.extraStudents, a.extraCredits, a.isOffered],
    );
    return this.findAddon(rows[0].id);
  },

  /** Returns undefined when there is no such add-on. */
  async updateAddon(id, a) {
    const { rowCount } = await query(
      `UPDATE addons
          SET name = $2, price_paise = $3, extra_students = $4, extra_credits = $5, is_offered = $6
        WHERE id = $1`,
      [id, a.name, a.pricePaise, a.extraStudents, a.extraCredits, a.isOffered],
    );
    return rowCount ? this.findAddon(id) : undefined;
  },
  /**
   * Delete a package or add-on for good. Returns false when there was no such
   * row. Throws code 'IN_USE' when an academy plan or payment still points at
   * it (Postgres error 23503 = a foreign key would break).
   */
  async deletePackage(id) {
    return deleteRow('packages', id);
  },

  async deleteAddon(id) {
    return deleteRow('addons', id);
  },
};

async function deleteRow(table, id) {
  try {
    const { rowCount } = await query(`DELETE FROM ${table} WHERE id = $1`, [id]);
    return rowCount > 0;
  } catch (err) {
    if (err.code === '23503') err.code = 'IN_USE';
    throw err;
  }
}
