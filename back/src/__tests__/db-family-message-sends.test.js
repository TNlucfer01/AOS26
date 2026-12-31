// AOS26: the Academy app's Messages list on a real database: whole sends with
// their right counts, however many families they went to, and nothing cut off
// without a word (review card 18).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let academy;
let families;
let app;

const list = async (query = '') => {
  const res = await app.get(`/promote/messages${query}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
/** How many families each send went to, newest first. */
const counts = (rows) => {
  const sends = new Map();
  for (const r of rows) sends.set(r.sendId, (sends.get(r.sendId) ?? 0) + 1);
  return [...sends.values()];
};
/** One send as it is logged: the same words, all in the same moment. */
const log = (trigger, about, students, at) =>
  world.query(
    `INSERT INTO notification_logs
            (academy_id, student_id, trigger, channel, recipient, about, subject, body, status, created_at)
     SELECT $1, id, $2, 'in_app', 'in_app', $3, coalesce($3, 'Your login'), 'text', 'sent', $5
       FROM unnest($4::bigint[]) AS id`,
    [academy, trigger, about, students, at],
  );

before(async () => {
  if (skip) return;
  world = await testWorld('SEND');
  academy = await world.academy({ student_limit: 300 });
  app = world.asAcademy(academy);
  families = await world.students(academy, 250);
  const twelve = families.slice(0, 12);
  await log('assessment_sent', 'Weekly 14', twelve, '2026-12-01T04:30:00Z');
  await log('assessment_reminder', 'Weekly 14', twelve, '2026-12-02T04:30:00Z');
  await log('assessment_reminder', 'Weekly 14', twelve, '2026-12-02T09:30:00Z');
  await log('login_details', null, families.slice(0, 2), '2026-12-02T10:00:00Z');
});
after(() => world?.close());

test(
  'an announcement to 250 families is counted whole, and what came before is still there',
  { skip },
  async () => {
    const sent = await app.post('/announcements', { text: 'Holiday on Friday.' });
    assert.equal(sent.body.sent, 250, JSON.stringify(sent.body));
    const { data, older } = await list();
    assert.equal(data.filter((r) => r.trigger === 'announcement').length, 250);
    assert.ok(
      data.some((r) => r.about === 'Weekly 14'),
      'the older messages are gone from the list',
    );
    assert.deepEqual(
      counts(data),
      [250, 1, 1, 12, 12, 12],
      'two Reminds on one day are two sends, and every login is one',
    );
    assert.equal(older, null);
  },
);

test('the filters look at every message, not only the ones on the screen', { skip }, async () => {
  const kind = await list('?kind=Test%20reminder');
  assert.deepEqual(counts(kind.data), [12, 12]);
  assert.deepEqual(kind.kinds, ['Announcement', 'Login details', 'Test reminder', 'Test sent']);
  // Dec 2 in India starts at 18:30 on Dec 1 UTC.
  const from = await list('?from=2026-12-02&kind=Test%20sent');
  assert.deepEqual(from.data, []);
  assert.deepEqual(counts((await list('?search=weekly')).data), [12, 12, 12]);
  assert.equal((await app.get('/promote/messages?from=friday')).status, 400);
});

test('a longer list comes in parts that never cut a send', { skip }, async () => {
  for (const text of ['Second.', 'Third.']) await app.post('/announcements', { text });
  const first = await list();
  assert.deepEqual(counts(first.data), [250, 250]);
  const rest = await list(`?olderThan=${first.older}`);
  assert.deepEqual(counts(rest.data), [250, 1, 1, 12, 12, 12]);
  assert.equal(rest.older, null);
  const one = await list(`?studentId=${families[0]}`);
  assert.equal(one.data.length, 7, 'one student: every message about them');
});
