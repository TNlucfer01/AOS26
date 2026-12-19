// AOS26: Academy app payments (app ticket #15), on the academy group.
//
//   GET /api/academy/payments/:id   Waiting for payment / Paid (A-17)

import { Router } from 'express';
import * as academyPaymentsController from '../controllers/academyPayments.controller.js';

export const academyPaymentsRouter = Router();

academyPaymentsRouter.get('/payments/:id', academyPaymentsController.getPayment);
