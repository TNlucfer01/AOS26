// AOS26: what the Owner should look at before it becomes a problem (D-93).
//
//   GET  /api/owner/dashboard/insights                 quiet academies, messages not sent, renewals
//   POST /api/owner/academies/:id/quiet-reminder       Remind a quiet academy (email and Phone alert)
//   GET  /api/owner/questions/to-check?level=          sums most students get wrong
//   GET  /api/owner/competitions/:id/not-entered       academies with no students entered yet
//   POST /api/owner/competitions/:id/not-entered/:academyId/remind

import { AppError } from '../utils/httpError.js';
import { withGst } from '../utils/gst.js';
import { dayTimeWords, dayWords } from '../utils/indiaTime.js';
import { idParam } from '../utils/validate.js';
import { insightStore } from '../models/insight.model.js';
import { messageOut, notificationStore } from '../models/notification.model.js';
import { sendAcademyAlert } from '../services/academyAlert.service.js';
import { assertCompetitionCan, competitionCan } from '../services/competition.standing.js';
import { creditsLeftOf } from '../services/credits.js';
import { messageResultOut } from '../services/messageResult.js';
import { sendMessage } from '../services/messaging.service.js';
import { LEVELS } from '../services/question.rules.js';
import { competitionOr404 } from './competitionOr404.js';
import { questionOut } from './question.controller.js';

const FAILED_DAYS = 7;
const EXPECTED_DAYS = 30;

export async function getInsights(req, res) {
  const [quiet, failed, kept, ending] = await Promise.all([
    insightStore.quietAcademies(),
    notificationStore.listFailed(FAILED_DAYS),
    insightStore.renewalsKeptAndLost(),
    insightStore.plansEnding(EXPECTED_DAYS),
  ]);
  const priced = ending.filter((p) => p.price_per_month_paise !== null);
  res.json({
    quietAcademies: quiet.map((a) => ({
      academyId: Number(a.id),
      academyName: a.name,
      lastTestAt: a.last_test_at ?? null,
      creditsLeft: creditsLeftOf(a),
      planEndsAt: a.plan_ends_at,
    })),
    failedMessages: failed.map((m) => ({
      ...messageOut(m),
      academyId: m.academy_id === null ? null : Number(m.academy_id),
      academyName: m.academy_name ?? null,
    })),
    renewals: {
      kept: kept.kept,
      lost: kept.lost,
      endingSoon: ending.length,
      expectedPaise: priced.reduce((sum, p) => sum + withGst(p.price_per_month_paise * Number(p.months)), 0),
    },
  });
}

/** An email and a Phone alert to one academy; says what happened to each. */
async function tellAcademy(academy, { subject, text, page, competitionId }) {
  const message = { trigger: 'owner_message', academyId: Number(academy.id), subject };
  const sent = [
    await sendMessage({
      ...message,
      channel: 'email',
      to: academy.email,
      text: `Hello ${academy.owner_name},\n\n${text}\n\nMarkitech`,
    }),
    await sendAcademyAlert({ ...message, text, page, competitionId }),
  ];
  return { sent: sent.map(messageResultOut) };
}

export async function remindQuietAcademy(req, res) {
  const academy = await insightStore.quietFacts(idParam(req.params.id, 'academy'));
  if (!academy) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  if (academy.status !== 'active' || !(new Date(academy.plan_ends_at) > new Date())) {
    throw new AppError(409, 'PLAN_ENDED', 'This academy has no running plan, so it cannot send assessments.');
  }
  const credits = creditsLeftOf(academy);
  const since = academy.last_test_at
    ? `${academy.name} last sent a test on ${dayWords(academy.last_test_at)}.`
    : `${academy.name} hasn't sent its first test yet.`;
  res.json(
    await tellAcademy(academy, {
      subject: 'Ready for your next test?',
      text:
        `${since} You have ${credits} test credit${credits === 1 ? '' : 's'} left until ` +
        `${dayWords(academy.plan_ends_at)}. Press New test in the Academy app to send one.`,
      page: 'home',
    }),
  );
}

export async function listQuestionsToCheck(req, res) {
  const level = Number(req.query.level);
  if (!LEVELS.includes(level)) throw new AppError(400, 'REQUIRED', 'Choose a level.', 'level');
  const rows = await insightStore.questionsToCheck(level);
  res.json({
    questions: rows.map((r) => ({
      ...questionOut(r),
      tried: r.tried,
      notRight: r.not_right,
      skipped: r.skipped,
      notRightPercent: Math.round((100 * r.not_right) / r.tried),
    })),
  });
}

/** Only while registration is open: afterwards nobody can enter. */
export async function listNotEntered(req, res) {
  const comp = await competitionOr404(idParam(req.params.id, 'competition'));
  const open = competitionCan(comp, 'register').ok;
  const rows = open ? await insightStore.notEntered(comp.id) : [];
  res.json({
    open,
    seatsLeft: Math.max(0, Number(comp.seats) - Number(comp.seats_used ?? 0)),
    academies: rows.map((a) => ({
      academyId: Number(a.id),
      academyName: a.name,
      phone: a.phone,
      students: a.students,
    })),
  });
}

export async function remindToEnter(req, res) {
  const comp = await competitionOr404(idParam(req.params.id, 'competition'));
  assertCompetitionCan(comp, 'register');
  const academyId = idParam(req.params.academyId, 'academy');
  const academy = (await insightStore.notEntered(comp.id)).find((a) => Number(a.id) === academyId);
  if (!academy) {
    throw new AppError(
      409,
      'ALREADY_ENTERED',
      'This academy has registered students, or its plan has ended.',
    );
  }
  const left = Math.max(0, Number(comp.seats) - Number(comp.seats_used ?? 0));
  res.json(
    await tellAcademy(academy, {
      subject: `${comp.name}: registration is open`,
      text:
        `${academy.name} has no students in ${comp.name} yet. The exam is on ` +
        `${dayTimeWords(comp.exam_opens_at)}, and ${left} seat${left === 1 ? ' is' : 's are'} left. ` +
        'Register your students in the Academy app, under Competitions.',
      page: 'competition',
      competitionId: Number(comp.id),
    }),
  );
}
