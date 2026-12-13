// AOS26: M07 students, owner side (Students page and each academy's
// Students tab).
//
//   GET    /api/owner/students?search=&academyId=&level=&page=   the Students table
//   GET    /api/owner/students/export.csv                        the same as CSV
//   POST   /api/owner/students                                   Add student
//   GET    /api/owner/students/:id                               S-14 portfolio: student, results, level history, messages
//   PUT    /api/owner/students/:id                               Edit student
//   DELETE /api/owner/students/:id                               Delete (a real delete, 12 Dec)
//   POST   /api/owner/students/:id/new-login                     Reset password / Send login
//
// Levels: 0 = Pre-level, then Level 1 to Level 8 (Figma question bank).
// The student's username is their roll number (AB10001, ...).

import { AppError } from '../utils/httpError.js';
import { email, idParam, indianMobile, optionalText, requiredText } from '../utils/validate.js';
import { studentStore } from '../models/student.model.js';
import { notificationStore, messageOut } from '../models/notification.model.js';
import { channelsInput, makeLogin, sendLogin } from '../services/login.service.js';
import { sendCsv } from '../utils/csv.js';
import { LEVELS, levelName } from '../services/question.rules.js';

// Kept so older imports still work; the rules live in services/question.rules.js.
export { LEVELS, levelName } from '../services/question.rules.js';

const PAGE_SIZE = 25;

export function studentOut(row) {
  return {
    id: Number(row.id),
    academyId: Number(row.academy_id),
    academyName: row.academy_name,
    name: row.name,
    fatherName: row.father_name,
    motherName: row.mother_name,
    parentPhone: row.parent_phone,
    whatsapp: row.whatsapp,
    email: row.email,
    level: row.level,
    rollNo: row.roll_no,
    username: row.login_username,
    hasLogin: Boolean(row.has_login),
    status: row.status,
    createdAt: row.created_at,
  };
}

function levelInput(value) {
  if (!LEVELS.includes(value)) throw new AppError(400, 'REQUIRED', 'Choose a level.', 'level');
  return value;
}

// A person's name: letters, spaces, dots, apostrophes and hyphens only
// (so "R. K. Priya" and "D'Souza" are fine, "Priya123" is not).
function personName(value, field, label) {
  const text = requiredText(value, field, { label, max: 80 });
  if (!/^[\p{L}][\p{L} .'-]*$/u.test(text)) {
    throw new AppError(400, 'INVALID_NAME', `${label} can only have letters, spaces and . ' -`, field);
  }
  return text;
}

// Every field is required (owner's rule, 12 Dec): nothing is optional.
function studentInput(b = {}) {
  return {
    name: personName(b.name, 'name', "Student's name"),
    fatherName: personName(b.fatherName, 'fatherName', "Father's name"),
    motherName: personName(b.motherName, 'motherName', "Mother's name"),
    parentPhone: indianMobile(b.parentPhone, 'parentPhone'),
    whatsapp: indianMobile(b.whatsapp, 'whatsapp'),
    email: email(b.email, 'email'),
    level: levelInput(b.level),
  };
}

const STUDENT_STATUSES = ['waiting_approval', 'active', 'archived'];

function filters(q) {
  const level = q.level === undefined || q.level === '' ? undefined : Number(q.level);
  return {
    search: typeof q.search === 'string' ? q.search.trim().slice(0, 80) : '',
    academyId: q.academyId ? idParam(q.academyId, 'academy') : undefined,
    level: LEVELS.includes(level) ? level : undefined,
    status: STUDENT_STATUSES.includes(q.status) ? q.status : undefined,
  };
}

async function studentOr404(id) {
  const student = await studentStore.findById(id);
  if (!student) throw new AppError(404, 'NOT_FOUND', 'No such student.');
  return student;
}

/** Makes a new password and sends it; returns what the owner sees once. */
async function giveLogin(student, channels) {
  const login = await makeLogin(student.roll_no);
  await studentStore.setLogin(Number(student.id), login);
  const results = await sendLogin(
    {
      greeting: student.father_name || student.mother_name || student.name,
      label: `${student.name} (${student.academy_name})`,
      email: student.email,
      whatsapp: student.whatsapp ?? student.parent_phone,
      academyId: Number(student.academy_id),
      studentId: Number(student.id),
    },
    login,
    channels,
  );
  return {
    username: login.username,
    password: login.password,
    sent: results.map((r) => ({ channel: r.channel, to: r.to, status: r.status, error: r.error ?? null })),
  };
}

export async function listStudents(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const { rows, total } = await studentStore.list({
    ...filters(req.query),
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  res.json({ students: rows.map(studentOut), total, page, pageSize: PAGE_SIZE });
}

export async function exportStudents(req, res) {
  const { rows } = await studentStore.list(filters(req.query));
  sendCsv(
    res,
    'aos26-students.csv',
    [
      ['Roll no', (r) => r.roll_no],
      ['Name', (r) => r.name],
      ["Father's name", (r) => r.father_name],
      ["Mother's name", (r) => r.mother_name],
      ['Parent contact', (r) => r.parent_phone],
      ['WhatsApp', (r) => r.whatsapp],
      ['Email', (r) => r.email],
      ['Level', (r) => levelName(r.level)],
      ['Academy', (r) => r.academy_name],
      ['Added', (r) => new Date(r.created_at).toISOString().slice(0, 10)],
    ],
    rows,
  );
}

export async function getStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  const student = await studentOr404(id);
  const [history, messages, results, counts] = await Promise.all([
    studentStore.levelHistory(id),
    notificationStore.listForStudent(id),
    studentStore.results(id),
    studentStore.deleteCounts(id),
  ]);
  res.json({
    student: studentOut(student),
    // S-14 portfolio: tests taken, oldest first (for the growth graph).
    results: results.map((r) => ({
      id: Number(r.id),
      assessmentId: Number(r.assessment_id),
      name: r.assessment_name,
      code: r.public_code,
      levels: r.levels,
      takenAt: r.taken_at,
      score: r.score,
      outOf: Number(r.out_of),
      accuracyPercent: r.accuracy_percent === null ? null : Number(r.accuracy_percent),
      timeTakenSeconds: r.time_taken_seconds,
      autoSubmitted: r.status === 'auto_submitted',
    })),
    // What a delete would remove (the delete dialog says it).
    willDelete: {
      results: counts.results,
      openAssessments: counts.open_assessments,
      competitionEntries: counts.competition_entries,
      levelChanges: counts.level_changes,
    },
    levelHistory: history.map((h) => ({
      id: Number(h.id),
      fromLevel: h.from_level,
      toLevel: h.to_level,
      note: h.note,
      createdAt: h.created_at,
    })),
    messages: messages.map(messageOut),
  });
}

export async function createStudent(req, res) {
  const b = req.body ?? {};
  if (!Number.isInteger(b.academyId)) throw new AppError(400, 'REQUIRED', 'Choose an academy.', 'academyId');
  const input = studentInput(b);
  const student = await studentStore.create({ ...input, academyId: b.academyId });
  // Every new student gets a login straight away, shown once to the owner,
  // but it is NOT sent yet (owner's rule, 12 Dec). The owner sends it later
  // with the "Send login" button on the student's row or page.
  const login = await giveLogin(student, []);
  res.status(201).json({ student: studentOut(await studentStore.findById(Number(student.id))), login });
}

export async function updateStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  await studentOr404(id);
  const input = studentInput(req.body);
  const note = optionalText(req.body?.levelNote, 'levelNote', { max: 300 });
  res.json({ student: studentOut(await studentStore.update(id, input, note)) });
}

export async function deleteStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  await studentOr404(id);
  await studentStore.remove(id);
  res.status(204).end();
}

export async function newStudentLogin(req, res) {
  const id = idParam(req.params.id, 'student');
  const student = await studentOr404(id);
  const channels = channelsInput(req.body?.sendBy);
  res.json({ login: await giveLogin(student, channels) });
}

export async function approveStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  const student = await studentStore.setStatus(id, 'active', 'waiting_approval');
  res.json({ student: studentOut(student) });
}

export async function archiveStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  const student = await studentStore.setStatus(id, 'archived', ['active', 'waiting_approval']);
  res.json({ student: studentOut(student) });
}

export async function restoreStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  const student = await studentStore.setStatus(id, 'active', 'archived');
  res.json({ student: studentOut(student) });
}
