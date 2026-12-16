// AOS26: owner pages that look across every academy.
//
//   GET  /api/owner/dashboard                    M03 Dashboard
//   POST /api/owner/academies/:id/reminder       Dashboard "Remind" (WhatsApp)
//   GET  /api/owner/assessments?search=&academyId=&status=&sort=&dir=&page=
//                                                Assessments page (all academies)

import { AppError } from '../utils/httpError.js';
import { idParam } from '../utils/validate.js';
import { dashboardStore } from '../models/dashboard.model.js';
import { assessmentStore } from '../models/assessment.model.js';
import { academyStore } from '../models/academy.model.js';
import { sendMessage } from '../services/messaging.service.js';
import { config } from '../config/env.js';
import { sortParam, pageSizeParam } from '../utils/sort.js';
import { assessmentOut } from './academy.controller.js';
import { standingOut } from '../services/academy.standing.js';

const PAGE_SIZE = 25;

export async function getDashboard(req, res) {
  const [summary, due] = await Promise.all([dashboardStore.summary(), dashboardStore.renewalsDue(14)]);
  res.json({
    activeAcademies: summary.active_academies,
    expiredAcademies: summary.expired_academies,
    waitingFirstPayment: summary.waiting_first_payment,
    students: summary.students,
    paymentsPending: summary.payments_pending,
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

/**
 * A renewal reminder by WhatsApp. WhatsApp isn't set up yet, so for now it
 * is logged as "not sent" and the owner is told so (no pretend sends).
 */
export async function remindAcademy(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyStore.findById(id);
  if (!academy) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  if (!academy.plan_ends_at) throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet.');
  const ends = new Date(academy.plan_ends_at).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
  const ended = new Date(academy.plan_ends_at) < new Date();
  const result = await sendMessage({
    channel: 'whatsapp',
    to: academy.whatsapp ?? academy.phone,
    text:
      `Hello ${academy.owner_name}, ${academy.name}'s Abacus Online plan ${ended ? 'ended' : 'ends'} on ${ends}. ` +
      'Please renew to keep running assessments. Markitech',
    trigger: 'manual_whatsapp',
    academyId: id,
    // WhatsApp template gaps: {{1}} owner name, {{2}} academy name, {{3}} plan end date.
    whatsappTemplate: {
      name: config.whatsapp.reminderTemplate,
      params: [academy.owner_name, academy.name, ends],
    },
  });
  res.json({
    sent: { channel: result.channel, to: result.to, status: result.status, error: result.error ?? null },
  });
}

export async function listAllAssessments(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const pageSize = pageSizeParam(req.query, PAGE_SIZE);
  const { rows, total } = await assessmentStore.listAll({
    search: typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '',
    academyId: req.query.academyId ? idParam(req.query.academyId, 'academy') : undefined,
    status: ['sent', 'closed'].includes(req.query.status) ? req.query.status : undefined,
    sort: sortParam(req.query),
    limit: pageSize,
    offset: (page - 1) * pageSize,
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
