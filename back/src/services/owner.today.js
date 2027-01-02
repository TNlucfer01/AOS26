// AOS26: what needs the Owner today (D-102), as one short list: each thing with its
// words, and the page where it is done. The Dashboard shows it on top, and the
// morning email says the same, so an Owner who reads only that misses nothing.
//
// The email goes in the reminder check (reminder.service.js), from 7 until 12 in
// India, once a day, and only when something waits. No email means nothing does.

import { config } from '../config/env.js';
import { dateToIstDayHour } from '../utils/indiaTime.js';
import { ownerTodayStore } from '../models/ownerToday.model.js';

const FROM_HOUR = 7;
const TO_HOUR = 12;

const some = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/**
 * The list, the most urgent first. `facts` is ownerTodayStore.facts().
 * @returns {{ kind: string, count: number, words: string, button: string, path: string }[]}
 */
export function needsOwner(facts) {
  const { competitions } = facts;
  const one = competitions.length === 1 ? competitions[0] : null;
  return [
    {
      kind: 'students',
      count: facts.students_waiting,
      words: some(facts.students_waiting, 'student waits for approval', 'students wait for approval'),
      button: 'Approve',
      path: '/students?status=waiting_approval',
    },
    {
      kind: 'results',
      count: competitions.length,
      words: one
        ? `${one.name} is marked, and its results are not out yet`
        : `${competitions.length} competitions are marked, and their results are not out yet`,
      button: 'Release results',
      path: one ? `/competitions/${one.id}` : '/competitions?status=marked',
    },
    {
      kind: 'payments',
      count: facts.payments,
      words:
        some(facts.payments, 'payment needs a look', 'payments need a look') +
        ': paid, but it added nothing or was paid twice',
      button: 'See why',
      path: '/payments?status=needs_look',
    },
    {
      kind: 'plans',
      count: facts.plans_ending,
      words: some(facts.plans_ending, 'plan ends within 7 days', 'plans end within 7 days'),
      button: 'See plans',
      path: '/academies?status=expiring',
    },
    {
      kind: 'messages',
      count: facts.messages_failed,
      words: `${some(facts.messages_failed, 'message', 'messages')} didn't arrive in the last 7 days`,
      button: 'See messages',
      path: '/#not-arrived',
    },
  ].filter((item) => item.count > 0);
}

/** "3 things need you" */
export const needsYouWords = (items) => some(items.length, 'thing needs you', 'things need you');

/** The morning email: { subject, text }. */
export function morningMessage(owner, items) {
  return {
    subject: `Abacus Online: ${needsYouWords(items)}`,
    text:
      `Hello ${owner.name},\n\n${needsYouWords(items)} today:\n\n` +
      items.map((item) => `- ${item.words}\n  ${config.appUrl}${item.path}`).join('\n') +
      `\n\nYou get this only on a morning when something waits for you.\n\nAbacus Online`,
  };
}

/** From 7 in the morning until noon in India. */
export function isMorning(now) {
  const { hour } = dateToIstDayHour(now);
  return hour >= FROM_HOUR && hour < TO_HOUR;
}

/** Sends the morning email to every Owner who hasn't had today's. `send` is sendMessage. */
export async function sendMorningEmail(send, now) {
  const items = needsOwner(await ownerTodayStore.facts());
  if (items.length === 0) return [];
  const { day } = dateToIstDayHour(now);
  const results = [];
  for (const owner of await ownerTodayStore.owners()) {
    results.push(
      await send({
        ...morningMessage(owner, items),
        trigger: 'owner_morning',
        channel: 'email',
        to: owner.email,
        periodKey: `owner:${owner.id}:${day}`,
      }),
    );
  }
  return results;
}
