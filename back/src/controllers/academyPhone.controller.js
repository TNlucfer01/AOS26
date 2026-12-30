// AOS26: which phones get this academy's Phone alerts (Academy app #186).
//
//   PUT /api/academy/phone { token } -> { ok }
//       (token = the phone's Firebase token; the app sends it again each time it opens)
//
// A phone belongs to one academy: another academy's login moves it. There is no
// route to remove one: on Log out the app ends the token at Google, and the
// next alert to it is refused, which removes it (services/phoneAlert.service.js).

import { academyOf } from '../middlewares/auth.js';
import { academyPhoneStore } from '../models/academyPhone.model.js';
import { requiredText } from '../utils/validate.js';

export async function registerPhone(req, res) {
  const token = requiredText(req.body?.token, 'token', { label: 'Token', max: 4096 });
  await academyPhoneStore.register(academyOf(req), token);
  res.json({ ok: true });
}
