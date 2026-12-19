// AOS26: Academy app Students (app ticket #8 onward), on the academy group
// (login needed, routes/index.js).
//
//   GET  /api/academy/students
//   POST /api/academy/students              (#9)
//   POST /api/academy/students/:id/approve  (#9)
//   GET  /api/academy/students/:id          (#10)

import { Router } from 'express';
import * as academyStudentsController from '../controllers/academyStudents.controller.js';

export const academyStudentsRouter = Router();

academyStudentsRouter.get('/students', academyStudentsController.listStudents);
academyStudentsRouter.post('/students', academyStudentsController.addStudent);
academyStudentsRouter.post('/students/:id/approve', academyStudentsController.approveStudent);
academyStudentsRouter.get('/students/:id', academyStudentsController.getStudent);
