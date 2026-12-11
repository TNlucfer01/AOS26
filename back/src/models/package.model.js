// AOS26: database access for packages and add-ons (M05).
//
// Kept apart from the routes so the tests can swap these functions for
// pretend ones and run without Postgres (same idea as owner.model.js).

import { query } from '../config/db.js';

// "Academies using it" = academies with an active plan on that package or
// add-on. Shown on the Packages page so the owner knows who an edit affects.
const PACKAGES_SQL = `
  SELECT p.*,
         (SELECT count(DISTINCT s.academy_id) FROM subscriptions s
           WHERE s.package_id = p.id AND s.status = 'active') AS academies_using
    FROM packages p`;

const ADDONS_SQL = `
  SELECT a.*,
         (SELECT count(DISTINCT s.academy_id)
            FROM subscription_addons sa JOIN subscriptions s ON s.id = sa.subscription_id
           WHERE sa.addon_id = a.id AND s.status = 'active') AS academies_using
    FROM addons a`;

export const packageStore = {
  async listPackages() {
    return (await query(`${PACKAGES_SQL} ORDER BY p.sort_order`)).rows;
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
};
