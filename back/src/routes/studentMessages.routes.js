// AOS26: the family's messages, on /api/student/messages (student app #18).

import { Router } from 'express';
import * as studentMessages from '../controllers/studentMessages.controller.js';

export const studentMessagesRouter = Router();

studentMessagesRouter.get('/messages', studentMessages.listMessages);
studentMessagesRouter.post('/messages/:id/seen', studentMessages.openMessage);
