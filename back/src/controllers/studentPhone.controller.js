// AOS26: which phones get this student's alerts (student app #20).
//
//   PUT /api/student/phone { token } -> { ok }
//       (token = the phone's Firebase token; the app sends it each time it opens)
//
// A phone belongs to one student: another child's login moves it. There is no
// route to remove one: on Log out the app ends the token at Google, and the
// next alert to it is refused, which removes it (services/inApp.service.js).

import { studentOf } from '../middlewares/auth.js';
import { inboxStore } from '../models/inbox.model.js';
import { requiredText } from '../utils/validate.js';

export async function registerPhone(req, res) {
  const token = requiredText(req.body?.token, 'token', { label: 'Token', max: 4096 });
  await inboxStore.addDeviceToken(studentOf(req), token);
  res.json({ ok: true });
}
