// AOS26: M10 Competitions routes (Owner, Academy, and Student).

import { Router } from 'express';
import * as comp from '../controllers/competition.controller.js';
import { tickCompetitions } from '../services/competition.lifecycle.js';

// Competitions move on by time (registration closes, exams open, results
// are due). Each request first brings them up to date, once, here: every route
// below is behind it, so no handler has to remember. req.now is that moment, so
// a request is judged by the same time all through. Route tests swap
// `clock.tick` for a no-op, since it needs Postgres.
export const clock = { tick: tickCompetitions };

async function upToDate(req, res, next) {
  req.now = new Date();
  await clock.tick(req.now);
  next();
}

export const ownerCompetitionsRouter = Router();
ownerCompetitionsRouter.use('/competitions', upToDate);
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
academyCompetitionsRouter.use('/competitions', upToDate);
academyCompetitionsRouter.get('/competitions', comp.listAcademyCompetitions);
academyCompetitionsRouter.get('/competitions/:id/registrations', comp.academyRegistrations);
academyCompetitionsRouter.get('/competitions/:id/students', comp.academyStudentsToRegister);
academyCompetitionsRouter.post('/competitions/:id/registrations', comp.academyRegisterStudents);
academyCompetitionsRouter.put('/competitions/:id/registrations/:regId', comp.academyMoveSlot);
academyCompetitionsRouter.delete('/competitions/:id/registrations/:regId', comp.academyWithdrawRegistration);
academyCompetitionsRouter.post('/competitions/:id/pay', comp.academyPayRegistrations);
academyCompetitionsRouter.get('/competitions/:id/results', comp.academyResults);

export const studentCompetitionsRouter = Router();
studentCompetitionsRouter.use('/competitions', upToDate);
studentCompetitionsRouter.get('/competitions', comp.listStudentCompetitions);
studentCompetitionsRouter.post('/competitions/:id/start', comp.startStudentAttempt);
studentCompetitionsRouter.post('/competitions/:id/answer', comp.saveStudentAnswer);
studentCompetitionsRouter.post('/competitions/:id/submit', comp.submitStudentAttempt);
studentCompetitionsRouter.get('/competitions/:id/result', comp.studentResults);
