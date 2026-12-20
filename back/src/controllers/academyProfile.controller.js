// AOS26: Academy app Profile (app ticket #5, A-04).
//
//   GET /api/academy/profile       -> { profile, markitechWhatsapp }
//   GET /api/academy/profile/logo  -> { logoUrl }  (Home header, AD-6)
//
// The academy's own details, read only for now (which fields an academy may
// edit is still open), and the Markitech WhatsApp number for Help. The
// academy always comes from the token's academyId (#2), never from the URL.

import { AppError } from '../utils/httpError.js';
import { academyOf } from '../middlewares/auth.js';
import { academyLoginStore } from '../models/academyLogin.model.js';

export async function profile(req, res) {
  const row = await academyLoginStore.findProfile(academyOf(req));
  if (!row) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({
    profile: {
      id: Number(row.id),
      name: row.name,
      ownerName: row.owner_name,
      phone: row.phone,
      whatsapp: row.whatsapp ?? null,
      email: row.email,
      address: row.address ?? null,
      loginEmail: row.login_username,
    },
    markitechWhatsapp: await academyLoginStore.markitechWhatsapp(),
  });
}

/**
 * The logo the owner gave the academy, as a data URL ("data:image/png;base64,..."),
 * or null. On its own route so Home's summary stays light: the app reads it
 * once after login.
 */
export async function logo(req, res) {
  const row = await academyLoginStore.findLogo(academyOf(req));
  if (!row) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({ logoUrl: row.logo_url ?? null });
}
