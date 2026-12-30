// AOS26: the phone's alerts, on /api/student/phone (student app #20).

import { Router } from 'express';
import { registerPhone } from '../controllers/studentPhone.controller.js';

export const studentPhoneRouter = Router();

studentPhoneRouter.put('/phone', registerPhone);
