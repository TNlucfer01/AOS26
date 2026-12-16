// AOS26: M06 payments (owner only; mounted on the owner group).
// What each route does is described in controllers/plan.controller.js.

import { Router } from 'express';
import * as planController from '../controllers/plan.controller.js';

export const paymentsRouter = Router();

paymentsRouter.get('/payments/export.csv', planController.exportPayments);
paymentsRouter.get('/payments/revenue', planController.revenue);
paymentsRouter.get('/payments', planController.listPayments);
paymentsRouter.post('/payments', planController.recordPayment);
paymentsRouter.get('/payments/:id', planController.getPayment);
paymentsRouter.post('/payments/:id/mark-paid', planController.markPaid);
paymentsRouter.post('/payments/:id/razorpay-link', planController.makeRazorpayLink);
paymentsRouter.post('/payments/:id/send-link', planController.sendLinkAgain);
paymentsRouter.post('/payments/:id/cancel', planController.cancelPayment);
