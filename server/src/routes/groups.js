// AOS26: the four route groups from M00, one per role, so a permission
// mistake is easy to spot. Each module adds its routes to the right group:
//   /api/public   Razorpay webhook only (no login). There is no public
//                 sign-up: the owner adds academies (M04).
//   /api/owner    Markitech owner (website)                       M01, M03-M10
//   /api/academy  Academy app (later)
//   /api/student  Student app (later)

import { Router } from 'express';
import { requireRole } from '../middleware/requireRole.js';
import { packagesRouter } from './packages.js';
import { academiesRouter } from './academies.js';

export const publicRouter = Router();

// Login, logout, "who am I" and password reset are in ownerAuth.js, on
// /api/owner/auth, mounted before this group (see app.js).
export const ownerRouter = Router();
ownerRouter.use(requireRole('owner'));
ownerRouter.use(academiesRouter); // M04: /academies
ownerRouter.use(packagesRouter); // M05: /packages, /addons

export const academyRouter = Router();
academyRouter.use(requireRole('academy'));

export const studentRouter = Router();
studentRouter.use(requireRole('student'));
