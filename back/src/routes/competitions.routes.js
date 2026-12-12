// AOS26: M10 Competitions routes (Owner, Academy, and Student).

import { Router } from 'express';
import * as comp from '../controllers/competition.controller.js';

export const ownerCompetitionsRouter = Router();
ownerCompetitionsRouter.get('/competitions', comp.listCompetitions);
ownerCompetitionsRouter.post('/competitions', comp.createCompetition);
ownerCompetitionsRouter.get('/competitions/:id', comp.getCompetition);
ownerCompetitionsRouter.put('/competitions/:id', comp.updateCompetition);
ownerCompetitionsRouter.delete('/competitions/:id', comp.deleteCompetition);
ownerCompetitionsRouter.post('/competitions/:id/open', comp.openCompetition);
ownerCompetitionsRouter.get('/competitions/:id/registrations', comp.listRegistrations);
ownerCompetitionsRouter.post('/competitions/:id/registrations', comp.registerStudentsOwner);
ownerCompetitionsRouter.post('/competitions/:id/registrations/mark-paid', comp.markRegistrationsPaid);
ownerCompetitionsRouter.delete('/competitions/:id/registrations/:regId', comp.withdrawRegistrationOwner);
ownerCompetitionsRouter.get('/competitions/:id/registrations/:regId/paper', comp.getRegistrationPaper);
ownerCompetitionsRouter.get('/competitions/:id/results', comp.listResultsOwner);
ownerCompetitionsRouter.put('/competitions/:id/release', comp.releaseResults);
ownerCompetitionsRouter.post('/competitions/:id/certificates', comp.printCertificates);

export const academyCompetitionsRouter = Router();
academyCompetitionsRouter.get('/competitions', comp.listAcademyCompetitions);
academyCompetitionsRouter.post('/competitions/:id/registrations', comp.academyRegisterStudents);
academyCompetitionsRouter.put('/competitions/:id/registrations/:regId', comp.academyMoveSlot);
academyCompetitionsRouter.delete('/competitions/:id/registrations/:regId', comp.academyWithdrawRegistration);
academyCompetitionsRouter.post('/competitions/:id/pay', comp.academyPayRegistrations);
academyCompetitionsRouter.get('/competitions/:id/results', comp.academyResults);

export const studentCompetitionsRouter = Router();
studentCompetitionsRouter.get('/competitions', comp.listStudentCompetitions);
studentCompetitionsRouter.post('/competitions/:id/start', comp.startStudentAttempt);
studentCompetitionsRouter.post('/competitions/:id/answer', comp.saveStudentAnswer);
studentCompetitionsRouter.post('/competitions/:id/submit', comp.submitStudentAttempt);
studentCompetitionsRouter.get('/competitions/:id/result', comp.studentResults);
