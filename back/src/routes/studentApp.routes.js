// AOS26: the Student app itself, on /api/student (student app #15).

import { Router } from 'express';
import { getNewestVersion } from '../controllers/studentApp.controller.js';

export const studentAppRouter = Router();

studentAppRouter.get('/app-version', getNewestVersion);
