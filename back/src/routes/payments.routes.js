// AOS26: M06 payments (owner only; mounted on the owner group).
// What each route does is described in controllers/payment.controller.js.

import { Router } from 'express';
import * as paymentController from '../controllers/payment.controller.js';

export const paymentsRouter = Router();

paymentsRouter.get('/payments/export.csv', paymentController.exportPayments);
paymentsRouter.get('/payments/revenue', paymentController.revenue);
paymentsRouter.get('/payments', paymentController.listPayments);
paymentsRouter.post('/payments', paymentController.recordPayment);
paymentsRouter.get('/payments/:id', paymentController.getPayment);
paymentsRouter.post('/payments/:id/mark-paid', paymentController.markPaid);
paymentsRouter.post('/payments/:id/razorpay-link', paymentController.makeRazorpayLink);
paymentsRouter.post('/payments/:id/send-link', paymentController.sendLinkAgain);
paymentsRouter.post('/payments/:id/cancel', paymentController.cancelPayment);
