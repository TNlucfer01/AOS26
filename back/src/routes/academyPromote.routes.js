// AOS26: Academy app Promote tab (app ticket #21), on the academy group
// (login needed, routes/index.js).
//
//   GET  /api/academy/promote
//   POST /api/academy/promote
//   GET  /api/academy/promote/messages
//   POST /api/academy/announcements  (#129)

import { Router } from 'express';
import * as academyPromoteController from '../controllers/academyPromote.controller.js';

export const academyPromoteRouter = Router();

academyPromoteRouter.get('/promote', academyPromoteController.listPromote);
academyPromoteRouter.post('/promote', academyPromoteController.promote);
academyPromoteRouter.get('/promote/messages', academyPromoteController.familyMessages);
academyPromoteRouter.post('/announcements', academyPromoteController.sendAnnouncement);
