// AOS26: Academy app student groups (D-96), on the academy group (login needed).
//
//   GET    /api/academy/groups
//   POST   /api/academy/groups
//   GET    /api/academy/groups/:id
//   PUT    /api/academy/groups/:id
//   DELETE /api/academy/groups/:id
//   PUT    /api/academy/students/:id/group

import { Router } from 'express';
import * as groups from '../controllers/academyGroups.controller.js';
import { assessmentsUpToDate } from '../middlewares/assessmentsUpToDate.js';

export const academyGroupsRouter = Router();

academyGroupsRouter.get(['/groups', '/groups/:id'], assessmentsUpToDate);
academyGroupsRouter.get('/groups', groups.listGroups);
academyGroupsRouter.post('/groups', groups.createGroup);
academyGroupsRouter.get('/groups/:id', groups.getGroup);
academyGroupsRouter.put('/groups/:id', groups.updateGroup);
academyGroupsRouter.delete('/groups/:id', groups.deleteGroup);
academyGroupsRouter.put('/students/:id/group', groups.moveStudentToGroup);
