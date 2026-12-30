// AOS26: the Student lifecycle module on a real database (spec #55, ticket #57, D-72).
// Email goes through the in-memory transport, so nothing is really sent.
// Runs on a real Postgres or in-memory PGlite (npm run test:db). Skipped unless AOS26_DB_TEST=1.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';

let query;
let pool;
const stamp = (Date.now() % 1_000_000) + 11;

after(async () => pool?.end());

async function rejects(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code, err.message);
    return true;
  });
}

test('student lifecycle: approve, delete guard and its reason', { skip }, async (t) => {
  ({ query, pool } = await import('../config/db.js'));
  const life = await import('../services/student.lifecycle.js');
  const { studentStore } = await import('../models/student.model.js');

  const addAcademy = async (tag, planEnds) =>
    Number(
      (
        await query(
          `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
           VALUES ($1, 'Ravi', $2, $3, 'active', $4) RETURNING id`,
          [
            `Life ${tag} ${stamp}`,
            `6${String(stamp).padStart(8, '4')}${tag === 'run' ? 1 : 2}`,
            `life${tag}${stamp}@test.local`,
            planEnds,
          ],
        )
      ).rows[0].id,
    );
  const running = await addAcademy('run', new Date(Date.now() + 30 * 864e5));
  const expired = await addAcademy('old', new Date(Date.now() - 864e5));
  const addStudent = async (academyId, name, roll, status) =>
    Number(
      (
        await query(
          `INSERT INTO students (academy_id, name, level, roll_no, status, email, parent_phone)
           VALUES ($1, $2, 1, $3, $4, $5, '9876543210') RETURNING id`,
          [academyId, name, roll, status, `${roll.toLowerCase()}@test.local`],
        )
      ).rows[0].id,
    );

  await t.test('approve saves the status and the login together', async () => {
    const id = await addStudent(running, 'Asha', `LF${stamp}A`, 'waiting_approval');
    const { student, login } = await life.approveStudent(id, await studentStore.findById(id));
    assert.equal(student.status, 'active');
    assert.equal(login.username, `LF${stamp}A`);
    const { rows } = await query(`SELECT login_username, password_hash FROM students WHERE id = $1`, [id]);
    assert.equal(rows[0].login_username, login.username);
    assert.ok(rows[0].password_hash);
    await rejects(life.approveStudent(id, student), 'INVALID_STATUS');
  });

  await t.test('Send login only works on an active student, and changes nothing when refused', async () => {
    const saved = async (id) =>
      (await query(`SELECT login_username, password_hash FROM students WHERE id = $1`, [id])).rows[0];
    const waiting = await addStudent(running, 'Meena', `LF${stamp}F`, 'waiting_approval');
    const archived = await addStudent(running, 'Mala', `LF${stamp}G`, 'active');
    await life.archiveStudent(archived);
    for (const [id, code] of [
      [waiting, 'NOT_APPROVED'],
      [archived, 'STUDENT_ARCHIVED'],
    ]) {
      await rejects(life.giveNewLogin(await studentStore.findById(id), []), code);
      assert.deepEqual(await saved(id), { login_username: null, password_hash: null });
    }
    const id = await addStudent(running, 'Nila', `LF${stamp}H`, 'active');
    const login = await life.giveNewLogin(await studentStore.findById(id), []);
    assert.ok(login.password);
    assert.ok((await saved(id)).password_hash);
  });

  await t.test('approve keeps the student active with a login when the email fails', async () => {
    const { memoryTransport, useTransports } = await import('../services/transport.js');
    const undo = useTransports({
      email: memoryTransport({ fail: 'Resend refused the email (HTTP 500): test failure' }),
    });
    try {
      const id = await addStudent(running, 'Devi', `LF${stamp}E`, 'waiting_approval');
      const { student, login } = await life.approveStudent(id, await studentStore.findById(id));
      assert.equal(student.status, 'active');
      assert.deepEqual(
        login.sent.map((s) => [s.channel, s.status]),
        [['email', 'failed']],
      );
      assert.match(login.sent[0].error, /test failure/);
      const { rows } = await query(
        `SELECT status, login_username, password_hash FROM students WHERE id = $1`,
        [id],
      );
      assert.equal(rows[0].status, 'active');
      assert.equal(rows[0].login_username, login.username);
      assert.ok(rows[0].password_hash);
      const log = await query(
        `SELECT status FROM notification_logs WHERE student_id = $1 AND trigger = 'login_details'`,
        [id],
      );
      assert.deepEqual(
        log.rows.map((r) => r.status),
        ['failed'],
      );
    } finally {
      undo();
    }
  });

  await t.test('approve sends the login by WhatsApp while email is not set up (D-93)', async () => {
    const { memoryTransport, useTransports } = await import('../services/transport.js');
    const whatsapp = memoryTransport();
    const undo = useTransports({ email: memoryTransport({ ready: false }), whatsapp });
    try {
      const id = await addStudent(running, 'Hema', `LF${stamp}W`, 'waiting_approval');
      const { login } = await life.approveStudent(id, await studentStore.findById(id));
      assert.deepEqual(
        login.sent.map((s) => [s.channel, s.to, s.status]),
        [['whatsapp', '9876543210', 'sent']],
        "the parent's phone, with no WhatsApp number saved",
      );
      assert.equal(whatsapp.sent.length, 1);
    } finally {
      undo();
    }
  });

  await t.test('an expired academy cannot approve, and nothing is saved', async () => {
    const id = await addStudent(expired, 'Bala', `LF${stamp}B`, 'waiting_approval');
    await rejects(life.approveStudent(id, await studentStore.findById(id)), 'NOT_ACTIVE');
    const { rows } = await query(`SELECT status, login_username FROM students WHERE id = $1`, [id]);
    assert.equal(rows[0].status, 'waiting_approval');
    assert.equal(rows[0].login_username, null);
  });

  await t.test('a student with an assessment attempt cannot be deleted, with the reason', async () => {
    const id = await addStudent(running, 'Chitra', `LF${stamp}C`, 'active');
    const assessment = (
      await query(
        `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts, status)
         VALUES ($1, $2, 'Life test', '{1}', 10, '{"add_sub": 5}', 'sent') RETURNING id`,
        [running, `LF${stamp}`],
      )
    ).rows[0].id;
    await query(
      `INSERT INTO attempts (assessment_id, student_id, academy_id, status) VALUES ($1, $2, $3, 'assigned')`,
      [assessment, id, running],
    );
    const decision = await life.deleteDecision(id);
    assert.equal(decision.ok, false);
    assert.equal(decision.reason, 'Cannot delete this student because they have taken tests.');
    await rejects(life.removeStudent(id), 'STUDENT_HAS_HISTORY');
    const { rows } = await query(`SELECT id FROM students WHERE id = $1`, [id]);
    assert.equal(rows.length, 1);
  });

  await t.test('a blank father name sorts last both ways on the Students list (D-80)', async () => {
    const blank = await addStudent(running, 'Blank Father', `LF${stamp}S1`, 'active');
    const named = await addStudent(running, 'Named Father', `LF${stamp}S2`, 'active');
    await query(`UPDATE students SET father_name = '' WHERE id = $1`, [blank]);
    await query(`UPDATE students SET father_name = 'Kumar' WHERE id = $1`, [named]);
    for (const dir of ['asc', 'desc']) {
      const { rows } = await studentStore.list({ academyId: running, sort: { key: 'father', dir } });
      const ids = rows.map((r) => Number(r.id)).filter((id) => id === blank || id === named);
      assert.deepEqual(ids, [named, blank], `blank should be last when sorting ${dir}`);
    }
  });

  await t.test("countByStatus counts only that academy's students, by status (A-07)", async () => {
    const before = await studentStore.countByStatus(running);
    const otherBefore = await studentStore.countByStatus(expired);
    await addStudent(running, 'Count Wait', `LF${stamp}C1`, 'waiting_approval');
    await addStudent(running, 'Count Active', `LF${stamp}C2`, 'active');
    const after = await studentStore.countByStatus(running);
    assert.equal(after.waiting_approval, (before.waiting_approval ?? 0) + 1);
    assert.equal(after.active, (before.active ?? 0) + 1);
    assert.deepEqual(await studentStore.countByStatus(expired), otherBefore);
  });

  await t.test('countByLevel counts each level, archived left out (#126)', async () => {
    const before = await studentStore.countByLevel(running);
    const otherBefore = await studentStore.countByLevel(expired);
    await addStudent(running, 'Level Wait', `LF${stamp}L1`, 'waiting_approval');
    const old = await addStudent(running, 'Level Old', `LF${stamp}L2`, 'active');
    await query(`UPDATE students SET status = 'archived', archived_at = now() WHERE id = $1`, [old]);
    const after = await studentStore.countByLevel(running);
    const total = (c) => Object.values(c).reduce((a, b) => a + b, 0);
    assert.equal(total(after), total(before) + 1, 'the archived one is not counted');
    assert.deepEqual(await studentStore.countByLevel(expired), otherBefore);
  });

  await t.test('a student with no history is deleted, even in an expired academy', async () => {
    const id = await addStudent(expired, 'Dev', `LF${stamp}D`, 'active');
    assert.deepEqual(await life.deleteDecision(id), { ok: true });
    await life.removeStudent(id);
    const { rows } = await query(`SELECT id FROM students WHERE id = $1`, [id]);
    assert.equal(rows.length, 0);
    await rejects(life.removeStudent(id), 'NOT_FOUND');
  });
});

test('canDelete names both kinds of history', { skip }, () => {
  return import('../services/student.lifecycle.js').then(({ canDelete }) => {
    assert.deepEqual(canDelete({ hasAttempts: false, hasRegistrations: false }), { ok: true });
    assert.equal(
      canDelete({ hasAttempts: true, hasRegistrations: true }).reason,
      'Cannot delete this student because they have taken tests and competition registrations.',
    );
  });
});
