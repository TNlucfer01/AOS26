// AOS26: how competition fees use the Payment module (payment.model.js).
// One payment covers one academy's chosen registrations (D-56). When it is
// paid, those registrations become paid and their students get their exam
// details. If it is paid after registration closed or after the
// registrations went, it is kept but flagged "Needs a look" (decision Q4).
// When a registration with a waiting payment is withdrawn or deleted, the
// whole payment and its Razorpay link are cancelled, and the academy pays
// again for the rest (decision Q5).

import { query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { cancelPendingPayments, onPaid, openPayment } from './payment.model.js';
import { competitionCan } from '../services/competition.standing.js';
import { examDetailsMessage } from '../services/competition.messages.js';
import { queueFamilyMessages } from '../services/familyMessage.service.js';

const REG_WITH_STUDENT = `
  SELECT r.*, s.name AS student_name, s.email AS student_email,
         s.whatsapp AS student_whatsapp, s.parent_phone
    FROM registrations r
    JOIN students s ON s.id = r.student_id`;

onPaid('competition_fee', async (client, payment) => {
  const comp = (
    await client.query(`SELECT * FROM competitions WHERE id = $1 FOR UPDATE`, [payment.competition_id])
  ).rows[0];
  const regs = (
    await client.query(`${REG_WITH_STUDENT} WHERE r.payment_id = $1 FOR UPDATE OF r`, [payment.id])
  ).rows;
  if (!comp || !competitionCan(comp, 'pay').ok || !regs.length) {
    return {
      needsLook: 'Paid after registration closed or the registrations were removed. Nothing was added.',
    };
  }
  await client.query(`UPDATE registrations SET paid = true WHERE payment_id = $1`, [payment.id]);
  const messages = regs.map((reg) => examDetailsMessage(comp, reg));
  return { afterCommit: await queueFamilyMessages(client, messages) };
});

/**
 * Before registrations are withdrawn or deleted: cancels any waiting
 * payments they are part of, and frees the other registrations on those
 * payments so they can be paid for again. Returns Razorpay link ids to
 * cancel once the transaction is saved.
 */
export async function releaseRegistrationPayments(client, regIds, reason) {
  if (!regIds.length) return [];
  const { rows } = await client.query(
    `SELECT DISTINCT r.payment_id
       FROM registrations r JOIN payments p ON p.id = r.payment_id
      WHERE r.id = ANY($1::bigint[]) AND NOT r.paid AND p.status = 'pending'`,
    [regIds],
  );
  const paymentIds = rows.map((r) => r.payment_id);
  if (!paymentIds.length) return [];
  await client.query(
    `UPDATE registrations SET payment_id = NULL WHERE payment_id = ANY($1::bigint[]) AND NOT paid`,
    [paymentIds],
  );
  return cancelPendingPayments(client, paymentIds, reason);
}

/**
 * The academy's waiting payments that any of these registrations is on.
 * `picked` is how many of these registrations each payment is for.
 */
export async function waitingFeePayments(academyId, regIds) {
  const { rows } = await query(
    `SELECT p.*, count(*)::int AS picked
       FROM registrations r JOIN payments p ON p.id = r.payment_id
      WHERE r.academy_id = $1 AND r.id = ANY($2::bigint[]) AND NOT r.paid AND p.status = 'pending'
      GROUP BY p.id ORDER BY p.id`,
    [academyId, regIds],
  );
  return rows;
}

/**
 * Opens one waiting competition fee for an academy's chosen unpaid
 * registrations (fee x students, GST inside, decision Q2). Any older
 * waiting payment for them is cancelled first, so a registration is never
 * on two live links. Only the academy's own unpaid registrations count.
 * Returns { paymentId, amountPaise, oldLinkIds }.
 */
export async function openCompetitionFee(client, { academyId, comp, regIds }) {
  const { rows } = await client.query(
    `SELECT id FROM registrations
      WHERE competition_id = $1 AND academy_id = $2 AND id = ANY($3::bigint[]) AND NOT paid
      FOR UPDATE`,
    [comp.id, academyId, regIds],
  );
  if (rows.length !== new Set(regIds).size) {
    throw new AppError(409, 'INVALID_REGISTRATIONS', 'Some registrations are already paid or invalid.');
  }
  const oldLinkIds = await releaseRegistrationPayments(
    client,
    regIds,
    'Replaced by a new payment for these students.',
  );
  const amountPaise = comp.fee_per_student_paise * regIds.length;
  const { id } = await openPayment(client, {
    academyId,
    purpose: 'competition_fee',
    amountPaise,
    competitionId: comp.id,
    registrationsCount: regIds.length,
  });
  await client.query(`UPDATE registrations SET payment_id = $2 WHERE id = ANY($1::bigint[])`, [regIds, id]);
  return { paymentId: id, amountPaise, oldLinkIds };
}
