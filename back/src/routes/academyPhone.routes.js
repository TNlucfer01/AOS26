// AOS26: the phones that get an academy's alerts (Academy app #186), on the academy group.

import { Router } from 'express';
import { registerPhone } from '../controllers/academyPhone.controller.js';

export const academyPhoneRouter = Router();

academyPhoneRouter.put('/phone', registerPhone);
