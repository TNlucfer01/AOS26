// AOS26: M10 Competitions routes (Owner, Academy, and Student).

import { Router } from 'express';
import * as academy from '../controllers/academyCompetitions.controller.js';
import * as owner from '../controllers/competition.controller.js';
import * as insight from '../controllers/insight.controller.js';
import * as student from '../controllers/studentCompetitions.controller.js';
import { tickCompetitionsSafely } from '../services/competition.lifecycle.js';

// Competitions move on by time (registration closes, exams open, results
// are due). Each request first brings them up to date, once, here: every route
// below is behind it, so no handler has to remember. req.now is that moment, so
// a request is judged by the same time all through. Route tests swap
// `clock.tick` for a no-op, since it needs Postgres.
export const clock = { tick: tickCompetitionsSafely };

async function upToDate(req, res, next) {
  req.now = new Date();
  await clock.tick(req.now);
  next();
}

export const ownerCompetitionsRouter = Router();
ownerCompetitionsRouter.use('/competitions', upToDate);
ownerCompetitionsRouter.get('/competitions', owner.listCompetitions);
ownerCompetitionsRouter.post('/competitions', owner.createCompetition);
ownerCompetitionsRouter.get('/competitions/:id', owner.getCompetition);
ownerCompetitionsRouter.put('/competitions/:id', owner.updateCompetition);
ownerCompetitionsRouter.delete('/competitions/:id', owner.deleteCompetition);
ownerCompetitionsRouter.post('/competitions/:id/open', owner.openCompetition);
ownerCompetitionsRouter.get('/competitions/:id/registrations', owner.listRegistrations);
ownerCompetitionsRouter.post('/competitions/:id/registrations', owner.registerStudentsOwner);
ownerCompetitionsRouter.put('/competitions/:id/registrations', owner.moveRegistrationsOwner);
ownerCompetitionsRouter.post('/competitions/:id/registrations/mark-paid', owner.markRegistrationsPaid);
ownerCompetitionsRouter.delete('/competitions/:id/registrations/:regId', owner.withdrawRegistrationOwner);
ownerCompetitionsRouter.get('/competitions/:id/registrations/:regId/paper', owner.getRegistrationPaper);
ownerCompetitionsRouter.get('/competitions/:id/not-entered', insight.listNotEntered);
ownerCompetitionsRouter.post('/competitions/:id/not-entered/:academyId/remind', insight.remindToEnter);
ownerCompetitionsRouter.get('/competitions/:id/results', owner.listResultsOwner);
ownerCompetitionsRouter.put('/competitions/:id/release', owner.releaseResults);
ownerCompetitionsRouter.post('/competitions/:id/certificates', owner.printCertificates);

export const academyCompetitionsRouter = Router();
academyCompetitionsRouter.use('/competitions', upToDate);
academyCompetitionsRouter.get('/competitions', academy.listAcademyCompetitions);
academyCompetitionsRouter.get('/competitions/:id/registrations', academy.academyRegistrations);
academyCompetitionsRouter.get('/competitions/:id/exam-day', academy.academyExamDay);
academyCompetitionsRouter.get('/competitions/:id/students', academy.academyStudentsToRegister);
academyCompetitionsRouter.post('/competitions/:id/registrations', academy.academyRegisterStudents);
academyCompetitionsRouter.put('/competitions/:id/registrations', academy.academyMoveSlots);
academyCompetitionsRouter.put('/competitions/:id/registrations/:regId', academy.academyMoveSlot);
academyCompetitionsRouter.delete(
  '/competitions/:id/registrations/:regId',
  academy.academyWithdrawRegistration,
);
academyCompetitionsRouter.post('/competitions/:id/pay', academy.academyPayRegistrations);
academyCompetitionsRouter.get('/competitions/:id/results', academy.academyResults);

export const studentCompetitionsRouter = Router();
studentCompetitionsRouter.use('/competitions', upToDate);
studentCompetitionsRouter.get('/competitions', student.listStudentCompetitions);
studentCompetitionsRouter.post('/competitions/:id/start', student.startStudentAttempt);
studentCompetitionsRouter.post('/competitions/:id/answer', student.saveStudentAnswer);
studentCompetitionsRouter.post('/competitions/:id/answers', student.saveStudentAnswers);
studentCompetitionsRouter.post('/competitions/:id/submit', student.submitStudentAttempt);
