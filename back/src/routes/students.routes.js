// AOS26: M07 students (owner only; mounted on the owner group).
// What each route does is described in controllers/student.controller.js.

import { Router } from 'express';
import * as studentController from '../controllers/student.controller.js';

export const studentsRouter = Router();

studentsRouter.get('/students/export.csv', studentController.exportStudents);
studentsRouter.get('/students', studentController.listStudents);
studentsRouter.post('/students', studentController.createStudent);
studentsRouter.post('/students/import/check', studentController.checkStudentImport);
studentsRouter.post('/students/import', studentController.addStudentImport);
studentsRouter.post('/students/approve', studentController.approveStudents);
studentsRouter.get('/students/:id', studentController.getStudent);
studentsRouter.put('/students/:id', studentController.updateStudent);
studentsRouter.delete('/students/:id', studentController.deleteStudent);
studentsRouter.post('/students/:id/approve', studentController.approveStudent);
studentsRouter.post('/students/:id/new-login', studentController.newStudentLogin);
studentsRouter.post('/students/:id/archive', studentController.archiveStudent);
studentsRouter.post('/students/:id/unarchive', studentController.unarchiveStudent);
