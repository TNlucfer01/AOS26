// AOS26: the test world: one place that makes an Owner, an Academy, students
// and a Competition for the database tests, and calls the API as each of them.
//
//   const world = await testWorld('ARC'); // a tag for this file's rows
//   const academy = await world.academy({ student_limit: 1 });
//   const [anu, ravi] = await world.students(academy, 2, { level: 3 });
//   const res = await world.asAcademy(academy).post('/assessments', { name });
//
// Every row is one the real app could have made, with values no other test
// uses. The logins are real ones: nothing about sessions is swapped out, and
// every password was last changed long ago, so a test may use a fake clock.
// Any column can be given another value by its name in the database.
//
// Start a new database test from here. When a column becomes required, this is
// the one file to change. Older tests move over when they are touched.

import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import request from 'supertest';

/** Pass as { skip } to every database test: `npm run test:db` turns them on. */
export const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';

const LONG_AGO = '2026-01-01T00:00:00Z';
const DAY = 864e5;
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const daysFromNow = (days) => new Date(Date.now() + days * DAY).toISOString();

export async function testWorld(tag) {
  const { query, pool } = await import('../../config/db.js');
  const { createApp } = await import('../../app.js');
  const { signToken } = await import('../../middlewares/auth.js');
  const { memoryTransport, useTransports } = await import('../../services/transport.js');

  // Nothing is ever really sent; what would have been is in messages.<way>.sent.
  const messages = { email: memoryTransport(), whatsapp: memoryTransport(), in_app: memoryTransport() };
  useTransports(messages);
  const app = createApp();

  // GitHub runs every file against one database, so each file has its own stamp.
  const stamp = `${tag}${randomInt(1e7, 1e8)}`;
  let made = 0;
  const next = () => `${stamp}-${(made += 1)}`;
  const phone = () => `9${String(randomInt(0, 1e9)).padStart(9, '0')}`;

  /** Adds one row and gives back its id. */
  async function insert(table, row) {
    const columns = Object.keys(row);
    const { rows } = await query(
      `INSERT INTO ${table} (${columns.join(', ')})
       VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(row),
    );
    return rows[0].id;
  }

  /** get, post, put, patch and delete, signed in with this token. */
  function api(prefix, token) {
    const call = (method) => (path, body) => {
      const req = request(app)[method](`${prefix}${path}`).set('Authorization', `Bearer ${token}`);
      return body === undefined ? req : req.send(body);
    };
    return Object.fromEntries(METHODS.map((method) => [method, call(method)]));
  }

  const world = {
    app,
    stamp,
    query,
    messages,
    insert,

    /** An Owner's id. */
    owner: () =>
      insert('owners', {
        name: 'Test owner',
        email: `${next()}@test.local`.toLowerCase(),
        password_hash: 'x',
        password_changed_at: LONG_AGO,
      }),

    /** An active Academy with 30 days left, 100 Assessment Credits and room for 100 students. */
    academy: async (columns = {}) =>
      Number(
        await insert('academies', {
          name: `Academy ${next()}`,
          owner_name: 'Ravi',
          phone: phone(),
          email: `${next()}@test.local`.toLowerCase(),
          status: 'active',
          plan_ends_at: daysFromNow(30),
          student_limit: 100,
          credits_total: 100,
          password_changed_at: LONG_AGO,
          ...columns,
        }),
      ),

    /** An active Level 2 student, every box of the form filled in, who can sign in with their roll number. */
    student: async (academyId, columns = {}) => {
      const roll = next();
      return Number(
        await insert('students', {
          academy_id: academyId,
          name: 'Anu Kumar',
          father_name: 'Kumar',
          mother_name: 'Devi',
          parent_phone: phone(),
          whatsapp: phone(),
          level: 2,
          roll_no: roll,
          login_username: roll,
          status: 'active',
          email: `${roll}@test.local`.toLowerCase(),
          password_changed_at: LONG_AGO,
          ...columns,
        }),
      );
    },

    /** `count` students alike. */
    students: async (academyId, count, columns = {}) => {
      const ids = [];
      for (let i = 0; i < count; i += 1) ids.push(await world.student(academyId, columns));
      return ids;
    },

    /** Makes sure the Question Bank has at least one add and subtract sum for these Levels (or all). */
    questions: async (levels) => {
      const { LEVELS } = await import('../../services/question.rules.js');
      for (const level of levels ?? LEVELS) {
        await query(
          `INSERT INTO questions (level, type, numbers, answer)
           SELECT $1::smallint, 'add_sub', ARRAY[1, 2]::numeric[], 3
            WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = $1 AND type = 'add_sub')`,
          [level],
        );
      }
    },

    /**
     * A Competition three days from now, 10 to 12, open for registration: made
     * by the Owner through the API, so it follows every rule. Gives its id.
     */
    competition: async (ownerId, fields = {}) => {
      await world.questions();
      const owner = world.asOwner(ownerId);
      const created = await owner.post('/competitions', {
        name: `Cup ${next()}`,
        questionCount: 1,
        examDay: new Date(Date.now() + 3 * DAY + 5.5 * 3600e3).toISOString().slice(0, 10),
        fromHour: 10,
        toHour: 12,
        timeLimitMinutes: 30,
        seats: 50,
        feePerStudentPaise: 11800,
        ...fields,
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const { id } = created.body.competition;
      const opened = await owner.post(`/competitions/${id}/open`);
      assert.equal(opened.status, 200, JSON.stringify(opened.body));
      return id;
    },

    asOwner: (ownerId) => api('/api/owner', signToken({ sub: ownerId, role: 'owner' })),
    asAcademy: (academyId) =>
      api('/api/academy', signToken({ sub: String(academyId), role: 'academy', academyId }, null)),
    asStudent: (academyId, studentId) =>
      api('/api/student', signToken({ sub: String(studentId), role: 'student', academyId, studentId }, null)),

    /** Call this in after(). */
    close: () => pool.end(),
  };
  return world;
}
