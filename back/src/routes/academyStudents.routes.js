// AOS26: Academy app Students (app ticket #8 onward), on the academy group
// (login needed, routes/index.js).
//
//   GET /api/academy/students

import { Router } from 'express';
import * as academyStudentsController from '../controllers/academyStudents.controller.js';

export const academyStudentsRouter = Router();

academyStudentsRouter.get('/students', academyStudentsController.listStudents);
