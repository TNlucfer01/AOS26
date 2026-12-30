// AOS26: the competition a page is about, or "No such competition."

import { AppError } from '../utils/httpError.js';
import { competitionStore } from '../models/competition.model.js';

export async function competitionOr404(id) {
  const c = await competitionStore.findById(id);
  if (!c) throw new AppError(404, 'NOT_FOUND', 'No such competition.');
  return c;
}
