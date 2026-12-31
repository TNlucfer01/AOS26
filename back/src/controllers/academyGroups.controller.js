// AOS26: Academy app student groups (D-96).
//
//   GET    /api/academy/groups      -> { days, groups: [{ id, name, students, averagePercent,
//                                       beforePercent, taken, missed }],
//                                       students: [{ id, name, rollNo, level, levelName, groupId }] }
//     students is everybody who can be in a group, so the app's pickers know
//     each one's group from this one answer.
//   POST   /api/academy/groups      { name, studentIds }  -> { group: { id, name } }
//   GET    /api/academy/groups/:id  -> { group: { days, id, name, averagePercent, beforePercent,
//                                       taken, missed, students: [...] } }, the lowest average first
//   PUT    /api/academy/groups/:id  { name, addStudentIds, removeStudentIds }  -> { group }
//                                   { name, studentIds } from an older app: exactly these students
//   DELETE /api/academy/groups/:id  its students, tests and marks stay
//   PUT    /api/academy/students/:id/group  { groupId: 5 | null }        one student
//
// Groups only sort the academy's students, so they work with an ended plan
// too, like editing a student. A sent test keeps the students it was sent to.

import { AppError } from '../utils/httpError.js';
import { idParam } from '../utils/validate.js';
import { academyOf } from '../middlewares/auth.js';
import { studentGroupStore } from '../models/studentGroup.model.js';
import { GROUP_DAYS, groupChanges, groupInput, groupOut, groupsOut } from '../services/student.groups.js';

async function factsOf(academyId, now) {
  const [groups, students, tests] = await Promise.all([
    studentGroupStore.list(academyId),
    studentGroupStore.students(academyId),
    studentGroupStore.tests(academyId, 2 * GROUP_DAYS), // this period and the one before
  ]);
  return { groups, students, tests, now };
}

const savedOut = (group) => ({ group: { id: Number(group.id), name: group.name } });

export async function listGroups(req, res) {
  res.json(groupsOut(await factsOf(academyOf(req), req.now)));
}

export async function getGroup(req, res) {
  const id = idParam(req.params.id, 'group');
  const facts = await factsOf(academyOf(req), req.now);
  const group = facts.groups.find((g) => Number(g.id) === id);
  if (!group) throw new AppError(404, 'NOT_FOUND', 'No such group.');
  res.json({ group: groupOut({ ...facts, group }) });
}

export async function createGroup(req, res) {
  res.status(201).json(savedOut(await studentGroupStore.create(academyOf(req), groupInput(req.body))));
}

export async function updateGroup(req, res) {
  const id = idParam(req.params.id, 'group');
  res.json(savedOut(await studentGroupStore.update(academyOf(req), id, groupChanges(req.body))));
}

export async function deleteGroup(req, res) {
  await studentGroupStore.remove(academyOf(req), idParam(req.params.id, 'group'));
  res.status(204).end();
}

export async function moveStudentToGroup(req, res) {
  const studentId = idParam(req.params.id, 'student');
  const raw = req.body?.groupId;
  if (raw === undefined) throw new AppError(400, 'REQUIRED', 'Choose a group.', 'groupId');
  const groupId = raw === null ? null : idParam(raw, 'group');
  await studentGroupStore.moveStudent(academyOf(req), studentId, groupId);
  res.json({ groupId });
}
