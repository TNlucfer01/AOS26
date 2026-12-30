// AOS26: what a list page asks for, read from the address (or a body) in one
// place: the search, the Level, the page and the picked ids (card 16). Sorting
// is in sort.js, a single id in validate.js.

import { AppError } from './httpError.js';
import { pageSizeParam } from './sort.js';
import { idParam } from './validate.js';
import { isLevel } from '../services/question.rules.js';

const MAX_SEARCH = 80;
const isEmpty = (raw) => raw === undefined || raw === null || raw === '';

/** ?search= trimmed, at most 80 characters; '' when nothing was typed. */
export function searchParam(q = {}) {
  return typeof q.search === 'string' ? q.search.trim().slice(0, MAX_SEARCH) : '';
}

/** ?level= 0 (Pre-level) to 8, or undefined for every Level. Any other Level is refused. */
export function levelParam(q = {}) {
  if (isEmpty(q.level)) return undefined;
  const level = Number(q.level);
  if (!isLevel(level)) {
    throw new AppError(400, 'BAD_LEVEL', 'Choose Pre-level or a level from 1 to 8.', 'level');
  }
  return level;
}

/** ?academyId= or undefined for every academy. */
export function academyParam(q = {}) {
  return q.academyId ? idParam(q.academyId, 'academy') : undefined;
}

/** One of the values a pick list offers; anything else means "All". */
export function choiceParam(value, choices) {
  return choices.includes(value) ? value : undefined;
}

/** ?page= and ?pageSize=, with the limit and offset for the store. */
export function pageParams(q = {}, fallback = 25) {
  const page = Math.max(1, Number.parseInt(q.page, 10) || 1);
  const pageSize = pageSizeParam(q, fallback);
  return { page, pageSize, limit: pageSize, offset: (page - 1) * pageSize };
}

/**
 * The ids ticked in a list, each once. Refused with `message` when none is
 * ticked, one is not an id, or there are more than `max`.
 */
export function pickedIds(value, { message, field, max = Infinity }) {
  const ids = Array.isArray(value) ? [...new Set(value.map(Number))] : [];
  if (!ids.length || ids.length > max || ids.some((id) => !Number.isSafeInteger(id) || id < 1)) {
    throw new AppError(400, 'REQUIRED', message, field);
  }
  return ids;
}
