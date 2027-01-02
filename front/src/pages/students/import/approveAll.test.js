// AOS26: approving many students from the website, a few in each call (D-90).
import test from 'node:test';
import assert from 'node:assert/strict';
import { approveAll } from './approveAll.js';

const students = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `Kid ${i + 1}` }));
const yes = (id) => ({ id, ok: true, sent: [{ status: 'sent', words: 'Email sent.' }] });
const no = (id, code, message) => ({ id, ok: false, code, message });

test('sends 5 at a time, in order, and says how far it is', async () => {
  const calls = [];
  const progress = [];
  const { done, stopped } = await approveAll(students, {
    approve: async (ids) => {
      calls.push(ids);
      return ids.map(yes);
    },
    onProgress: (d) => progress.push(d.length),
  });
  assert.deepEqual(calls, [
    [1, 2, 3, 4, 5],
    [6, 7, 8, 9, 10],
    [11, 12],
  ]);
  assert.deepEqual(progress, [5, 10, 12]);
  assert.equal(stopped, null);
  assert.ok(done.every((d) => d.approved && d.words === null));
});

test('a call that fails stops it, and it can go on from there', async () => {
  let online = true;
  const approve = async (ids) => {
    if (!online) throw new Error("Can't reach the server.");
    online = false;
    return ids.map(yes);
  };
  const first = await approveAll(students, { approve });
  assert.equal(first.done.length, 5);
  assert.equal(first.stopped, "Can't reach the server.");

  const rest = await approveAll(students, { approve: async (ids) => ids.map(yes), done: first.done });
  assert.deepEqual(
    rest.done.map((d) => d.student.id),
    students.map((s) => s.id),
  );
  assert.equal(rest.stopped, null);
});

test('the plan ends part way: it stops and counts nobody it refused', async () => {
  const { done, stopped } = await approveAll(students, {
    approve: async (ids) => ids.map((id) => (id <= 7 ? yes(id) : no(id, 'NOT_ACTIVE', 'Its plan ended.'))),
  });
  assert.equal(done.length, 7);
  assert.equal(stopped, 'Its plan ended.');
});

test('says whose login did not go and who was refused; a lost answer is not a refusal', async () => {
  const answers = {
    1: { id: 1, ok: true, sent: [{ status: 'failed', words: 'Email not sent.' }] },
    2: no(2, 'STUDENT_DETAILS_MISSING', 'Needs a phone number.'),
    3: no(3, 'ALREADY_APPROVED', 'Kid 3 is already approved.'),
  };
  const { done } = await approveAll(students.slice(0, 3), {
    approve: async (ids) => ids.map((id) => answers[id]),
  });
  assert.deepEqual(
    done.map((d) => [d.approved, d.words]),
    [
      [true, 'Email not sent.'],
      [false, 'Needs a phone number.'],
      [true, null],
    ],
  );
});

test('a login that went by WhatsApp needs nobody, even when its email failed', async () => {
  const email = { status: 'failed', words: 'Email not sent.' };
  const answers = {
    1: { id: 1, ok: true, sent: [email, { status: 'sent', words: 'WhatsApp sent.' }] },
    2: { id: 2, ok: true, sent: [email, { status: 'failed', words: 'WhatsApp not sent.' }] },
  };
  const { done } = await approveAll(students.slice(0, 2), {
    approve: async (ids) => ids.map((id) => answers[id]),
  });
  assert.deepEqual(
    done.map((d) => d.words),
    [null, 'Email not sent. WhatsApp not sent.'],
  );
});

test('closing the page stops after the call under way', async () => {
  let calls = 0;
  await approveAll(students, {
    approve: async (ids) => {
      calls += 1;
      return ids.map(yes);
    },
    isClosed: () => calls > 0,
  });
  assert.equal(calls, 1);
});

test('several academies: one call is for one of them, and an ended plan stops only its own', async () => {
  const of = (academyId, ids) => ids.map((id) => ({ id, academyId, name: `S${id}` }));
  const calls = [];
  const { done, stopped } = await approveAll(
    [...of(7, [1, 2]), ...of(8, [3, 4, 5, 6, 9, 10]), ...of(9, [11])],
    {
      approve: async (ids, academyId) => {
        calls.push([academyId, ids]);
        return ids.map((id) =>
          academyId === 8
            ? { id, ok: false, code: 'NOT_ACTIVE', message: 'Plan ended.' }
            : { id, ok: true, sent: [{ status: 'sent' }] },
        );
      },
    },
  );
  assert.deepEqual(calls, [
    [7, [1, 2]],
    [8, [3, 4, 5, 6, 9]],
    [9, [11]],
  ]);
  assert.equal(stopped, null);
  assert.deepEqual(
    done.map((d) => [d.student.id, d.approved, d.words]),
    [
      [1, true, null],
      [2, true, null],
      ...[3, 4, 5, 6, 9, 10].map((id) => [id, false, 'Plan ended.']),
      [11, true, null],
    ],
  );
});
