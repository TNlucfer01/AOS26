// AOS26: owner pages that look across every academy.
//
//   GET  /api/owner/dashboard                    M03 Dashboard
//   GET  /api/owner/dashboard/needs-you          what waits for the Owner, each with its page (D-102)
//   POST /api/owner/academies/:id/reminder       Dashboard "Remind" (email and Phone alert)
//   GET  /api/owner/assessments?search=&academyId=&status=&sort=&dir=&page=
//                                                Assessments page (all academies)

import { AppError } from '../utils/httpError.js';
import { dayWords } from '../utils/indiaTime.js';
import { idParam } from '../utils/validate.js';
import { academyParam, choiceParam, pageParams, searchParam } from '../utils/listParams.js';
import { dashboardStore } from '../models/dashboard.model.js';
import { assessmentStore } from '../models/assessment.model.js';
import { academyStore } from '../models/academy.model.js';
import { messageResultOut } from '../services/messageResult.js';
import { sendMessage } from '../services/messaging.service.js';
import { sendAcademyAlert } from '../services/academyAlert.service.js';
import { sortParam } from '../utils/sort.js';
import { assessmentOut } from './academy.controller.js';
import { standingOut } from '../services/academy.standing.js';
import { ownerTodayStore } from '../models/ownerToday.model.js';
import { needsOwner } from '../services/owner.today.js';

const PAGE_SIZE = 25;

export async function getDashboard(req, res) {
  const [summary, due] = await Promise.all([dashboardStore.summary(), dashboardStore.renewalsDue(14)]);
  res.json({
    activeAcademies: summary.active_academies,
    expiredAcademies: summary.expired_academies,
    waitingFirstPayment: summary.waiting_first_payment,
    students: summary.students,
    paymentsPending: summary.payments_pending,
    paymentsNeedLook: summary.payments_need_look, // of the last 30 days
    moneyThisMonthPaise: Number(summary.money_this_month_paise),
    renewalsDue: due.map((r) => {
      const { standing, standingWords } = standingOut(r);
      return {
        academyId: Number(r.id),
        academyName: r.name,
        packageName: r.package_name,
        status: r.status,
        planEndsAt: r.plan_ends_at,
        renewalWaiting: r.renewal_waiting,
        standing,
        standingWords,
      };
    }),
  });
}

export async function getNeedsYou(req, res) {
  res.json({ items: needsOwner(await ownerTodayStore.facts()) });
}

/**
 * A renewal reminder by email and Phone alert (Academy app #186). The owner is
 * told what happened to each.
 */
export async function remindAcademy(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyStore.findById(id);
  if (!academy) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  if (!academy.plan_ends_at) throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet.');
  const ends = dayWords(academy.plan_ends_at);
  const ended = new Date(academy.plan_ends_at) < new Date();
  const subject = `Your Abacus Online plan ${ended ? 'ended' : 'ends'} on ${ends}`;
  const text =
    `${academy.name}'s Abacus Online plan ${ended ? 'ended' : 'ends'} on ${ends}. ` +
    'Please renew to keep running tests.';
  // The code is from when Remind went by WhatsApp; it reads "Renewal reminder".
  const message = { trigger: 'manual_whatsapp', academyId: id, subject };
  const sent = [
    await sendMessage({
      ...message,
      channel: 'email',
      to: academy.email,
      text: `Hello ${academy.owner_name},\n\n${text}\n\nMarkitech`,
    }),
    await sendAcademyAlert({ ...message, text, page: 'plan' }),
  ];
  res.json({ sent: sent.map(messageResultOut) });
}

export async function listAllAssessments(req, res) {
  const { page, pageSize, limit, offset } = pageParams(req.query, PAGE_SIZE);
  const { rows, total } = await assessmentStore.listAll({
    search: searchParam(req.query),
    academyId: academyParam(req.query),
    status: choiceParam(req.query.status, ['sent', 'closed']),
    sort: sortParam(req.query),
    limit,
    offset,
  });
  res.json({
    assessments: rows.map((r) => ({
      ...assessmentOut(r),
      academyId: Number(r.academy_id),
      academyName: r.academy_name,
    })),
    total,
    page,
    pageSize,
  });
}
