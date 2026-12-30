// AOS26: Academy app Students (app ticket #8 onward), on the academy group
// (login needed, routes/index.js).
//
//   GET  /api/academy/students
//   POST /api/academy/students              (#9)
//   POST /api/academy/students/:id/approve  (#9)
//   POST /api/academy/students/approve      (#218)
//   POST /api/academy/students/import/check (#217)
//   POST /api/academy/students/import       (#217)
//   GET  /api/academy/students/:id          (#10)
//   GET  /api/academy/students/:id/sums     (D-95)
//   PUT    /api/academy/students/:id        (#11)
//   POST   /api/academy/students/:id/login  (#11)
//   DELETE /api/academy/students/:id        (#11)
//   POST   /api/academy/students/level      (#12)
//   POST   /api/academy/students/:id/archive    (#92)
//   POST   /api/academy/students/:id/unarchive  (#92)

import { Router } from 'express';
import * as academyStudentsController from '../controllers/academyStudents.controller.js';

export const academyStudentsRouter = Router();

academyStudentsRouter.get('/students', academyStudentsController.listStudents);
academyStudentsRouter.post('/students', academyStudentsController.addStudent);
academyStudentsRouter.post('/students/level', academyStudentsController.changeLevel);
academyStudentsRouter.post('/students/approve', academyStudentsController.approveStudents);
academyStudentsRouter.post('/students/import/check', academyStudentsController.checkStudentImport);
academyStudentsRouter.post('/students/import', academyStudentsController.addStudentImport);
academyStudentsRouter.post('/students/:id/approve', academyStudentsController.approveStudent);
academyStudentsRouter.get('/students/:id', academyStudentsController.getStudent);
academyStudentsRouter.get('/students/:id/sums', academyStudentsController.getStudentSums);
academyStudentsRouter.put('/students/:id', academyStudentsController.updateStudent);
academyStudentsRouter.post('/students/:id/login', academyStudentsController.sendLoginAgain);
academyStudentsRouter.delete('/students/:id', academyStudentsController.deleteStudent);
academyStudentsRouter.post('/students/:id/archive', academyStudentsController.archiveStudent);
academyStudentsRouter.post('/students/:id/unarchive', academyStudentsController.unarchiveStudent);
