// AOS26: how a student group is doing (D-96): the average of the last 30 days
// against the 30 days before, and tests taken and missed. Pure: the rows come
// from models/studentGroup.model.js, and the clock is passed in.

import { AppError } from '../utils/httpError.js';
import { levelName } from './question.rules.js';
import { STUDENT_STATUS_WORDS, wordsFor } from './words.js';

export const GROUP_DAYS = 30;
const MAX_NAME = 40;
const DAY_MS = 864e5;

function studentIdsIn(body, field) {
  const raw = body[field] ?? [];
  const ids = Array.isArray(raw) ? [...new Set(raw.map(Number))] : [NaN];
  if (ids.some((id) => !Number.isSafeInteger(id) || id < 1)) {
    throw new AppError(400, 'INVALID', 'Choose students from the list.', field);
  }
  return ids;
}

function groupName(body) {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) throw new AppError(400, 'REQUIRED', 'Give the group a name.', 'name');
  if (name.length > MAX_NAME) {
    throw new AppError(400, 'TOO_LONG', `Keep the name under ${MAX_NAME + 1} letters.`, 'name');
  }
  return name;
}

/** { name, studentIds } as New group sends them. A group may start empty. */
export function groupInput(body) {
  return { name: groupName(body), studentIds: studentIdsIn(body, 'studentIds') };
}

/**
 * Edit group: { name, addStudentIds, removeStudentIds }, so a form opened a
 * while ago changes only what was changed in it. An older app sends
 * { name, studentIds }: exactly these students.
 */
export function groupChanges(body) {
  if (body?.studentIds !== undefined) return groupInput(body);
  return {
    name: groupName(body),
    add: studentIdsIn(body ?? {}, 'addStudentIds'),
    remove: studentIdsIn(body ?? {}, 'removeStudentIds'),
  };
}

function averageOf(tests) {
  const marks = tests.filter((t) => t.taken && t.accuracy !== null).map((t) => Number(t.accuracy));
  return marks.length ? Math.round(marks.reduce((sum, m) => sum + m, 0) / marks.length) : null;
}

/** How these tests went: this period, and the average of the one before. */
export function howTheyDo(tests, now) {
  const start = now.getTime() - GROUP_DAYS * DAY_MS;
  const recent = tests.filter((t) => new Date(t.happened_at).getTime() >= start);
  const before = tests.filter((t) => new Date(t.happened_at).getTime() < start);
  return {
    averagePercent: averageOf(recent),
    beforePercent: averageOf(before),
    taken: recent.filter((t) => t.taken).length,
    missed: recent.filter((t) => !t.taken).length,
  };
}

function groupsById(rows) {
  const map = new Map();
  for (const r of rows) {
    if (r.group_id === null) continue;
    const id = Number(r.group_id);
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(r);
  }
  return map;
}

/** The body of GET /api/academy/groups: the groups, and who can be in one. */
export function groupsOut({ groups, students, tests, now }) {
  const members = groupsById(students);
  const done = groupsById(tests);
  return {
    days: GROUP_DAYS,
    groups: groups.map((g) => ({
      id: Number(g.id),
      name: g.name,
      students: (members.get(Number(g.id)) ?? []).length,
      ...howTheyDo(done.get(Number(g.id)) ?? [], now),
    })),
    students: students.map((s) => ({
      id: Number(s.id),
      name: s.name,
      rollNo: s.roll_no,
      level: Number(s.level),
      levelName: levelName(Number(s.level)),
      groupId: s.group_id === null ? null : Number(s.group_id),
    })),
  };
}

/** The body of GET /api/academy/groups/:id: its students, the lowest average first. */
export function groupOut({ group, students, tests, now }) {
  const id = Number(group.id);
  const mine = tests.filter((t) => Number(t.group_id) === id);
  const rows = students
    .filter((s) => s.group_id !== null && Number(s.group_id) === id)
    .map((s) => ({
      id: Number(s.id),
      name: s.name,
      levelName: levelName(Number(s.level)),
      status: s.status,
      statusWords: wordsFor(STUDENT_STATUS_WORDS, s.status),
      ...howTheyDo(
        mine.filter((t) => Number(t.student_id) === Number(s.id)),
        now,
      ),
    }));
  // Somebody with no marks yet comes last: there is nothing to look at.
  rows.sort(
    (a, b) =>
      (a.averagePercent ?? 101) - (b.averagePercent ?? 101) ||
      b.missed - a.missed ||
      a.name.localeCompare(b.name) ||
      a.id - b.id,
  );
  return { days: GROUP_DAYS, id, name: group.name, ...howTheyDo(mine, now), students: rows };
}
