// AOS26: Settings (S-21), My account (S-20) and messages (M07) routes.
// All of them sit inside the owner group, so they need the owner login.

import { Router } from 'express';
import * as settingsController from '../controllers/settings.controller.js';
import * as authController from '../controllers/auth.controller.js';

export const settingsRouter = Router();

settingsRouter.get('/settings/reminders', settingsController.listReminders);
settingsRouter.post('/settings/reminders/run', settingsController.runRemindersNow);
settingsRouter.put('/settings/reminders/:trigger', settingsController.setReminder);

settingsRouter.put('/account', authController.updateAccount);
settingsRouter.post('/account/password', authController.changePassword);

settingsRouter.post('/academies/:id/messages', settingsController.sendAcademyMessage);
settingsRouter.post('/messages/:id/resend', settingsController.resend);
