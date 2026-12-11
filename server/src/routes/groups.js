// AOS26: the four route groups from M00, one per role, so a permission
// mistake is easy to spot. Each module adds its routes to the right group:
//   /api/public   Razorpay webhook only (no login). There is no public
//                 sign-up: the owner adds academies (M04).
//   /api/owner    Markitech owner (website)                       M01, M03-M10
//   /api/academy  Academy app (later)
//   /api/student  Student app (later)

import { Router } from 'express';
import { requireRole } from '../middleware/requireRole.js';

export const publicRouter = Router();

export const ownerRouter = Router();
// M01 puts POST /api/owner/login here, BEFORE this line, because login
// itself can't need a login.
ownerRouter.use(requireRole('owner'));

// "Who am I?" The website calls this on load to know if the owner is logged in.
ownerRouter.get('/me', (req, res) => {
  res.json({ id: req.user.id, role: req.user.role });
});

export const academyRouter = Router();
academyRouter.use(requireRole('academy'));

export const studentRouter = Router();
studentRouter.use(requireRole('student'));
