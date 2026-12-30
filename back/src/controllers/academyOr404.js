// AOS26: the academy an Owner's page is about, or "No such academy."

import { AppError } from '../utils/httpError.js';
import { academyStore } from '../models/academy.model.js';

export async function academyOr404(id) {
  const academy = await academyStore.findById(id);
  if (!academy) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  return academy;
}
