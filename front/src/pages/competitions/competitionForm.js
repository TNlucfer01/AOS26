// AOS26: the boxes of New competition and Edit competition -> the API's body.
import { fromBoxes } from '../../lib/dates.js';
import { inputToPaise } from '../../lib/money.js';

/**
 * Finds every empty box at once: the server names only the first one. Whether
 * a number or a time is allowed stays the server's answer.
 * @returns {[object, Record<string, string>]} the body and any box errors
 */
export function competitionToBody(form) {
  const found = {};
  if (!form.name.trim()) found.name = 'Enter a competition name.';
  if (!form.questionCount.trim()) found.questionCount = 'Enter how many questions.';
  if (!form.timeLimitMinutes.trim()) found.timeLimitMinutes = 'Enter the time limit.';
  if (!form.examDay) found.examDay = 'Choose the exam day.';
  if (!form.seats.trim()) found.seats = 'Enter how many seats.';
  const feePerStudentPaise = inputToPaise(form.feeRupees);
  if (feePerStudentPaise === null) {
    found.feePerStudentPaise = 'Enter a valid fee in rupees (0 for free).';
  }
  // When results go out (D-104): by themselves at a set time, or null, the owner decides.
  const timed = form.release === 'timed';
  if (timed && !form.releaseDay) found.releaseDay = 'Enter the date.';
  if (timed && !form.releaseTime) found.releaseTime = 'Enter the time.';
  const resultsReleaseAt =
    timed && form.releaseDay && form.releaseTime ? fromBoxes(form.releaseDay, form.releaseTime) : null;
  const body = {
    name: form.name,
    description: form.description,
    questionCount: Number(form.questionCount),
    examDay: form.examDay,
    fromHour: Number(form.fromHour),
    toHour: Number(form.toHour),
    timeLimitMinutes: Number(form.timeLimitMinutes),
    seats: Number(form.seats),
    feePerStudentPaise,
    resultsReleaseAt,
  };
  return [body, found];
}
