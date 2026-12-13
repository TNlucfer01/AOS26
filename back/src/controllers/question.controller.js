// AOS26: M08 question bank (owner only).
//
//   GET    /api/owner/questions/levels             each level and how many it has
//   GET    /api/owner/questions?level=&type=&search=   one level's questions
//   POST   /api/owner/questions                    add a question ("Save & next")
//   PUT    /api/owner/questions/:id                edit
//   DELETE /api/owner/questions/:id                delete (the deleted question is
//                                                  sent back so the page can Undo)
//
// Rules from the Figma (11 Dec):
//  - Addition is in columns: 2 to 20 numbers, a minus number subtracts.
//  - Multiply and divide are always 2 numbers.
//  - The answer is typed by the owner (D-37) and must match the sum, so a
//    typing mistake can't reach a student.
//  - Every level is 100 questions in 10 minutes; there are no per-level settings.

import { AppError } from '../utils/httpError.js';
import { idParam } from '../utils/validate.js';
import { questionStore } from '../models/question.model.js';
import { LEVEL_RULES, LEVELS, QUESTION_TYPES, levelName, questionInput } from '../services/question.rules.js';

// Kept so older imports still work; the rules live in services/question.rules.js.
export { computeAnswer, LEVEL_RULES, QUESTION_TYPES } from '../services/question.rules.js';

export function questionOut(row) {
  return {
    id: Number(row.id),
    level: row.level,
    type: row.type,
    numbers: row.numbers.map(Number),
    answer: Number(row.answer),
    createdAt: row.created_at,
  };
}

export async function listLevels(req, res) {
  const counts = await questionStore.levelCounts();
  const byLevel = Object.fromEntries(counts.map((c) => [c.level, c]));
  res.json({
    rules: LEVEL_RULES,
    levels: LEVELS.map((level) => ({
      level,
      name: levelName(level),
      total: byLevel[level]?.total ?? 0,
      addSub: byLevel[level]?.add_sub ?? 0,
      multiply: byLevel[level]?.multiply ?? 0,
      divide: byLevel[level]?.divide ?? 0,
    })),
  });
}

export async function listQuestions(req, res) {
  const level = Number(req.query.level);
  if (!LEVELS.includes(level)) throw new AppError(400, 'REQUIRED', 'Choose a level.', 'level');
  const type = QUESTION_TYPES.includes(req.query.type) ? req.query.type : undefined;
  const search =
    typeof req.query.search === 'string' && /^-?\d{1,10}(\.\d{1,4})?$/.test(req.query.search.trim())
      ? req.query.search.trim()
      : undefined;
  const rows = await questionStore.list(level, { type, search });
  res.json({ level, name: levelName(level), questions: rows.map(questionOut) });
}

async function assertNotSame(q, exceptId = null) {
  if (await questionStore.findSame(q, exceptId)) {
    throw new AppError(409, 'DUPLICATE', 'This question is already in this level.', 'numbers');
  }
}

export async function createQuestion(req, res) {
  const q = questionInput(req.body);
  await assertNotSame(q);
  res.status(201).json({ question: questionOut(await questionStore.create(q)) });
}

export async function updateQuestion(req, res) {
  const id = idParam(req.params.id, 'question');
  const q = questionInput(req.body);
  await assertNotSame(q, id);
  res.json({ question: questionOut(await questionStore.update(id, q)) });
}

export async function deleteQuestion(req, res) {
  const removed = await questionStore.remove(idParam(req.params.id, 'question'));
  if (!removed) throw new AppError(404, 'NOT_FOUND', 'No such question.');
  // Sent back so the page's Undo can add it again.
  res.json({ question: questionOut(removed) });
}
