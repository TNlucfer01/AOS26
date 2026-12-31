// AOS26: Pure level and question rules (no HTTP, no SQL).
//
// One home for what a level is and what makes a question valid, so the
// question bank, students, competitions and the seeder all agree.
// Before this file the rules lived in two controllers, and models and utils
// imported controllers to reach them.
//
//  - Levels: 0 = Pre-level, then Level 1 to Level 8 (Figma question bank).
//  - Every level is 100 questions in 10 minutes; no per-level settings.
//  - Decimals (up to 2 places) are allowed only in Level 8 add/subtract.

import { AppError } from '../utils/httpError.js';

export const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
export const levelName = (level) => (level === 0 ? 'Pre-level' : `Level ${level}`);

/** True for a level the system knows (0 to 8). */
export const isLevel = (level) => LEVELS.includes(level);

export const QUESTION_TYPES = ['add_sub', 'multiply', 'divide'];
export const LEVEL_RULES = { questions: 100, minutes: 10 };
const MAX_NUMBER = 999_999_999;

function isValidOperand(n, allowDecimal) {
  if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > MAX_NUMBER) return false;
  if (!allowDecimal) return Number.isInteger(n);
  // Not n * 100: 1234567.89 * 100 is 123456788.99999999.
  return Number(n.toFixed(2)) === n;
}

function numbersInput(type, numbers, level) {
  const allowDecimal = level === 8 && type === 'add_sub';
  const ok =
    Array.isArray(numbers) &&
    numbers.every((n) => isValidOperand(n, allowDecimal)) &&
    (type === 'add_sub' ? numbers.length >= 2 && numbers.length <= 20 : numbers.length === 2);
  if (!ok) {
    throw new AppError(
      400,
      'INVALID',
      type === 'add_sub'
        ? allowDecimal
          ? 'Enter 2 to 20 numbers (up to 2 decimal places).'
          : 'Enter 2 to 20 whole numbers.'
        : 'Enter exactly 2 whole numbers.',
      'numbers',
    );
  }
  if (type === 'divide' && numbers[1] === 0)
    throw new AppError(400, 'INVALID', "You can't divide by 0.", 'numbers');
  return numbers;
}

/** The right answer, rounded to 4 decimals (the answer column's size). */
export function computeAnswer(type, numbers) {
  let value;
  if (type === 'add_sub') value = numbers.reduce((sum, n) => sum + n, 0);
  else if (type === 'multiply') value = numbers[0] * numbers[1];
  else value = numbers[0] / numbers[1];
  return Math.round(value * 10_000) / 10_000;
}

/** Is this answer right? Answers may have decimals, so allow a tiny rounding gap. */
export function isCorrectAnswer(given, right) {
  return Math.abs(Number(given) - Number(right)) <= 0.00005;
}

const MAX_TYPED = 999_999_999; // the number pad takes 9 digits before the point

/**
 * Why a student can't type this answer on the app's number pad, or null. It has
 * no minus key, and a point key only in Level 8.
 */
function cantType(answer, level) {
  if (answer < 0) return "Students can't type an answer below 0.";
  if (Math.trunc(answer) > MAX_TYPED) return "Students can't type an answer of more than 9 digits.";
  if (level !== 8 && !Number.isInteger(answer)) return 'Only Level 8 answers can have decimals.';
  return null;
}

/** Checks an owner's question and returns it with the exact answer. */
export function questionInput(b = {}) {
  if (!isLevel(b.level)) throw new AppError(400, 'REQUIRED', 'Choose a level.', 'level');
  if (!QUESTION_TYPES.includes(b.type))
    throw new AppError(400, 'REQUIRED', 'Choose a question type.', 'type');
  const numbers = numbersInput(b.type, b.numbers, b.level);
  const answer = Number(b.answer);
  if (b.answer === undefined || b.answer === null || b.answer === '' || !Number.isFinite(answer)) {
    throw new AppError(400, 'REQUIRED', 'Enter the answer.', 'answer');
  }
  const right = computeAnswer(b.type, numbers);
  if (!isCorrectAnswer(answer, right)) {
    throw new AppError(
      400,
      'WRONG_ANSWER',
      `The answer doesn't match the sum. It should be ${right}.`,
      'answer',
    );
  }
  const reason = cantType(right, b.level);
  if (reason) {
    throw new AppError(400, 'CANT_BE_TYPED', `The answer is ${right}. ${reason} Change the sum.`, 'numbers');
  }
  return { level: b.level, type: b.type, numbers, answer: right };
}

const MAX_ANSWER = 9_999_999_999; // the answer column's size

/** Whether the app may send this as an answer. */
export const isAnswer = (value) => Number.isFinite(value) && Math.abs(value) <= MAX_ANSWER;
